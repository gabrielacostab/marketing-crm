import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./form";
import { AuthShell } from "./shell";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; redefinida?: string }> }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { next, redefinida } = await searchParams;
  return (
    <AuthShell title="Entrar na sua conta" subtitle="Use o e-mail e a senha fornecidos pelo administrador.">
      {redefinida && <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Senha redefinida. Entre com a nova senha.</p>}
      <LoginForm next={next} />
      <Link href="/forgot-password" className="mt-4 block text-center text-sm font-medium text-brand-600 hover:underline">Esqueci minha senha</Link>
    </AuthShell>
  );
}
