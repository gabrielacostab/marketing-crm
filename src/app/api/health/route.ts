import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";
export async function GET() {
  const t = Date.now();
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", db: "ok", latencyMs: Date.now() - t });
  } catch {
    return Response.json({ status: "degraded", db: "error" }, { status: 503 });
  }
}
