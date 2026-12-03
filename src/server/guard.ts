import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { companies, contacts, deals, users } from "@/db/schema";

/**
 * Barreira contra IDOR entre organizações (tenants): todo ID que chega do navegador e será gravado
 * como referência precisa pertencer à organização da sessão. Retorna o ID validado ou null.
 */
const isUuid = (id: unknown): id is string => typeof id === "string" && z.uuid().safeParse(id).success;

export async function ownedCompany(orgId: string, id: unknown) {
  if (!isUuid(id)) return null;
  const [r] = await db.select({ id: companies.id }).from(companies).where(and(eq(companies.id, id), eq(companies.orgId, orgId), isNull(companies.deletedAt))).limit(1);
  return r?.id ?? null;
}
export async function ownedContact(orgId: string, id: unknown) {
  if (!isUuid(id)) return null;
  const [r] = await db.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.id, id), eq(contacts.orgId, orgId), isNull(contacts.deletedAt))).limit(1);
  return r?.id ?? null;
}
export async function ownedDeal(orgId: string, id: unknown) {
  if (!isUuid(id)) return null;
  const [r] = await db.select({ id: deals.id }).from(deals).where(and(eq(deals.id, id), eq(deals.orgId, orgId), isNull(deals.deletedAt))).limit(1);
  return r?.id ?? null;
}

/** Usuário ativo da mesma organização (responsáveis, atribuições). */
export async function ownedUser(orgId: string, id: unknown) {
  if (!isUuid(id)) return null;
  const [row] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.orgId, orgId), eq(users.active, true))).limit(1);
  return row?.id ?? null;
}
