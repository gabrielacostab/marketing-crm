// APENAS DESENVOLVIMENTO: apaga e recria o banco.
import "./load-env";
import { pool } from "./index";

if (process.env.NODE_ENV === "production") throw new Error("db:reset bloqueado em produção");
pool
  .query("drop schema if exists public cascade; create schema public; drop schema if exists drizzle cascade;")
  .then(() => console.log("✔ Banco limpo"))
  .finally(() => pool.end());
