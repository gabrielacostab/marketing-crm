import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike, isNull, or, type SQL } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { companies, contacts } from "@/db/schema";
import { Modal, SubmitButton } from "@/components/client";
import { Badge, Card, Empty, Field, PageHeader, Pagination, Table, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listCompanyOptions } from "@/server/queries";
import { saveContactAction } from "../actions";
import { LEGAL_BASIS } from "./labels";

export const metadata: Metadata = { title: "Contatos" };
const PER_PAGE = 30;

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; optin?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const conds: SQL[] = [eq(contacts.orgId, user.orgId), isNull(contacts.deletedAt)];
  if (sp.q) conds.push(or(ilike(contacts.name, `%${sp.q}%`), ilike(contacts.email, `%${sp.q}%`), ilike(contacts.phone, `%${sp.q}%`), ilike(companies.name, `%${sp.q}%`))!);
  if (sp.optin === "1") conds.push(eq(contacts.marketingOptIn, true));
  const where = and(...conds);
  const [rows, total, companyOpts] = await Promise.all([
    db.select({ c: contacts, company: companies.name }).from(contacts).leftJoin(companies, eq(companies.id, contacts.companyId)).where(where).orderBy(desc(contacts.createdAt)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
    db.$count(db.select({ id: contacts.id }).from(contacts).leftJoin(companies, eq(companies.id, contacts.companyId)).where(where).as("t")),
    listCompanyOptions(user.orgId),
  ]);

  return (
    <>
      <PageHeader
        title="Contatos"
        subtitle="Pessoas com quem sua empresa se relaciona — com base legal LGPD registrada"
        actions={can(user.role, "crm:write") && (
          <Modal trigger={<><Plus size={15} /> Novo contato</>} title="Novo contato">
            <form action={saveContactAction} className="grid grid-cols-2 gap-3">
              <Field label="Nome *" className="col-span-2"><input name="name" required className="input" /></Field>
              <Field label="E-mail"><input name="email" type="email" className="input" /></Field>
              <Field label="Telefone / WhatsApp"><input name="phone" className="input" /></Field>
              <Field label="Cargo"><input name="position" className="input" /></Field>
              <Field label="Empresa">
                <select name="companyId" className="input" defaultValue=""><option value="">—</option>{companyOpts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              </Field>
              <Field label="Base legal (LGPD)" className="col-span-2">
                <select name="legalBasis" className="input" defaultValue="legitimate_interest">{Object.entries(LEGAL_BASIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </Field>
              <label className="col-span-2 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="marketingOptIn" /> Consentiu em receber marketing</label>
              <div className="col-span-2 flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
            </form>
          </Modal>
        )}
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q} placeholder="Nome, e-mail, telefone ou empresa" className="input w-72" />
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="optin" value="1" defaultChecked={sp.optin === "1"} /> Somente com opt-in de marketing</label>
        <button className={buttonClass("secondary")}>Filtrar</button>
      </form>
      <Card>
        {rows.length === 0 ? <Empty title="Nenhum contato encontrado" /> : (
          <Table>
            <thead className="bg-slate-50/60"><tr><th className="th">Nome</th><th className="th">Empresa</th><th className="th">E-mail / Telefone</th><th className="th">Base legal</th><th className="th">Criado em</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ c, company }) => (
                <tr key={c.id} className="hover:bg-slate-50/60">
                  <td className="td"><Link href={`/contacts/${c.id}`} className="link">{c.name}</Link>{c.position && <p className="text-xs text-slate-500">{c.position}</p>}</td>
                  <td className="td text-slate-600">{c.companyId ? <Link href={`/companies/${c.companyId}`} className="hover:underline">{company}</Link> : "—"}</td>
                  <td className="td text-slate-600">{c.email ?? "—"}<p className="text-xs text-slate-400">{c.phone}</p></td>
                  <td className="td">{c.anonymizedAt ? <Badge tone="gray">Anonimizado</Badge> : <Badge tone={c.legalBasis === "consent" ? "green" : "blue"}>{LEGAL_BASIS[c.legalBasis]}</Badge>}</td>
                  <td className="td text-slate-600">{fmtDate(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} total={total} perPage={PER_PAGE} params={sp} />
      </Card>
    </>
  );
}
