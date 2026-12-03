import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, hmacSha256, safeEqual } from "@/lib/crypto";
import { isPrivateAddress, assertPublicUrl } from "@/lib/net";
import { passwordIssue } from "@/lib/password";
import { can, type Role } from "@/lib/permissions";
import { safeNext } from "@/lib/redirect";
import { decrypt, encrypt } from "@/lib/secure";
import { base32Encode, generateRecoveryCodes, totpAt, verifyTotp } from "@/lib/totp";
import { toCsv } from "@/lib/csv";

describe("senhas", () => {
  it("scrypt verifica a senha certa e rejeita a errada", async () => {
    const h = await hashPassword("Cafe-Lua-Prisma-42");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("Cafe-Lua-Prisma-42", h)).toBe(true);
    expect(await verifyPassword("cafe-lua-prisma-42", h)).toBe(false);
  });
  it("hashes diferentes para a mesma senha (salt)", async () => {
    expect(await hashPassword("x1234567890")).not.toBe(await hashPassword("x1234567890"));
  });
  it("política de senha", () => {
    expect(passwordIssue("curta1")).toMatch(/10/);
    expect(passwordIssue("somenteletras")).toMatch(/letras e números/);
    expect(passwordIssue("1234567890")).not.toBeNull();
    expect(passwordIssue("marina2026abc", { email: "marina@x.com" })).toMatch(/e-mail/);
    expect(passwordIssue("Cafe-Lua-Prisma-42", { email: "ana@x.com", name: "Ana Souza" })).toBeNull();
  });
});

describe("2FA (TOTP — RFC 6238)", () => {
  // Vetor oficial da RFC 6238 (SHA1, segredo ASCII "12345678901234567890")
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  it("bate com os vetores da RFC", () => {
    expect(totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpAt(secret, Math.floor(2000000000 / 30))).toBe("279037");
  });
  it("aceita ±1 janela e rejeita reuso (anti-replay)", () => {
    const now = 1111111109 * 1000;
    const step = Math.floor(1111111109 / 30);
    expect(verifyTotp(secret, "081804", null, now)).toBe(step);
    expect(verifyTotp(secret, "081804", step, now)).toBeNull();
    expect(verifyTotp(secret, totpAt(secret, step + 1), null, now)).toBe(step + 1);
    expect(verifyTotp(secret, totpAt(secret, step + 3), null, now)).toBeNull();
    expect(verifyTotp(secret, "abc123", null, now)).toBeNull();
  });
  it("gera 10 códigos de recuperação únicos", () => {
    const c = generateRecoveryCodes();
    expect(c).toHaveLength(10);
    expect(new Set(c).size).toBe(10);
    c.forEach((x) => expect(x).toMatch(/^[a-z2-7]{4}-[a-z2-7]{4}$/));
  });
});

describe("criptografia de segredos (AES-256-GCM)", () => {
  it("cifra e decifra", () => {
    const e = encrypt("segredo-123");
    expect(e.startsWith("v1.")).toBe(true);
    expect(e).not.toContain("segredo");
    expect(decrypt(e)).toBe("segredo-123");
  });
  it("IV aleatório: mesmo texto gera cifras diferentes", () => {
    expect(encrypt("a")).not.toBe(encrypt("a"));
  });
  it("detecta adulteração", () => {
    const [v, iv, tag, data] = encrypt("valor").split(".");
    const flipped = data!.slice(0, -1) + (data!.endsWith("A") ? "B" : "A");
    expect(() => decrypt([v, iv, tag, flipped].join("."))).toThrow();
  });
});

describe("open redirect", () => {
  it.each([
    ["/pipeline", "/pipeline"],
    ["/companies?status=active", "/companies?status=active"],
    ["//evil.com", "/dashboard"],
    ["/\\evil.com", "/dashboard"],
    ["https://evil.com", "/dashboard"],
    ["javascript:alert(1)", "/dashboard"],
    ["/%0d%0aSet-Cookie:x", "/%0d%0aSet-Cookie:x"],
    ["/\tevil", "/dashboard"],
    [undefined, "/dashboard"],
  ])("%s → %s", (input, out) => expect(safeNext(input)).toBe(out));
});

describe("SSRF", () => {
  it.each(["127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"])(
    "bloqueia %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each(["8.8.8.8", "200.147.67.142", "2606:4700::1111"])("permite %s", (ip) => expect(isPrivateAddress(ip)).toBe(false));
  it("rejeita URL com IP interno, credenciais ou esquema não http", async () => {
    await expect(assertPublicUrl("https://169.254.169.254/latest/meta-data")).rejects.toThrow();
    await expect(assertPublicUrl("https://user:pass@8.8.8.8/")).rejects.toThrow();
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(assertPublicUrl("https://8.8.8.8/hook")).resolves.toBeInstanceOf(URL);
  });
});

describe("RBAC", () => {
  const roles: Role[] = ["owner", "admin", "manager", "sales", "finance", "viewer"];
  it("só gestores exportam/importam a base", () => {
    expect(roles.filter((r) => can(r, "data:export"))).toEqual(["owner", "admin", "manager"]);
    expect(roles.filter((r) => can(r, "data:import"))).toEqual(["owner", "admin", "manager"]);
  });
  it("vendedor não acessa financeiro nem configurações", () => {
    expect(can("sales", "finance:read")).toBe(false);
    expect(can("sales", "settings:manage")).toBe(false);
    expect(can("viewer", "crm:write")).toBe(false);
  });
});

describe("utilitários", () => {
  it("HMAC e comparação em tempo constante", () => {
    expect(hmacSha256("k", "x")).toHaveLength(64);
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
  it("CSV neutraliza injeção de fórmulas", () => {
    const out = toCsv(["a"], [["=HYPERLINK(\"http://x\")"], ["+1"], ["@SUM(1)"], ["normal"]]);
    expect(out).toContain("'=HYPERLINK");
    expect(out).toContain("'+1");
    expect(out).toContain("'@SUM");
  });
});
