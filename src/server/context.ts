import type { CurrentUser } from "@/lib/auth";

/** Contexto de execução: quem está agindo e em qual organização (tenant). */
export type Ctx = { orgId: string; userId: string | null; actor: string; ip?: string | null };

export const ctxFromUser = (u: CurrentUser, ip?: string): Ctx => ({ orgId: u.orgId, userId: u.id, actor: u.name, ip });
