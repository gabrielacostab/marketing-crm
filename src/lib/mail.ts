import "server-only";
import { APP_NAME } from "./brand";

/**
 * Envio de e-mail transacional. Produção: Resend (RESEND_API_KEY + MAIL_FROM com domínio verificado,
 * SPF/DKIM/DMARC configurados). Desenvolvimento sem chave: imprime no console do servidor.
 */
export async function sendMail(to: string, subject: string, text: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === "production") {
      console.error("[mail] RESEND_API_KEY ausente — e-mail não enviado:", subject);
      return false;
    }
    console.log(`\n[mail:dev] Para: ${to}\nAssunto: ${subject}\n${text}\n`);
    return true;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.MAIL_FROM ?? `${APP_NAME} <no-reply@example.com>`, to: [to], subject, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) console.error("[mail] falha no envio", res.status);
  return res.ok;
}
