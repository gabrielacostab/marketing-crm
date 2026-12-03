import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, authenticateApi, CORS } from "@/lib/api-auth";
import { parseMoney } from "@/lib/format";
import { rateLimit } from "@/lib/rate-limit";
import { createLead } from "@/server/leads";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * POST /api/v1/leads — entrada de leads de sites, landing pages, Zapier/Make, RD Station, Meta etc.
 * Aceita JSON ou form-urlencoded. Campos: name*, email, phone, company, position, source, message,
 * monthly_value, consent (true/false), utm_source/utm_medium/utm_campaign/utm_content/utm_term.
 */
export async function POST(req: Request) {
  const auth = await authenticateApi(req, "leads:write");
  if (auth instanceof NextResponse) return auth;
  if (Number(req.headers.get("content-length") ?? 0) > 64_000) return apiError(413, "Payload grande demais (máx. 64 KB)");
  // Chaves de formulários públicos ficam expostas no HTML: limite por IP evita inundação de leads falsos.
  if (!rateLimit(`leads-ip:${auth.orgId}:${auth.ip ?? "?"}`, 20, 60_000)) return apiError(429, "Muitas requisições deste IP");

  let body: Record<string, unknown>;
  try {
    const type = req.headers.get("content-type") ?? "";
    body = type.includes("application/json") ? await req.json() : Object.fromEntries((await req.formData()).entries());
  } catch {
    return apiError(400, "Corpo da requisição inválido");
  }
  // Honeypot anti-robô: campo invisível no formulário que humanos deixam vazio.
  if (body.website_url || body._gotcha) return NextResponse.json({ ok: true }, { status: 201, headers: CORS });
  const s = (k: string) => (body[k] == null || body[k] === "" ? undefined : String(body[k]));
  const utm = Object.fromEntries(["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].filter((k) => s(k)).map((k) => [k, s(k)!]));
  try {
    const result = await createLead(auth, {
      name: s("name") ?? s("nome") ?? "",
      email: s("email"),
      phone: s("phone") ?? s("telefone") ?? s("whatsapp"),
      company: s("company") ?? s("empresa"),
      position: s("position") ?? s("cargo"),
      source: s("source") ?? s("origem") ?? utm.utm_source ?? "API",
      message: s("message") ?? s("mensagem"),
      monthlyValue: s("monthly_value") ? parseMoney(s("monthly_value")) : undefined,
      consent: ["true", "1", "on", "sim", "yes"].includes(String(body.consent ?? body.consentimento ?? "").toLowerCase()),
      consentText: s("consent_text"),
      utm: Object.keys(utm).length ? utm : undefined,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201, headers: CORS });
  } catch (e) {
    if (e instanceof z.ZodError) return NextResponse.json({ error: "Validação falhou", issues: e.issues.map((i) => ({ field: i.path.join("."), message: i.message })) }, { status: 422, headers: CORS });
    console.error(e);
    return apiError(500, "Erro interno");
  }
}
