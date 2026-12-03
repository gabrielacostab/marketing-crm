import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { companies, contacts, contracts } from "@/db/schema";
import { audit } from "@/lib/audit";
import { onlyDigits, parseMoney, todayISO } from "@/lib/format";
import type { Ctx } from "./context";

export const IMPORT_MAX_ROWS = 5000;

export const IMPORT_FIELDS = {
  name: "Empresa / Razão social *",
  document: "CNPJ / CPF",
  segment: "Segmento",
  city: "Cidade",
  state: "UF",
  email: "E-mail da empresa",
  phone: "Telefone / WhatsApp",
  website: "Site",
  status: "Status",
  source: "Origem",
  contactName: "Nome do contato",
  contactEmail: "E-mail do contato",
  contactPhone: "Telefone do contato",
  contactPosition: "Cargo do contato",
  monthlyValue: "Mensalidade (R$)",
  clientSince: "Cliente desde",
  billingDay: "Dia de vencimento",
  service: "Serviço contratado",
  notes: "Observações",
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;
export type ImportRow = Partial<Record<ImportField, string>>;

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v.replace(/[\u0000-\u001f]/g, " ") : undefined));
const rowSchema = z.object({
  name: z.string().trim().min(2, "nome da empresa obrigatório").max(200),
  document: text(30),
  segment: text(80),
  city: text(80),
  state: text(30),
  email: text(200),
  phone: text(40),
  website: text(200),
  status: text(40),
  source: text(80),
  contactName: text(200),
  contactEmail: text(200),
  contactPhone: text(40),
  contactPosition: text(120),
  monthlyValue: text(30),
  clientSince: text(20),
  billingDay: text(5),
  service: text(200),
  notes: text(5000),
});

const UF = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const emailOk = (v?: string) => (v && z.email().safeParse(v).success ? v.toLowerCase() : undefined);

export function mapStatus(v?: string): "lead" | "prospect" | "active" | "paused" | "churned" | null {
  const s = (v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  if (!s) return null;
  // ordem importa: "inativo" contém "ativo", então cancelado é testado antes de ativo
  if (/(cancelad|inativ|churn|encerrad|perdid|rescind)/.test(s)) return "churned";
  if (/(pausad|suspens|paused|congelad)/.test(s)) return "paused";
  if (/(prospect|negocia|proposta|oportunidade)/.test(s)) return "prospect";
  if (/(ativ|cliente|active|em dia|vigente)/.test(s)) return "active";
  if (/(lead|novo|contato inicial)/.test(s)) return "lead";
  return null;
}

/** Aceita dd/mm/aaaa, dd-mm-aaaa e aaaa-mm-dd. */
export function parseDateBR(v?: string): string | null {
  if (!v) return null;
  let m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  let y: number, mo: number, d: number;
  if (m) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/))) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1990 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}

export type ImportReport = {
  created: number;
  updated: number;
  skipped: number;
  contacts: number;
  contractsCreated: number;
  errors: { line: number; message: string }[];
};

/**
 * Importa empresas (e opcionalmente contato e contrato) para a organização da sessão.
 * Deduplicação: CNPJ/CPF (dígitos) ou nome igual (sem diferenciar maiúsculas). Em duplicados,
 * só preenche campos vazios — nunca sobrescreve dados existentes. Tudo numa única transação.
 */
