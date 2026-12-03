import "server-only";
import { cookies } from "next/headers";

/** Mensagem curta exibida após uma ação. Prefixe com "!" para erro. */
export async function flash(message: string) {
  (await cookies()).set("flash", encodeURIComponent(message), { path: "/", maxAge: 20, sameSite: "lax" });
}
export async function readFlash() {
  const v = (await cookies()).get("flash")?.value;
  return v ? decodeURIComponent(v) : null;
}
