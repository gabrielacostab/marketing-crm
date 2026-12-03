import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { hmacSha256, safeEqual } from "@/lib/crypto";
import { createLead } from "@/server/leads";

/**
 * Webhook do Meta Lead Ads (Facebook/Instagram).
 * Configure no app da Meta: URL = {APP_URL}/api/integrations/meta, token = META_VERIFY_TOKEN, campo "leadgen".
 */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const expected = process.env.META_VERIFY_TOKEN;
  if (expected && p.get("hub.mode") === "subscribe" && safeEqual(p.get("hub.verify_token") ?? "", expected)) {
    return new Response(p.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

type FieldData = { name: string; values: string[] }[];

export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > 256_000) return new Response("Payload grande demais", { status: 413 });
  const raw = await req.text();
  const secret = process.env.META_APP_SECRET;
  // Sem segredo configurado a integração fica desligada: nunca aceitamos chamadas não assinadas.
  if (!secret) return new Response("Integração não configurada", { status: 503 });
  const sig = req.headers.get("x-hub-signature-256") ?? "";
  if (!safeEqual(sig, `sha256=${hmacSha256(secret, raw)}`)) return new Response("Assinatura inválida", { status: 401 });
  const token = process.env.META_PAGE_ACCESS_TOKEN;
  const slug = process.env.META_DEFAULT_ORG_SLUG;
  if (!slug) return new Response("Integração não configurada", { status: 503 });
  const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug)).limit(1);
  if (!org) return new Response("ok");

  let payload: { entry?: { changes?: { field: string; value: { leadgen_id?: string; form_id?: string; ad_id?: string } }[] }[] };
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }
  const leadIds = (payload.entry ?? []).flatMap((e) => (e.changes ?? []).filter((c) => c.field === "leadgen").map((c) => c.value));

  for (const v of leadIds.slice(0, 50)) {
    if (!v.leadgen_id || !/^\d{5,25}$/.test(v.leadgen_id)) continue;
    if (!v.leadgen_id || !token) continue;
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(v.leadgen_id)}?access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const lead = (await res.json()) as { field_data?: FieldData };
      const get = (...names: string[]) => lead.field_data?.find((f) => names.includes(f.name))?.values?.[0];
      await createLead(
        { orgId: org.id, userId: null, actor: "integração:meta" },
        {
          name: get("full_name", "nome_completo", "first_name") ?? "Lead Meta Ads",
          email: get("email"),
          phone: get("phone_number", "telefone"),
          company: get("company_name", "empresa"),
          source: "Meta Ads",
          consent: true, // formulário nativo do Meta exibe aviso de privacidade
          consentText: `Formulário Meta Lead Ads ${v.form_id ?? ""}`.trim(),
          utm: { utm_source: "facebook", ...(v.ad_id ? { utm_content: v.ad_id } : {}) },
        },
      );
    } catch (e) {
      console.error("[meta] falha ao importar lead", e);
    }
  }
  return new Response("ok");
}
