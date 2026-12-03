"use server";

import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { apiKeys, deals, organizations, pipelines, sessions, stages, users, webhooks } from "@/db/schema";
import { API_SCOPES } from "@/lib/api-auth";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission, requireUser } from "@/lib/auth";
import { hashPassword, randomToken, sha256, verifyPassword } from "@/lib/crypto";
import { flash } from "@/lib/flash";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import { assertPublicUrl } from "@/lib/net";
import { passwordIssue } from "@/lib/password";
import { rateLimit } from "@/lib/rate-limit";
import { decrypt, encrypt } from "@/lib/secure";
import { generateRecoveryCodes, verifyTotp } from "@/lib/totp";
import { redirect } from "next/navigation";
import { ctxFromUser } from "@/server/context";

export type PasswordState = { error?: string; ok?: boolean } | null;

/** Troca de senha (também usada na troca obrigatória da senha provisória). */
export async function changePasswordAction(_: PasswordState, form: FormData): Promise<PasswordState> {
  const user = await requireUser({ allowPending: true });
  if (!rateLimit(`pwchange:${user.id}`, 10, 15 * 60_000)) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row || !(await verifyPassword(String(form.get("current") ?? ""), row.passwordHash))) return { error: "Senha atual incorreta." };
  const next = String(form.get("next") ?? "");
  const issue = passwordIssue(next, { email: user.email, name: user.name });
  if (issue) return { error: `Nova senha fraca: ${issue}.` };
  if (next !== form.get("confirm")) return { error: "As senhas não conferem." };
  if (await verifyPassword(next, row.passwordHash)) return { error: "A nova senha deve ser diferente da atual." };
  await db.update(users).set({ passwordHash: await hashPassword(next), mustChangePassword: false, passwordChangedAt: new Date() }).where(eq(users.id, user.id));
  // encerra as demais sessões do usuário
  await db.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
  await audit({ ...ctxFromUser(user, await clientIp()), action: "auth.password_changed", entity: "user", entityId: user.id });
  if (user.mustChangePassword) redirect("/dashboard");
  return { ok: true };
}

// ───── 2FA ─────
export type MfaSetupState = { error?: string; codes?: string[] } | null;

async function newRecoveryCodes(userId: string) {
  const codes = generateRecoveryCodes();
  await db.update(users).set({ mfaRecoveryCodes: codes.map((c) => sha256(c)) }).where(eq(users.id, userId));
  return codes;
}

export async function confirmMfaAction(_: MfaSetupState, form: FormData): Promise<MfaSetupState> {
  const user = await requireUser({ allowPending: true });
  if (!rateLimit(`mfasetup:${user.id}`, 10, 15 * 60_000)) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row?.mfaSecret || row.mfaEnabledAt) return { error: "Recarregue a página e tente de novo." };
  const step = verifyTotp(decrypt(row.mfaSecret), String(form.get("code") ?? ""), null);
  if (step == null) return { error: "Código inválido. Confira se o horário do celular está automático." };
  await db.update(users).set({ mfaEnabledAt: new Date(), mfaLastStep: step }).where(eq(users.id, user.id));
  const codes = await newRecoveryCodes(user.id);
  await db.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
  await audit({ ...ctxFromUser(user, await clientIp()), action: "auth.mfa_enabled", entity: "user", entityId: user.id });
  return { codes };
}

export async function regenerateRecoveryCodesAction(_: MfaSetupState, form: FormData): Promise<MfaSetupState> {
  const user = await requireUser();
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row?.mfaEnabledAt || !row.mfaSecret) return { error: "2FA não está ativo." };
  const step = verifyTotp(decrypt(row.mfaSecret), String(form.get("code") ?? ""), row.mfaLastStep);
  if (step == null) return { error: "Código inválido." };
  await db.update(users).set({ mfaLastStep: step }).where(eq(users.id, user.id));
  const codes = await newRecoveryCodes(user.id);
  await audit({ ...ctxFromUser(user, await clientIp()), action: "auth.mfa_codes_regenerated", entity: "user", entityId: user.id });
  return { codes };
}

export async function disableMfaAction(_: MfaSetupState, form: FormData): Promise<MfaSetupState> {
  const user = await requireUser();
  if (user.orgRequiresMfa) return { error: "Sua organização exige 2FA. Peça a um administrador se precisar trocar de aparelho." };
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row?.mfaSecret || !(await verifyPassword(String(form.get("password") ?? ""), row.passwordHash))) return { error: "Senha incorreta." };
  if (verifyTotp(decrypt(row.mfaSecret), String(form.get("code") ?? ""), row.mfaLastStep) == null) return { error: "Código inválido." };
  await db.update(users).set({ mfaSecret: null, mfaEnabledAt: null, mfaLastStep: null, mfaRecoveryCodes: null }).where(eq(users.id, user.id));
  await audit({ ...ctxFromUser(user, await clientIp()), action: "auth.mfa_disabled", entity: "user", entityId: user.id });
  redirect("/security/mfa");
}

