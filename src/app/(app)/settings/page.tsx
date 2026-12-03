import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, sessions } from "@/db/schema";
import { SubmitButton } from "@/components/client";
import { Card, CardHeader, Field, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { setOrgRequireMfaAction, signOutEverywhereAction, updateOrgAction } from "./actions";
import { PasswordForm } from "@/components/security-forms";
import Link from "next/link";
import { Badge } from "@/components/ui";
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
          <div className="p-5"><PasswordForm /></div>
        </Card>
        <Card>
          <CardHeader title="Verificação em duas etapas (2FA)" subtitle="Código do celular além da senha" action={user.mfaEnabled ? <Badge tone="green">Ativa</Badge> : <Badge tone="yellow">Desativada</Badge>} />
          <div className="space-y-3 p-5 text-sm text-slate-600">
            <p>{user.mfaEnabled ? "Sua conta está protegida por 2FA." : "Recomendado para todos — obrigatório para quem administra o sistema."}</p>
            <Link href="/security/mfa" className="inline-block font-medium text-brand-600 hover:underline">{user.mfaEnabled ? "Gerenciar 2FA e códigos de recuperação →" : "Ativar agora →"}</Link>
            {can(user.role, "settings:manage") && org && (
              <form action={setOrgRequireMfaAction} className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
                <label className="flex items-center gap-2"><input type="checkbox" name="requireMfa" defaultChecked={org.requireMfa} /> Exigir 2FA de toda a equipe</label>
                <SubmitButton size="sm" variant="secondary">Salvar</SubmitButton>
              </form>
            )}
          </div>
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
