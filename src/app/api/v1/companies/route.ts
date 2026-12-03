import { and, desc, eq, gt, ilike, isNull, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { authenticateApi } from "@/lib/api-auth";

/** GET /api/v1/companies?status=active&q=&updated_since=ISO&limit=100&offset=0 */
export async function GET(req: Request) {
  const auth = await authenticateApi(req, "crm:read");
  if (auth instanceof NextResponse) return auth;
  const url = new URL(req.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
  const conds: SQL[] = [eq(companies.orgId, auth.orgId), isNull(companies.deletedAt)];
  const status = url.searchParams.get("status");
  if (status && ["lead", "prospect", "active", "paused", "churned"].includes(status)) conds.push(eq(companies.status, status as "active"));
  const q = url.searchParams.get("q");
  if (q) conds.push(ilike(companies.name, `%${q}%`));
  const since = url.searchParams.get("updated_since");
  if (since && !Number.isNaN(Date.parse(since))) conds.push(gt(companies.updatedAt, new Date(since)));
  const data = await db
    .select({ id: companies.id, name: companies.name, document: companies.document, status: companies.status, segment: companies.segment, city: companies.city, state: companies.state, source: companies.source, tags: companies.tags, clientSince: companies.clientSince, createdAt: companies.createdAt, updatedAt: companies.updatedAt })
    .from(companies).where(and(...conds)).orderBy(desc(companies.updatedAt)).limit(limit).offset(offset);
  return NextResponse.json({ data, limit, offset });
}
