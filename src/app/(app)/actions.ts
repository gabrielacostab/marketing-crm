"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { activities, companies, contacts, contracts, dataRequests, deals, invoices, stages } from "@/db/schema";
import { audit } from "@/lib/audit";
import { clientIp, requirePermission } from "@/lib/auth";
import { flash } from "@/lib/flash";
import { addDaysISO, parseMoney, todayISO } from "@/lib/format";
import { ctxFromUser } from "@/server/context";
import { moveDeal } from "@/server/deals";
import { cancelContract, generateMonthlyInvoices, markInvoicePaid } from "@/server/finance";
import { createLead } from "@/server/leads";
import { IMPORT_MAX_ROWS, importCompanies } from "@/server/import";
import { rateLimit } from "@/lib/rate-limit";
import { ownedCompany, ownedContact, ownedDeal, ownedUser } from "@/server/guard";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
};
const uuidOrNull = (v: string | null) => (v && z.uuid().safeParse(v).success ? v : null);

async function ctx(perm: Parameters<typeof requirePermission>[0]) {
  const user = await requirePermission(perm);
  return { user, ctx: ctxFromUser(user, await clientIp()) };
}

// ───────────────────────── Leads / Negócios ─────────────────────────
export async function createLeadAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  try {
    const res = await createLead(c, {
      name: str(form, "name") ?? "",
      email: str(form, "email") ?? undefined,
      phone: str(form, "phone") ?? undefined,
      company: str(form, "company") ?? undefined,
      source: str(form, "source") ?? "Cadastro manual",
      message: str(form, "message") ?? undefined,
      monthlyValue: parseMoney(form.get("monthlyValue")),
      consent: form.get("consent") === "on",
      consentText: "Registrado manualmente pelo usuário",
    });
    await flash(res.duplicated ? "Lead criado (contato já existia e foi reaproveitado)" : "Lead criado no funil");
  } catch (e) {
    await flash(e instanceof z.ZodError ? "!Verifique os campos: nome é obrigatório e e-mail deve ser válido" : "!Não foi possível criar o lead");
  }
  revalidatePath("/pipeline");
}

export async function moveDealAction(dealId: string, stageId: string, lostReason?: string) {
  const { ctx: c } = await ctx("crm:write");
  const res = await moveDeal(c, dealId, stageId, { lostReason });
  revalidatePath("/pipeline");
  revalidatePath(`/deals/${dealId}`);
  return { won: res.stage.type === "won" && res.changed, contractId: res.contractId };
}

export async function closeDealAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  const dealId = String(form.get("dealId"));
  const outcome = form.get("outcome") === "won" ? "won" : "lost";
  const [deal] = await db.select().from(deals).where(and(eq(deals.id, dealId), eq(deals.orgId, c.orgId)));
  if (!deal) return;
  const [stage] = await db.select().from(stages).where(and(eq(stages.pipelineId, deal.pipelineId), eq(stages.type, outcome))).limit(1);
  if (!stage) return;
  await moveDeal(c, dealId, stage.id, { lostReason: str(form, "lostReason") ?? undefined });
  await flash(outcome === "won" ? "🎉 Negócio ganho! Contrato e onboarding criados." : "Negócio marcado como perdido");
  revalidatePath(`/deals/${dealId}`);
}

export async function reopenDealAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  const dealId = String(form.get("dealId"));
  const [deal] = await db.select().from(deals).where(and(eq(deals.id, dealId), eq(deals.orgId, c.orgId)));
  if (!deal) return;
  const [first] = await db.select().from(stages).where(and(eq(stages.pipelineId, deal.pipelineId), eq(stages.type, "open"))).orderBy(stages.position).limit(1);
  if (first) await moveDeal(c, dealId, first.id);
  revalidatePath(`/deals/${dealId}`);
}

