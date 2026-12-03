import { z } from "zod";

// Senhas mais usadas no Brasil e no mundo (amostra) — rejeitadas mesmo que cumpram o tamanho.
const COMMON = new Set([
  "1234567890", "12345678910", "123456789a", "senha12345", "senha123456", "password123", "qwerty1234", "abc1234567",
  "brasil2024", "brasil2025", "brasil2026", "mudar12345", "admin12345", "proleads123", "proleads2026", "iloveyou12",
]);

/** Política: 10+ caracteres, letras e números, não comum, não contém o próprio e-mail/nome. */
export function passwordIssue(pw: string, ctx: { email?: string; name?: string } = {}): string | null {
  if (pw.length < 10) return "use no mínimo 10 caracteres";
  if (pw.length > 200) return "senha longa demais";
  if (!/[a-z]/i.test(pw) || !/\d/.test(pw)) return "combine letras e números";
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) return "essa senha é muito comum";
  if (/^(.)\1+$/.test(pw)) return "evite caracteres repetidos";
  const local = ctx.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) return "não use seu e-mail na senha";
  const first = ctx.name?.split(" ")[0]?.toLowerCase();
  if (first && first.length >= 4 && lower.includes(first)) return "não use seu nome na senha";
  return null;
}

export const emailSchema = z.email().max(200);