/** Gestor redefine o 2FA de um usuário que perdeu o celular: no próximo acesso ele configura de novo. */
export async function adminResetMfaAction(form: FormData) {
  const admin = await requirePermission("team:manage");
  const id = String(form.get("id"));
  const res = await db.update(users).set({ mfaSecret: null, mfaEnabledAt: null, mfaLastStep: null, mfaRecoveryCodes: null }).where(and(eq(users.id, id), eq(users.orgId, admin.orgId))).returning({ id: users.id });
  if (!res.length) return;
  await db.delete(sessions).where(eq(sessions.userId, id));
  await audit({ ...ctxFromUser(admin, await clientIp()), action: "team.mfa_reset", entity: "user", entityId: id });
  await flash("2FA redefinido. O usuário configurará novamente no próximo acesso.");
  revalidatePath("/settings/team");
}

export async function setOrgRequireMfaAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const on = form.get("requireMfa") === "on";
  if (on && !user.mfaEnabled) return flash("!Ative o 2FA na sua própria conta antes de exigir da equipe");
  await db.update(organizations).set({ requireMfa: on }).where(eq(organizations.id, user.orgId));
  await audit({ ...ctxFromUser(user, await clientIp()), action: on ? "org.mfa_required" : "org.mfa_optional", entity: "organization", entityId: user.orgId });
  await flash(on ? "2FA agora é obrigatório para toda a equipe" : "2FA passou a ser opcional");
  revalidatePath("/", "layout");
}

export async function signOutEverywhereAction() {
  const user = await requireUser();
  await db.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
  await flash("Sessões em outros dispositivos encerradas");
  revalidatePath("/settings");
}

export async function updateOrgAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const name = String(form.get("name") ?? "").trim();
  const dpoEmail = String(form.get("dpoEmail") ?? "").trim() || null;
  const retentionMonths = Math.min(240, Math.max(6, Number(form.get("retentionMonths")) || 60));
  if (name.length < 2) return flash("!Nome inválido");
  await db.update(organizations).set({ name, dpoEmail, retentionMonths }).where(eq(organizations.id, user.orgId));
  await audit({ ...ctxFromUser(user), action: "org.updated", entity: "organization", entityId: user.orgId });
  await flash("Configurações salvas");
  revalidatePath("/", "layout");
}

// ───── Equipe ─────
const roleSchema = z.enum(["owner", "admin", "manager", "sales", "finance", "viewer"]);

export type TempPasswordState = { error?: string; temp?: string; name?: string } | null;

