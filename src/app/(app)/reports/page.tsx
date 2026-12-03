import type { Metadata } from "next";
import { BarChart, HBar } from "@/components/charts";
import { Card, CardHeader, PageHeader, Table, buttonClass } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { addDaysISO, brl, pct, todayISO } from "@/lib/format";
import { reportData } from "@/server/metrics";

export const metadata: Metadata = { title: "Relatórios" };

const PRESETS = [
  { label: "30 dias", days: 30 },
  { label: "90 dias", days: 90 },
  { label: "6 meses", days: 182 },
  { label: "12 meses", days: 365 },
];

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePermission("reports:read");
  const sp = await searchParams;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : todayISO();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : addDaysISO(to, -182);
  const r = await reportData(user.orgId, from, to);
  const totalLeads = r.bySource.reduce((s, x) => s + x.leads, 0);
  const totalWon = r.bySource.reduce((s, x) => s + x.won, 0);
  const maxLost = Math.max(1, ...r.lostReasons.map((x) => x.total));
  const csv = (type: string) => `/api/export/report?type=${type}&from=${from}&to=${to}`;

  return (
    <>
      <PageHeader
        title="Relatórios"
        subtitle={`Período: ${from.split("-").reverse().join("/")} a ${to.split("-").reverse().join("/")}`}
        actions={
          <form className="flex flex-wrap items-center gap-2">
            {PRESETS.map((p) => <a key={p.days} href={`?from=${addDaysISO(todayISO(), -p.days)}&to=${todayISO()}`} className={buttonClass("ghost", "sm")}>{p.label}</a>)}
            <input type="date" name="from" defaultValue={from} className="input w-auto" aria-label="De" />
            <input type="date" name="to" defaultValue={to} className="input w-auto" aria-label="Até" />
            <button className={buttonClass("secondary")}>Aplicar</button>
          </form>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="xl:col-span-2">
          <CardHeader title="Evolução do MRR" subtitle="Receita recorrente no fim de cada mês · novos contratos vs. cancelamentos" action={<a href={csv("mrr")} className={buttonClass("secondary", "sm")}>CSV</a>} />
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            <BarChart data={r.mrrSeries.map((m) => ({ label: m.month, values: [m.mrr] }))} series={[{ name: "MRR", color: "#4f5bf0" }]} />
            <BarChart data={r.mrrSeries.map((m) => ({ label: m.month, values: [m.newMrr, m.churnMrr] }))} series={[{ name: "Novo MRR", color: "#0d9488" }, { name: "MRR cancelado", color: "#f47230" }]} />
          </div>
        </Card>

        <Card>
          <CardHeader title="Conversão por origem" subtitle={`${totalLeads} leads · ${totalWon} ganhos (${pct(totalLeads ? (totalWon / totalLeads) * 100 : 0)})`} action={<a href={csv("sources")} className={buttonClass("secondary", "sm")}>CSV</a>} />
          <Table compact>
            <thead className="bg-slate-50/60"><tr><th className="th">Origem</th><th className="th text-right">Leads</th><th className="th text-right">Ganhos</th><th className="th text-right">Conversão</th><th className="th text-right">MRR gerado</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {r.bySource.map((s) => (
                <tr key={s.source}><td className="td">{s.source}</td><td className="td text-right">{s.leads}</td><td className="td text-right">{s.won}</td><td className="td text-right">{pct(s.leads ? (s.won / s.leads) * 100 : 0)}</td><td className="td text-right font-medium">{brl(s.mrr)}</td></tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Desempenho da equipe" action={<a href={csv("team")} className={buttonClass("secondary", "sm")}>CSV</a>} />
          <Table compact>
            <thead className="bg-slate-50/60"><tr><th className="th">Responsável</th><th className="th text-right">Abertos</th><th className="th text-right">Ganhos</th><th className="th text-right">Perdidos</th><th className="th text-right">Atividades</th><th className="th text-right">MRR ganho</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {r.byOwner.map((o) => (
                <tr key={o.owner}><td className="td">{o.owner}</td><td className="td text-right">{o.open}</td><td className="td text-right">{o.won}</td><td className="td text-right">{o.lost}</td><td className="td text-right">{o.activities}</td><td className="td text-right font-medium">{brl(o.mrr)}</td></tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Motivos de perda" />
          <div className="space-y-3 p-5">
            {r.lostReasons.length === 0 && <p className="text-slate-500">Nenhuma perda no período.</p>}
            {r.lostReasons.map((l) => (
              <div key={l.reason} className="grid grid-cols-[180px_1fr_40px] items-center gap-3">
                <span className="truncate">{l.reason}</span><HBar value={l.total} max={maxLost} color="#94a3b8" /><span className="text-right font-medium">{l.total}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="MRR por mês (tabela)" />
          <Table compact>
            <thead className="bg-slate-50/60"><tr><th className="th">Mês</th><th className="th text-right">MRR</th><th className="th text-right">Novo</th><th className="th text-right">Cancelado</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {r.mrrSeries.map((m) => <tr key={m.month}><td className="td">{m.month.split("-").reverse().join("/")}</td><td className="td text-right font-medium">{brl(m.mrr)}</td><td className="td text-right text-emerald-700">{brl(m.newMrr)}</td><td className="td text-right text-red-600">{brl(m.churnMrr)}</td></tr>)}
            </tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
