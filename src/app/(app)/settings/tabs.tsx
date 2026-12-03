import Link from "next/link";
import { cn } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

export function SettingsTabs({ active, user }: { active: string; user: CurrentUser }) {
  const tabs = [
    { key: "account", href: "/settings", label: "Minha conta", show: true },
    { key: "team", href: "/settings/team", label: "Equipe e permissões", show: can(user.role, "team:manage") },
    { key: "pipeline", href: "/settings/pipeline", label: "Funil de vendas", show: can(user.role, "settings:manage") },
    { key: "lgpd", href: "/settings/lgpd", label: "Privacidade (LGPD)", show: can(user.role, "lgpd:manage") },
    { key: "audit", href: "/settings/audit", label: "Auditoria", show: can(user.role, "settings:manage") },
  ];
  return (
    <div className="mb-6 flex flex-wrap gap-1 border-b border-slate-200">
      {tabs.filter((t) => t.show).map((t) => (
        <Link key={t.key} href={t.href} className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", active === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800")}>{t.label}</Link>
      ))}
    </div>
  );
}
