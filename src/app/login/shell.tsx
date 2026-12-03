import { APP_INITIAL, APP_NAME } from "@/lib/brand";

/** Moldura das telas públicas de autenticação. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-slate-900 p-12 text-white lg:flex">
        <Logo />
        <div>
          <h1 className="text-3xl font-semibold leading-tight">Do primeiro clique ao cliente fiel.</h1>
          <p className="mt-3 max-w-md text-slate-300">Funil comercial, gestão de contas, financeiro recorrente e integrações em um só lugar. Seguro e em conformidade com a LGPD.</p>
        </div>
        <p className="text-xs text-slate-500">© {new Date().getFullYear()} {APP_NAME} · Dados hospedados no Brasil</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo dark /></div>
          <h2 className="text-xl font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-1 text-slate-500">{subtitle}</p>}
          {children}
        </div>
      </section>
    </main>
  );
}

function Logo({ dark }: { dark?: boolean }) {
  return (
    <div className={`flex items-center gap-2 text-lg font-semibold ${dark ? "text-slate-900" : "text-white"}`}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">{APP_INITIAL}</span>
      {APP_NAME}
    </div>
  );
}
