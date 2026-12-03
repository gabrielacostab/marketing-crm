import { BarChart3, Building2, CheckSquare, KanbanSquare, LayoutDashboard, LogOut, Plug, Search, Settings, Users, Wallet } from "lucide-react";
import { APP_INITIAL, APP_NAME } from "@/lib/brand";
import { Flash, NavLink, SearchShortcut } from "@/components/client";
import { Avatar } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { readFlash } from "@/lib/flash";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { logoutAction } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const message = await readFlash();
  const nav = [
    { href: "/dashboard", label: "Painel", icon: LayoutDashboard, show: true },
    { href: "/pipeline", label: "Funil de vendas", icon: KanbanSquare, show: true },
    { href: "/companies", label: "Empresas", icon: Building2, show: true },
    { href: "/contacts", label: "Contatos", icon: Users, show: true },
    { href: "/tasks", label: "Tarefas", icon: CheckSquare, show: true },
    { href: "/finance", label: "Financeiro", icon: Wallet, show: can(user.role, "finance:read") },
    { href: "/reports", label: "Relatórios", icon: BarChart3, show: can(user.role, "reports:read") },
    { href: "/integrations", label: "Integrações", icon: Plug, show: can(user.role, "settings:manage") },
    { href: "/settings", label: "Configurações", icon: Settings, show: true },
  ];

  const sidebar = (
    <nav className="flex flex-col gap-0.5">
      {nav.filter((n) => n.show).map((n) => (
        <NavLink key={n.href} href={n.href}>
          <n.icon size={17} strokeWidth={1.8} /> {n.label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-slate-900 px-3 py-5 lg:flex">
        <div className="mb-6 flex items-center gap-2 px-3 text-base font-semibold text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-sm">{APP_INITIAL}</span>
          <span className="truncate">{APP_NAME}</span>
        </div>
        {sidebar}
        <div className="mt-auto border-t border-white/10 pt-4">
          <div className="flex items-center gap-2.5 px-3">
            <Avatar name={user.name} size={30} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">{user.name}</p>
              <p className="truncate text-xs text-slate-400">{ROLE_LABELS[user.role]}</p>
            </div>
            <form action={logoutAction}>
              <button title="Sair" className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-white">
                <LogOut size={16} />
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8">
          <details className="relative lg:hidden">
            <summary className="cursor-pointer list-none rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm">Menu</summary>
            <div className="absolute left-0 top-11 w-60 rounded-xl bg-slate-900 p-3 shadow-xl">{sidebar}</div>
          </details>
          <form action="/search" className="relative max-w-md flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input id="global-search" name="q" placeholder="Buscar empresas, contatos, negócios…  (Ctrl+K)" className="input pl-9" />
          </form>
          <span className="ml-auto hidden text-xs text-slate-500 sm:block">{user.orgName}</span>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-8">{children}</main>
      </div>
      <Flash message={message} />
      <SearchShortcut />
    </div>
  );
}
