import { and, arrayContains, eq } from "drizzle-orm";
import { db } from "@/db";
import { webhooks } from "@/db/schema";
import { hmacSha256 } from "./crypto";

export const WEBHOOK_EVENTS = [
  "lead.created",
  "deal.won",
  "deal.lost",
  "company.churned",
  "invoice.paid",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/**
 * Dispara webhooks de saída assinados com HMAC-SHA256 (header X-Proleads-Signature).
 * Não bloqueia a requisição do usuário: roda em segundo plano com timeout.
 */
export function dispatchEvent(orgId: string, event: WebhookEvent, data: unknown) {
  void (async () => {
    const hooks = await db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.orgId, orgId), eq(webhooks.active, true), arrayContains(webhooks.events, [event])));
    await Promise.all(
      hooks.map(async (hook) => {
        const body = JSON.stringify({ event, sentAt: new Date().toISOString(), data });
        let status = 0;
        try {
          const res = await fetch(hook.url, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-proleads-event": event,
              "x-proleads-signature": `sha256=${hmacSha256(hook.secret, body)}`,
            },
            body,
            signal: AbortSignal.timeout(8000),
          });
          status = res.status;
        } catch {
          status = 0;
        }
        await db.update(webhooks).set({ lastStatus: status, lastDeliveryAt: new Date() }).where(eq(webhooks.id, hook.id));
      }),
    );
  })().catch((e) => console.error("[webhooks]", e));
}
