import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, sessions } from "@/db/schema";
import { SubmitButton } from "@/components/client";
import { Card, CardHeader, Field, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { changePasswordAction, signOutEverywhereAction, updateOrgAction } from "./actions";
import { SettingsTabs } from "./tabs";

export const metadata: Metadata = { title: "Configurações" };

export default async function SettingsPage() {
  const user = await requireUser();
  const [[org], mySessions] = await Promise.all([
    db.select().from(organizations).where(eq(organizations.id, user.orgId)),
    db.select().from(sessions).where(eq(sessions.userId, user.id)).orderBy(desc(sessions.createdAt)),
  ]);
  return (
    <>
      <PageHeader title="Configurações" />
      <SettingsTabs active="account" user={user} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Meu perfil" subtitle={`${user.email} · ${ROLE_LABELS[user.role]}`} />
          <form action={changePasswordAction} className="grid gap-3 p-5">
            <Field label="Senha atual"><input type="password" name="current" required autoComplete="current-password" className="input" /></Field>
            <Field label="Nova senha" hint="Mínimo 10 caracteres, com letras e números"><input type="password" name="next" required minLength={10} autoComplete="new-password" className="input" /></Field>
            <Field label="Confirmar nova senha"><input type="password" name="confirm" required autoComplete="new-password" className="input" /></Field>
            <div className="flex justify-end"><SubmitButton>Alterar senha</SubmitButton></div>
          </form>
        </Card>
        <Card>
          <CardHeader title="Sessões ativas" subtitle="Dispositivos conectados à sua conta" action={mySessions.length > 1 && <form action={signOutEverywhereAction}><SubmitButton size="sm" variant="secondary">Encerrar outras</SubmitButton></form>} />
          <ul className="divide-y divide-slate-100">
            {mySessions.map((s) => (
              <li key={s.id} className="px-5 py-3">
                <p className="truncate text-sm">{s.userAgent ?? "Dispositivo desconhecido"}</p>
                <p className="text-xs text-slate-500">IP {s.ip} · desde {fmtDateTime(s.createdAt)}{s.id === user.sessionId ? " · esta sessão" : ""}</p>
              </li>
            ))}
          </ul>
        </Card>
        {can(user.role, "settings:manage") && org && (
          <Card>
            <CardHeader title="Organização" />
            <form action={updateOrgAction} className="grid gap-3 p-5">
              <Field label="Nome da empresa"><input name="name" defaultValue={org.name} className="input" /></Field>
              <Field label="E-mail do encarregado de dados (DPO)" hint="Exibido aos titulares para exercício de direitos (LGPD art. 41)"><input type="email" name="dpoEmail" defaultValue={org.dpoEmail ?? ""} className="input" /></Field>
              <Field label="Retenção de dados de leads não convertidos (meses)"><input type="number" name="retentionMonths" min={6} max={240} defaultValue={org.retentionMonths} className="input" /></Field>
              <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
