import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { apiKeys } from "@/db/schema";
import { sha256 } from "./crypto";
import { rateLimit } from "./rate-limit";
import type { Ctx } from "@/server/context";

export const API_SCOPES = ["leads:write", "crm:read"] as const;

/** Mesmo critério de IP confiável usado nas páginas (ver lib/auth.ts). */
export function clientIpFrom(req: Request) {
  const trusted = process.env.TRUSTED_IP_HEADER;
  if (trusted) return req.headers.get(trusted)?.trim() || "desconhecido";
  return req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean).at(-1) || req.headers.get("x-real-ip") || "local";
}

export function apiError(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

/** Autentica "Authorization: Bearer pl_live_…". A chave é guardada apenas como hash SHA-256. */
export async function authenticateApi(req: Request, scope: (typeof API_SCOPES)[number]): Promise<Ctx | NextResponse> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : req.headers.get("x-api-key") ?? "";
  const ip = clientIpFrom(req);
  if (!rateLimit(`api-ip:${ip}`, 300, 60_000)) return apiError(429, "Limite de requisições excedido");
  if (!token.startsWith("pl_") || token.length > 80) return apiError(401, "Chave de API ausente ou inválida");
  if (!rateLimit(`api:${token.slice(0, 16)}`, 120, 60_000)) return apiError(429, "Limite de requisições excedido (120/min)");
  const [key] = await db.select().from(apiKeys).where(and(eq(apiKeys.keyHash, sha256(token)), isNull(apiKeys.revokedAt))).limit(1);
  if (!key) return apiError(401, "Chave de API inválida ou revogada");
  if (!key.scopes.includes(scope)) return apiError(403, `Chave sem permissão: ${scope}`);
  void db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, key.id)).catch(() => {});
  return { orgId: key.orgId, userId: null, actor: `api:${key.name}`, ip };
}

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, x-api-key",
};
