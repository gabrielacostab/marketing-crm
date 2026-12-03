import { lookup as dnsLookup } from "node:dns";
import { lookup } from "node:dns/promises";
import { Agent, fetch as undiciFetch } from "undici";
import { isIP } from "node:net";

/** Bloqueia destinos internos/reservados (SSRF): loopback, redes privadas, link-local, metadados de nuvem, CGNAT, multicast. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]!) : false;
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return true;
  const [a, b] = p as [number, number, number, number];
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

const allowPrivate = () => process.env.ALLOW_PRIVATE_WEBHOOKS === "true" && process.env.NODE_ENV !== "production";

/** Valida a URL de destino: só https (http apenas em dev), sem credenciais, e com DNS resolvendo para IP público. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && process.env.NODE_ENV !== "production")) throw new Error("Use uma URL HTTPS");
  if (url.username || url.password) throw new Error("URL não pode conter credenciais");
  if (allowPrivate()) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("Destino não permitido (rede interna)");
  return url;
}

/**
 * Agente HTTP que valida o IP no momento da conexão (fecha a brecha de DNS rebinding:
 * o nome poderia resolver para IP público na checagem e para IP interno na conexão).
 */
const guardedAgent = new Agent({
  connect: {
    lookup(hostname, options, cb) {
      dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return cb(err, "", 4);
        const list = (Array.isArray(addresses) ? addresses : [{ address: addresses as unknown as string, family: 4 }]) as { address: string; family: number }[];
        const bad = !allowPrivate() && list.some((a) => isPrivateAddress(a.address));
        if (bad || !list.length) return cb(new Error("Destino não permitido (rede interna)"), "", 4);
        if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: typeof list) => void)(null, list);
        cb(null, list[0]!.address, list[0]!.family);
      });
    },
  },
});

/** fetch para destinos de terceiros: valida URL e IP (na conexão), não segue redirecionamentos e tem timeout. */
export async function safeFetch(raw: string, init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}) {
  const url = await assertPublicUrl(raw);
  return undiciFetch(url, {
    method: init.method,
    headers: init.headers,
    body: init.body,
    redirect: "manual",
    dispatcher: guardedAgent,
    signal: AbortSignal.timeout(init.timeoutMs ?? 8000),
  });
}
