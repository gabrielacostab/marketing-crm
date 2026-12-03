"use server";

import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { clientIp, createSession, destroySession, getCurrentUser } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";

const schema = z.object({ email: z.email(), password: z.string().min(1).max(200) });
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

export type LoginState = { error: string; email: string } | null;

export async function loginAction(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").slice(0, 200);
  const fail = (error: string) => ({ error, email });
  const parsed = schema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return fail("Informe e-mail e senha válidos.");
  const ip = await clientIp();
  if (!rateLimit(`login:${ip}`, 20, 15 * 60_000)) return fail("Muitas tentativas. Aguarde alguns minutos.");

  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${parsed.data.email})`).limit(1);
  // Mensagem genérica para não revelar se o e-mail existe.
  const generic = "E-mail ou senha incorretos.";
  if (!user || !user.active) {
    await verifyPassword(parsed.data.password, "scrypt$32768$AAAAAAAAAAAAAAAAAAAAAA==$AAAA"); // equaliza tempo de resposta
    return fail(generic);
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) return fail(`Conta bloqueada temporariamente por segurança. Tente novamente em ${LOCK_MINUTES} minutos.`);

  const ok = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!ok) {
    const fails = user.failedLogins + 1;
    await db
      .update(users)
      .set({ failedLogins: fails, lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null })
      .where(eq(users.id, user.id));
    await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.login_failed", entity: "user", entityId: user.id, ip });
    return fail(generic);
  }

  await db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id, user.orgId);
  await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.login", entity: "user", entityId: user.id, ip });
  const next = String(form.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
}

export async function logoutAction() {
  const user = await getCurrentUser();
  if (user) await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "auth.logout", entity: "user", entityId: user.id });
  await destroySession();
  redirect("/login");
}
