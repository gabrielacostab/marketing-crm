"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/client";
import { forgotPasswordAction } from "../login/actions";

export function ForgotForm() {
  const [state, action] = useActionState(forgotPasswordAction, null);
  if (state?.sent)
    return <p className="mt-6 rounded-lg bg-emerald-50 px-3 py-3 text-sm text-emerald-800">Se houver uma conta com esse e-mail, você receberá o link em instantes. Verifique também a caixa de spam.</p>;
  return (
    <form action={action} className="mt-6 space-y-4">
      <label className="block">
        <span className="label">E-mail</span>
        <input id="email" className="input" type="email" name="email" autoComplete="username" required autoFocus />
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <SubmitButton className="w-full">Enviar link</SubmitButton>
    </form>
  );
}
