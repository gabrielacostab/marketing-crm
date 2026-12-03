import type { Metadata } from "next";
import { and, asc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { companies, contacts, deals, pipelines, stages, users } from "@/db/schema";
import { Modal, SubmitButton } from "@/components/client";
import { Field, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { listUsers } from "@/server/queries";
import { createLeadAction } from "../actions";
import { Kanban } from "./kanban";

export const metadata: Metadata = { title: "Funil de vendas" };

export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ owner?: string; q?: string; p?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const pipes = await db.select().from(pipelines).where(eq(pipelines.orgId, user.orgId)).orderBy(asc(pipelines.position));
  const pipeline = pipes.find((p) => p.id === sp.p) ?? pipes[0];
  if (!pipeline) return <p>Nenhum funil configurado.</p>;

  const stageRows = await db.select().from(stages).where(eq(stages.pipelineId, pipeline.id)).orderBy(asc(stages.position));
  const conds: SQL[] = [eq(deals.orgId, user.orgId), eq(deals.pipelineId, pipeline.id), isNull(deals.deletedAt),
    eq(deals.status, "open")];
  if (sp.owner === "me") conds.push(eq(deals.ownerId, user.id));
  else if (sp.owner) conds.push(eq(deals.ownerId, sp.owner));
  if (sp.q) conds.push(or(ilike(deals.title, `%${sp.q}%`), ilike(companies.name, `%${sp.q}%`))!);

  const rows = await db
    .select({
      id: deals.id, title: deals.title, stageId: deals.stageId, monthlyValue: deals.monthlyValue, setupValue: deals.setupValue,
      status: deals.status, stageChangedAt: deals.stageChangedAt, expectedCloseDate: deals.expectedCloseDate,
      company: companies.name, contact: contacts.name, phone: contacts.phone, owner: users.name,
      nextTask: sql<string | null>`(select min(due_at) from activities a where a.deal_id = ${deals.id} and a.type='task' and a.done_at is null)`,
    })
    .from(deals)
    .leftJoin(companies, eq(companies.id, deals.companyId))
    .leftJoin(contacts, eq(contacts.id, deals.contactId))
    .leftJoin(users, eq(users.id, deals.ownerId))
    .where(and(...conds))
    .orderBy(asc(deals.stageChangedAt));

  const team = await listUsers(user.orgId);

  return (
    <div className="flex h-[calc(100vh-7.5rem)] flex-col">
      <PageHeader
        title="Funil de vendas"
        subtitle="Arraste os cards entre as etapas — ou para Ganho/Perdido. Ao ganhar, contrato e onboarding são criados automaticamente."
        actions={
          <>
            <form className="flex gap-2">
              {pipes.length > 1 && (
                <select name="p" defaultValue={pipeline.id} className="input w-auto">
                  {pipes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <input name="q" defaultValue={sp.q} placeholder="Filtrar…" className="input w-40" />
              <select name="owner" defaultValue={sp.owner ?? ""} className="input w-auto">
                <option value="">Todos os responsáveis</option>
                <option value="me">Somente meus</option>
                {team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <button className="input w-auto cursor-pointer font-medium">Aplicar</button>
            </form>
            <Modal trigger={<><Plus size={15} /> Novo lead</>} title="Novo lead">
              <form action={createLeadAction} className="grid grid-cols-2 gap-3">
                <Field label="Nome do contato *" className="col-span-2"><input name="name" required className="input" /></Field>
                <Field label="Empresa"><input name="company" className="input" /></Field>
                <Field label="Origem">
                  <select name="source" className="input" defaultValue="Indicação">
                    {["Indicação", "Meta Ads", "Google Ads", "Site", "LinkedIn", "Evento", "Prospecção ativa", "WhatsApp"].map((s) => <option key={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="E-mail"><input name="email" type="email" className="input" /></Field>
                <Field label="Telefone / WhatsApp"><input name="phone" className="input" placeholder="(11) 90000-0000" /></Field>
                <Field label="Valor mensal estimado (R$)"><input name="monthlyValue" inputMode="decimal" className="input" placeholder="0,00" /></Field>
                <Field label="Observações" className="col-span-2"><textarea name="message" rows={2} className="input" /></Field>
                <label className="col-span-2 flex items-start gap-2 text-xs text-slate-600">
                  <input type="checkbox" name="consent" className="mt-0.5" /> O titular consentiu em receber comunicações de marketing (LGPD — base legal: consentimento)
                </label>
                <div className="col-span-2 flex justify-end"><SubmitButton>Criar lead</SubmitButton></div>
              </form>
            </Modal>
          </>
        }
      />
      <Kanban
        stages={stageRows.map((s) => ({ id: s.id, name: s.name, type: s.type, probability: s.probability, rottingDays: s.rottingDays }))}
        deals={rows.map((r) => ({ ...r, stageChangedAt: r.stageChangedAt.toISOString(), nextTask: r.nextTask ? new Date(r.nextTask).toISOString() : null }))}
      />
    </div>
  );
}
