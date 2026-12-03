import { sql } from "drizzle-orm";
import { db } from "@/db";
import { addDaysISO, todayISO } from "@/lib/format";

type Row = Record<string, unknown>;
async function q<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  const res = await db.execute(query);
  return res.rows as T[];
}
const n = (v: unknown) => Number(v ?? 0);

export async function dashboardMetrics(orgId: string, userId: string) {
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const d30 = addDaysISO(today, -30);
  const d90 = addDaysISO(today, -90);

  const [kpi] = await q(sql`
    select
      (select coalesce(sum(monthly_value),0) from contracts where org_id=${orgId} and status='active') as mrr,
      (select count(*) from companies where org_id=${orgId} and status='active' and deleted_at is null) as active_clients,
      (select count(*) from deals where org_id=${orgId} and status='open' and deleted_at is null) as open_deals,
      (select coalesce(sum(d.monthly_value),0) from deals d where d.org_id=${orgId} and d.status='open' and d.deleted_at is null) as pipeline_mrr,
      (select coalesce(sum(d.monthly_value * s.probability / 100),0) from deals d join stages s on s.id=d.stage_id
         where d.org_id=${orgId} and d.status='open' and d.deleted_at is null) as weighted_mrr,
      (select count(*) filter (where status='won') from deals where org_id=${orgId} and closed_at >= ${d90}) as won90,
      (select count(*) filter (where status='lost') from deals where org_id=${orgId} and closed_at >= ${d90}) as lost90,
      (select coalesce(sum(amount),0) from invoices where org_id=${orgId} and status='pending' and due_date < ${today}) as overdue_amount,
      (select count(*) from invoices where org_id=${orgId} and status='pending' and due_date < ${today}) as overdue_count,
      (select coalesce(sum(amount),0) from invoices where org_id=${orgId} and status='pending' and due_date >= ${today}) as upcoming_amount,
      (select coalesce(sum(paid_amount),0) from invoices where org_id=${orgId} and status='paid' and paid_at >= ${monthStart}) as received_month,
      (select count(*) from contracts where org_id=${orgId} and status='cancelled' and cancelled_at >= ${d30}) as churn30,
      (select coalesce(sum(monthly_value),0) from contracts where org_id=${orgId} and status='cancelled' and cancelled_at >= ${d30}) as churn_mrr30,
      (select count(*) from deals where org_id=${orgId} and created_at >= ${d30} and deleted_at is null) as leads30,
      (select coalesce(avg(extract(epoch from closed_at - created_at)/86400),0) from deals where org_id=${orgId} and status='won' and closed_at >= ${d90}) as cycle_days
  `);

  const revenue = await q<{ month: string; received: string; billed: string }>(sql`
    with months as (
      select to_char(generate_series(date_trunc('month', ${today}::date) - interval '5 months', date_trunc('month', ${today}::date), interval '1 month'), 'YYYY-MM') as month
    )
    select m.month,
      coalesce((select sum(paid_amount) from invoices i where i.org_id=${orgId} and i.status='paid' and to_char(i.paid_at,'YYYY-MM')=m.month),0) as received,
      coalesce((select sum(amount) from invoices i where i.org_id=${orgId} and i.status<>'cancelled' and to_char(i.due_date,'YYYY-MM')=m.month),0) as billed
    from months m order by m.month`);

  const funnel = await q<{ id: string; name: string; type: string; count: string; value: string }>(sql`
    select s.id, s.name, s.type, count(d.id) as count, coalesce(sum(d.monthly_value),0) as value
    from stages s
    join pipelines p on p.id = s.pipeline_id
    left join deals d on d.stage_id = s.id and d.deleted_at is null and (s.type='open' or d.closed_at >= ${d90})
    where s.org_id=${orgId} and p.id = (select id from pipelines where org_id=${orgId} order by position limit 1)
    group by s.id order by s.position`);

  const sources = await q<{ source: string; total: string; won: string }>(sql`
    select coalesce(nullif(source,''),'Não informado') as source, count(*) as total, count(*) filter (where status='won') as won
    from deals where org_id=${orgId} and created_at >= ${d90} and deleted_at is null
    group by 1 order by total desc limit 6`);

  const tasks = await q<{ id: string; subject: string; due_at: string; company: string | null; company_id: string | null; deal_id: string | null }>(sql`
    select a.id, a.subject, a.due_at, c.name as company, a.company_id, a.deal_id
    from activities a left join companies c on c.id=a.company_id
    where a.org_id=${orgId} and a.type='task' and a.done_at is null and a.assigned_to=${userId}
      and a.due_at < (${today}::date + interval '1 day')
    order by a.due_at limit 8`);

  const won = n(kpi?.won90);
  const lost = n(kpi?.lost90);
  return {
    mrr: n(kpi?.mrr),
    activeClients: n(kpi?.active_clients),
    openDeals: n(kpi?.open_deals),
    pipelineMrr: n(kpi?.pipeline_mrr),
    weightedMrr: n(kpi?.weighted_mrr),
    winRate: won + lost ? (won / (won + lost)) * 100 : 0,
    overdueAmount: n(kpi?.overdue_amount),
    overdueCount: n(kpi?.overdue_count),
    upcomingAmount: n(kpi?.upcoming_amount),
    receivedMonth: n(kpi?.received_month),
    churn30: n(kpi?.churn30),
    churnMrr30: n(kpi?.churn_mrr30),
    leads30: n(kpi?.leads30),
    cycleDays: n(kpi?.cycle_days),
    ticket: n(kpi?.active_clients) ? n(kpi?.mrr) / n(kpi?.active_clients) : 0,
    revenue: revenue.map((r) => ({ month: r.month, received: n(r.received), billed: n(r.billed) })),
    funnel: funnel.map((f) => ({ ...f, count: n(f.count), value: n(f.value) })),
    sources: sources.map((s) => ({ source: s.source, total: n(s.total), won: n(s.won) })),
    tasks,
  };
}

