"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/client";
import { loginAction } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useActionState(loginAction, null);
  return (
    <form action={action} className="mt-6 space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="block">
        <span className="label">E-mail</span>
        <input className="input" type="email" name="email" autoComplete="username" required autoFocus defaultValue={state?.email} key={state?.email} />
      </label>
      <label className="block">
        <span className="label">Senha</span>
        <input className="input" type="password" name="password" autoComplete="current-password" required />
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <SubmitButton className="w-full">Entrar</SubmitButton>
    </form>
  );
}
