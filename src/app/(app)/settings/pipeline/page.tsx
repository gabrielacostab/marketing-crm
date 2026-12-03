import type { Metadata } from "next";
import { asc, eq, sql } from "drizzle-orm";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { db } from "@/db";
import { pipelines, stages } from "@/db/schema";
import { SubmitButton } from "@/components/client";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { addStageAction, deleteStageAction, moveStageAction, renamePipelineAction, updateStageAction } from "../actions";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Funil" };

export default async function PipelineSettingsPage() {
  const user = await requirePermission("settings:manage");
  const pipes = await db.select().from(pipelines).where(eq(pipelines.orgId, user.orgId)).orderBy(asc(pipelines.position));
  const rows = await db
    .select({ s: stages, open: sql<number>`(select count(*)::int from deals d where d.stage_id = ${stages.id} and d.deleted_at is null)` })
    .from(stages)
    .where(eq(stages.orgId, user.orgId))
    .orderBy(asc(stages.position));

  return (
    <>
      <PageHeader title="Configurações" />
      <SettingsTabs active="pipeline" user={user} />
      {pipes.map((p) => {
        const list = rows.filter((r) => r.s.pipelineId === p.id);
        const openIds = list.filter((r) => r.s.type === "open").map((r) => r.s.id);
        return (
          <Card key={p.id} className="mb-6">
            <CardHeader
              title={
                <form action={renamePipelineAction} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={p.id} />
                  <input name="name" defaultValue={p.name} aria-label="Nome do funil" className="input w-56 py-1 font-semibold" />
                  <SubmitButton size="sm" variant="ghost">Renomear</SubmitButton>
                </form>
              }
              subtitle="Probabilidade alimenta o pipeline ponderado; “alerta após” marca negócios parados no quadro."
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-slate-50/60"><tr><th className="th w-24">Ordem</th><th className="th">Etapa</th><th className="th w-32">Probabilidade %</th><th className="th w-32">Alerta após (dias)</th><th className="th w-24">Negócios</th><th className="th w-40" /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {list.map(({ s, open }) => {
                    const idx = openIds.indexOf(s.id);
                    const formId = `stage-${s.id}`;
                    return (
                      <tr key={s.id}>
                        <td className="td">
                          {s.type === "open" ? (
                            <div className="flex gap-1">
                              <form action={moveStageAction}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="dir" value="up" /><button disabled={idx === 0} aria-label={`Subir ${s.name}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={14} /></button></form>
                              <form action={moveStageAction}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="dir" value="down" /><button disabled={idx === openIds.length - 1} aria-label={`Descer ${s.name}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={14} /></button></form>
                            </div>
                          ) : <Badge tone={s.type === "won" ? "green" : "red"}>{s.type === "won" ? "Ganho" : "Perdido"}</Badge>}
                        </td>
                        <td className="td"><form id={formId} action={updateStageAction}><input type="hidden" name="id" value={s.id} /><input name="name" defaultValue={s.name} aria-label="Nome da etapa" className="input py-1" /></form></td>
                        <td className="td">{s.type === "open" ? <input form={formId} name="probability" type="number" min={0} max={100} defaultValue={s.probability} aria-label="Probabilidade" className="input py-1" /> : <span className="text-slate-400">{s.probability}%</span>}</td>
                        <td className="td">{s.type === "open" ? <input form={formId} name="rottingDays" type="number" min={0} max={365} defaultValue={s.rottingDays} aria-label="Dias para alerta" className="input py-1" /> : <span className="text-slate-300">—</span>}</td>
                        <td className="td text-slate-600">{open}</td>
                        <td className="td">
                          <div className="flex justify-end gap-1.5">
                            <button form={formId} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50">Salvar</button>
                            {s.type === "open" && (
                              <form action={deleteStageAction}><input type="hidden" name="id" value={s.id} /><SubmitButton size="sm" variant="ghost" confirm={`Excluir a etapa "${s.name}"?`}><Trash2 size={13} /></SubmitButton></form>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <form action={addStageAction} className="flex flex-wrap items-end gap-3 border-t border-slate-100 p-5">
              <input type="hidden" name="pipelineId" value={p.id} />
              <label className="min-w-56 flex-1"><span className="label">Nova etapa (entra antes de Ganho)</span><input name="name" required placeholder="Ex.: Contrato enviado" className="input" /></label>
              <label className="w-32"><span className="label">Probabilidade %</span><input name="probability" type="number" min={0} max={100} defaultValue={50} className="input" /></label>
              <label className="w-32"><span className="label">Alerta (dias)</span><input name="rottingDays" type="number" min={0} max={365} defaultValue={7} className="input" /></label>
              <SubmitButton>Adicionar etapa</SubmitButton>
            </form>
          </Card>
        );
      })}
    </>
  );
}
