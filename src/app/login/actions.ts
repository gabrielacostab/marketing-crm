"use server";

import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { authTokens, sessions, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { clientIp, createSession, destroySession, getCurrentUser } from "@/lib/auth";
import { hashPassword, randomToken, sha256, verifyPassword } from "@/lib/crypto";
import { sendMail } from "@/lib/mail";
import { passwordIssue } from "@/lib/password";
import { rateLimit } from "@/lib/rate-limit";
import { decrypt } from "@/lib/secure";
import { verifyTotp } from "@/lib/totp";

const isProd = process.env.NODE_ENV === "production";
const MFA_COOKIE = isProd ? "__Host-pl_mfa" : "pl_mfa";
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
const MFA_TTL_MIN = 5;
const RESET_TTL_MIN = 30;
// Hash real de uma senha aleatória: usado para gastar o mesmo tempo quando o e-mail não existe.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword(randomToken(16)));

/** Aceita apenas caminhos internos (bloqueia open redirect como //evil.com e /\evil.com). */
function safeNext(next: unknown) {
  const v = typeof next === "string" ? next : "";
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\")) return "/dashboard";
  try {
    const u = new URL(v, "http://local.invalid");
    return u.origin === "http://local.invalid" ? u.pathname + u.search : "/dashboard";
  } catch {
    return "/dashboard";
  }
}

export type LoginState = { error: string; email: string } | null;

const loginSchema = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) });

export async function loginAction(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").slice(0, 200);
  const fail = (error: string) => ({ error, email });
  const parsed = loginSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return fail("Informe e-mail e senha válidos.");
  const ip = await clientIp();
  if (!rateLimit(`login:${ip}`, 20, 15 * 60_000)) return fail("Muitas tentativas. Aguarde alguns minutos.");

  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${parsed.data.email})`).limit(1);
  // Mensagem genérica e tempo equalizado: não revela se o e-mail existe.
  const generic = "E-mail ou senha incorretos.";
  if (!user || !user.active) {
    await verifyPassword(parsed.data.password, await getDummyHash());
    return fail(generic);
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) return fail(`Conta bloqueada temporariamente por segurança. Tente novamente em ${LOCK_MINUTES} minutos ou redefina a senha.`);

  if (!(await verifyPassword(parsed.data.password, user.passwordHash))) {
    const fails = user.failedLogins + 1;
    await db
      .update(users)
      .set({ failedLogins: fails, lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null })
      .where(eq(users.id, user.id));
    await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: fails >= MAX_FAILS ? "auth.account_locked" : "auth.login_failed", entity: "user", entityId: user.id, ip });
    return fail(generic);
  }

  await db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, user.id));
  const next = safeNext(form.get("next"));

  // 2ª etapa: 2FA ativo → desafio de 5 minutos, sem criar sessão ainda.
  if (user.mfaEnabledAt && user.mfaSecret) {
    const token = randomToken(32);
    await db.insert(authTokens).values({ kind: "mfa_login", tokenHash: sha256(token), userId: user.id, ip, expiresAt: new Date(Date.now() + MFA_TTL_MIN * 60_000) });
    (await cookies()).set(MFA_COOKIE, token, { httpOnly: true, secure: isProd, sameSite: "lax", path: "/", maxAge: MFA_TTL_MIN * 60 });
    redirect(`/login/mfa?next=${encodeURIComponent(next)}`);
  }

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id, user.orgId);
  await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.login", entity: "user", entityId: user.id, ip });
  redirect(next);
}

export type MfaState = { error: string } | null;

export async function mfaLoginAction(_: MfaState, form: FormData): Promise<MfaState> {
  const jar = await cookies();
  const token = jar.get(MFA_COOKIE)?.value;
  if (!token) redirect("/login");
  const ip = await clientIp();
  if (!rateLimit(`mfa:${ip}`, 30, 15 * 60_000)) return { error: "Muitas tentativas. Aguarde alguns minutos." };

  const [challenge] = await db
    .select()
    .from(authTokens)
    .where(and(eq(authTokens.tokenHash, sha256(token)), eq(authTokens.kind, "mfa_login"), isNull(authTokens.usedAt), gt(authTokens.expiresAt, new Date())))
    .limit(1);
  if (!challenge || challenge.attempts >= 5) {
    jar.delete(MFA_COOKIE);
    return { error: "Verificação expirada. Entre novamente com e-mail e senha." };
  }
  const [user] = await db.select().from(users).where(eq(users.id, challenge.userId));
  if (!user?.active || !user.mfaSecret) redirect("/login");

  const code = String(form.get("code") ?? "").trim().toLowerCase();
  let ok = false;
  let usedRecovery = false;
  if (/^\d{6}$/.test(code.replace(/\s/g, ""))) {
    const step = verifyTotp(decrypt(user.mfaSecret), code, user.mfaLastStep);
    if (step != null) {
      ok = true;
      await db.update(users).set({ mfaLastStep: step }).where(eq(users.id, user.id));
    }
  } else if (/^[a-z2-7]{4}-?[a-z2-7]{4}$/.test(code)) {
    const normalized = code.includes("-") ? code : `${code.slice(0, 4)}-${code.slice(4)}`;
    const h = sha256(normalized);
    if (user.mfaRecoveryCodes?.includes(h)) {
      ok = true;
      usedRecovery = true;
      await db.update(users).set({ mfaRecoveryCodes: user.mfaRecoveryCodes.filter((c) => c !== h) }).where(eq(users.id, user.id));
    }
  }

  if (!ok) {
    await db.update(authTokens).set({ attempts: challenge.attempts + 1 }).where(eq(authTokens.id, challenge.id));
    await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.mfa_failed", entity: "user", entityId: user.id, ip });
    return { error: "Código inválido." };
  }

  await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, challenge.id));
  jar.delete(MFA_COOKIE);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id, user.orgId);
  await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: usedRecovery ? "auth.login_recovery_code" : "auth.login", entity: "user", entityId: user.id, ip, metadata: { mfa: true } });
  redirect(safeNext(form.get("next")));
}

export async function logoutAction() {
  const user = await getCurrentUser();
  if (user) await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.logout", entity: "user", entityId: user.id });
  await destroySession();
  redirect("/login");
}

// ───── Recuperação de senha ─────
export type ForgotState = { sent: boolean; error?: string } | null;

export async function forgotPasswordAction(_: ForgotState, form: FormData): Promise<ForgotState> {
  const email = z.email().max(200).safeParse(form.get("email"));
  if (!email.success) return { sent: false, error: "Informe um e-mail válido." };
  const ip = await clientIp();
  // limites por IP e por e-mail: impede abuso para spam e enumeração
  if (!rateLimit(`forgot:${ip}`, 5, 15 * 60_000) || !rateLimit(`forgot:${email.data.toLowerCase()}`, 3, 60 * 60_000)) return { sent: true };

  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${email.data})`).limit(1);
  if (user?.active) {
    const token = randomToken(32);
    await db.delete(authTokens).where(and(eq(authTokens.userId, user.id), eq(authTokens.kind, "password_reset")));
    await db.insert(authTokens).values({ kind: "password_reset", tokenHash: sha256(token), userId: user.id, ip, expiresAt: new Date(Date.now() + RESET_TTL_MIN * 60_000) });
    const link = `${process.env.APP_URL ?? "http://localhost:3000"}/reset-password?token=${token}`;
    await sendMail(
      user.email,
      "Redefinição de senha — Proleads CRM",
      `Olá, ${user.name.split(" ")[0]}.\n\nRecebemos um pedido para redefinir sua senha. Use o link abaixo em até ${RESET_TTL_MIN} minutos:\n\n${link}\n\nSe não foi você, ignore este e-mail: sua senha continua a mesma. Por segurança, nunca compartilhe este link.\n`,
    );
    await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.password_reset_requested", entity: "user", entityId: user.id, ip });
  } else {
    await new Promise((r) => setTimeout(r, 150 + Math.random() * 150)); // tempo semelhante ao caminho real
  }
  return { sent: true }; // resposta idêntica exista ou não a conta
}

