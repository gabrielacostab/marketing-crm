import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, gte, lt, lte, ne, sql, type SQL } from "drizzle-orm";
import { MessageCircle, Plus } from "lucide-react";
import { db } from "@/db";
import { companies, contacts, invoices } from "@/db/schema";
import { Modal, SubmitButton } from "@/components/client";
import { Badge, Card, Empty, Field, PageHeader, Stat, Table, buttonClass, cn } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { brl, centsToInput, fmtDate, todayISO, whatsappLink } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listCompanyOptions } from "@/server/queries";
import { cancelInvoiceAction, createInvoiceAction, generateInvoicesAction, payInvoiceAction } from "../actions";
import { FinanceTabs } from "./tabs";

export const metadata: Metadata = { title: "Financeiro" };

const FILTERS = [
  { key: "open", label: "Em aberto" },
  { key: "overdue", label: "Vencidas" },
  { key: "paid", label: "Pagas" },
  { key: "all", label: "Todas" },
];

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ f?: string; month?: string }> }) {
  const user = await requirePermission("finance:read");
  const sp = await searchParams;
  const f = sp.f ?? "open";
  const today = todayISO();
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : null;
  const canWrite = can(user.role, "finance:write");

  const conds: SQL[] = [eq(invoices.orgId, user.orgId)];
  if (f === "open") conds.push(eq(invoices.status, "pending"));
  if (f === "overdue") conds.push(eq(invoices.status, "pending"), lt(invoices.dueDate, today));
  if (f === "paid") conds.push(eq(invoices.status, "paid"));
  if (f === "all") conds.push(ne(invoices.status, "cancelled"));
  if (month) conds.push(gte(invoices.dueDate, `${month}-01`), lte(invoices.dueDate, `${month}-31`));

  const contactPhone = sql<string | null>`(select phone from ${contacts} where ${contacts.companyId} = ${invoices.companyId} and ${contacts.phone} is not null and ${contacts.anonymizedAt} is null limit 1)`;
  const [rows, [sum], companyOpts] = await Promise.all([
    db.select({ i: invoices, company: companies.name, phone: contactPhone }).from(invoices).innerJoin(companies, eq(companies.id, invoices.companyId))
      .where(and(...conds)).orderBy(f === "paid" ? desc(invoices.paidAt) : asc(invoices.dueDate)).limit(300),
    db.select({
      open: sql<number>`coalesce(sum(amount) filter (where status='pending'),0)`.mapWith(Number),
      overdue: sql<number>`coalesce(sum(amount) filter (where status='pending' and due_date < ${today}),0)`.mapWith(Number),
      next7: sql<number>`coalesce(sum(amount) filter (where status='pending' and due_date between ${today} and (${today}::date + 7)),0)`.mapWith(Number),
      paidMonth: sql<number>`coalesce(sum(paid_amount) filter (where status='paid' and to_char(paid_at,'YYYY-MM') = ${today.slice(0, 7)}),0)`.mapWith(Number),
    }).from(invoices).where(eq(invoices.orgId, user.orgId)),
    listCompanyOptions(user.orgId),
  ]);
  const totalRows = rows.reduce((s, r) => s + r.i.amount, 0);

  return (
    <>
      <PageHeader
        title="Financeiro"
        subtitle="Receita recorrente, cobranças e inadimplência"
        actions={canWrite && (
          <>
            <form action={generateInvoicesAction} className="flex gap-2">
              <input type="month" name="month" defaultValue={today.slice(0, 7)} className="input w-auto" aria-label="Competência" />
              <SubmitButton variant="secondary">Gerar cobranças do mês</SubmitButton>
            </form>
            <Modal trigger={<><Plus size={15} /> Cobrança avulsa</>} title="Nova cobrança avulsa">
              <form action={createInvoiceAction} className="grid grid-cols-2 gap-3">
                <Field label="Cliente *" className="col-span-2">
                  <select name="companyId" required className="input" defaultValue=""><option value="" disabled>Selecione…</option>{companyOpts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                </Field>
                <Field label="Descrição" className="col-span-2"><input name="description" className="input" placeholder="Ex.: Produção de vídeos extras" /></Field>
                <Field label="Valor (R$) *"><input name="amount" required inputMode="decimal" className="input" /></Field>
                <Field label="Vencimento *"><input type="date" name="dueDate" required defaultValue={today} className="input" /></Field>
                <div className="col-span-2 flex justify-end"><SubmitButton>Criar</SubmitButton></div>
              </form>
            </Modal>
          </>
        )}
      />
      <FinanceTabs active="invoices" />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="A receber (total)" value={brl(sum?.open)} />
        <Stat label="Vencido" value={brl(sum?.overdue)} tone={sum?.overdue ? "red" : "green"} />
        <Stat label="Vence em 7 dias" value={brl(sum?.next7)} />
        <Stat label="Recebido no mês" value={brl(sum?.paidMonth)} tone="green" />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {FILTERS.map((x) => (
          <Link key={x.key} href={`?f=${x.key}${month ? `&month=${month}` : ""}`} className={cn("rounded-full px-3 py-1 text-sm font-medium", f === x.key ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}>{x.label}</Link>
        ))}
        <form className="ml-auto flex gap-2">
          <input type="hidden" name="f" value={f} />
          <input type="month" name="month" defaultValue={month ?? ""} className="input w-auto" aria-label="Filtrar mês de vencimento" />
          <button className={buttonClass("secondary")}>Filtrar</button>
        </form>
      </div>

      <Card>
        {rows.length === 0 ? <Empty title="Nenhuma cobrança neste filtro" /> : (
          <Table>
            <thead className="bg-slate-50/60"><tr><th className="th">Cliente</th><th className="th">Descrição</th><th className="th">Vencimento</th><th className="th text-right">Valor</th><th className="th">Status</th><th className="th text-right">Ações</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ i, company, phone }) => {
                const late = i.status === "pending" && i.dueDate < today;
                const days = late ? Math.round((Date.parse(today) - Date.parse(i.dueDate)) / 86_400_000) : 0;
                const wa = late ? whatsappLink(phone, `Olá! Tudo bem? Identificamos que a fatura "${i.description}" no valor de ${brl(i.amount)}, com vencimento em ${fmtDate(i.dueDate)}, ainda está em aberto. Podemos te ajudar com a 2ª via?`) : null;
                return (
                  <tr key={i.id} className="hover:bg-slate-50/60">
                    <td className="td"><Link href={`/companies/${i.companyId}`} className="link">{company}</Link></td>
                    <td className="td text-slate-600">{i.description}</td>
                    <td className="td">{fmtDate(i.dueDate)}{late && <p className="text-xs font-medium text-red-600">{days} dia(s) em atraso</p>}</td>
                    <td className="td text-right font-medium">{brl(i.amount)}</td>
                    <td className="td">
                      {i.status === "paid" ? <Badge tone="green">Pago {fmtDate(i.paidAt)}{i.paymentMethod ? ` · ${i.paymentMethod}` : ""}</Badge> : late ? <Badge tone="red">Vencido</Badge> : i.status === "cancelled" ? <Badge>Cancelado</Badge> : <Badge tone="yellow">A vencer</Badge>}
                    </td>
                    <td className="td">
                      <div className="flex justify-end gap-1.5">
                        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" title="Cobrar via WhatsApp" className={buttonClass("secondary", "sm")}><MessageCircle size={13} className="text-emerald-600" /> Cobrar</a>}
                        {canWrite && i.status === "pending" && (
                          <>
                            <Modal trigger="Baixar" title={`Registrar pagamento — ${company}`} size="sm" variant="secondary">
                              <form action={payInvoiceAction} className="grid grid-cols-2 gap-3">
                                <input type="hidden" name="id" value={i.id} />
                                <Field label="Data do pagamento"><input type="date" name="paidAt" defaultValue={today} className="input" /></Field>
                                <Field label="Valor recebido (R$)"><input name="paidAmount" defaultValue={centsToInput(i.amount)} className="input" /></Field>
                                <Field label="Forma de pagamento" className="col-span-2">
                                  <select name="method" className="input">{["PIX", "Boleto", "Cartão", "Transferência", "Dinheiro"].map((m) => <option key={m}>{m}</option>)}</select>
                                </Field>
                                <div className="col-span-2 flex justify-end"><SubmitButton variant="success">Confirmar pagamento</SubmitButton></div>
                              </form>
                            </Modal>
                            <form action={cancelInvoiceAction}>
                              <input type="hidden" name="id" value={i.id} />
                              <SubmitButton size="sm" variant="ghost" confirm="Cancelar esta cobrança?">✕</SubmitButton>
                            </form>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td className="td text-xs text-slate-500" colSpan={3}>{rows.length} cobrança(s)</td><td className="td text-right font-semibold">{brl(totalRows)}</td><td colSpan={2} /></tr></tfoot>
          </Table>
        )}
      </Card>
    </>
  );
}
