import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { MessageCircle, Trophy, XCircle } from "lucide-react";
import { db } from "@/db";
import { companies, contacts, deals, stages } from "@/db/schema";
import { ActivityComposer, Timeline } from "@/components/activity";
import { Modal, SubmitButton } from "@/components/client";
import { Badge, Card, CardHeader, DEAL_STATUS, Field, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { brl, centsToInput, fmtDate, whatsappLink } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listUsers, timeline } from "@/server/queries";
import { closeDealAction, deleteDealAction, reopenDealAction, updateDealAction } from "../../actions";

export const metadata: Metadata = { title: "Oportunidade" };

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [row] = await db
    .select({ deal: deals, stage: stages, company: companies, contact: contacts })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .leftJoin(companies, eq(companies.id, deals.companyId))
    .leftJoin(contacts, eq(contacts.id, deals.contactId))
    .where(and(eq(deals.id, id), eq(deals.orgId, user.orgId), isNull(deals.deletedAt)));
  if (!row) notFound();
  const { deal, stage, company, contact } = row;
  const [team, items] = await Promise.all([listUsers(user.orgId), timeline(user.orgId, { dealId: id })]);
  const allStages = await db.select().from(stages).where(eq(stages.pipelineId, deal.pipelineId)).orderBy(stages.position);
  const st = DEAL_STATUS[deal.status]!;
  const canWrite = can(user.role, "crm:write");
  const wa = whatsappLink(contact?.phone, `Olá ${contact?.name.split(" ")[0] ?? ""}, tudo bem?`);

  return (
    <>
      <PageHeader
        title={<span className="flex items-center gap-2">{deal.title} <Badge tone={st.tone}>{st.label}</Badge></span>}
        subtitle={<><Link href="/pipeline" className="hover:underline">Funil</Link> · etapa <b>{stage.name}</b> · {brl(deal.monthlyValue)}/mês</>}
        actions={canWrite && (deal.status === "open" ? (
          <>
            <form action={closeDealAction}>
              <input type="hidden" name="dealId" value={deal.id} />
              <input type="hidden" name="outcome" value="won" />
              <SubmitButton variant="success"><Trophy size={15} /> Marcar como ganho</SubmitButton>
            </form>
            <Modal trigger={<><XCircle size={15} /> Perdido</>} title="Marcar como perdido" variant="danger">
              <form action={closeDealAction} className="space-y-3">
                <input type="hidden" name="dealId" value={deal.id} />
                <input type="hidden" name="outcome" value="lost" />
                <Field label="Motivo da perda">
                  <select name="lostReason" className="input">
                    {["Preço", "Escolheu concorrente", "Sem orçamento no momento", "Sem resposta", "Fora do perfil", "Outro"].map((r) => <option key={r}>{r}</option>)}
                  </select>
                </Field>
                <div className="flex justify-end"><SubmitButton variant="danger">Confirmar perda</SubmitButton></div>
              </form>
            </Modal>
          </>
        ) : (
          <form action={reopenDealAction}>
            <input type="hidden" name="dealId" value={deal.id} />
            <SubmitButton variant="secondary">Reabrir oportunidade</SubmitButton>
          </form>
        ))}
      />

      {/* barra de etapas */}
      <div className="mb-6 flex overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
        {allStages.filter((s) => s.type === "open").map((s) => {
          const reached = s.position <= stage.position && deal.status !== "lost";
          return <div key={s.id} className={`flex-1 border-r border-white px-2 py-2 text-center font-medium ${reached ? "bg-brand-600 text-white" : "bg-slate-50 text-slate-500"}`}>{s.name}</div>;
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader title="Atividades" subtitle="Registre ligações, reuniões, mensagens e agende o próximo passo" />
          {canWrite && <ActivityComposer dealId={deal.id} companyId={deal.companyId} contactId={deal.contactId} users={team} />}
          <Timeline items={items} />
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Detalhes" />
            <form action={updateDealAction} className="space-y-3 p-5">
              <input type="hidden" name="dealId" value={deal.id} />
              <fieldset disabled={!canWrite} className="space-y-3">
                <Field label="Título"><input name="title" defaultValue={deal.title} className="input" /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Mensalidade (R$)"><input name="monthlyValue" defaultValue={centsToInput(deal.monthlyValue)} className="input" inputMode="decimal" /></Field>
                  <Field label="Implantação (R$)"><input name="setupValue" defaultValue={centsToInput(deal.setupValue)} className="input" inputMode="decimal" /></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Previsão de fechamento"><input type="date" name="expectedCloseDate" defaultValue={deal.expectedCloseDate ?? ""} className="input" /></Field>
                  <Field label="Origem"><input name="source" defaultValue={deal.source ?? ""} className="input" /></Field>
                </div>
                <Field label="Responsável">
                  <select name="ownerId" defaultValue={deal.ownerId ?? ""} className="input">
                    <option value="">—</option>
                    {team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </Field>
                {canWrite && <SubmitButton className="w-full">Salvar alterações</SubmitButton>}
              </fieldset>
            </form>
            {deal.lostReason && <p className="border-t border-slate-100 px-5 py-3 text-xs text-red-600">Motivo da perda: {deal.lostReason}</p>}
          </Card>

          <Card>
            <CardHeader title="Empresa e contato" />
            <div className="space-y-3 p-5">
              {company ? <Link href={`/companies/${company.id}`} className="link block">{company.name}</Link> : <p className="text-slate-500">Sem empresa vinculada</p>}
              {contact && (
                <div className="rounded-lg bg-slate-50 p-3">
                  <Link href={`/contacts/${contact.id}`} className="link">{contact.name}</Link>
                  <p className="text-xs text-slate-500">{contact.email ?? "sem e-mail"} · {contact.phone ?? "sem telefone"}</p>
                  {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"><MessageCircle size={13} /> Conversar no WhatsApp</a>}
                </div>
              )}
              <p className="text-xs text-slate-400">Criada em {fmtDate(deal.createdAt)}{deal.closedAt ? ` · fechada em ${fmtDate(deal.closedAt)}` : ""}</p>
            </div>
          </Card>

          {can(user.role, "crm:delete") && (
            <form action={deleteDealAction}>
              <input type="hidden" name="dealId" value={deal.id} />
              <SubmitButton variant="danger" size="sm" confirm="Excluir esta oportunidade?">Excluir oportunidade</SubmitButton>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
