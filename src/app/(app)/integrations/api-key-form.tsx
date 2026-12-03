"use client";

import { useActionState } from "react";
import { CopyButton, SubmitButton } from "@/components/client";
import { createApiKeyAction } from "../settings/actions";

export function ApiKeyForm() {
  const [state, action] = useActionState(createApiKeyAction, {});
  return (
    <form action={action} className="space-y-3 border-b border-slate-100 p-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-56 flex-1"><span className="label">Nome da chave</span><input name="name" required placeholder="Ex.: Landing page, Zapier" className="input" /></label>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="scopes" value="leads:write" defaultChecked /> Enviar leads</label>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="scopes" value="crm:read" /> Ler dados do CRM</label>
        <SubmitButton>Gerar chave</SubmitButton>
      </div>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.key && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-medium text-amber-900">Copie agora — por segurança a chave não será exibida novamente.</p>
          <div className="mt-2 flex items-center gap-2"><code className="flex-1 break-all rounded bg-white px-2 py-1 text-xs">{state.key}</code><CopyButton value={state.key} /></div>
        </div>
      )}
    </form>
  );
}
