import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activities, companies, contacts, deals, pipelines, stages } from "@/db/schema";
import { audit } from "@/lib/audit";
import { onlyDigits } from "@/lib/format";
import { dispatchEvent } from "@/lib/webhooks";
import type { Ctx } from "./context";

export const leadSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.email().max(200).optional().or(z.literal("").transform(() => undefined)),
  phone: z.string().trim().max(40).optional(),
  company: z.string().trim().max(200).optional(),
  position: z.string().trim().max(120).optional(),
  source: z.string().trim().max(80).optional(),
  message: z.string().trim().max(5000).optional(),
  monthlyValue: z.number().int().nonnegative().optional(), // centavos
  consent: z.boolean().optional(),
  consentText: z.string().max(500).optional(),
  utm: z.record(z.string(), z.string().max(300)).optional(),
});
export type LeadInput = z.infer<typeof leadSchema>;

export async function getDefaultPipeline(orgId: string) {
  const [pipeline] = await db.select().from(pipelines).where(eq(pipelines.orgId, orgId)).orderBy(asc(pipelines.position)).limit(1);
  if (!pipeline) throw new Error("Nenhum funil configurado");
  const [firstStage] = await db
    .select()
    .from(stages)
    .where(and(eq(stages.pipelineId, pipeline.id), eq(stages.type, "open")))
    .orderBy(asc(stages.position))
    .limit(1);
  return { pipeline, firstStage: firstStage! };
}

/**
 * Entrada única de leads (site, API, Meta Ads, formulários, cadastro manual).
 * Deduplica contato por e-mail/telefone e empresa por nome, cria a oportunidade no 1º estágio
 * e uma tarefa de primeiro contato — o "speed to lead" é o maior fator de conversão.
 */
export async function createLead(ctx: Ctx, input: LeadInput) {
  const data = leadSchema.parse(input);
  const phoneDigits = onlyDigits(data.phone);

  const result = await db.transaction(async (tx) => {
    let companyId: string | null = null;
    if (data.company) {
      const [existing] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(and(eq(companies.orgId, ctx.orgId), isNull(companies.deletedAt), sql`lower(${companies.name}) = lower(${data.company})`))
        .limit(1);
      companyId =
        existing?.id ??
        (await tx.insert(companies).values({ orgId: ctx.orgId, name: data.company, status: "lead", source: data.source, ownerId: ctx.userId }).returning({ id: companies.id }))[0]!.id;
    }

    const dupeConds = [];
    if (data.email) dupeConds.push(sql`lower(${contacts.email}) = lower(${data.email})`);
    if (phoneDigits.length >= 8) dupeConds.push(sql`regexp_replace(coalesce(${contacts.phone}, ''), '\\D', '', 'g') = ${phoneDigits}`);
    let contactId: string;
    let duplicated = false;
    const [dupe] = dupeConds.length
      ? await tx
          .select({ id: contacts.id })
          .from(contacts)
          .where(and(eq(contacts.orgId, ctx.orgId), isNull(contacts.deletedAt), or(...dupeConds)))
          .limit(1)
      : [];
    if (dupe) {
      contactId = dupe.id;
      duplicated = true;
    } else {
      const [c] = await tx
        .insert(contacts)
        .values({
          orgId: ctx.orgId,
          companyId,
          name: data.name,
          email: data.email,
          phone: data.phone,
          position: data.position,
          source: data.source,
          ownerId: ctx.userId,
          legalBasis: data.consent ? "consent" : "legitimate_interest",
          consentAt: data.consent ? new Date() : null,
          consentSource: data.consent ? (data.consentText ?? data.source ?? "formulário") : null,
          marketingOptIn: data.consent ?? false,
          utm: data.utm,
        })
        .returning({ id: contacts.id });
      contactId = c!.id;
    }

    const { pipeline, firstStage } = await getDefaultPipeline(ctx.orgId);
    const [deal] = await tx
      .insert(deals)
      .values({
        orgId: ctx.orgId,
        pipelineId: pipeline.id,
        stageId: firstStage.id,
        title: data.company ? `${data.company} — ${data.name}` : data.name,
        companyId,
        contactId,
        ownerId: ctx.userId,
        monthlyValue: data.monthlyValue ?? 0,
        source: data.source,
      })
      .returning();

    await tx.insert(activities).values([
      {
        orgId: ctx.orgId,
        type: "system",
        subject: `Lead recebido${data.source ? ` via ${data.source}` : ""}${duplicated ? " (contato já existente)" : ""}`,
        body: data.message,
        dealId: deal!.id,
        contactId,
        companyId,
        createdBy: ctx.userId,
      },
      {
        orgId: ctx.orgId,
        type: "task",
        subject: `Primeiro contato com ${data.name}`,
        dueAt: new Date(Date.now() + 15 * 60_000),
        dealId: deal!.id,
        contactId,
        companyId,
        createdBy: ctx.userId,
        assignedTo: ctx.userId,
      },
    ]);

    return { dealId: deal!.id, contactId, companyId, duplicated };
  });

  await audit({ ...ctx, action: "lead.created", entity: "deal", entityId: result.dealId, metadata: { source: data.source, duplicated: result.duplicated } });
  dispatchEvent(ctx.orgId, "lead.created", { ...result, ...data });
  return result;
}