const dealSchema = z.object({
  title: z.string().min(2).max(200),
  ownerId: z.uuid().nullable(),
  expectedCloseDate: z.iso.date().nullable(),
  source: z.string().max(80).nullable(),
});
export async function updateDealAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  const dealId = String(form.get("dealId"));
  const parsed = dealSchema.safeParse({
    title: str(form, "title"),
    ownerId: await ownedUser(c.orgId, str(form, "ownerId")),
    expectedCloseDate: str(form, "expectedCloseDate"),
    source: str(form, "source"),
  });
  if (!parsed.success) return flash("!Dados inválidos");
  await db
    .update(deals)
    .set({ ...parsed.data, monthlyValue: parseMoney(form.get("monthlyValue")), setupValue: parseMoney(form.get("setupValue")) })
    .where(and(eq(deals.id, dealId), eq(deals.orgId, c.orgId)));
  await audit({ ...c, action: "deal.updated", entity: "deal", entityId: dealId });
  await flash("Oportunidade atualizada");
  revalidatePath(`/deals/${dealId}`);
}

export async function deleteDealAction(form: FormData) {
  const { ctx: c } = await ctx("crm:delete");
  const dealId = String(form.get("dealId"));
  await db.update(deals).set({ deletedAt: new Date() }).where(and(eq(deals.id, dealId), eq(deals.orgId, c.orgId)));
  await audit({ ...c, action: "deal.deleted", entity: "deal", entityId: dealId });
  await flash("Oportunidade excluída");
  redirect("/pipeline");
}

// ───────────────────────── Atividades / Tarefas ─────────────────────────
const activitySchema = z.object({
  type: z.enum(["note", "call", "email", "whatsapp", "meeting", "task"]),
  subject: z.string().min(1).max(300),
  body: z.string().max(10000).nullable(),
});
export async function addActivityAction(form: FormData) {
  const { user, ctx: c } = await ctx("crm:write");
  const parsed = activitySchema.safeParse({ type: str(form, "type"), subject: str(form, "subject") ?? str(form, "body")?.slice(0, 80), body: str(form, "body") });
  if (!parsed.success) return flash("!Preencha o assunto");
  const due = str(form, "dueAt");
  await db.insert(activities).values({
    orgId: c.orgId,
    ...parsed.data,
    dueAt: due ? new Date(`${due}:00-03:00`) : null,
    // referências validadas contra a organização da sessão (anti-IDOR)
    dealId: await ownedDeal(c.orgId, str(form, "dealId")),
    companyId: await ownedCompany(c.orgId, str(form, "companyId")),
    contactId: await ownedContact(c.orgId, str(form, "contactId")),
    createdBy: user.id,
    assignedTo: (await ownedUser(c.orgId, str(form, "assignedTo"))) ?? user.id,
  });
  await flash(parsed.data.type === "task" ? "Tarefa agendada" : "Atividade registrada");
  revalidatePath("/", "layout");
}

export async function toggleTaskAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  const id = String(form.get("id"));
  const done = form.get("done") === "1";
  await db.update(activities).set({ doneAt: done ? new Date() : null }).where(and(eq(activities.id, id), eq(activities.orgId, c.orgId)));
  revalidatePath("/", "layout");
}

