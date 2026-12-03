import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { PasswordForm } from "@/components/security-forms";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Trocar senha" };

export default async function ForcePasswordPage() {
  const user = await requireUser({ allowPending: true });
  return (
    <>
      <h1 className="text-xl font-semibold text-slate-900">{user.mustChangePassword ? "Defina sua senha pessoal" : "Trocar senha"}</h1>
      <p className="mt-1 mb-6 text-slate-500">{user.mustChangePassword ? "Você entrou com uma senha provisória. Por segurança, crie uma senha que só você conheça antes de continuar." : "Escolha uma nova senha."}</p>
      <Card className="p-5"><PasswordForm /></Card>
    </>
  );
}
