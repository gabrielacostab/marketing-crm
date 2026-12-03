import { and, eq, lte, ne, or, isNull, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contracts, invoices } from "@/db/schema";
import { audit } from "@/lib/audit";
import { todayISO } from "@/lib/format";
import { dispatchEvent } from "@/lib/webhooks";
import type { Ctx } from "./context";

function lastDayOfMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

/**
 * Gera as cobranças do mês para todos os contratos ativos.
 * Idempotente: índice único (contrato, competência) impede cobrança em duplicidade.
 */
export async function generateMonthlyInvoices(ctx: Ctx, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Competência inválida");
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(lastDayOfMonth(month)).padStart(2, "0")}`;

  const active = await db
    .select()
    .from(contracts)
    .where(
      and(
        eq(contracts.orgId, ctx.orgId),
        eq(contracts.status, "active"),
        lte(contracts.startDate, monthEnd),
        or(isNull(contracts.endDate), gte(contracts.endDate, monthStart)),
      ),
    );

  const rows = active
    .map((c) => {
      const isFirstMonth = c.startDate.slice(0, 7) === month;
      const amount = c.monthlyValue + (isFirstMonth ? c.setupValue : 0);
      const day = Math.min(c.billingDay, lastDayOfMonth(month));
      return {
        orgId: ctx.orgId,
        companyId: c.companyId,
        contractId: c.id,
        competence: month,
        description: `${c.title} — ${month.split("-").reverse().join("/")}${isFirstMonth && c.setupValue ? " (inclui implantação)" : ""}`,
        amount,
        dueDate: `${month}-${String(day).padStart(2, "0")}`,
      };
    })
    .filter((r) => r.amount > 0);

  const created = rows.length
    ? await db.insert(invoices).values(rows).onConflictDoNothing().returning({ id: invoices.id })
    : [];
  await audit({ ...ctx, action: "invoices.generated", entity: "invoice", metadata: { month, created: created.length } });
  return { created: created.length, eligible: rows.length };
}

export async function markInvoicePaid(ctx: Ctx, invoiceId: string, paidAt: string, method: string | null, paidAmount?: number) {
  const [inv] = await db
    .update(invoices)
    .set({ status: "paid", paidAt, paymentMethod: method, paidAmount: paidAmount ?? sql`${invoices.amount}` })
    .where(and(eq(invoices.id, invoiceId), eq(invoices.orgId, ctx.orgId), ne(invoices.status, "cancelled")))
    .returning();
  if (!inv) throw new Error("Cobrança não encontrada");
  await audit({ ...ctx, action: "invoice.paid", entity: "invoice", entityId: invoiceId, metadata: { paidAt, method } });
  dispatchEvent(ctx.orgId, "invoice.paid", { invoiceId, companyId: inv.companyId, amount: inv.paidAmount });
  return inv;
}

/** Cancela contrato; se o cliente não tiver outro contrato ativo, marca churn. */
export async function cancelContract(ctx: Ctx, contractId: string, reason: string) {
  const today = todayISO();
  const res = await db.transaction(async (tx) => {
    const [c] = await tx
      .update(contracts)
      .set({ status: "cancelled", cancelledAt: today, endDate: today, cancelReason: reason })
      .where(and(eq(contracts.id, contractId), eq(contracts.orgId, ctx.orgId)))
      .returning();
    if (!c) throw new Error("Contrato não encontrado");
    // cancela cobranças futuras ainda pendentes
    await tx
      .update(invoices)
      .set({ status: "cancelled" })
      .where(and(eq(invoices.contractId, c.id), eq(invoices.status, "pending"), sql`${invoices.dueDate} > ${today}`));
    const [{ n }] = (await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(contracts)
      .where(and(eq(contracts.companyId, c.companyId), eq(contracts.status, "active")))) as [{ n: number }];
    const churned = n === 0;
    if (churned) await tx.update(companies).set({ status: "churned", churnedAt: today }).where(eq(companies.id, c.companyId));
    await tx.insert(activities).values({
      orgId: ctx.orgId,
      type: "system",
      subject: `Contrato "${c.title}" cancelado — ${reason}`,
      companyId: c.companyId,
      createdBy: ctx.userId,
    });
    return { contract: c, churned };
  });
  await audit({ ...ctx, action: "contract.cancelled", entity: "contract", entityId: contractId, metadata: { reason } });
  if (res.churned) dispatchEvent(ctx.orgId, "company.churned", { companyId: res.contract.companyId, reason });
  return res;
}
