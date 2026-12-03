import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * TLS com o banco. Com DATABASE_CA_CERT (PEM da autoridade certificadora do provedor, ex.: Supabase)
 * o certificado do servidor é VERIFICADO — protege contra interceptação. Sem ele, cifra sem verificar.
 */
function sslConfig() {
  if (process.env.DATABASE_SSL !== "true") return undefined;
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
  return ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false };
}

// Reaproveita o pool entre recargas em desenvolvimento.
const globalForDb = globalThis as unknown as { pool?: Pool };

export const pool =
  globalForDb.pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_SIZE ?? 10),
    idleTimeoutMillis: 30_000,
    ssl: sslConfig(),
  });
if (process.env.NODE_ENV !== "production") globalForDb.pool = pool;

export const db = drizzle(pool, { schema, casing: "snake_case" });
export type DB = typeof db;
export { schema };
