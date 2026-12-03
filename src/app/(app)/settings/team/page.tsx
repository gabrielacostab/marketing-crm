import type { Metadata } from "next";
import { Modal, SubmitButton } from "@/components/client";
import { Avatar, Badge, Card, CardHeader, Field, PageHeader, Table } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import { listUsers } from "@/server/queries";
import { inviteUserAction, resetUserPasswordAction, updateUserAction } from "../actions";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Equipe" };

const ROLE_HELP: Record<Role, string> = {
  owner: "Acesso total, inclusive outros proprietários",
  admin: "Acesso total, equipe e integrações",
  manager: "CRM completo, relatórios, financeiro (leitura) e LGPD",
  sales: "Funil, empresas, contatos e tarefas",
  finance: "Financeiro completo e relatórios",
  viewer: "Somente leitura e relatórios",
};

export default async function TeamPage() {
  const user = await requirePermission("team:manage");
  const team = await listUsers(user.orgId);
  return (
    <>
      <PageHeader
        title="Configurações"
        actions={
          <Modal trigger="Adicionar usuário" title="Novo usuário">
            <form action={inviteUserAction} className="grid gap-3">
              <Field label="Nome"><input name="name" required className="input" /></Field>
              <Field label="E-mail"><input name="email" type="email" required className="input" /></Field>
              <Field label="Perfil de acesso">
                <select name="role" defaultValue="sales" className="input">{(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]} — {ROLE_HELP[r]}</option>)}</select>
              </Field>
              <p className="text-xs text-slate-500">Uma senha provisória será gerada e exibida uma única vez.</p>
              <div className="flex justify-end"><SubmitButton>Criar usuário</SubmitButton></div>
            </form>
          </Modal>
        }
      />
      <SettingsTabs active="team" user={user} />
      <Card>
        <CardHeader title={`Usuários (${team.length})`} subtitle="Controle de acesso por perfil (RBAC) — princípio do menor privilégio" />
        <Table>
          <thead className="bg-slate-50/60"><tr><th className="th">Usuário</th><th className="th">Perfil</th><th className="th">Último acesso</th><th className="th">Status</th><th className="th text-right">Ações</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {team.map((u) => (
              <tr key={u.id}>
                <td className="td"><div className="flex items-center gap-2.5"><Avatar name={u.name} /><div><p className="font-medium">{u.name}</p><p className="text-xs text-slate-500">{u.email}</p></div></div></td>
                <td className="td">{ROLE_LABELS[u.role]}</td>
                <td className="td text-slate-600">{fmtDateTime(u.lastLoginAt)}</td>
                <td className="td">{u.active ? <Badge tone="green">Ativo</Badge> : <Badge tone="gray">Desativado</Badge>}</td>
                <td className="td">
                  {u.id !== user.id && (
                    <div className="flex justify-end gap-1.5">
                      <Modal trigger="Editar" title={`Editar ${u.name}`} size="sm" variant="secondary">
                        <form action={updateUserAction} className="grid gap-3">
                          <input type="hidden" name="id" value={u.id} />
                          <Field label="Perfil"><select name="role" defaultValue={u.role} className="input">{(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></Field>
                          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={u.active} /> Acesso ativo</label>
                          <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
                        </form>
                      </Modal>
                      <form action={resetUserPasswordAction}><input type="hidden" name="id" value={u.id} /><SubmitButton size="sm" variant="ghost" confirm={`Gerar nova senha para ${u.name}?`}>Redefinir senha</SubmitButton></form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
