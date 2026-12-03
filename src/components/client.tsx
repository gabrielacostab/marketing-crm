"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { buttonClass, cn, type BtnVariant } from "./ui";

export function SubmitButton({ children, variant = "primary", size = "md", className, confirm, name, value }: { children: ReactNode; variant?: BtnVariant; size?: "sm" | "md"; className?: string; confirm?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      className={cn(buttonClass(variant, size), className)}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? "Salvando…" : children}
    </button>
  );
}

/** Modal acessível baseado em <dialog> nativo (leve, sem dependências). */
export function Modal({ trigger, title, children, variant = "primary", size = "md", wide, closeOnSubmit = true }: { trigger: ReactNode; title: string; children: ReactNode; variant?: BtnVariant; size?: "sm" | "md"; wide?: boolean; closeOnSubmit?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  useEffect(() => ref.current?.close(), [pathname]);
  return (
    <>
      <button type="button" className={buttonClass(variant, size)} onClick={() => ref.current?.showModal()}>
        {trigger}
      </button>
      <dialog
        ref={ref}
        className={cn("m-auto w-full rounded-xl p-0 shadow-2xl", wide ? "max-w-2xl" : "max-w-lg")}
        onClick={(e) => e.target === ref.current && ref.current?.close()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <button type="button" aria-label="Fechar" className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={() => ref.current?.close()}>
            ✕
          </button>
        </div>
        <div
          className="p-5"
          onSubmit={() => closeOnSubmit && setTimeout(() => ref.current?.close(), 50)}
        >
          {children}
        </div>
      </dialog>
    </>
  );
}

/** Mensagem pós-ação (cookie "flash" de curta duração). */
export function Flash({ message }: { message: string | null }) {
  const [msg, setMsg] = useState(message);
  useEffect(() => {
    setMsg(message);
    if (!message) return;
    document.cookie = "flash=; Max-Age=0; path=/";
    const t = setTimeout(() => setMsg(null), 4500);
    return () => clearTimeout(t);
  }, [message]);
  if (!msg) return null;
  const isError = msg.startsWith("!");
  return (
    <div role="status" className={cn("fixed bottom-5 right-5 z-50 max-w-sm rounded-lg px-4 py-3 text-sm font-medium shadow-lg", isError ? "bg-red-600 text-white" : "bg-slate-900 text-white")}>
      {isError ? msg.slice(1) : msg}
    </div>
  );
}

/** Atalho Ctrl/⌘+K para a busca global. */
export function SearchShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("global-search")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}

export function CopyButton({ value, label = "Copiar" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={buttonClass("secondary", "sm")}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copiado!" : label}
    </button>
  );
}

export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(href + "/");
  return (
    <Link
      href={href}
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        active ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white",
      )}
    >
      {children}
    </Link>
  );
}
