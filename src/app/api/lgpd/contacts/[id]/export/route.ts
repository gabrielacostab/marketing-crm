import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contacts, deals } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

/** LGPD art. 18, II e V — acesso e portabilidade: exporta todos os dados do titular em JSON legível por máquina. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "lgpd:manage") || user.mustChangePassword || (user.orgRequiresMfa && !user.mfaEnabled)) return new Response("Não autorizado", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Não encontrado", { status: 404 });
  const [contact] = await db.select().from(contacts).where(and(eq(contacts.id, id), eq(contacts.orgId, user.orgId)));
  if (!contact) return new Response("Não encontrado", { status: 404 });
  const [company] = contact.companyId ? await db.select({ name: companies.name, document: companies.document }).from(companies).where(and(eq(companies.id, contact.companyId), eq(companies.orgId, user.orgId))) : [];
  const history = await db.select({ type: activities.type, subject: activities.subject, body: activities.body, createdAt: activities.createdAt }).from(activities).where(and(eq(activities.contactId, id), eq(activities.orgId, user.orgId)));
  const opps = await db.select({ title: deals.title, status: deals.status, createdAt: deals.createdAt }).from(deals).where(and(eq(deals.contactId, id), eq(deals.orgId, user.orgId)));
  await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "lgpd.contact_exported", entity: "contact", entityId: id });
  const body = {
    controlador: user.orgName,
    geradoEm: new Date().toISOString(),
    titular: {
      nome: contact.name, email: contact.email, telefone: contact.phone, cargo: contact.position, empresa: company ?? null,
      origem: contact.source, baseLegal: contact.legalBasis, consentimentoEm: contact.consentAt, fonteConsentimento: contact.consentSource,
      aceitaMarketing: contact.marketingOptIn, utm: contact.utm, criadoEm: contact.createdAt, atualizadoEm: contact.updatedAt,
    },
    oportunidades: opps,
    historicoDeInteracoes: history,
  };
  return new Response(JSON.stringify(body, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="dados-titular-${id}.json"`, "cache-control": "no-store" },
  });
}