export async function importCompanies(ctx: Ctx, rawRows: unknown, opts: { createContracts: boolean; dryRun: boolean }): Promise<ImportReport> {
  const list = z.array(z.record(z.string(), z.string().max(10_000))).max(IMPORT_MAX_ROWS).parse(rawRows);
  const report: ImportReport = { created: 0, updated: 0, skipped: 0, contacts: 0, contractsCreated: 0, errors: [] };
  const today = todayISO();

  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: companies.id, name: companies.name, document: companies.document, segment: companies.segment, city: companies.city, state: companies.state, email: companies.email, phone: companies.phone, website: companies.website, source: companies.source, clientSince: companies.clientSince })
      .from(companies)
      .where(and(eq(companies.orgId, ctx.orgId), isNull(companies.deletedAt)));
    const byDoc = new Map(existing.filter((c) => onlyDigits(c.document).length >= 11).map((c) => [onlyDigits(c.document), c]));
    const byName = new Map(existing.map((c) => [c.name.toLowerCase().trim(), c]));
    const activeContracts = new Set(
      (await tx.select({ companyId: contracts.companyId }).from(contracts).where(and(eq(contracts.orgId, ctx.orgId), inArray(contracts.status, ["active", "paused"])))).map((r) => r.companyId),
    );
    const seenInFile = new Set<string>();

    for (const [i, raw] of list.entries()) {
      const line = i + 2; // linha 1 = cabeçalho
      const parsed = rowSchema.safeParse(raw);
      if (!parsed.success) {
        report.errors.push({ line, message: parsed.error.issues[0]?.message ?? "linha inválida" });
        continue;
      }
      const r = parsed.data;
      const doc = onlyDigits(r.document);
      if (r.document && doc.length !== 11 && doc.length !== 14) {
        report.errors.push({ line, message: `CNPJ/CPF inválido: ${r.document}` });
        continue;
      }
      const key = doc || r.name.toLowerCase();
      if (seenInFile.has(key)) {
        report.skipped++;
        report.errors.push({ line, message: `duplicada no arquivo (${r.name})` });
        continue;
      }
      seenInFile.add(key);

      const status = mapStatus(r.status) ?? (parseMoney(r.monthlyValue) > 0 ? "active" : "lead");
      const state = r.state?.toUpperCase().slice(0, 2);
      const clientSince = parseDateBR(r.clientSince) ?? (status === "active" ? today : null);
      if (r.clientSince && !parseDateBR(r.clientSince)) report.errors.push({ line, message: `data "${r.clientSince}" ignorada (use dd/mm/aaaa)` });
      const values = {
        name: r.name,
        document: r.document ?? null,
        segment: r.segment ?? null,
        city: r.city ?? null,
        state: state && UF.has(state) ? state : null,
        email: emailOk(r.email) ?? null,
        phone: r.phone ?? null,
        website: r.website ?? null,
        source: r.source ?? "Importação",
      };

      const match = (doc && byDoc.get(doc)) || byName.get(r.name.toLowerCase().trim());
      let companyId: string;
      if (match) {
        // preenche apenas campos vazios
        const patch = Object.fromEntries(Object.entries(values).filter(([k, v]) => v && !(match as Record<string, unknown>)[k]));
        if (!match.clientSince && clientSince && status === "active") Object.assign(patch, { clientSince });
        if (Object.keys(patch).length) {
          if (!opts.dryRun) await tx.update(companies).set(patch).where(eq(companies.id, match.id));
          report.updated++;
        } else report.skipped++;
        companyId = match.id;
      } else {
        if (opts.dryRun) companyId = `novo-${i}`;
        else {
          const [row] = await tx
            .insert(companies)
            .values({ ...values, orgId: ctx.orgId, status, ownerId: ctx.userId, clientSince, churnedAt: status === "churned" ? today : null, notes: r.notes ?? null, tags: ["importado"] })
            .returning({ id: companies.id });
          companyId = row!.id;
        }
        report.created++;
        const ref = { ...values, id: companyId, clientSince };
        byName.set(r.name.toLowerCase().trim(), ref);
        if (doc) byDoc.set(doc, ref);
      }

      if (r.contactName || r.contactEmail) {
        const cEmail = emailOk(r.contactEmail);
        const [dupe] = cEmail && !companyId.startsWith("novo-")
          ? await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.orgId, ctx.orgId), sql`lower(${contacts.email}) = ${cEmail}`)).limit(1)
          : [];
        if (!dupe) {
          if (!opts.dryRun)
            await tx.insert(contacts).values({
              orgId: ctx.orgId,
              companyId,
              name: r.contactName ?? cEmail!,
              email: cEmail ?? null,
              phone: r.contactPhone ?? null,
              position: r.contactPosition ?? null,
              source: "Importação",
              ownerId: ctx.userId,
              // clientes ativos: execução de contrato; demais: legítimo interesse (revise conforme a origem dos dados)
              legalBasis: status === "active" || status === "paused" ? "contract" : "legitimate_interest",
            });
          report.contacts++;
        }
      }

      const mrr = parseMoney(r.monthlyValue);
      if (opts.createContracts && mrr > 0 && (status === "active" || status === "paused") && !activeContracts.has(companyId)) {
        const day = Math.min(28, Math.max(1, Number(r.billingDay) || 10));
        if (!opts.dryRun)
          await tx.insert(contracts).values({
            orgId: ctx.orgId,
            companyId,
            title: r.service ?? "Serviços contratados",
            monthlyValue: mrr,
            billingDay: day,
            startDate: clientSince ?? today,
            status: status === "paused" ? "paused" : "active",
          });
        activeContracts.add(companyId);
        report.contractsCreated++;
      }
    }
  });

  if (!opts.dryRun) {
    await audit({ ...ctx, action: "import.companies", entity: "company", metadata: { rows: list.length, created: report.created, updated: report.updated, contracts: report.contractsCreated, errors: report.errors.length } });
  }
  return report;
}
