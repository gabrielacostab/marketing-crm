"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/client";
import { mfaLoginAction } from "../actions";

export function MfaForm({ next }: { next?: string }) {
  const [state, action] = useActionState(mfaLoginAction, null);
  return (
    <form action={action} className="mt-6 space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="block">
        <span className="label">Código</span>
        <input id="code" className="input text-center text-lg tracking-[0.3em]" name="code" inputMode="text" autoComplete="one-time-code" maxLength={9} required autoFocus />
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <SubmitButton className="w-full">Verificar</SubmitButton>
    </form>
  );
}
