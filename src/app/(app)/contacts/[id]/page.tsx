import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { Download, MessageCircle, ShieldCheck } from "lucide-react";
import { db } from "@/db";
import { contacts } from "@/db/schema";
import { ActivityComposer, Timeline } from "@/components/activity";
import { SubmitButton } from "@/components/client";
import { Badge, Card, CardHeader, Field, PageHeader, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, whatsappLink } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listCompanyOptions, listUsers, timeline } from "@/server/queries";
import { anonymizeContactAction, saveContactAction } from "../../actions";
import { LEGAL_BASIS } from "../labels";

export const metadata: Metadata = { title: "Contato" };

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [c] = await db.select().from(contacts).where(and(eq(contacts.id, id), eq(contacts.orgId, user.orgId), isNull(contacts.deletedAt)));
  if (!c) notFound();
  const [team, items, companyOpts] = await Promise.all([listUsers(user.orgId), timeline(user.orgId, { contactId: id }), listCompanyOptions(user.orgId)]);
  const wa = whatsappLink(c.phone);
  const canWrite = can(user.role, "crm:write") && !c.anonymizedAt;

  return (
    <>
      <PageHeader
        title={<span className="flex items-center gap-2">{c.name}{c.anonymizedAt && <Badge>Anonimizado</Badge>}</span>}
        subtitle={c.position ?? undefined}
        actions={wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={buttonClass("success")}><MessageCircle size={15} /> WhatsApp</a>}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title="Histórico" />
          {canWrite && <ActivityComposer contactId={c.id} companyId={c.companyId} users={team} />}
          <Timeline items={items} />
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Dados do contato" />
            <form action={saveContactAction} className="space-y-3 p-5">
              <input type="hidden" name="id" value={c.id} />
              <fieldset disabled={!canWrite} className="space-y-3">
                <Field label="Nome"><input name="name" defaultValue={c.name} className="input" /></Field>
                <Field label="E-mail"><input name="email" type="email" defaultValue={c.email ?? ""} className="input" /></Field>
                <Field label="Telefone"><input name="phone" defaultValue={c.phone ?? ""} className="input" /></Field>
                <Field label="Cargo"><input name="position" defaultValue={c.position ?? ""} className="input" /></Field>
                <Field label="Empresa">
                  <select name="companyId" defaultValue={c.companyId ?? ""} className="input"><option value="">—</option>{companyOpts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
                </Field>
                <Field label="Origem"><input name="source" defaultValue={c.source ?? ""} className="input" /></Field>
                <Field label="Base legal (LGPD)">
                  <select name="legalBasis" defaultValue={c.legalBasis} className="input">{Object.entries(LEGAL_BASIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                </Field>
                <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="marketingOptIn" defaultChecked={c.marketingOptIn} /> Consentiu em receber marketing</label>
                {canWrite && <SubmitButton className="w-full">Salvar</SubmitButton>}
              </fieldset>
            </form>
          </Card>

          <Card>
            <CardHeader title={<span className="flex items-center gap-2"><ShieldCheck size={16} className="text-emerald-600" /> Privacidade (LGPD)</span>} />
            <div className="space-y-3 p-5 text-sm">
              <p><span className="text-slate-500">Base legal:</span> {LEGAL_BASIS[c.legalBasis]}</p>
              <p><span className="text-slate-500">Consentimento:</span> {c.consentAt ? `${fmtDateTime(c.consentAt)} — ${c.consentSource ?? ""}` : "não registrado"}</p>
              {c.utm && <p className="text-xs text-slate-500">UTM: {Object.entries(c.utm).map(([k, v]) => `${k}=${v}`).join(" · ")}</p>}
              {can(user.role, "lgpd:manage") && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <a href={`/api/lgpd/contacts/${c.id}/export`} className={buttonClass("secondary", "sm")}><Download size={13} /> Exportar dados (portabilidade)</a>
                  {!c.anonymizedAt && (
                    <form action={anonymizeContactAction}>
                      <input type="hidden" name="id" value={c.id} />
                      <SubmitButton variant="danger" size="sm" confirm="Anonimizar remove definitivamente nome, e-mail, telefone e anotações deste titular. Continuar?">Anonimizar (eliminação)</SubmitButton>
                    </form>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
