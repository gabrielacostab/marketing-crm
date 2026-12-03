import Link from "next/link";
import { cn } from "@/components/ui";

export function FinanceTabs({ active }: { active: "invoices" | "contracts" }) {
  const tabs = [
    { key: "invoices", href: "/finance", label: "Contas a receber" },
    { key: "contracts", href: "/finance/contracts", label: "Contratos recorrentes" },
  ];
  return (
    <div className="mb-5 flex gap-1 border-b border-slate-200">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", active === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800")}>{t.label}</Link>
      ))}
    </div>
  );
}
