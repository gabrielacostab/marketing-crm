"use client";

import { useActionState } from "react";
import { changePasswordAction, confirmMfaAction, disableMfaAction, regenerateRecoveryCodesAction } from "@/app/(app)/settings/actions";
import { CopyButton, SubmitButton } from "./client";

export function PasswordForm() {
  const [state, action] = useActionState(changePasswordAction, null);
  return (
    <form action={action} className="grid gap-3">
      <label className="block"><span className="label">Senha atual</span><input id="current" type="password" name="current" required autoComplete="current-password" className="input" /></label>
      <label className="block"><span className="label">Nova senha</span><input id="next" type="password" name="next" required minLength={10} autoComplete="new-password" className="input" /><span className="mt-1 block text-xs text-slate-400">Mínimo 10 caracteres, com letras e números. Evite seu nome e senhas comuns.</span></label>
      <label className="block"><span className="label">Confirmar nova senha</span><input id="confirm" type="password" name="confirm" required autoComplete="new-password" className="input" /></label>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Senha alterada. Outras sessões foram encerradas.</p>}
      <div className="flex justify-end"><SubmitButton>Alterar senha</SubmitButton></div>
    </form>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="font-medium text-amber-900">Guarde estes códigos de recuperação agora.</p>
      <p className="mt-1 text-sm text-amber-800">Cada um funciona uma única vez, caso você perca o celular. Eles não serão exibidos de novo.</p>
      <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="mt-3"><CopyButton value={codes.join("\n")} label="Copiar códigos" /></div>
    </div>
  );
}

export function MfaConfirmForm() {
  const [state, action] = useActionState(confirmMfaAction, null);
  if (state?.codes)
    return (
      <div className="space-y-3">
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">2FA ativado com sucesso.</p>
        <RecoveryCodes codes={state.codes} />
        <a href="/dashboard" className="inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white">Guardei os códigos — continuar</a>
      </div>
    );
  return (
    <form action={action} className="space-y-3">
      <label className="block"><span className="label">Código de 6 dígitos do aplicativo</span><input id="mfa-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="input w-40 text-center text-lg tracking-[0.3em]" /></label>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <SubmitButton>Ativar 2FA</SubmitButton>
    </form>
  );
}

export function MfaManage({ canDisable }: { canDisable: boolean }) {
  const [regen, regenAction] = useActionState(regenerateRecoveryCodesAction, null);
  const [dis, disAction] = useActionState(disableMfaAction, null);
  return (
    <div className="space-y-6">
      <form action={regenAction} className="space-y-2">
        <p className="font-medium text-slate-900">Gerar novos códigos de recuperação</p>
        <p className="text-sm text-slate-500">Os códigos anteriores deixam de valer.</p>
        <div className="flex flex-wrap gap-2"><input name="code" inputMode="numeric" maxLength={7} placeholder="Código do app" className="input w-40" required /><SubmitButton variant="secondary">Gerar</SubmitButton></div>
        {regen?.error && <p className="text-sm text-red-600">{regen.error}</p>}
        {regen?.codes && <RecoveryCodes codes={regen.codes} />}
      </form>
      {canDisable && (
        <form action={disAction} className="space-y-2 border-t border-slate-100 pt-5">
          <p className="font-medium text-slate-900">Desativar 2FA</p>
          <div className="flex flex-wrap gap-2">
            <input type="password" name="password" placeholder="Sua senha" autoComplete="current-password" className="input w-48" required />
            <input name="code" inputMode="numeric" maxLength={7} placeholder="Código do app" className="input w-40" required />
            <SubmitButton variant="danger" confirm="Desativar a verificação em duas etapas deixa sua conta menos protegida. Continuar?">Desativar</SubmitButton>
          </div>
          {dis?.error && <p className="text-sm text-red-600">{dis.error}</p>}
        </form>
      )}
    </div>
  );
}
