/**
 * Gera um único script SQL para instalar o CRM num projeto Supabase pelo SQL Editor do painel
 * (sem token de API). Inclui: migrações do Drizzle (registradas para o `db:migrate` futuro),
 * bloqueio da API pública da Supabase, usuário de banco dedicado e organização + administrador.
 *
 * Uso (segredos só por variável de ambiente, nunca no código):
 *   APP_DB_PASSWORD=... ADMIN_EMAIL=... ADMIN_TEMP_PASSWORD=... ORG_NAME="Minha Empresa" \
 *   npx tsx scripts/supabase-setup-sql.ts > setup.sql
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { hashPassword } from "../src/lib/crypto";

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Defina ${k}`);
  return v;
};
/**
 * Limpeza prévia: permite rodar o script de novo após uma execução parcial ou completa.
 * Só remove objetos do próprio CRM e se recusa a continuar se já houver clientes cadastrados.
 */
const TABLES = ["activities", "api_keys", "audit_logs", "auth_tokens", "companies", "contacts", "contracts", "data_requests", "deals", "invoices", "organizations", "pipelines", "sessions", "stages", "users", "webhooks"];
const TYPES = ["activity_type", "company_status", "contract_status", "data_request_status", "data_request_type", "deal_status", "invoice_status", "legal_basis", "role", "stage_type"];
const CLEANUP = `
-- ───── Limpeza de instalação anterior (só objetos do CRM; aborta se houver dados de clientes) ─────
do $$ declare has_data boolean := false; begin
  if to_regclass('public.companies') is not null then
    execute 'select exists (select 1 from public.companies)' into has_data;
  end if;
  if has_data then
    raise exception 'Este banco já tem empresas cadastradas: instalação interrompida para não apagar dados.';
  end if;
end $$;
${TABLES.map((t) => `drop table if exists public.${t} cascade;`).join("\n")}
${TYPES.map((t) => `drop type if exists public.${t} cascade;`).join("\n")}
drop function if exists public.audit_logs_immutable() cascade;
drop schema if exists drizzle cascade;
do $$ begin
  if exists (select from pg_roles where rolname = 'crm_app') then
    execute 'revoke all on schema public from crm_app';
    execute 'alter default privileges in schema public revoke all on tables from crm_app';
    execute 'alter default privileges in schema public revoke all on sequences from crm_app';
  end if;
end $$;
`;

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  const dbPass = need("APP_DB_PASSWORD");
  if (!/^[A-Za-z0-9]{24,}$/.test(dbPass)) throw new Error("APP_DB_PASSWORD: use 24+ caracteres alfanuméricos");
  const adminEmail = need("ADMIN_EMAIL");
  const adminHash = await hashPassword(need("ADMIN_TEMP_PASSWORD"));
  const orgName = process.env.ORG_NAME ?? "Minha Empresa";
  const orgSlug = process.env.ORG_SLUG ?? "principal";

  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string; when: number }[] };
  const out: string[] = [
    "-- Instalação do CRM (gerado por scripts/supabase-setup-sql.ts). Rode uma única vez no SQL Editor.",
    "begin;",
    CLEANUP,
    "create schema if not exists drizzle;",
    "create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint);",
  ];
  for (const e of journal.entries) {
    const sql = readFileSync(`drizzle/${e.tag}.sql`, "utf8");
    const hash = createHash("sha256").update(sql).digest("hex");
    out.push(`\n-- migração ${e.tag}`);
    out.push(sql.split("--> statement-breakpoint").map((s) => s.trim().replace(/;\s*$/, "")).filter(Boolean).join(";\n") + ";");
    out.push(`insert into drizzle.__drizzle_migrations (hash, created_at) values (${lit(hash)}, ${e.when});`);
  }

  out.push(`
-- ───── Segurança: a aplicação acessa o banco só pelo usuário crm_app ─────
-- 1) A Supabase expõe o schema public pela API REST com a chave "anon": bloqueamos totalmente.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

-- 2) Usuário dedicado, sem poder de criar/apagar tabelas (só ler e gravar dados)
do $$ begin
  if not exists (select from pg_roles where rolname = 'crm_app') then
    create role crm_app login password ${lit(dbPass)} noinherit;
  else
    alter role crm_app with login password ${lit(dbPass)};
  end if;
end $$;
grant usage on schema public to crm_app;
grant select, insert, update, delete on all tables in schema public to crm_app;
grant usage, select on all sequences in schema public to crm_app;
alter default privileges in schema public grant select, insert, update, delete on tables to crm_app;
alter default privileges in schema public grant usage, select on sequences to crm_app;
revoke update, delete on audit_logs from crm_app; -- trilha de auditoria: somente inserção

-- 3) RLS ligado em todas as tabelas: só crm_app tem política (defesa extra contra a API pública)
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists crm_app_all on public.%I', t);
    execute format('create policy crm_app_all on public.%I for all to crm_app using (true) with check (true)', t);
  end loop;
end $$;

-- ───── Organização, funil padrão e administrador ─────
with org as (
  insert into organizations (name, slug) values (${lit(orgName)}, ${lit(orgSlug)}) returning id
), adm as (
  insert into users (org_id, name, email, password_hash, role, must_change_password)
  select id, 'Administrador', ${lit(adminEmail)}, ${lit(adminHash)}, 'owner', true from org returning org_id
), pipe as (
  insert into pipelines (org_id, name, position) select id, 'Comercial', 0 from org returning id, org_id
)
insert into stages (org_id, pipeline_id, name, position, probability, type, rotting_days)
select p.org_id, p.id, s.name, s.pos, s.prob, s.type::stage_type, s.rot
from pipe p cross join (values
  ('Novo lead', 0, 10, 'open', 2), ('Qualificação', 1, 20, 'open', 5), ('Diagnóstico / Reunião', 2, 40, 'open', 7),
  ('Proposta enviada', 3, 60, 'open', 7), ('Negociação', 4, 80, 'open', 10), ('Ganho', 5, 100, 'won', 0), ('Perdido', 6, 0, 'lost', 0)
) as s(name, pos, prob, type, rot);

commit;

-- Conferência: deve listar 16 tabelas com RLS ativo e o administrador criado
select (select count(*) from pg_tables where schemaname = 'public' and rowsecurity) as tabelas_protegidas,
       (select email from users limit 1) as administrador;`);
  process.stdout.write(out.join("\n") + "\n");
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
