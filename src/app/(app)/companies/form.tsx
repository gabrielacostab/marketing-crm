import { SubmitButton } from "@/components/client";
import { COMPANY_STATUS, Field } from "@/components/ui";
import { saveCompanyAction } from "../actions";

type C = { id?: string; name?: string; document?: string | null; segment?: string | null; website?: string | null; email?: string | null; phone?: string | null; city?: string | null; state?: string | null; status?: string; source?: string | null; ownerId?: string | null; notes?: string | null; tags?: string[] };

export function CompanyForm({ company = {}, users }: { company?: C; users: { id: string; name: string }[] }) {
  return (
    <form action={saveCompanyAction} className="grid gap-3 sm:grid-cols-2">
      {company.id && <input type="hidden" name="id" value={company.id} />}
      <Field label="Nome / Razão social *" className="sm:col-span-2"><input name="name" required defaultValue={company.name} className="input" /></Field>
      <Field label="CNPJ / CPF"><input name="document" defaultValue={company.document ?? ""} className="input" /></Field>
      <Field label="Segmento"><input name="segment" defaultValue={company.segment ?? ""} className="input" placeholder="Ex.: Saúde, Imobiliário" /></Field>
      <Field label="E-mail"><input type="email" name="email" defaultValue={company.email ?? ""} className="input" /></Field>
      <Field label="Telefone"><input name="phone" defaultValue={company.phone ?? ""} className="input" /></Field>
      <Field label="Site"><input name="website" defaultValue={company.website ?? ""} className="input" /></Field>
      <div className="grid grid-cols-[1fr_80px] gap-3">
        <Field label="Cidade"><input name="city" defaultValue={company.city ?? ""} className="input" /></Field>
        <Field label="UF"><input name="state" maxLength={2} defaultValue={company.state ?? ""} className="input uppercase" /></Field>
      </div>
      <Field label="Status">
        <select name="status" defaultValue={company.status ?? "lead"} className="input">
          {Object.entries(COMPANY_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </Field>
      <Field label="Responsável">
        <select name="ownerId" defaultValue={company.ownerId ?? ""} className="input">
          <option value="">Eu mesmo</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </Field>
      <Field label="Origem"><input name="source" defaultValue={company.source ?? ""} className="input" /></Field>
      <Field label="Tags" hint="Separadas por vírgula"><input name="tags" defaultValue={company.tags?.join(", ") ?? ""} className="input" /></Field>
      <Field label="Observações" className="sm:col-span-2"><textarea name="notes" rows={3} defaultValue={company.notes ?? ""} className="input" /></Field>
      <div className="flex justify-end sm:col-span-2"><SubmitButton>Salvar empresa</SubmitButton></div>
    </form>
  );
}