/** A senha provisória volta só na resposta desta ação (nunca em cookie/URL) e expira na 1ª troca obrigatória. */
export async function inviteUserAction(_: TempPasswordState, form: FormData): Promise<TempPasswordState> {
  const user = await requirePermission("team:manage");
  const parsed = z.object({ name: z.string().trim().min(2).max(120), email: z.email().max(200), role: roleSchema }).safeParse({ name: form.get("name"), email: form.get("email"), role: form.get("role") });
  if (!parsed.success) return { error: "Dados inválidos" };
  if (parsed.data.role === "owner" && user.role !== "owner") return { error: "Apenas o proprietário pode criar outro proprietário" };
  const [exists] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = lower(${parsed.data.email})`);
  if (exists) return { error: "Já existe um usuário com este e-mail" };
  const temp = `Tmp-${randomToken(12)}`;
  await db.insert(users).values({ ...parsed.data, orgId: user.orgId, passwordHash: await hashPassword(temp), mustChangePassword: true });
  await audit({ ...ctxFromUser(user, await clientIp()), action: "team.user_created", entity: "user", metadata: { email: parsed.data.email, role: parsed.data.role } });
  revalidatePath("/settings/team");
  return { temp, name: parsed.data.name };
}

export async function updateUserAction(form: FormData) {
  const user = await requirePermission("team:manage");
  const id = String(form.get("id"));
  if (id === user.id) return flash("!Você não pode alterar o próprio perfil de acesso");
  const role = roleSchema.parse(form.get("role"));
  const active = form.get("active") === "on";
  const [target] = await db.select().from(users).where(and(eq(users.id, id), eq(users.orgId, user.orgId)));
  if (!target) return;
  if ((target.role === "owner" || role === "owner") && user.role !== "owner") return flash("!Apenas o proprietário altera outro proprietário");
  if (target.role === "owner" && (role !== "owner" || !active)) {
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.orgId, user.orgId), eq(users.role, "owner"), eq(users.active, true)))) as [{ n: number }];
    if (n <= 1) return flash("!A organização precisa de ao menos um proprietário ativo");
  }
  await db.update(users).set({ role, active }).where(eq(users.id, id));
  if (!active) await db.delete(sessions).where(eq(sessions.userId, id));
  await audit({ ...ctxFromUser(user), action: "team.user_updated", entity: "user", entityId: id, metadata: { role, active } });
  await flash("Usuário atualizado");
  revalidatePath("/settings/team");
}

export async function resetUserPasswordAction(_: TempPasswordState, form: FormData): Promise<TempPasswordState> {
  const user = await requirePermission("team:manage");
  const id = String(form.get("id"));
  const [target] = await db.select().from(users).where(and(eq(users.id, id), eq(users.orgId, user.orgId)));
  if (!target) return { error: "Usuário não encontrado" };
  if (target.role === "owner" && user.role !== "owner") return { error: "Apenas o proprietário redefine a senha de outro proprietário" };
  const temp = `Tmp-${randomToken(12)}`;
  await db.update(users).set({ passwordHash: await hashPassword(temp), failedLogins: 0, lockedUntil: null, mustChangePassword: true }).where(eq(users.id, id));
  await db.delete(sessions).where(eq(sessions.userId, id));
  await audit({ ...ctxFromUser(user, await clientIp()), action: "team.password_reset", entity: "user", entityId: id });
  revalidatePath("/settings/team");
  return { temp, name: target.name };
}

// ───── Integrações ─────
export async function createApiKeyAction(_: unknown, form: FormData): Promise<{ key?: string; error?: string }> {
  const user = await requirePermission("settings:manage");
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const scopes = form.getAll("scopes").map(String).filter((s): s is (typeof API_SCOPES)[number] => (API_SCOPES as readonly string[]).includes(s));
  if (!name || !scopes.length) return { error: "Informe nome e ao menos uma permissão" };
  const key = `mk_live_${randomToken(24)}`;
  await db.insert(apiKeys).values({ orgId: user.orgId, name, prefix: key.slice(0, 14), keyHash: sha256(key), scopes, createdBy: user.id });
  await audit({ ...ctxFromUser(user), action: "apikey.created", entity: "api_key", metadata: { name, scopes } });
  revalidatePath("/integrations");
  return { key };
}

export async function revokeApiKeyAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const id = String(form.get("id"));
  await db.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.id, id), eq(apiKeys.orgId, user.orgId)));
  await audit({ ...ctxFromUser(user), action: "apikey.revoked", entity: "api_key", entityId: id });
  await flash("Chave revogada");
  revalidatePath("/integrations");
}

export async function createWebhookAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const url = String(form.get("url") ?? "").trim();
  const events = form.getAll("events").map(String).filter((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  try {
    await assertPublicUrl(url); // https, sem credenciais, DNS resolvendo só para IP público (anti-SSRF)
  } catch (e) {
    return flash(`!${e instanceof Error ? e.message : "URL inválida"}`);
  }
  if (!events.length) return flash("!Selecione ao menos um evento");
  await db.insert(webhooks).values({ orgId: user.orgId, url, events, secret: encrypt(`whsec_${randomToken(24)}`) }); // segredo cifrado em repouso
  await audit({ ...ctxFromUser(user), action: "webhook.created", entity: "webhook", metadata: { url, events } });
  await flash("Webhook criado");
  revalidatePath("/integrations");
}

export async function deleteWebhookAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const id = String(form.get("id"));
  await db.delete(webhooks).where(and(eq(webhooks.id, id), eq(webhooks.orgId, user.orgId)));
  await audit({ ...ctxFromUser(user), action: "webhook.deleted", entity: "webhook", entityId: id });
  await flash("Webhook removido");
  revalidatePath("/integrations");
}

// ───── Editor do funil ─────
const stageSchema = z.object({
  name: z.string().trim().min(2).max(60),
  probability: z.coerce.number().int().min(0).max(100),
  rottingDays: z.coerce.number().int().min(0).max(365),
});

async function stageOf(orgId: string, id: unknown) {
  if (typeof id !== "string" || !z.uuid().safeParse(id).success) return null;
  const [s] = await db.select().from(stages).where(and(eq(stages.id, id), eq(stages.orgId, orgId)));
  return s ?? null;
}

/** Reposiciona as etapas abertas em sequência e mantém Ganho/Perdido no fim. */
async function normalizePositions(pipelineId: string, orderedOpenIds?: string[]) {
  const all = await db.select().from(stages).where(eq(stages.pipelineId, pipelineId)).orderBy(asc(stages.position));
  const open = all.filter((s) => s.type === "open");
  const ids = orderedOpenIds ?? open.map((s) => s.id);
  const closed = all.filter((s) => s.type !== "open").sort((a, b) => (a.type === "won" ? 0 : 1) - (b.type === "won" ? 0 : 1));
  const final = [...ids, ...closed.map((s) => s.id)];
  for (const [i, id] of final.entries()) await db.update(stages).set({ position: i }).where(eq(stages.id, id));
}

export async function updateStageAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const stage = await stageOf(user.orgId, form.get("id"));
  if (!stage) return;
  const parsed = stageSchema.safeParse({ name: form.get("name"), probability: form.get("probability") ?? stage.probability, rottingDays: form.get("rottingDays") ?? stage.rottingDays });
  if (!parsed.success) return flash("!Nome (2 a 60 caracteres), probabilidade 0–100 e dias 0–365");
  await db.update(stages).set(stage.type === "open" ? parsed.data : { name: parsed.data.name }).where(eq(stages.id, stage.id));
  await audit({ ...ctxFromUser(user), action: "pipeline.stage_updated", entity: "stage", entityId: stage.id, metadata: parsed.data });
  await flash("Etapa salva");
  revalidatePath("/settings/pipeline");
}

export async function addStageAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const pipelineId = String(form.get("pipelineId"));
  const [p] = await db.select().from(pipelines).where(and(eq(pipelines.id, pipelineId), eq(pipelines.orgId, user.orgId)));
  if (!p) return;
  const parsed = stageSchema.safeParse({ name: form.get("name"), probability: form.get("probability") ?? 50, rottingDays: form.get("rottingDays") ?? 7 });
  if (!parsed.success) return flash("!Informe um nome de 2 a 60 caracteres");
  const count = (await db.select({ id: stages.id }).from(stages).where(eq(stages.pipelineId, p.id))).length;
  if (count >= 15) return flash("!Máximo de 15 etapas por funil");
  const [row] = await db.insert(stages).values({ ...parsed.data, orgId: user.orgId, pipelineId: p.id, position: 999, type: "open" }).returning();
  await normalizePositions(p.id);
  await audit({ ...ctxFromUser(user), action: "pipeline.stage_added", entity: "stage", entityId: row!.id });
  await flash("Etapa adicionada");
  revalidatePath("/settings/pipeline");
}

export async function moveStageAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const stage = await stageOf(user.orgId, form.get("id"));
  if (!stage || stage.type !== "open") return;
  const open = (await db.select().from(stages).where(eq(stages.pipelineId, stage.pipelineId)).orderBy(asc(stages.position))).filter((s) => s.type === "open").map((s) => s.id);
  const i = open.indexOf(stage.id);
  const j = form.get("dir") === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= open.length) return;
  [open[i], open[j]] = [open[j]!, open[i]!];
  await normalizePositions(stage.pipelineId, open);
  revalidatePath("/settings/pipeline");
}

export async function deleteStageAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const stage = await stageOf(user.orgId, form.get("id"));
  if (!stage || stage.type !== "open") return flash("!Ganho e Perdido não podem ser excluídas");
  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(deals).where(and(eq(deals.stageId, stage.id), isNull(deals.deletedAt)))) as [{ n: number }];
  if (n > 0) return flash(`!A etapa tem ${n} oportunidade(s). Mova-as antes de excluir.`);
  const openCount = (await db.select({ id: stages.id }).from(stages).where(and(eq(stages.pipelineId, stage.pipelineId), eq(stages.type, "open")))).length;
  if (openCount <= 1) return flash("!O funil precisa de ao menos uma etapa aberta");
  const [{ n: hist }] = (await db.select({ n: sql<number>`count(*)::int` }).from(deals).where(eq(deals.stageId, stage.id))) as [{ n: number }];
  if (hist > 0) return flash("!A etapa tem histórico de oportunidades excluídas; renomeie em vez de excluir.");
  await db.delete(stages).where(eq(stages.id, stage.id));
  await normalizePositions(stage.pipelineId);
  await audit({ ...ctxFromUser(user), action: "pipeline.stage_deleted", entity: "stage", entityId: stage.id, metadata: { name: stage.name } });
  await flash("Etapa excluída");
  revalidatePath("/settings/pipeline");
}

export async function renamePipelineAction(form: FormData) {
  const user = await requirePermission("settings:manage");
  const name = String(form.get("name") ?? "").trim();
  if (name.length < 2 || name.length > 60) return flash("!Nome inválido");
  await db.update(pipelines).set({ name }).where(and(eq(pipelines.id, String(form.get("id"))), eq(pipelines.orgId, user.orgId)));
  await flash("Funil renomeado");
  revalidatePath("/settings/pipeline");
}
