import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, ilike, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { companies, contacts, deals } from "@/db/schema";
import { Badge, COMPANY_STATUS, Card, CardHeader, DEAL_STATUS, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { brl } from "@/lib/format";

export const metadata: Metadata = { title: "Busca" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const like = `%${q}%`;
  const [cs, ps, ds] = q.length < 2 ? [[], [], []] : await Promise.all([
    db.select().from(companies).where(and(eq(companies.orgId, user.orgId), isNull(companies.deletedAt), or(ilike(companies.name, like), ilike(companies.document, like), ilike(companies.email, like)))).limit(10),
    db.select().from(contacts).where(and(eq(contacts.orgId, user.orgId), isNull(contacts.deletedAt), or(ilike(contacts.name, like), ilike(contacts.email, like), ilike(contacts.phone, like)))).limit(10),
    db.select().from(deals).where(and(eq(deals.orgId, user.orgId), isNull(deals.deletedAt), ilike(deals.title, like))).limit(10),
  ]);
  const Section = ({ title, children, n }: { title: string; children: React.ReactNode; n: number }) => (
    <Card><CardHeader title={`${title} (${n})`} /><ul className="divide-y divide-slate-100">{children}{n === 0 && <li className="px-5 py-4 text-slate-500">Nenhum resultado.</li>}</ul></Card>
  );
  return (
    <>
      <PageHeader title={q ? `Resultados para “${q}”` : "Busca"} subtitle={q.length < 2 ? "Digite ao menos 2 caracteres na barra de busca." : undefined} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Section title="Empresas" n={cs.length}>{cs.map((c) => <li key={c.id} className="flex justify-between px-5 py-3"><Link href={`/companies/${c.id}`} className="link">{c.name}</Link><Badge tone={COMPANY_STATUS[c.status]!.tone}>{COMPANY_STATUS[c.status]!.label}</Badge></li>)}</Section>
        <Section title="Contatos" n={ps.length}>{ps.map((c) => <li key={c.id} className="px-5 py-3"><Link href={`/contacts/${c.id}`} className="link">{c.name}</Link><p className="text-xs text-slate-500">{c.email ?? c.phone}</p></li>)}</Section>
        <Section title="Oportunidades" n={ds.length}>{ds.map((d) => <li key={d.id} className="flex justify-between gap-2 px-5 py-3"><div><Link href={`/deals/${d.id}`} className="link">{d.title}</Link><p className="text-xs text-slate-500">{brl(d.monthlyValue)}/mês</p></div><Badge tone={DEAL_STATUS[d.status]!.tone}>{DEAL_STATUS[d.status]!.label}</Badge></li>)}</Section>
      </div>
    </>
  );
}
