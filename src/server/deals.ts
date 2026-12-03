import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contracts, deals, stages } from "@/db/schema";
import { audit } from "@/lib/audit";
import { todayISO } from "@/lib/format";
import { dispatchEvent } from "@/lib/webhooks";
import type { Ctx } from "./context";

/** Checklist de onboarding criado automaticamente quando um negócio é ganho. */
const ONBOARDING_TASKS: { subject: string; inDays: number }[] = [
  { subject: "Reunião de kickoff com o cliente", inDays: 2 },
  { subject: "Coletar acessos (Business Manager, Google Ads, site, CRM do cliente)", inDays: 3 },
  { subject: "Configurar campanhas e rastreamento de conversões", inDays: 7 },
  { subject: "Primeiro relatório de resultados", inDays: 30 },
];

/**
 * Move uma oportunidade de estágio. Ao entrar num estágio "ganho":
 *  - empresa vira cliente ativo,
 *  - contrato recorrente é criado a partir dos valores do negócio,
 *  - checklist de onboarding é gerado para o responsável.
 */
export async function moveDeal(ctx: Ctx, dealId: string, stageId: string, opts: { lostReason?: string } = {}) {
  const result = await db.transaction(async (tx) => {
    const [deal] = await tx.select().from(deals).where(and(eq(deals.id, dealId), eq(deals.orgId, ctx.orgId))).limit(1);
    const [stage] = await tx.select().from(stages).where(and(eq(stages.id, stageId), eq(stages.orgId, ctx.orgId))).limit(1);
    if (!deal || !stage || stage.pipelineId !== deal.pipelineId) throw new Error("Oportunidade ou estágio inválido");
    if (deal.stageId === stage.id) return { deal, stage, changed: false, contractId: null as string | null };

    const status = stage.type;
    await tx
      .update(deals)
      .set({
        stageId: stage.id,
        status,
        stageChangedAt: new Date(),
        closedAt: status === "open" ? null : new Date(),
        lostReason: status === "lost" ? (opts.lostReason ?? deal.lostReason) : null,
      })
      .where(eq(deals.id, deal.id));

    await tx.insert(activities).values({
      orgId: ctx.orgId,
      type: "system",
      subject: `Movido para "${stage.name}"${status === "lost" && opts.lostReason ? ` — motivo: ${opts.lostReason}` : ""}`,
      dealId: deal.id,
      companyId: deal.companyId,
      contactId: deal.contactId,
      createdBy: ctx.userId,
    });

    let contractId: string | null = null;
    if (status === "won" && deal.status !== "won" && deal.companyId) {
      const today = todayISO();
      const [company] = await tx.select().from(companies).where(eq(companies.id, deal.companyId));
      await tx
        .update(companies)
        .set({ status: "active", clientSince: company?.clientSince ?? today, churnedAt: null })
        .where(eq(companies.id, deal.companyId));

      if (deal.monthlyValue > 0 || deal.setupValue > 0) {
        const [contract] = await tx
          .insert(contracts)
          .values({
            orgId: ctx.orgId,
            companyId: deal.companyId,
            dealId: deal.id,
            title: deal.title,
            monthlyValue: deal.monthlyValue,
            setupValue: deal.setupValue,
            startDate: today,
            billingDay: 10,
          })
          .returning({ id: contracts.id });
        contractId = contract!.id;
      }

      const owner = deal.ownerId ?? ctx.userId;
      await tx.insert(activities).values(
        ONBOARDING_TASKS.map((t) => ({
          orgId: ctx.orgId,
          type: "task" as const,
          subject: `[Onboarding] ${t.subject}`,
          dueAt: new Date(Date.now() + t.inDays * 86_400_000),
          companyId: deal.companyId,
          dealId: deal.id,
          createdBy: ctx.userId,
          assignedTo: owner,
        })),
      );
    }
    return { deal, stage, changed: true, contractId };
  });

  if (result.changed) {
    const event = result.stage.type === "won" ? "deal.won" : result.stage.type === "lost" ? "deal.lost" : null;
    await audit({ ...ctx, action: "deal.stage_changed", entity: "deal", entityId: dealId, metadata: { to: result.stage.name } });
    if (event) dispatchEvent(ctx.orgId, event, { dealId, title: result.deal.title, monthlyValue: result.deal.monthlyValue, contractId: result.contractId });
  }
  return result;
}
