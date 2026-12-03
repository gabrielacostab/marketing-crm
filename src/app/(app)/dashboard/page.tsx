import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { BarChart, HBar } from "@/components/charts";
import { Card, CardHeader, Empty, LinkButton, PageHeader, Stat } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { brl, fmtDateTime, pct } from "@/lib/format";
import { can } from "@/lib/permissions";
import { dashboardMetrics } from "@/server/metrics";

export const metadata: Metadata = { title: "Painel" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const user = await requireUser();
  const { erro } = await searchParams;
  const m = await dashboardMetrics(user.orgId, user.id);
  const showFinance = can(user.role, "finance:read");
  const firstName = user.name.split(" ")[0];
  const funnelMax = Math.max(1, ...m.funnel.map((f) => f.count));

  return (
    <>
      <PageHeader
        title={`Olá, ${firstName}`}
        subtitle="Visão geral da operação comercial e das contas"
        actions={<LinkButton href="/pipeline">Abrir funil <ArrowRight size={15} /></LinkButton>}
      />
      {erro === "permissao" && (
        <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-amber-800">Seu perfil não tem acesso a essa área.</p>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {showFinance && <Stat label="Receita recorrente (MRR)" value={brl(m.mrr)} hint={`${m.activeClients} clientes ativos · ticket ${brl(m.ticket)}`} />}
        <Stat label="Pipeline em aberto (MRR)" value={brl(m.pipelineMrr)} hint={`${m.openDeals} oportunidades · ponderado ${brl(m.weightedMrr)}`} />
        <Stat label="Taxa de conversão (90d)" value={pct(m.winRate)} hint={`ciclo médio ${Math.round(m.cycleDays)} dias · ${m.leads30} leads em 30d`} />
        {showFinance ? (
          <Stat label="Inadimplência" value={brl(m.overdueAmount)} tone={m.overdueAmount ? "red" : "green"} hint={`${m.overdueCount} cobrança(s) vencida(s)`} />
        ) : (
          <Stat label="Clientes ativos" value={m.activeClients} />
        )}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        {showFinance && (
          <Card className="xl:col-span-2">
            <CardHeader title="Faturamento — últimos 6 meses" subtitle={`Recebido no mês: ${brl(m.receivedMonth)} · a receber: ${brl(m.upcomingAmount)}`} action={<LinkButton href="/finance" variant="secondary" size="sm">Financeiro</LinkButton>} />
            <div className="p-5">
              <BarChart
                data={m.revenue.map((r) => ({ label: r.month, values: [r.billed, r.received] }))}
                series={[{ name: "Faturado", color: "#4f5bf0" }, { name: "Recebido", color: "#0d9488" }]}
              />
            </div>
          </Card>
        )}

        <Card className={showFinance ? "" : "xl:col-span-2"}>
          <CardHeader title="Minhas tarefas" subtitle="Atrasadas e de hoje" action={<Link href="/tasks" className="text-xs font-medium text-brand-600">Ver todas</Link>} />
          {m.tasks.length === 0 ? (
            <Empty title="Tudo em dia ✨">Nenhuma tarefa pendente para hoje.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {m.tasks.map((t) => {
                const late = new Date(t.due_at) < new Date();
                return (
                  <li key={t.id} className="px-5 py-3">
                    <Link href={t.deal_id ? `/deals/${t.deal_id}` : t.company_id ? `/companies/${t.company_id}` : "/tasks"} className="link block truncate">{t.subject}</Link>
                    <p className={`text-xs ${late ? "font-medium text-red-600" : "text-slate-500"}`}>
                      {late && <AlertTriangle size={11} className="mr-1 inline" />}
                      {fmtDateTime(t.due_at)} {t.company ? `· ${t.company}` : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className={showFinance ? "xl:col-span-2" : ""}>
          <CardHeader title="Funil comercial" subtitle="Abertos agora · ganhos/perdidos nos últimos 90 dias" />
          <div className="space-y-3 p-5">
            {m.funnel.map((f) => (
              <div key={f.id} className="grid grid-cols-[150px_1fr_120px] items-center gap-3">
                <span className="truncate text-slate-700">{f.name}</span>
                <HBar value={f.count} max={funnelMax} color={f.type === "won" ? "#0d9488" : f.type === "lost" ? "#94a3b8" : "#4f5bf0"} />
                <span className="text-right text-xs text-slate-500"><b className="text-slate-800">{f.count}</b> · {brl(f.value)}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Origem dos leads (90d)" />
          <table className="w-full">
            <thead><tr><th className="th">Origem</th><th className="th text-right">Leads</th><th className="th text-right">Ganhos</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {m.sources.map((s) => (
                <tr key={s.source}><td className="td">{s.source}</td><td className="td text-right">{s.total}</td><td className="td text-right">{s.won} <span className="text-xs text-slate-400">({pct(s.total ? (s.won / s.total) * 100 : 0)})</span></td></tr>
              ))}
            </tbody>
          </table>
          {showFinance && m.churn30 > 0 && (
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-red-600">
              {m.churn30} cancelamento(s) em 30 dias · {brl(m.churnMrr30)} de MRR perdido
            </p>
          )}
        </Card>
      </div>
    </>
  );
}
