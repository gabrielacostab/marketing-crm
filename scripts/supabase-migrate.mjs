#!/usr/bin/env node
/**
 * Aplica as migrações do Drizzle num projeto Supabase pela API de gerenciamento (HTTPS),
 * sem precisar de acesso direto à porta 5432. Idempotente: registra cada migração em
 * drizzle.__drizzle_migrations no mesmo formato do `npm run db:migrate`.
 *
 * Uso: SUPABASE_ACCESS_TOKEN=sbp_... SUPABASE_PROJECT_REF=abcd1234 node scripts/supabase-migrate.mjs
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const ref = process.env.SUPABASE_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!ref || !token) {
  console.error("Defina SUPABASE_PROJECT_REF e SUPABASE_ACCESS_TOKEN");
  process.exit(1);
}

export async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: sql }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 500)}`);
  return JSON.parse(body || "[]");
}

const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
await query(`create schema if not exists drizzle;
  create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)`);
const applied = new Set((await query("select hash from drizzle.__drizzle_migrations")).map((r) => r.hash));

for (const entry of journal.entries) {
  const sql = readFileSync(`drizzle/${entry.tag}.sql`, "utf8");
  const hash = createHash("sha256").update(sql).digest("hex");
  if (applied.has(hash)) {
    console.log(`= ${entry.tag} (já aplicada)`);
    continue;
  }
  const statements = sql.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
  // uma transação por migração: ou aplica inteira ou nada
  await query(`begin;\n${statements.join(";\n").replace(/;;/g, ";")};\ninsert into drizzle.__drizzle_migrations (hash, created_at) values ('${hash}', ${Number(entry.when)});\ncommit;`);
  console.log(`✔ ${entry.tag}`);
}
console.log("Migrações em dia.");
