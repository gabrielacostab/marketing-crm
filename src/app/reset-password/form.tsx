"use client";

import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/client";
import { resetPasswordAction } from "../login/actions";

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, null);
  // remove o token da barra de endereço/histórico assim que a página carrega
  useEffect(() => window.history.replaceState(null, "", "/reset-password"), []);
  return (
    <form action={action} className="mt-6 space-y-4">
      <input type="hidden" name="token" value={token} />
      <label className="block"><span className="label">Nova senha</span><input id="password" className="input" type="password" name="password" autoComplete="new-password" minLength={10} required autoFocus /></label>
      <label className="block"><span className="label">Confirmar nova senha</span><input id="confirm" className="input" type="password" name="confirm" autoComplete="new-password" minLength={10} required /></label>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <SubmitButton className="w-full">Salvar nova senha</SubmitButton>
    </form>
  );
}
