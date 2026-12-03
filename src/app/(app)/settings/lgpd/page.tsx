import type { Metadata } from "next";
import Link from "next/link";
import { asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts, dataRequests } from "@/db/schema";
import { Modal, SubmitButton } from "@/components/client";
import { Badge, Card, CardHeader, Field, PageHeader, Stat, Table } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { fmtDate, todayISO } from "@/lib/format";
import { closeDataRequestAction, createDataRequestAction } from "../../actions";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Privacidade (LGPD)" };
const TYPES: Record<string, string> = { access: "Acesso aos dados", portability: "Portabilidade", correction: "Correção", deletion: "Eliminação" };

export default async function LgpdPage() {
  const user = await requirePermission("lgpd:manage");
  const today = todayISO();
  const [requests, [stats], contactOpts] = await Promise.all([
    db.select({ r: dataRequests, contact: contacts.name }).from(dataRequests).leftJoin(contacts, eq(contacts.id, dataRequests.contactId)).where(eq(dataRequests.orgId, user.orgId)).orderBy(sql`case ${dataRequests.status} when 'open' then 0 else 1 end`, asc(dataRequests.dueDate), desc(dataRequests.createdAt)).limit(200),
    db.select({
      total: sql<number>`count(*) filter (where anonymized_at is null)`.mapWith(Number),
      consent: sql<number>`count(*) filter (where legal_basis='consent' and anonymized_at is null)`.mapWith(Number),
      optin: sql<number>`count(*) filter (where marketing_opt_in)`.mapWith(Number),
      anonymized: sql<number>`count(*) filter (where anonymized_at is not null)`.mapWith(Number),
    }).from(contacts).where(eq(contacts.orgId, user.orgId)),
    db.select({ id: contacts.id, name: contacts.name }).from(contacts).where(eq(contacts.orgId, user.orgId)).orderBy(asc(contacts.name)).limit(1000),
  ]);
  return (
    <>
      <PageHeader
        title="Configurações"
        actions={
          <Modal trigger="Registrar solicitação de titular" title="Solicitação de titular (LGPD art. 18)">
            <form action={createDataRequestAction} className="grid gap-3">
              <Field label="Tipo"><select name="type" className="input">{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Nome do titular *"><input name="requesterName" required className="input" /></Field>
              <Field label="E-mail do titular"><input name="requesterEmail" type="email" className="input" /></Field>
              <Field label="Contato no CRM (se houver)"><select name="contactId" className="input" defaultValue=""><option value="">—</option>{contactOpts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Observações"><textarea name="notes" rows={2} className="input" /></Field>
              <div className="flex justify-end"><SubmitButton>Registrar</SubmitButton></div>
            </form>
          </Modal>
        }
      />
      <SettingsTabs active="lgpd" user={user} />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Titulares na base" value={stats?.total ?? 0} />
        <Stat label="Com consentimento registrado" value={stats?.consent ?? 0} />
        <Stat label="Opt-in de marketing" value={stats?.optin ?? 0} />
        <Stat label="Anonimizados" value={stats?.anonymized ?? 0} />
      </div>
      <Card>
        <CardHeader title="Solicitações de titulares" subtitle="Prazo de resposta: 15 dias (art. 19, II)" />
        <Table>
          <thead className="bg-slate-50/60"><tr><th className="th">Titular</th><th className="th">Tipo</th><th className="th">Prazo</th><th className="th">Status</th><th className="th text-right">Ações</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {requests.map(({ r, contact }) => {
              const late = r.status === "open" && r.dueDate < today;
              return (
                <tr key={r.id}>
                  <td className="td"><p className="font-medium">{r.requesterName}</p><p className="text-xs text-slate-500">{r.requesterEmail}{r.contactId && <> · <Link href={`/contacts/${r.contactId}`} className="text-brand-600 hover:underline">{contact}</Link></>}</p></td>
                  <td className="td">{TYPES[r.type]}</td>
                  <td className="td">{fmtDate(r.dueDate)}{late && <p className="text-xs font-medium text-red-600">Prazo vencido</p>}</td>
                  <td className="td">{r.status === "open" ? <Badge tone={late ? "red" : "yellow"}>Aberta</Badge> : r.status === "done" ? <Badge tone="green">Atendida</Badge> : <Badge>Indeferida</Badge>}</td>
                  <td className="td">
                    {r.status === "open" && (
                      <div className="flex justify-end gap-1.5">
                        {r.contactId && <Link href={`/contacts/${r.contactId}`} className="text-xs font-medium text-brand-600 hover:underline">Abrir contato →</Link>}
                        <form action={closeDataRequestAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="done" /><SubmitButton size="sm" variant="secondary">Marcar atendida</SubmitButton></form>
                        <form action={closeDataRequestAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="rejected" /><SubmitButton size="sm" variant="ghost">Indeferir</SubmitButton></form>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!requests.length && <tr><td colSpan={5} className="td text-slate-500">Nenhuma solicitação registrada.</td></tr>}
          </tbody>
        </Table>
      </Card>
      <Card className="mt-6 p-5 text-sm text-slate-600">
        <p className="font-medium text-slate-900">Como o sistema atende a LGPD</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Base legal registrada por contato e consentimento com data e origem (art. 7º e 8º).</li>
          <li>Exportação dos dados do titular em JSON (acesso e portabilidade — art. 18, II e V).</li>
          <li>Anonimização que preserva registros fiscais e contratuais (eliminação — art. 18, VI e art. 16).</li>
          <li>Trilha de auditoria de acessos, exportações e alterações (art. 37) e controle de acesso por perfil (art. 46).</li>
          <li>Senhas com scrypt, sessões revogáveis, cabeçalhos de segurança, dados em trânsito via HTTPS e banco hospedado no Brasil.</li>
        </ul>
      </Card>
    </>
  );
}
