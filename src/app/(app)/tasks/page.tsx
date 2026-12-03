import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, isNull, isNotNull, sql, type SQL } from "drizzle-orm";
import { Circle } from "lucide-react";
import { db } from "@/db";
import { activities, companies, deals, users } from "@/db/schema";
import { Badge, Card, CardHeader, Empty, PageHeader, buttonClass, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { listUsers } from "@/server/queries";
import { toggleTaskAction } from "../actions";

export const metadata: Metadata = { title: "Tarefas" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const user = await requireUser();
  const { who } = await searchParams;
  const conds: SQL[] = [eq(activities.orgId, user.orgId), eq(activities.type, "task"), isNull(activities.doneAt), isNotNull(activities.dueAt)];
  if (who !== "all") conds.push(eq(activities.assignedTo, who && who !== "me" ? who : user.id));
  const rows = await db
    .select({ id: activities.id, subject: activities.subject, dueAt: activities.dueAt, company: companies.name, companyId: activities.companyId, deal: deals.title, dealId: activities.dealId, assignee: users.name })
    .from(activities)
    .leftJoin(companies, eq(companies.id, activities.companyId))
    .leftJoin(deals, eq(deals.id, activities.dealId))
    .leftJoin(users, eq(users.id, activities.assignedTo))
    .where(and(...conds))
    .orderBy(asc(activities.dueAt))
    .limit(300);
  const team = await listUsers(user.orgId);

  const now = new Date();
  const endToday = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now) + "T23:59:59-03:00");
  const groups = [
    { title: "Atrasadas", tone: "red" as const, items: rows.filter((r) => r.dueAt! < now) },
    { title: "Hoje", tone: "blue" as const, items: rows.filter((r) => r.dueAt! >= now && r.dueAt! <= endToday) },
    { title: "Próximas", tone: "gray" as const, items: rows.filter((r) => r.dueAt! > endToday) },
  ];

  return (
    <>
      <PageHeader
        title="Tarefas"
        subtitle="Seu próximo passo com cada lead e cliente"
        actions={
          <form className="flex gap-2">
            <select name="who" defaultValue={who ?? "me"} className="input w-auto">
              <option value="me">Minhas tarefas</option>
              <option value="all">Toda a equipe</option>
              {team.filter((u) => u.id !== user.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <button className={buttonClass("secondary")}>Ver</button>
          </form>
        }
      />
      <div className="space-y-6">
        {groups.map((g) => (
          <Card key={g.title}>
            <CardHeader title={<span className="flex items-center gap-2">{g.title} <Badge tone={g.tone}>{g.items.length}</Badge></span>} />
            {g.items.length === 0 ? <Empty title="Nada por aqui" /> : (
              <ul className="divide-y divide-slate-100">
                {g.items.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-5 py-3">
                    <form action={toggleTaskAction}>
                      <input type="hidden" name="id" value={t.id} /><input type="hidden" name="done" value="1" />
                      <button title="Concluir" className="text-slate-400 hover:text-emerald-600"><Circle size={18} /></button>
                    </form>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900">{t.subject}</p>
                      <p className="text-xs text-slate-500">
                        {t.dealId ? <Link href={`/deals/${t.dealId}`} className="hover:underline">{t.deal}</Link> : t.companyId ? <Link href={`/companies/${t.companyId}`} className="hover:underline">{t.company}</Link> : "—"}
                        {who === "all" && t.assignee ? ` · ${t.assignee}` : ""}
                      </p>
                    </div>
                    <span className={cn("text-xs", g.tone === "red" ? "font-medium text-red-600" : "text-slate-500")}>{fmtDateTime(t.dueAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
