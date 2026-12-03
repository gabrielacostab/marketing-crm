import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { IMPORT_FIELDS, IMPORT_MAX_ROWS } from "@/server/import";
import { Importer } from "./importer";

export const metadata: Metadata = { title: "Importar clientes" };

export default async function ImportPage() {
  await requirePermission("data:import");
  return (
    <div className="max-w-5xl">
      <PageHeader title="Importar clientes" subtitle={`Planilha CSV com até ${IMPORT_MAX_ROWS.toLocaleString("pt-BR")} linhas. Nada é gravado antes da sua confirmação.`} />
      <Card className="p-5"><Importer fields={IMPORT_FIELDS} /></Card>
      <div className="mt-6 grid gap-4 text-sm text-slate-600 md:grid-cols-3">
        <p><b className="block text-slate-900">Excel ou Google Planilhas</b>Use “Arquivo → Salvar como / Fazer download → CSV”. Separador “;” ou “,”.</p>
        <p><b className="block text-slate-900">Sem duplicar</b>Empresas com o mesmo CNPJ ou nome são atualizadas apenas nos campos vazios. Nada existente é sobrescrito.</p>
        <p><b className="block text-slate-900">Privacidade</b>O arquivo é lido no seu navegador; só as linhas mapeadas são enviadas ao servidor. A importação fica registrada na auditoria.</p>
      </div>
    </div>
  );
}
