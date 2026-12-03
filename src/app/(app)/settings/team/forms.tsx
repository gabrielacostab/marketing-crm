"use client";

import { useActionState } from "react";
import { CopyButton, SubmitButton } from "@/components/client";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import { inviteUserAction, resetUserPasswordAction, type TempPasswordState } from "../actions";

function TempPassword({ state }: { state: TempPasswordState }) {
  if (!state?.temp) return state?.error ? <p role="alert" className="text-sm text-red-600">{state.error}</p> : null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
      <p className="font-medium text-amber-900">Senha provisória de {state.name}:</p>
      <div className="mt-2 flex items-center gap-2"><code className="flex-1 break-all rounded bg-white px-2 py-1">{state.temp}</code><CopyButton value={state.temp} /></div>
      <p className="mt-2 text-amber-800">Envie por um canal seguro (nunca junto com o e-mail de acesso). A troca é obrigatória no primeiro login e a senha não será exibida novamente.</p>
    </div>
  );
}

export function InviteForm({ help }: { help: Record<Role, string> }) {
  const [state, action] = useActionState(inviteUserAction, null);
  return (
    <form action={action} className="grid gap-3">
      <label className="block"><span className="label">Nome</span><input id="invite-name" name="name" required className="input" /></label>
      <label className="block"><span className="label">E-mail</span><input id="invite-email" name="email" type="email" required className="input" /></label>
      <label className="block"><span className="label">Perfil de acesso</span>
        <select id="invite-role" name="role" defaultValue="sales" className="input">{(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]} — {help[r]}</option>)}</select>
      </label>
      <TempPassword state={state} />
      {!state?.temp && <div className="flex justify-end"><SubmitButton>Criar usuário</SubmitButton></div>}
    </form>
  );
}

export function ResetPasswordForm({ id, name }: { id: string; name: string }) {
  const [state, action] = useActionState(resetUserPasswordAction, null);
  if (state?.temp) return <div className="max-w-xs"><TempPassword state={state} /></div>;
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="ghost" confirm={`Gerar nova senha provisória para ${name}? As sessões dessa pessoa serão encerradas.`}>Redefinir senha</SubmitButton>
      {state?.error && <span className="ml-2 text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
