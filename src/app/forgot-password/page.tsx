import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "../login/shell";
import { ForgotForm } from "./form";

export const metadata: Metadata = { title: "Recuperar senha" };

export default function ForgotPage() {
  return (
    <AuthShell title="Recuperar senha" subtitle="Enviaremos um link de redefinição válido por 30 minutos.">
      <ForgotForm />
      <Link href="/login" className="mt-4 block text-center text-sm font-medium text-brand-600 hover:underline">Voltar para o login</Link>
    </AuthShell>
  );
}
