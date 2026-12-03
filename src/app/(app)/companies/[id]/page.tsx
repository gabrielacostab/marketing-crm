import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { Globe, Mail, MessageCircle, Phone, Plus } from "lucide-react";
import { db } from "@/db";
import { companies, contacts, contracts, deals, invoices, stages } from "@/db/schema";
import { ActivityComposer, Timeline } from "@/components/activity";
import { Modal, SubmitButton } from "@/components/client";
import { Badge, COMPANY_STATUS, CONTRACT_STATUS, Card, CardHeader, DEAL_STATUS, Field, PageHeader, Stat, healthTone } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { brl, fmtDate, todayISO, whatsappLink } from "@/lib/format";
import { can } from "@/lib/permissions";
import { healthScoreSql } from "@/server/metrics";
import { listUsers, timeline } from "@/server/queries";
import { deleteCompanyAction, saveContactAction } from "../../actions";
import { CompanyForm } from "../form";

export const metadata: Metadata = { title: "Empresa" };

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const today = todayISO();
  const [company] = await db
    .select({ c: companies, health: healthScoreSql(today) })
    .from(companies)
    .where(and(eq(companies.id, id), eq(companies.orgId, user.orgId), isNull(companies.deletedAt)));
  if (!company) notFound();
  const c = company.c;
  const showFinance = can(user.role, "finance:read");

  const [people, dealRows, contractRows, invoiceRows, items, team, [ltv]] = await Promise.all([
    db.select().from(contacts).where(and(eq(contacts.companyId, id), eq(contacts.orgId, user.orgId), isNull(contacts.deletedAt))),
    db.select({ d: deals, stage: stages.name }).from(deals).innerJoin(stages, eq(stages.id, deals.stageId)).where(and(eq(deals.companyId, id), eq(deals.orgId, user.orgId), isNull(deals.deletedAt))).orderBy(desc(deals.createdAt)),
    db.select().from(contracts).where(and(eq(contracts.companyId, id), eq(contracts.orgId, user.orgId))).orderBy(desc(contracts.startDate)),
    showFinance ? db.select().from(invoices).where(and(eq(invoices.companyId, id), eq(invoices.orgId, user.orgId))).orderBy(desc(invoices.dueDate)).limit(12) : Promise.resolve([]),
    timeline(user.orgId, { companyId: id }),
    listUsers(user.orgId),
    db.select({ v: sql<number>`coalesce(sum(paid_amount),0)`.mapWith(Number) }).from(invoices).where(and(eq(invoices.companyId, id), eq(invoices.orgId, user.orgId), eq(invoices.status, "paid"))),
  ]);
  const mrr = contractRows.filter((k) => k.status === "active").reduce((s, k) => s + k.monthlyValue, 0);
  const overdue = invoiceRows.filter((i) => i.status === "pending" && i.dueDate < today);
  const st = COMPANY_STATUS[c.status]!;
  const owner = team.find((u) => u.id === c.ownerId);
  const isClient = c.status === "active" || c.status === "paused";

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{c.name} <Badge tone={st.tone}>{st.label}</Badge>{isClient && <Badge tone={healthTone(company.health)}>Saúde {company.health}</Badge>}</span>}
        subtitle={[c.segment, c.city && `${c.city}/${c.state ?? ""}`, owner && `Responsável: ${owner.name}`].filter(Boolean).join(" · ")}
        actions={can(user.role, "crm:write") && (
          <Modal trigger="Editar" title="Editar empresa" variant="secondary" wide>
            <CompanyForm company={c} users={team} />
          </Modal>
        )}
      />

      {showFinance && contractRows.length > 0 && (
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="MRR atual" value={brl(mrr)} />
          <Stat label="Receita total (LTV)" value={brl(ltv?.v)} />
          <Stat label="Cliente desde" value={fmtDate(c.clientSince)} />
          <Stat label="Em atraso" value={brl(overdue.reduce((s, i) => s + i.amount, 0))} tone={overdue.length ? "red" : "green"} hint={`${overdue.length} cobrança(s)`} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Histórico" subtitle="Tudo o que aconteceu com esta conta" />
            {can(user.role, "crm:write") && <ActivityComposer companyId={c.id} users={team} />}
            <Timeline items={items} />
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Dados" />
            <dl className="space-y-2 p-5 text-sm">
              {c.document && <div className="flex justify-between"><dt className="text-slate-500">CNPJ/CPF</dt><dd>{c.document}</dd></div>}
              {c.email && <div className="flex items-center gap-2"><Mail size={14} className="text-slate-400" /><a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a></div>}
              {c.phone && <div className="flex items-center gap-2"><Phone size={14} className="text-slate-400" />{c.phone}</div>}
              {c.website && <div className="flex items-center gap-2"><Globe size={14} className="text-slate-400" /><a href={c.website.startsWith("http") ? c.website : `https://${c.website}`} target="_blank" rel="noopener noreferrer" className="hover:underline">{c.website}</a></div>}
              {c.source && <div className="flex justify-between"><dt className="text-slate-500">Origem</dt><dd>{c.source}</dd></div>}
              {c.tags.length > 0 && <div className="flex flex-wrap gap-1 pt-1">{c.tags.map((t) => <Badge key={t} tone="purple">{t}</Badge>)}</div>}
              {c.notes && <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-slate-600">{c.notes}</p>}
            </dl>
          </Card>

          <Card>
            <CardHeader
              title={`Contatos (${people.length})`}
              action={can(user.role, "crm:write") && (
                <Modal trigger={<Plus size={14} />} title="Novo contato" variant="ghost" size="sm">
                  <form action={saveContactAction} className="grid gap-3">
                    <input type="hidden" name="companyId" value={c.id} />
                    <input type="hidden" name="back" value={`/companies/${c.id}`} />
                    <Field label="Nome *"><input name="name" required className="input" /></Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="E-mail"><input name="email" type="email" className="input" /></Field>
                      <Field label="Telefone"><input name="phone" className="input" /></Field>
                    </div>
                    <Field label="Cargo"><input name="position" className="input" /></Field>
                    <input type="hidden" name="legalBasis" value="contract" />
                    <div className="flex justify-end"><SubmitButton>Adicionar</SubmitButton></div>
                  </form>
                </Modal>
              )}
            />
            <ul className="divide-y divide-slate-100">
              {people.map((p) => {
                const wa = whatsappLink(p.phone);
                return (
                  <li key={p.id} className="flex items-center justify-between gap-2 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/contacts/${p.id}`} className="link">{p.name}</Link>
                      <p className="truncate text-xs text-slate-500">{[p.position, p.email].filter(Boolean).join(" · ") || "—"}</p>
                    </div>
                    {wa && <a href={wa} target="_blank" rel="noopener noreferrer" title="WhatsApp" className="text-emerald-600"><MessageCircle size={16} /></a>}
                  </li>
                );
              })}
              {!people.length && <li className="px-5 py-4 text-slate-500">Nenhum contato.</li>}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Oportunidades" />
            <ul className="divide-y divide-slate-100">
              {dealRows.map(({ d, stage }) => (
                <li key={d.id} className="flex items-center justify-between px-5 py-3">
                  <div className="min-w-0"><Link href={`/deals/${d.id}`} className="link line-clamp-1">{d.title}</Link><p className="text-xs text-slate-500">{stage} · {brl(d.monthlyValue)}/mês</p></div>
                  <Badge tone={DEAL_STATUS[d.status]!.tone}>{DEAL_STATUS[d.status]!.label}</Badge>
                </li>
              ))}
              {!dealRows.length && <li className="px-5 py-4 text-slate-500">Nenhuma oportunidade.</li>}
            </ul>
          </Card>

          {showFinance && (
            <Card>
              <CardHeader title="Contratos e cobranças" action={<Link href="/finance/contracts" className="text-xs font-medium text-brand-600">Gerenciar</Link>} />
              <ul className="divide-y divide-slate-100">
                {contractRows.map((k) => (
                  <li key={k.id} className="flex items-center justify-between px-5 py-3">
                    <div><p className="font-medium">{k.title}</p><p className="text-xs text-slate-500">{brl(k.monthlyValue)}/mês · desde {fmtDate(k.startDate)}</p></div>
                    <Badge tone={CONTRACT_STATUS[k.status]!.tone}>{CONTRACT_STATUS[k.status]!.label}</Badge>
                  </li>
                ))}
                {invoiceRows.slice(0, 6).map((i) => {
                  const late = i.status === "pending" && i.dueDate < today;
                  return (
                    <li key={i.id} className="flex items-center justify-between px-5 py-2 text-xs">
                      <span className="text-slate-600">Venc. {fmtDate(i.dueDate)}</span>
                      <span className="font-medium">{brl(i.amount)}</span>
                      <Badge tone={i.status === "paid" ? "green" : late ? "red" : i.status === "cancelled" ? "gray" : "yellow"}>{i.status === "paid" ? "Pago" : late ? "Vencido" : i.status === "cancelled" ? "Cancelado" : "A vencer"}</Badge>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {can(user.role, "crm:delete") && (
            <form action={deleteCompanyAction}>
              <input type="hidden" name="id" value={c.id} />
              <SubmitButton variant="danger" size="sm" confirm="Excluir esta empresa? Ela deixará de aparecer nas listas.">Excluir empresa</SubmitButton>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
