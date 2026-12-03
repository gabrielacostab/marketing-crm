import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { Download, Plus, Upload } from "lucide-react";
import { db } from "@/db";
import { companies, users } from "@/db/schema";
import { SubmitButton } from "@/components/client";
import { Badge, Card, COMPANY_STATUS, Empty, LinkButton, PageHeader, Pagination, Table, buttonClass, cn, healthTone } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { brl, fmtDate, todayISO } from "@/lib/format";
import { healthScoreSql } from "@/server/metrics";
import { listUsers } from "@/server/queries";
import { bulkAssignAction } from "../actions";

export const metadata: Metadata = { title: "Empresas" };
const PER_PAGE = 25;
const TABS = [
  { key: "", label: "Todas" },
  { key: "active", label: "Clientes ativos" },
  { key: "prospect", label: "Em negociação" },
  { key: "lead", label: "Leads" },
  { key: "paused", label: "Pausados" },
  { key: "churned", label: "Cancelados" },
];

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; owner?: string; page?: string; sort?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const conds: SQL[] = [eq(companies.orgId, user.orgId), isNull(companies.deletedAt)];
  if (sp.status && sp.status in COMPANY_STATUS) conds.push(sql`${companies.status} = ${sp.status}`);
  if (sp.owner) conds.push(eq(companies.ownerId, sp.owner));
  if (sp.q) conds.push(or(ilike(companies.name, `%${sp.q}%`), ilike(companies.document, `%${sp.q}%`), ilike(companies.city, `%${sp.q}%`))!);
  const where = and(...conds);

  const health = healthScoreSql(todayISO());
  const mrr = sql<number>`(select coalesce(sum(monthly_value),0) from contracts k where k.company_id = ${companies.id} and k.status='active')`.mapWith(Number);
  const order = sp.sort === "mrr" ? desc(mrr) : sp.sort === "health" ? asc(health) : sp.sort === "name" ? asc(companies.name) : desc(companies.updatedAt);

  const [rows, total, team] = await Promise.all([
    db
      .select({ id: companies.id, name: companies.name, status: companies.status, segment: companies.segment, city: companies.city, state: companies.state, owner: users.name, clientSince: companies.clientSince, tags: companies.tags, mrr, health })
      .from(companies)
      .leftJoin(users, eq(users.id, companies.ownerId))
      .where(where)
      .orderBy(order)
      .limit(PER_PAGE)
      .offset((page - 1) * PER_PAGE),
    db.$count(companies, where),
    listUsers(user.orgId),
  ]);

  const qs = (patch: Record<string, string>) => "?" + new URLSearchParams({ ...(sp as Record<string, string>), page: "1", ...patch }).toString();

  return (
    <>
      <PageHeader
        title="Empresas"
        subtitle="Leads, prospects e clientes em um único cadastro"
        actions={
          <>
            {can(user.role, "data:export") && <a href={`/api/export/companies${qs({})}`} className={buttonClass("secondary")}><Download size={15} /> Exportar CSV</a>}
            {can(user.role, "data:import") && <LinkButton href="/companies/import" variant="secondary"><Upload size={15} /> Importar planilha</LinkButton>}
            <LinkButton href="/companies/new"><Plus size={15} /> Nova empresa</LinkButton>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <Link key={t.key} href={qs({ status: t.key })} className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", (sp.status ?? "") === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800")}>
            {t.label}
          </Link>
        ))}
      </div>
      <form className="mb-4 flex flex-wrap gap-2">
        <input type="hidden" name="status" value={sp.status ?? ""} />
        <input name="q" defaultValue={sp.q} placeholder="Nome, CNPJ ou cidade" className="input w-64" />
        <select name="owner" defaultValue={sp.owner ?? ""} className="input w-auto">
          <option value="">Todos os responsáveis</option>
          {team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select name="sort" defaultValue={sp.sort ?? ""} className="input w-auto">
          <option value="">Mais recentes</option>
          <option value="name">Nome (A–Z)</option>
          <option value="mrr">Maior MRR</option>
          <option value="health">Menor saúde (risco)</option>
        </select>
        <button className={buttonClass("secondary")}>Filtrar</button>
      </form>

      <Card>
        <form action={bulkAssignAction}>
          {rows.length === 0 ? (
            <Empty title="Nenhuma empresa encontrada">Ajuste os filtros ou cadastre uma nova empresa.</Empty>
          ) : (
            <Table>
              <thead className="bg-slate-50/60">
                <tr>
                  <th className="th w-8"><span className="sr-only">Selecionar</span></th>
                  <th className="th">Empresa</th><th className="th">Status</th><th className="th">Saúde</th>
                  <th className="th text-right">MRR</th><th className="th">Responsável</th><th className="th">Cliente desde</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((c) => {
                  const st = COMPANY_STATUS[c.status]!;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/60">
                      <td className="td"><input type="checkbox" name="ids" value={c.id} aria-label={`Selecionar ${c.name}`} /></td>
                      <td className="td">
                        <Link href={`/companies/${c.id}`} className="link">{c.name}</Link>
                        {(c.segment || c.city) && <p className="text-xs text-slate-500">{[c.segment, c.city && `${c.city}/${c.state ?? ""}`].filter(Boolean).join(" · ")}</p>}
                      </td>
                      <td className="td"><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td className="td">{c.status === "active" || c.status === "paused" ? <Badge tone={healthTone(Number(c.health))}>{Number(c.health)}</Badge> : <span className="text-slate-300">—</span>}</td>
                      <td className="td text-right font-medium">{c.mrr ? brl(c.mrr) : <span className="text-slate-300">—</span>}</td>
                      <td className="td text-slate-600">{c.owner ?? "—"}</td>
                      <td className="td text-slate-600">{fmtDate(c.clientSince)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3">
            <span className="text-xs text-slate-500">Selecionadas →</span>
            <select name="ownerId" className="input w-auto py-1 text-xs" defaultValue="">
              <option value="">Atribuir a…</option>
              {team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <SubmitButton size="sm" variant="secondary">Aplicar</SubmitButton>
          </div>
        </form>
        <Pagination page={page} total={total} perPage={PER_PAGE} params={sp} />
      </Card>
    </>
  );
}
