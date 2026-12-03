/** Aceita apenas caminhos internos (bloqueia open redirect como //evil.com, /\evil.com e esquemas). */
export function safeNext(next: unknown, fallback = "/dashboard") {
  const v = typeof next === "string" ? next : "";
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\") || /[\u0000-\u001f]/.test(v)) return fallback;
  try {
    const u = new URL(v, "http://local.invalid");
    return u.origin === "http://local.invalid" ? u.pathname + u.search : fallback;
  } catch {
    return fallback;
  }
}
