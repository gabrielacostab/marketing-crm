"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Algo deu errado</h1>
      <p className="mt-1 text-slate-500">O erro foi registrado. Tente novamente em instantes.</p>
      <button onClick={reset} className="mt-4 rounded-lg bg-brand-600 px-4 py-2 font-medium text-white">Tentar novamente</button>
    </div>
  );
}
