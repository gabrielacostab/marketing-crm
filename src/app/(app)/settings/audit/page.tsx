import type { Metadata } from "next";
import { and, desc, eq, ilike, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { Card, PageHeader, Pagination, Table, buttonClass } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Auditoria" };
const PER_PAGE = 50;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const user = await requirePermission("settings:manage");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const conds: SQL[] = [eq(auditLogs.orgId, user.orgId)];
  if (sp.q) conds.push(ilike(auditLogs.action, `%${sp.q}%`));
  const where = and(...conds);
  const [rows, total] = await Promise.all([
    db.select().from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
    db.$count(auditLogs, where),
  ]);
  return (
    <>
      <PageHeader title="Configurações" />
      <SettingsTabs active="audit" user={user} />
      <form className="mb-4 flex gap-2">
        <input name="q" defaultValue={sp.q} placeholder="Filtrar ação (ex.: lgpd, auth, deal)" className="input w-72" />
        <button className={buttonClass("secondary")}>Filtrar</button>
      </form>
      <Card>
        <Table>
          <thead className="bg-slate-50/60"><tr><th className="th">Quando</th><th className="th">Quem</th><th className="th">Ação</th><th className="th">Registro</th><th className="th">IP</th></tr></thead>
          <tbody className="divide-y divide-slate-100 font-mono text-xs">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="td whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                <td className="td">{r.actor}</td>
                <td className="td">{r.action}{r.metadata ? <span className="text-slate-400"> {JSON.stringify(r.metadata)}</span> : null}</td>
                <td className="td">{r.entity}{r.entityId ? `:${r.entityId.slice(0, 8)}` : ""}</td>
                <td className="td">{r.ip ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <Pagination page={page} total={total} perPage={PER_PAGE} params={sp} />
      </Card>
    </>
  );
}
