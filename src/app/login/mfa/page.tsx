import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "../shell";
import { MfaForm } from "./form";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <AuthShell title="Verificação em duas etapas" subtitle="Digite o código de 6 dígitos do seu aplicativo autenticador.">
      <MfaForm next={next} />
      <p className="mt-4 text-center text-xs text-slate-500">Sem acesso ao celular? Use um dos códigos de recuperação (formato xxxx-xxxx).</p>
      <Link href="/login" className="mt-2 block text-center text-sm font-medium text-brand-600 hover:underline">Voltar</Link>
    </AuthShell>
  );
}
