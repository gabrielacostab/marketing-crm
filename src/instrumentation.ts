/** Verificações de configuração na inicialização do servidor: em produção, falha cedo em vez de rodar inseguro. */
export function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const problems: string[] = [];
  const key = process.env.APP_ENCRYPTION_KEY;
  if (!key || Buffer.from(key, "base64").length !== 32) problems.push("APP_ENCRYPTION_KEY ausente ou inválida (32 bytes em base64)");
  if (!process.env.DATABASE_URL) problems.push("DATABASE_URL ausente");
  const appUrl = process.env.APP_URL ?? "";
  if (!appUrl.startsWith("https://") && !appUrl.startsWith("http://localhost")) problems.push("APP_URL deve usar https://");
  if (!process.env.TRUSTED_IP_HEADER) console.warn("[seguranca] TRUSTED_IP_HEADER não definido — usando o último salto do X-Forwarded-For");
  if (!process.env.RESEND_API_KEY) console.warn("[seguranca] RESEND_API_KEY não definido — e-mails de recuperação de senha não serão enviados");
  if (problems.length) {
    console.error(`[seguranca] Configuração insegura:\n - ${problems.join("\n - ")}`);
    throw new Error("Configuração de produção inválida");
  }
}
