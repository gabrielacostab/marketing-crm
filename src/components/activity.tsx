import { Calendar, CheckCircle2, Circle, Mail, MessageCircle, Phone, StickyNote, Users, Zap } from "lucide-react";
import { addActivityAction, toggleTaskAction } from "@/app/(app)/actions";
import { SubmitButton } from "./client";
import { ACTIVITY_TYPES, cn } from "./ui";
import { fmtDateTime } from "@/lib/format";

const ICONS = { note: StickyNote, call: Phone, email: Mail, whatsapp: MessageCircle, meeting: Users, task: Calendar, system: Zap } as const;

type Item = { id: string; type: keyof typeof ICONS; subject: string; body: string | null; dueAt: Date | null; doneAt: Date | null; createdAt: Date; author: string | null };

export function Timeline({ items }: { items: Item[] }) {
  if (!items.length) return <p className="px-5 py-8 text-center text-slate-500">Nenhuma atividade ainda.</p>;
  return (
    <ol className="relative space-y-5 px-5 py-5">
      {items.map((a) => {
        const Icon = ICONS[a.type];
        const isTask = a.type === "task";
        return (
          <li key={a.id} className="flex gap-3">
            <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full", a.type === "system" ? "bg-slate-100 text-slate-500" : "bg-brand-50 text-brand-600")}>
              <Icon size={14} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2">
                <p className={cn("font-medium text-slate-900", isTask && a.doneAt && "text-slate-400 line-through")}>{a.subject}</p>
                {isTask && (
                  <form action={toggleTaskAction}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="done" value={a.doneAt ? "0" : "1"} />
                    <button className="flex items-center gap-1 text-xs text-slate-500 hover:text-emerald-600">
                      {a.doneAt ? <CheckCircle2 size={14} className="text-emerald-600" /> : <Circle size={14} />}
                      {a.doneAt ? "Concluída" : "Concluir"}
                    </button>
                  </form>
                )}
              </div>
              {a.body && <p className="mt-0.5 whitespace-pre-line text-slate-600">{a.body}</p>}
              <p className="mt-0.5 text-xs text-slate-400">
                {ACTIVITY_TYPES[a.type]} · {fmtDateTime(a.createdAt)}
                {a.author ? ` · ${a.author}` : ""}
                {isTask && a.dueAt ? ` · prazo ${fmtDateTime(a.dueAt)}` : ""}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ActivityComposer({ dealId, companyId, contactId, users }: { dealId?: string | null; companyId?: string | null; contactId?: string | null; users: { id: string; name: string }[] }) {
  return (
    <form action={addActivityAction} className="space-y-2 border-b border-slate-100 p-4">
      {dealId && <input type="hidden" name="dealId" value={dealId} />}
      {companyId && <input type="hidden" name="companyId" value={companyId} />}
      {contactId && <input type="hidden" name="contactId" value={contactId} />}
      <div className="flex flex-wrap gap-2">
        <select name="type" className="input w-auto" defaultValue="note" aria-label="Tipo">
          {Object.entries(ACTIVITY_TYPES).filter(([k]) => k !== "system").map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <input name="subject" className="input min-w-48 flex-1" placeholder="Assunto (ex.: Ligação de follow-up)" />
      </div>
      <textarea name="body" rows={2} className="input" placeholder="Detalhes, resumo da conversa, próximos passos…" />
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-slate-500">
          Prazo (tarefas)
          <input type="datetime-local" name="dueAt" className="input w-auto py-1" />
        </label>
        <select name="assignedTo" className="input w-auto py-1 text-xs" aria-label="Responsável" defaultValue="">
          <option value="">Eu mesmo</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <SubmitButton size="sm" className="ml-auto">Registrar</SubmitButton>
      </div>
    </form>
  );
}
