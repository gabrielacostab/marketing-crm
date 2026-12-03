import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { organizations, sessions, users } from "@/db/schema";
import { randomToken, sha256 } from "./crypto";
import { can, type Permission, type Role } from "./permissions";

const isProd = process.env.NODE_ENV === "production";
/** Em produção o prefixo __Host- obriga Secure, path=/ e proíbe Domain (impede injeção do cookie por subdomínios). */
export const SESSION_COOKIE = isProd ? "__Host-mk_session" : "mk_session";
export const SESSION_COOKIE_NAMES = ["__Host-mk_session", "mk_session"];
const SESSION_DAYS = 7; // validade absoluta
const IDLE_HOURS = Number(process.env.SESSION_IDLE_HOURS ?? 12); // expira por inatividade
const TOUCH_EVERY_MS = 5 * 60_000;

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  orgId: string;
  orgName: string;
  sessionId: string;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  orgRequiresMfa: boolean;
};

/**
 * IP do cliente. Só confia no cabeçalho definido pelo proxy de borda (TRUSTED_IP_HEADER, ex.: "x-real-ip"
 * na Vercel/Nginx, "cf-connecting-ip" no Cloudflare). Sem isso, usa o último salto do X-Forwarded-For,
 * que é o adicionado pelo proxy mais próximo — o primeiro valor pode ser forjado pelo atacante.
 */
export async function clientIp() {
  const h = await headers();
  const trusted = process.env.TRUSTED_IP_HEADER;
  if (trusted) return h.get(trusted)?.trim() || "desconhecido";
  const xff = h.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return xff?.at(-1) || h.get("x-real-ip") || "local";
}

/** Sessão no servidor (revogável). O cookie guarda só o token; o banco guarda o hash. */
export async function createSession(userId: string, orgId: string) {
  const token = randomToken(32);
  const h = await headers();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({
    tokenHash: sha256(token),
    userId,
    orgId,
    ip: await clientIp(),
    userAgent: h.get("user-agent")?.slice(0, 300),
    expiresAt,
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const rows = await db
    .select({
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      active: users.active,
      mustChangePassword: users.mustChangePassword,
      mfaEnabledAt: users.mfaEnabledAt,
      orgId: organizations.id,
      orgName: organizations.name,
      orgRequiresMfa: organizations.requireMfa,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(organizations, eq(organizations.id, sessions.orgId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const row = rows[0];
  if (!row || !row.active) return null;
  const idleMs = Date.now() - row.lastSeenAt.getTime();
  if (idleMs > IDLE_HOURS * 3_600_000) {
    await db.delete(sessions).where(eq(sessions.id, row.sessionId));
    return null;
  }
  if (idleMs > TOUCH_EVERY_MS) {
    void db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, row.sessionId)).catch(() => {});
  }
  return {
    sessionId: row.sessionId,
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    orgId: row.orgId,
    orgName: row.orgName,
    mustChangePassword: row.mustChangePassword,
    mfaEnabled: !!row.mfaEnabledAt,
    orgRequiresMfa: row.orgRequiresMfa,
  };
});

/**
 * Exige usuário autenticado. Por padrão também aplica as barreiras de conta:
 * senha provisória deve ser trocada e 2FA deve estar ativo quando a organização exige.
 * Vale para páginas E server actions (que chamam requirePermission → requireUser).
 */
export async function requireUser(opts: { allowPending?: boolean } = {}): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!opts.allowPending) {
    if (user.mustChangePassword) redirect("/security/password");
    if (user.orgRequiresMfa && !user.mfaEnabled) redirect("/security/mfa");
  }
  return user;
}

export async function requirePermission(perm: Permission): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user.role, perm)) redirect("/dashboard?erro=permissao");
  return user;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(SESSION_COOKIE);
}
