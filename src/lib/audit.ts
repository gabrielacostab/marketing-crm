import { db } from "@/db";
import { auditLogs } from "@/db/schema";

type AuditInput = {
  orgId: string;
  userId?: string | null;
  actor: string;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
};

/** Trilha de auditoria imutável (quem fez o quê, quando e de onde) — exigência de boas práticas LGPD. */
export async function audit(entry: AuditInput) {
  try {
    await db.insert(auditLogs).values(entry);
  } catch (e) {
    console.error("[audit] falha ao registrar", e);
  }
}