// ───────────────────────── Empresas ─────────────────────────
const companySchema = z.object({
  name: z.string().min(2).max(200),
  document: z.string().max(20).nullable(),
  segment: z.string().max(80).nullable(),
  website: z.string().max(200).nullable(),
  email: z.email().nullable(),
  phone: z.string().max(40).nullable(),
  city: z.string().max(80).nullable(),
  state: z.string().max(2).nullable(),
  status: z.enum(["lead", "prospect", "active", "paused", "churned"]),
  source: z.string().max(80).nullable(),
  ownerId: z.uuid().nullable(),
  notes: z.string().max(10000).nullable(),
});
async function companyFromForm(form: FormData, orgId: string) {
  return companySchema.safeParse({
    name: str(form, "name"),
    document: str(form, "document"),
    segment: str(form, "segment"),
    website: str(form, "website"),
    email: str(form, "email"),
    phone: str(form, "phone"),
    city: str(form, "city"),
    state: str(form, "state")?.toUpperCase() ?? null,
    status: str(form, "status") ?? "lead",
    source: str(form, "source"),
    ownerId: await ownedUser(orgId, str(form, "ownerId")),
    notes: str(form, "notes"),
  });
}
export async function saveCompanyAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  const parsed = await companyFromForm(form, c.orgId);
  if (!parsed.success) {
    await flash(`!Verifique: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
    return;
  }
  const tags = (str(form, "tags") ?? "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 20);
  const id = uuidOrNull(str(form, "id"));
  let companyId = id;
  if (id) {
    await db.update(companies).set({ ...parsed.data, tags }).where(and(eq(companies.id, id), eq(companies.orgId, c.orgId)));
    await audit({ ...c, action: "company.updated", entity: "company", entityId: id });
  } else {
    const [row] = await db.insert(companies).values({ ...parsed.data, tags, orgId: c.orgId, ownerId: parsed.data.ownerId ?? c.userId }).returning({ id: companies.id });
    companyId = row!.id;
    await audit({ ...c, action: "company.created", entity: "company", entityId: companyId });
  }
  await flash("Empresa salva");
  revalidatePath("/companies");
  redirect(`/companies/${companyId}`);
}

export async function deleteCompanyAction(form: FormData) {
  const { ctx: c } = await ctx("crm:delete");
  const id = String(form.get("id"));
  await db.update(companies).set({ deletedAt: new Date() }).where(and(eq(companies.id, id), eq(companies.orgId, c.orgId)));
  await audit({ ...c, action: "company.deleted", entity: "company", entityId: id });
  await flash("Empresa excluída");
  redirect("/companies");
}

// ───────────────────────── Contatos ─────────────────────────
const contactSchema = z.object({
  name: z.string().min(2).max(200),
  email: z.email().nullable(),
  phone: z.string().max(40).nullable(),
  position: z.string().max(120).nullable(),
  companyId: z.uuid().nullable(),
  source: z.string().max(80).nullable(),
  legalBasis: z.enum(["consent", "legitimate_interest", "contract", "legal_obligation"]),
});
export async function saveContactAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  const parsed = contactSchema.safeParse({
    name: str(form, "name"),
    email: str(form, "email"),
    phone: str(form, "phone"),
    position: str(form, "position"),
    companyId: await ownedCompany(c.orgId, str(form, "companyId")),
    source: str(form, "source"),
    legalBasis: str(form, "legalBasis") ?? "legitimate_interest",
  });
  if (!parsed.success) return flash("!Verifique nome e e-mail");
  const optIn = form.get("marketingOptIn") === "on";
  const id = uuidOrNull(str(form, "id"));
  let contactId = id;
  if (id) {
    const [prev] = await db.select().from(contacts).where(and(eq(contacts.id, id), eq(contacts.orgId, c.orgId)));
    if (!prev || prev.anonymizedAt) return flash("!Contato indisponível");
    await db
      .update(contacts)
      .set({
        ...parsed.data,
        marketingOptIn: optIn,
        consentAt: optIn && !prev.marketingOptIn ? new Date() : prev.consentAt,
        consentSource: optIn && !prev.marketingOptIn ? `Registrado por ${c.actor}` : prev.consentSource,
      })
      .where(eq(contacts.id, id));
    await audit({ ...c, action: "contact.updated", entity: "contact", entityId: id, metadata: optIn !== prev.marketingOptIn ? { marketingOptIn: optIn } : undefined });
  } else {
    const [row] = await db
      .insert(contacts)
      .values({ ...parsed.data, orgId: c.orgId, ownerId: c.userId, marketingOptIn: optIn, consentAt: optIn ? new Date() : null, consentSource: optIn ? `Registrado por ${c.actor}` : null })
      .returning({ id: contacts.id });
    contactId = row!.id;
    await audit({ ...c, action: "contact.created", entity: "contact", entityId: contactId });
  }
  await flash("Contato salvo");
  const back = str(form, "back");
  redirect(back && back.startsWith("/") ? back : `/contacts/${contactId}`);
}

/** LGPD art. 18, VI — eliminação: remove dados pessoais mantendo registros comerciais/fiscais. */
export async function anonymizeContactAction(form: FormData) {
  const { ctx: c } = await ctx("lgpd:manage");
  const id = String(form.get("id"));
  await db.transaction(async (tx) => {
    await tx
      .update(contacts)
      .set({ name: "Titular anonimizado", email: null, phone: null, position: null, utm: null, marketingOptIn: false, anonymizedAt: new Date() })
      .where(and(eq(contacts.id, id), eq(contacts.orgId, c.orgId)));
    await tx.update(activities).set({ body: null }).where(and(eq(activities.contactId, id), eq(activities.orgId, c.orgId)));
    await tx
      .update(dataRequests)
      .set({ status: "done", completedAt: new Date() })
      .where(and(eq(dataRequests.contactId, id), eq(dataRequests.type, "deletion"), eq(dataRequests.status, "open")));
  });
  await audit({ ...c, action: "lgpd.contact_anonymized", entity: "contact", entityId: id });
  await flash("Dados pessoais anonimizados (LGPD)");
  revalidatePath(`/contacts/${id}`);
}

export async function createDataRequestAction(form: FormData) {
  const { ctx: c } = await ctx("lgpd:manage");
  const type = z.enum(["access", "portability", "correction", "deletion"]).parse(str(form, "type"));
  const contactId = await ownedContact(c.orgId, str(form, "contactId"));
  const name = str(form, "requesterName");
  if (!name) return flash("!Informe o nome do titular");
  await db.insert(dataRequests).values({ orgId: c.orgId, type, contactId, requesterName: name, requesterEmail: str(form, "requesterEmail"), notes: str(form, "notes"), dueDate: addDaysISO(todayISO(), 15) });
  await audit({ ...c, action: "lgpd.request_created", entity: "data_request", metadata: { type } });
  await flash("Solicitação registrada — prazo legal de 15 dias");
  revalidatePath("/settings/lgpd");
}

export async function closeDataRequestAction(form: FormData) {
  const { ctx: c } = await ctx("lgpd:manage");
  const id = String(form.get("id"));
  const status = form.get("status") === "rejected" ? "rejected" : "done";
  await db.update(dataRequests).set({ status, completedAt: new Date() }).where(and(eq(dataRequests.id, id), eq(dataRequests.orgId, c.orgId)));
  await audit({ ...c, action: "lgpd.request_closed", entity: "data_request", entityId: id, metadata: { status } });
  revalidatePath("/settings/lgpd");
}

// ───────────────────────── Financeiro ─────────────────────────
export async function generateInvoicesAction(form: FormData) {
  const { ctx: c } = await ctx("finance:write");
  const month = str(form, "month") ?? todayISO().slice(0, 7);
  const r = await generateMonthlyInvoices(c, month);
  await flash(r.created ? `${r.created} cobrança(s) gerada(s) para ${month}` : `Nenhuma cobrança nova — ${month} já estava gerado`);
  revalidatePath("/finance");
}

export async function payInvoiceAction(form: FormData) {
  const { ctx: c } = await ctx("finance:write");
  const paidAmount = form.get("paidAmount") ? parseMoney(form.get("paidAmount")) : undefined;
  await markInvoicePaid(c, String(form.get("id")), str(form, "paidAt") ?? todayISO(), str(form, "method"), paidAmount || undefined);
  await flash("Pagamento registrado");
  revalidatePath("/finance");
}

export async function cancelInvoiceAction(form: FormData) {
  const { ctx: c } = await ctx("finance:write");
  const id = String(form.get("id"));
  await db.update(invoices).set({ status: "cancelled" }).where(and(eq(invoices.id, id), eq(invoices.orgId, c.orgId)));
  await audit({ ...c, action: "invoice.cancelled", entity: "invoice", entityId: id });
  await flash("Cobrança cancelada");
  revalidatePath("/finance");
}

export async function createInvoiceAction(form: FormData) {
  const { ctx: c } = await ctx("finance:write");
  const companyId = await ownedCompany(c.orgId, str(form, "companyId"));
  const dueDate = str(form, "dueDate");
  const amount = parseMoney(form.get("amount"));
  if (!companyId || !dueDate || amount <= 0) return flash("!Informe cliente, valor e vencimento");
  await db.insert(invoices).values({ orgId: c.orgId, companyId, description: str(form, "description") ?? "Cobrança avulsa", amount, dueDate });
  await audit({ ...c, action: "invoice.created", entity: "invoice" });
  await flash("Cobrança criada");
  revalidatePath("/finance");
}

const contractSchema = z.object({
  companyId: z.uuid(),
  title: z.string().min(2).max(200),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable(),
  billingDay: z.coerce.number().int().min(1).max(28),
});
export async function saveContractAction(form: FormData) {
  const { ctx: c } = await ctx("finance:write");
  const parsed = contractSchema.safeParse({
    companyId: await ownedCompany(c.orgId, str(form, "companyId")),
    title: str(form, "title"),
    startDate: str(form, "startDate"),
    endDate: str(form, "endDate"),
    billingDay: str(form, "billingDay") ?? 10,
  });
  if (!parsed.success) return flash("!Verifique os dados do contrato");
  const values = { ...parsed.data, monthlyValue: parseMoney(form.get("monthlyValue")), setupValue: parseMoney(form.get("setupValue")) };
  const id = uuidOrNull(str(form, "id"));
  if (id) {
    await db.update(contracts).set(values).where(and(eq(contracts.id, id), eq(contracts.orgId, c.orgId)));
  } else {
    await db.insert(contracts).values({ ...values, orgId: c.orgId });
    await db
      .update(companies)
      .set({ status: "active", clientSince: sql`coalesce(${companies.clientSince}, ${parsed.data.startDate}::date)`, churnedAt: null })
      .where(and(eq(companies.id, parsed.data.companyId), eq(companies.orgId, c.orgId)));
  }
  await audit({ ...c, action: id ? "contract.updated" : "contract.created", entity: "contract", entityId: id });
  await flash("Contrato salvo");
  revalidatePath("/finance/contracts");
}

export async function setContractStatusAction(form: FormData) {
  const { ctx: c } = await ctx("finance:write");
  const id = String(form.get("id"));
  const action = str(form, "action");
  if (action === "cancel") {
    const r = await cancelContract(c, id, str(form, "reason") ?? "Não informado");
    await flash(r.churned ? "Contrato cancelado — cliente marcado como churn" : "Contrato cancelado");
  } else {
    const status = action === "pause" ? "paused" : "active";
    const [k] = await db.update(contracts).set({ status }).where(and(eq(contracts.id, id), eq(contracts.orgId, c.orgId))).returning();
    if (k) {
      const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(contracts).where(and(eq(contracts.companyId, k.companyId), eq(contracts.status, "active")))) as [{ n: number }];
      await db.update(companies).set({ status: n > 0 ? "active" : "paused" }).where(eq(companies.id, k.companyId));
    }
    await audit({ ...c, action: `contract.${status}`, entity: "contract", entityId: id });
    await flash(status === "paused" ? "Contrato pausado" : "Contrato reativado");
  }
  revalidatePath("/finance/contracts");
}

// ───────────────────────── Ações em massa ─────────────────────────
export async function bulkAssignAction(form: FormData) {
  const { ctx: c } = await ctx("crm:write");
  const ids = form.getAll("ids").map(String).filter((v) => z.uuid().safeParse(v).success);
  const ownerId = await ownedUser(c.orgId, str(form, "ownerId"));
  if (!ids.length || ids.length > 500 || !ownerId) return flash("!Selecione registros (até 500) e um responsável");
  await db.update(companies).set({ ownerId }).where(and(eq(companies.orgId, c.orgId), inArray(companies.id, ids), isNull(companies.deletedAt)));
  await audit({ ...c, action: "company.bulk_assign", entity: "company", metadata: { count: ids.length, ownerId } });
  await flash(`${ids.length} empresa(s) reatribuída(s)`);
  revalidatePath("/companies");
}

// ───────────────────────── Importação ─────────────────────────
export async function importCompaniesAction(rows: unknown, opts: { createContracts?: boolean; dryRun?: boolean }) {
  const { ctx: c } = await ctx("data:import");
  if (!rateLimit(`import:${c.orgId}`, 20, 60 * 60_000)) return { error: "Limite de importações por hora atingido." };
  try {
    const report = await importCompanies(c, rows, { createContracts: opts?.createContracts === true, dryRun: opts?.dryRun !== false });
    if (opts?.dryRun === false) {
      revalidatePath("/companies");
      revalidatePath("/dashboard");
    }
    return { report };
  } catch (e) {
    if (e instanceof z.ZodError) return { error: `Arquivo inválido ou acima de ${IMPORT_MAX_ROWS} linhas.` };
    console.error("[import]", e instanceof Error ? e.message : e);
    return { error: "Não foi possível importar. Nenhum dado foi gravado." };
  }
}
