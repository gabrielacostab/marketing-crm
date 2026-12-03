import type { Metadata } from "next";
import { AuthShell } from "../login/shell";
import { ResetForm } from "./form";

export const metadata: Metadata = { title: "Nova senha", referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthShell title="Criar nova senha" subtitle="Mínimo de 10 caracteres, com letras e números. Todas as sessões abertas serão encerradas.">
      <ResetForm token={token ?? ""} />
    </AuthShell>
  );
}
