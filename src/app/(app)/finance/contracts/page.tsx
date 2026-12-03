import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { companies, contracts } from "@/db/schema";
import { Modal, SubmitButton } from "@/components/client";
import { Badge, CONTRACT_STATUS, Card, Empty, Field, PageHeader, Stat, Table } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { brl, centsToInput, fmtDate, todayISO } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listCompanyOptions } from "@/server/queries";
import { saveContractAction, setContractStatusAction } from "../../actions";
import { FinanceTabs } from "../tabs";

export const metadata: Metadata = { title: "Contratos" };

type K = typeof contracts.$inferSelect;

function ContractForm({ k, companies: opts }: { k?: K; companies: { id: string; name: string }[] }) {
  return (
    <form action={saveContractAction} className="grid grid-cols-2 gap-3">
      {k && <input type="hidden" name="id" value={k.id} />}
      <Field label="Cliente *" className="col-span-2">
        <select name="companyId" required defaultValue={k?.companyId ?? ""} className="input"><option value="" disabled>Selecione…</option>{opts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </Field>
      <Field label="Serviço / título *" className="col-span-2"><input name="title" required defaultValue={k?.title ?? "Gestão de tráfego + geração de leads"} className="input" /></Field>
      <Field label="Mensalidade (R$)"><input name="monthlyValue" defaultValue={k ? centsToInput(k.monthlyValue) : ""} inputMode="decimal" className="input" /></Field>
      <Field label="Implantação (R$)" hint="Cobrada junto da 1ª mensalidade"><input name="setupValue" defaultValue={k ? centsToInput(k.setupValue) : ""} inputMode="decimal" className="input" /></Field>
      <Field label="Início *"><input type="date" name="startDate" required defaultValue={k?.startDate ?? todayISO()} className="input" /></Field>
      <Field label="Fim (opcional)"><input type="date" name="endDate" defaultValue={k?.endDate ?? ""} className="input" /></Field>
      <Field label="Dia de vencimento"><input type="number" name="billingDay" min={1} max={28} defaultValue={k?.billingDay ?? 10} className="input" /></Field>
      <div className="col-span-2 flex justify-end"><SubmitButton>Salvar contrato</SubmitButton></div>
    </form>
  );
}

export default async function ContractsPage() {
  const user = await requirePermission("finance:read");
  const canWrite = can(user.role, "finance:write");
  const [rows, opts] = await Promise.all([
    db.select({ k: contracts, company: companies.name }).from(contracts).innerJoin(companies, eq(companies.id, contracts.companyId)).where(eq(contracts.orgId, user.orgId))
      .orderBy(sql`case ${contracts.status} when 'active' then 0 when 'paused' then 1 else 2 end`, desc(contracts.monthlyValue)),
    listCompanyOptions(user.orgId),
  ]);
  const active = rows.filter((r) => r.k.status === "active");
  const mrr = active.reduce((s, r) => s + r.k.monthlyValue, 0);

  return (
    <>
      <PageHeader
        title="Financeiro"
        subtitle="Contratos recorrentes geram as cobranças mensais automaticamente"
        actions={canWrite && <Modal trigger={<><Plus size={15} /> Novo contrato</>} title="Novo contrato"><ContractForm companies={opts} /></Modal>}
      />
      <FinanceTabs active="contracts" />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="MRR" value={brl(mrr)} />
        <Stat label="ARR (anualizado)" value={brl(mrr * 12)} />
        <Stat label="Contratos ativos" value={active.length} />
        <Stat label="Ticket médio" value={brl(active.length ? mrr / active.length : 0)} />
      </div>
      <Card>
        {rows.length === 0 ? <Empty title="Nenhum contrato ainda">Contratos são criados automaticamente quando um negócio é ganho no funil.</Empty> : (
          <Table>
            <thead className="bg-slate-50/60"><tr><th className="th">Cliente</th><th className="th">Serviço</th><th className="th text-right">Mensal</th><th className="th">Vigência</th><th className="th">Status</th><th className="th text-right">Ações</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ k, company }) => (
                <tr key={k.id}>
                  <td className="td"><Link href={`/companies/${k.companyId}`} className="link">{company}</Link></td>
                  <td className="td text-slate-600">{k.title}<p className="text-xs text-slate-400">vence dia {k.billingDay}{k.setupValue ? ` · implantação ${brl(k.setupValue)}` : ""}</p></td>
                  <td className="td text-right font-medium">{brl(k.monthlyValue)}</td>
                  <td className="td text-slate-600">{fmtDate(k.startDate)} → {k.endDate ? fmtDate(k.endDate) : "indeterminado"}{k.cancelReason && <p className="text-xs text-red-600">{k.cancelReason}</p>}</td>
                  <td className="td"><Badge tone={CONTRACT_STATUS[k.status]!.tone}>{CONTRACT_STATUS[k.status]!.label}</Badge></td>
                  <td className="td">
                    {canWrite && (k.status === "active" || k.status === "paused") && (
                      <div className="flex justify-end gap-1.5">
                        <Modal trigger="Editar" title="Editar contrato" size="sm" variant="secondary"><ContractForm k={k} companies={opts} /></Modal>
                        <form action={setContractStatusAction}>
                          <input type="hidden" name="id" value={k.id} />
                          <input type="hidden" name="action" value={k.status === "active" ? "pause" : "resume"} />
                          <SubmitButton size="sm" variant="secondary">{k.status === "active" ? "Pausar" : "Reativar"}</SubmitButton>
                        </form>
                        <Modal trigger="Cancelar" title="Cancelar contrato" size="sm" variant="danger">
                          <form action={setContractStatusAction} className="space-y-3">
                            <input type="hidden" name="id" value={k.id} />
                            <input type="hidden" name="action" value="cancel" />
                            <Field label="Motivo do cancelamento (churn)">
                              <select name="reason" className="input">{["Corte de orçamento", "Resultados abaixo do esperado", "Migrou para concorrente", "Internalizou o serviço", "Encerrou atividades", "Outro"].map((r) => <option key={r}>{r}</option>)}</select>
                            </Field>
                            <p className="text-xs text-slate-500">Cobranças futuras pendentes serão canceladas. Se não houver outro contrato ativo, o cliente será marcado como cancelado.</p>
                            <div className="flex justify-end"><SubmitButton variant="danger">Confirmar cancelamento</SubmitButton></div>
                          </form>
                        </Modal>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
