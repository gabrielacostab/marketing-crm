import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { next } = await searchParams;
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-slate-900 p-12 text-white lg:flex">
        <Logo />
        <div>
          <h1 className="text-3xl font-semibold leading-tight">Do primeiro clique ao cliente fiel.</h1>
          <p className="mt-3 max-w-md text-slate-300">
            Funil comercial, gestão de contas, financeiro recorrente e integrações em um só lugar. Seguro e em conformidade com a LGPD.
          </p>
        </div>
        <p className="text-xs text-slate-500">© {new Date().getFullYear()} Proleads · Dados hospedados no Brasil</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo dark /></div>
          <h2 className="text-xl font-semibold text-slate-900">Entrar na sua conta</h2>
          <p className="mt-1 text-slate-500">Use o e-mail e a senha fornecidos pelo administrador.</p>
          <LoginForm next={next} />
        </div>
      </section>
    </main>
  );
}

function Logo({ dark }: { dark?: boolean }) {
  return (
    <div className={`flex items-center gap-2 text-lg font-semibold ${dark ? "text-slate-900" : "text-white"}`}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">P</span>
      Proleads <span className="font-normal opacity-60">CRM</span>
    </div>
  );
}
