"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { apiKeys, organizations, sessions, users, webhooks } from "@/db/schema";
import { API_SCOPES } from "@/lib/api-auth";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission, requireUser } from "@/lib/auth";
import { hashPassword, randomToken, sha256, verifyPassword } from "@/lib/crypto";
import { flash } from "@/lib/flash";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import { ctxFromUser } from "@/server/context";

const passwordPolicy = z
  .string()
  .min(10, "mínimo de 10 caracteres")
  .max(200)
  .regex(/[a-z]/i, "use letras")
  .regex(/\d/, "use ao menos um número");

export async function changePasswordAction(form: FormData) {
  const user = await requireUser();
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row || !(await verifyPassword(String(form.get("current") ?? ""), row.passwordHash))) return flash("!Senha atual incorreta");
  const next = passwordPolicy.safeParse(form.get("next"));
  if (!next.success) return flash(`!Nova senha fraca: ${next.error.issues[0]?.message}`);
  if (form.get("next") !== form.get("confirm")) return flash("!As senhas não conferem");
  await db.update(users).set({ passwordHash: await hashPassword(next.data) }).where(eq(users.id, user.id));
  // encerra as demais sessões do usuário
  await db.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
  await audit({ ...ctxFromUser(user, await clientIp()), action: "auth.password_changed", entity: "user", entityId: user.id });
  await flash("Senha alterada. Outras sessões foram encerradas.");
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

export async function inviteUserAction(form: FormData): Promise<void> {
  const user = await requirePermission("team:manage");
  const parsed = z.object({ name: z.string().min(2).max(120), email: z.email(), role: roleSchema }).safeParse({ name: form.get("name"), email: form.get("email"), role: form.get("role") });
  if (!parsed.success) return flash("!Dados inválidos");
  if (parsed.data.role === "owner" && user.role !== "owner") return flash("!Apenas o proprietário pode criar outro proprietário");
  const [exists] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = lower(${parsed.data.email})`);
  if (exists) return flash("!Já existe um usuário com este e-mail");
  const temp = `Pl-${randomToken(9)}`;
  await db.insert(users).values({ ...parsed.data, orgId: user.orgId, passwordHash: await hashPassword(temp) });
  await audit({ ...ctxFromUser(user), action: "team.user_created", entity: "user", metadata: { email: parsed.data.email, role: parsed.data.role } });
  await flash(`Usuário criado. Senha provisória: ${temp} — envie por canal seguro e peça a troca no 1º acesso.`);
  revalidatePath("/settings/team");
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
  await db.update(users).set({ role, active }).where(eq(users.id, id));
  if (!active) await db.delete(sessions).where(eq(sessions.userId, id));
  await audit({ ...ctxFromUser(user), action: "team.user_updated", entity: "user", entityId: id, metadata: { role, active } });
  await flash("Usuário atualizado");
  revalidatePath("/settings/team");
}

export async function resetUserPasswordAction(form: FormData) {
  const user = await requirePermission("team:manage");
  const id = String(form.get("id"));
  const temp = `Pl-${randomToken(9)}`;
  const res = await db.update(users).set({ passwordHash: await hashPassword(temp), failedLogins: 0, lockedUntil: null }).where(and(eq(users.id, id), eq(users.orgId, user.orgId))).returning({ id: users.id });
  if (!res.length) return;
  await db.delete(sessions).where(eq(sessions.userId, id));
  await audit({ ...ctxFromUser(user), action: "team.password_reset", entity: "user", entityId: id });
  await flash(`Nova senha provisória: ${temp}`);
  revalidatePath("/settings/team");
}

// ───── Integrações ─────
export async function createApiKeyAction(_: unknown, form: FormData): Promise<{ key?: string; error?: string }> {
  const user = await requirePermission("settings:manage");
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const scopes = form.getAll("scopes").map(String).filter((s): s is (typeof API_SCOPES)[number] => (API_SCOPES as readonly string[]).includes(s));
  if (!name || !scopes.length) return { error: "Informe nome e ao menos uma permissão" };
  const key = `pl_live_${randomToken(24)}`;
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
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return flash("!URL inválida");
  }
  if (parsed.protocol !== "https:" && process.env.NODE_ENV === "production") return flash("!Use uma URL HTTPS");
  // bloqueia destinos internos (SSRF)
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\])/.test(parsed.hostname) && process.env.NODE_ENV === "production") return flash("!Destino não permitido");
  if (!events.length) return flash("!Selecione ao menos um evento");
  await db.insert(webhooks).values({ orgId: user.orgId, url, events, secret: `whsec_${randomToken(24)}` });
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
