import { getCurrentUser } from "@/lib/auth";
import { csvResponse, money, toCsv } from "@/lib/csv";
import { addDaysISO, todayISO } from "@/lib/format";
import { can } from "@/lib/permissions";
import { reportData } from "@/server/metrics";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "reports:read") || user.mustChangePassword || (user.orgRequiresMfa && !user.mfaEnabled)) return new Response("Não autorizado", { status: 403 });
  const p = new URL(req.url).searchParams;
  const valid = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
  const to = valid(p.get("to")) ?? todayISO();
  const from = valid(p.get("from")) ?? addDaysISO(to, -182);
  const r = await reportData(user.orgId, from, to);
  switch (p.get("type")) {
    case "sources":
      return csvResponse("conversao-por-origem.csv", toCsv(["Origem", "Leads", "Ganhos", "MRR gerado (R$)"], r.bySource.map((s) => [s.source, s.leads, s.won, money(s.mrr)])));
    case "team":
      return csvResponse("desempenho-equipe.csv", toCsv(["Responsável", "Abertos", "Ganhos", "Perdidos", "Atividades", "MRR ganho (R$)"], r.byOwner.map((o) => [o.owner, o.open, o.won, o.lost, o.activities, money(o.mrr)])));
    default:
      return csvResponse("mrr.csv", toCsv(["Mês", "MRR (R$)", "Novo MRR (R$)", "MRR cancelado (R$)"], r.mrrSeries.map((m) => [m.month, money(m.mrr), money(m.newMrr), money(m.churnMrr)])));
  }
}
