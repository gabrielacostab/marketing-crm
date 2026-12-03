import { and, asc, eq, ilike, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { companies, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { csvResponse, money, toCsv } from "@/lib/csv";
import { can } from "@/lib/permissions";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  if (!can(user.role, "data:export") || user.mustChangePassword || (user.orgRequiresMfa && !user.mfaEnabled)) return new Response("Não autorizado", { status: 403 });
  const p = new URL(req.url).searchParams;
  const conds: SQL[] = [eq(companies.orgId, user.orgId), isNull(companies.deletedAt)];
  const status = p.get("status");
  if (status) conds.push(sql`${companies.status} = ${status}`);
  if (p.get("q")) conds.push(ilike(companies.name, `%${p.get("q")}%`));
  const rows = await db
    .select({ c: companies, owner: users.name, mrr: sql<number>`(select coalesce(sum(monthly_value),0) from contracts k where k.company_id = ${companies.id} and k.status='active')`.mapWith(Number) })
    .from(companies).leftJoin(users, eq(users.id, companies.ownerId)).where(and(...conds)).orderBy(asc(companies.name));
  await audit({ orgId: user.orgId, userId: user.id, actor: user.name, action: "export.companies", entity: "company", metadata: { count: rows.length } });
  return csvResponse("empresas.csv", toCsv(
    ["Nome", "CNPJ/CPF", "Status", "Segmento", "Cidade", "UF", "E-mail", "Telefone", "Origem", "Responsável", "MRR (R$)", "Cliente desde", "Tags"],
    rows.map(({ c, owner, mrr }) => [c.name, c.document, c.status, c.segment, c.city, c.state, c.email, c.phone, c.source, owner, money(mrr), c.clientSince, c.tags.join(", ")]),
  ));
}
