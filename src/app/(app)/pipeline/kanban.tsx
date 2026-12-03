"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { AlarmClock, CalendarX2, MessageCircle } from "lucide-react";
import { brl, whatsappLink } from "@/lib/format";
import { cn } from "@/components/ui";
import { moveDealAction } from "../actions";

type Stage = { id: string; name: string; type: "open" | "won" | "lost"; probability: number; rottingDays: number };
type Deal = {
  id: string; title: string; stageId: string; monthlyValue: number; setupValue: number; status: string;
  stageChangedAt: string; expectedCloseDate: string | null; company: string | null; contact: string | null;
  phone: string | null; owner: string | null; nextTask: string | null;
};

export function Kanban({ stages, deals }: { stages: Stage[]; deals: Deal[] }) {
  const [optimistic, applyMove] = useOptimistic(deals, (state, m: { id: string; stageId: string }) =>
    state.map((d) => (d.id === m.id ? { ...d, stageId: m.stageId, stageChangedAt: new Date().toISOString() } : d)),
  );
  const [, startTransition] = useTransition();
  const [over, setOver] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const openStages = stages.filter((s) => s.type === "open");
  const outcomeStages = stages.filter((s) => s.type !== "open");

  function drop(dealId: string, stage: Stage) {
    setOver(null);
    setDragging(false);
    const deal = optimistic.find((d) => d.id === dealId);
    if (!deal || deal.stageId === stage.id) return;
    let reason: string | undefined;
    if (stage.type === "lost") {
      const r = window.prompt("Motivo da perda (ex.: preço, concorrente, sem orçamento):");
      if (r === null) return;
      reason = r.trim() || "Não informado";
    }
    startTransition(async () => {
      applyMove({ id: dealId, stageId: stage.id });
      try {
        const res = await moveDealAction(dealId, stage.id, reason);
        if (res.won) setToast(`🎉 ${deal.title} ganho! ${res.contractId ? "Contrato e " : ""}checklist de onboarding criados.`);
      } catch {
        setToast("Não foi possível mover a oportunidade.");
      }
      setTimeout(() => setToast(null), 5000);
    });
  }

  return (
    <>
      <div className="-mx-4 flex flex-1 gap-3 overflow-x-auto px-4 pb-4 lg:-mx-8 lg:px-8">
        {openStages.map((stage) => {
          const items = optimistic.filter((d) => d.stageId === stage.id);
          const total = items.reduce((s, d) => s + d.monthlyValue, 0);
          return (
            <section
              key={stage.id}
              onDragOver={(e) => { e.preventDefault(); setOver(stage.id); }}
              onDragLeave={() => setOver((o) => (o === stage.id ? null : o))}
              onDrop={(e) => drop(e.dataTransfer.getData("text/plain"), stage)}
              className={cn(
                "flex w-72 shrink-0 flex-col rounded-xl border bg-slate-100/70 transition-colors",
                over === stage.id ? "border-brand-500 bg-brand-50" : "border-transparent",
              )}
            >
              <header className="px-3 pb-2 pt-3">
                <div className="flex items-center justify-between">
                  <h3 className={cn("font-semibold", stage.type === "won" ? "text-emerald-700" : stage.type === "lost" ? "text-slate-500" : "text-slate-800")}>{stage.name}</h3>
                  <span className="rounded-full bg-white px-2 text-xs font-medium text-slate-600">{items.length}</span>
                </div>
                <p className="text-xs text-slate-500">{brl(total)}/mês{stage.type === "open" ? ` · ${stage.probability}%` : ""}</p>
              </header>
              <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                {items.map((d) => {
                  const idle = Math.floor((Date.now() - new Date(d.stageChangedAt).getTime()) / 86_400_000);
                  const rotting = stage.type === "open" && stage.rottingDays > 0 && idle >= stage.rottingDays;
                  const lateTask = d.nextTask && new Date(d.nextTask) < new Date();
                  const wa = whatsappLink(d.phone, `Olá ${d.contact?.split(" ")[0] ?? ""}, tudo bem? Aqui é da Proleads.`);
                  return (
                    <article
                      key={d.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", d.id);
                        e.dataTransfer.effectAllowed = "move";
                        setDragging(true);
                      }}
                      onDragEnd={() => setDragging(false)}
                      className={cn("cursor-grab rounded-lg border bg-white p-3 shadow-xs active:cursor-grabbing", rotting ? "border-amber-300" : "border-slate-200")}
                    >
                      <Link href={`/deals/${d.id}`} className="link line-clamp-2 leading-snug">{d.title}</Link>
                      <p className="mt-1 truncate text-xs text-slate-500">{d.company ?? d.contact ?? "—"}</p>
                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">{brl(d.monthlyValue)}<span className="font-normal text-slate-400">/mês</span></span>
                        <span className="flex items-center gap-1.5 text-slate-400">
                          {rotting && <span title={`Parado há ${idle} dias nesta etapa`} className="text-amber-600"><AlarmClock size={14} /></span>}
                          {stage.type === "open" && !d.nextTask && <span title="Sem próxima tarefa agendada" className="text-red-500"><CalendarX2 size={14} /></span>}
                          {lateTask && <span title="Tarefa atrasada" className="h-2 w-2 rounded-full bg-red-500" />}
                          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" title="Abrir WhatsApp" className="text-emerald-600 hover:text-emerald-700"><MessageCircle size={14} /></a>}
                          {d.owner && <span title={d.owner} className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{d.owner.split(" ").map((p) => p[0]).slice(0, 2).join("")}</span>}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      {/* Zonas de "Ganho"/"Perdido" aparecem durante o arraste (padrão Pipedrive) */}
      <div className={cn("fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 gap-3 p-4 transition-transform lg:left-60", dragging ? "translate-y-0" : "translate-y-full")}>
        {outcomeStages.map((stage) => (
          <div
            key={stage.id}
            data-testid={`drop-${stage.type}`}
            onDragOver={(e) => { e.preventDefault(); setOver(stage.id); }}
            onDragLeave={() => setOver((o) => (o === stage.id ? null : o))}
            onDrop={(e) => drop(e.dataTransfer.getData("text/plain"), stage)}
            className={cn(
              "flex h-20 items-center justify-center rounded-xl border-2 border-dashed text-base font-semibold shadow-lg",
              stage.type === "won" ? "border-emerald-400 bg-emerald-50 text-emerald-700" : "border-red-300 bg-red-50 text-red-700",
              over === stage.id && "scale-[1.02] border-solid",
            )}
          >
            {stage.type === "won" ? "🏆 Ganho" : "✕ Perdido"} — solte aqui
          </div>
        ))}
      </div>
      {toast && <div role="status" className="fixed right-5 top-16 z-50 max-w-sm rounded-lg bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-lg">{toast}</div>}
    </>
  );
}
