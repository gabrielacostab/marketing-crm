import { and, desc, eq, isNull, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { deals, stages } from "@/db/schema";
import { authenticateApi } from "@/lib/api-auth";

/** GET /api/v1/deals?status=open|won|lost&limit=&offset= */
export async function GET(req: Request) {
  const auth = await authenticateApi(req, "crm:read");
  if (auth instanceof NextResponse) return auth;
  const url = new URL(req.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
  const conds: SQL[] = [eq(deals.orgId, auth.orgId), isNull(deals.deletedAt)];
  const status = url.searchParams.get("status");
  if (status === "open" || status === "won" || status === "lost") conds.push(eq(deals.status, status));
  const data = await db
    .select({ id: deals.id, title: deals.title, status: deals.status, stage: stages.name, monthlyValue: deals.monthlyValue, setupValue: deals.setupValue, companyId: deals.companyId, contactId: deals.contactId, source: deals.source, createdAt: deals.createdAt, closedAt: deals.closedAt })
    .from(deals).innerJoin(stages, eq(stages.id, deals.stageId)).where(and(...conds)).orderBy(desc(deals.createdAt)).limit(limit).offset(offset);
  return NextResponse.json({ data, limit, offset, note: "Valores monetários em centavos (BRL)" });
}