/** Saúde do cliente (0–100): inadimplência, tempo sem contato e status do contrato. */
export const healthScoreSql = (today: string) => sql<number>`greatest(0, 100
  - case when exists (select 1 from invoices i where i.company_id = companies.id and i.status='pending' and i.due_date < ${today}::date - 5) then 40 else 0 end
  - case when coalesce((select max(created_at) from activities a where a.company_id = companies.id and a.type <> 'system'), companies.created_at) < now() - interval '30 days' then 25 else 0 end
  - case when coalesce((select max(created_at) from activities a where a.company_id = companies.id and a.type <> 'system'), companies.created_at) < now() - interval '60 days' then 15 else 0 end
  - case when exists (select 1 from contracts k where k.company_id = companies.id and k.status='paused') then 20 else 0 end)`;

export async function reportData(orgId: string, from: string, to: string) {
  const toEnd = addDaysISO(to, 1);
  const bySource = await q<{ source: string; leads: string; won: string; mrr: string }>(sql`
    select coalesce(nullif(source,''),'Não informado') as source, count(*) as leads,
      count(*) filter (where status='won') as won,
      coalesce(sum(monthly_value) filter (where status='won'),0) as mrr
    from deals where org_id=${orgId} and deleted_at is null and created_at >= ${from} and created_at < ${toEnd}
    group by 1 order by leads desc`);
  const byOwner = await q<{ owner: string; open: string; won: string; lost: string; mrr: string; activities: string }>(sql`
    select coalesce(u.name,'Sem responsável') as owner,
      count(d.id) filter (where d.status='open') as open,
      count(d.id) filter (where d.status='won' and d.closed_at >= ${from} and d.closed_at < ${toEnd}) as won,
      count(d.id) filter (where d.status='lost' and d.closed_at >= ${from} and d.closed_at < ${toEnd}) as lost,
      coalesce(sum(d.monthly_value) filter (where d.status='won' and d.closed_at >= ${from} and d.closed_at < ${toEnd}),0) as mrr,
      (select count(*) from activities a where a.created_by = u.id and a.type <> 'system' and a.created_at >= ${from} and a.created_at < ${toEnd}) as activities
    from users u left join deals d on d.owner_id = u.id and d.deleted_at is null
    where u.org_id=${orgId}
    group by u.id, u.name order by mrr desc, won desc`);
  const lostReasons = await q<{ reason: string; total: string }>(sql`
    select coalesce(nullif(lost_reason,''),'Não informado') as reason, count(*) as total
    from deals where org_id=${orgId} and status='lost' and closed_at >= ${from} and closed_at < ${toEnd}
    group by 1 order by total desc`);
  const mrrSeries = await q<{ month: string; mrr: string; new_mrr: string; churn_mrr: string }>(sql`
    with months as (
      select generate_series(date_trunc('month', ${from}::date), date_trunc('month', ${to}::date), interval '1 month')::date as m
    )
    select to_char(m,'YYYY-MM') as month,
      coalesce((select sum(monthly_value) from contracts c where c.org_id=${orgId} and c.start_date <= (m + interval '1 month - 1 day')
        and (c.end_date is null or c.end_date > (m + interval '1 month - 1 day'))),0) as mrr,
      coalesce((select sum(monthly_value) from contracts c where c.org_id=${orgId} and date_trunc('month', c.start_date) = m),0) as new_mrr,
      coalesce((select sum(monthly_value) from contracts c where c.org_id=${orgId} and c.status='cancelled' and date_trunc('month', c.cancelled_at) = m),0) as churn_mrr
    from months order by m`);
  return {
    bySource: bySource.map((r) => ({ source: r.source, leads: n(r.leads), won: n(r.won), mrr: n(r.mrr) })),
    byOwner: byOwner.map((r) => ({ owner: r.owner, open: n(r.open), won: n(r.won), lost: n(r.lost), mrr: n(r.mrr), activities: n(r.activities) })),
    lostReasons: lostReasons.map((r) => ({ reason: r.reason, total: n(r.total) })),
    mrrSeries: mrrSeries.map((r) => ({ month: r.month, mrr: n(r.mrr), newMrr: n(r.new_mrr), churnMrr: n(r.churn_mrr) })),
  };
}
