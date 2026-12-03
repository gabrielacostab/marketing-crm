import { and, asc, desc, eq, isNull, or, type SQL } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { activities, companies, users } from "@/db/schema";

export const listUsers = cache(async (orgId: string) =>
  db.select({ id: users.id, name: users.name, role: users.role, email: users.email, active: users.active, lastLoginAt: users.lastLoginAt })
    .from(users).where(eq(users.orgId, orgId)).orderBy(asc(users.name)),
);

export const listCompanyOptions = cache(async (orgId: string) =>
  db.select({ id: companies.id, name: companies.name }).from(companies)
    .where(and(eq(companies.orgId, orgId), isNull(companies.deletedAt))).orderBy(asc(companies.name)),
);

export async function timeline(orgId: string, where: { dealId?: string; companyId?: string; contactId?: string }) {
  const conds: SQL[] = [];
  if (where.dealId) conds.push(eq(activities.dealId, where.dealId));
  if (where.companyId) conds.push(eq(activities.companyId, where.companyId));
  if (where.contactId) conds.push(eq(activities.contactId, where.contactId));
  return db
    .select({
      id: activities.id, type: activities.type, subject: activities.subject, body: activities.body,
      dueAt: activities.dueAt, doneAt: activities.doneAt, createdAt: activities.createdAt, author: users.name,
    })
    .from(activities)
    .leftJoin(users, eq(users.id, activities.createdBy))
    .where(and(eq(activities.orgId, orgId), or(...conds)))
    .orderBy(desc(activities.createdAt))
    .limit(100);
}