export type ResetState = { error: string } | null;

export async function resetPasswordAction(_: ResetState, form: FormData): Promise<ResetState> {
  const token = String(form.get("token") ?? "");
  if (token.length < 20 || token.length > 100) return { error: "Link inválido ou expirado." };
  const ip = await clientIp();
  if (!rateLimit(`reset:${ip}`, 10, 15 * 60_000)) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  const [row] = await db
    .select()
    .from(authTokens)
    .where(and(eq(authTokens.tokenHash, sha256(token)), eq(authTokens.kind, "password_reset"), isNull(authTokens.usedAt), gt(authTokens.expiresAt, new Date())))
    .limit(1);
  if (!row) return { error: "Link inválido ou expirado. Solicite um novo." };
  const [user] = await db.select().from(users).where(eq(users.id, row.userId));
  if (!user?.active) return { error: "Link inválido ou expirado. Solicite um novo." };

  const pw = String(form.get("password") ?? "");
  const issue = passwordIssue(pw, { email: user.email, name: user.name });
  if (issue) return { error: `Senha fraca: ${issue}.` };
  if (pw !== form.get("confirm")) return { error: "As senhas não conferem." };

  await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, row.id));
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(pw), passwordChangedAt: new Date(), mustChangePassword: false, failedLogins: 0, lockedUntil: null })
    .where(eq(users.id, user.id));
  await db.delete(sessions).where(eq(sessions.userId, user.id)); // encerra todas as sessões abertas
  await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.password_reset", entity: "user", entityId: user.id, ip });
  redirect("/login?redefinida=1");
}
