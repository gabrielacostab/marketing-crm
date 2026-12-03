import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <p className="text-5xl font-bold text-slate-200">404</p>
      <h1 className="mt-2 text-lg font-semibold text-slate-900">Página não encontrada</h1>
      <Link href="/dashboard" className="mt-4 inline-block font-medium text-brand-600">Voltar ao painel</Link>
    </div>
  );
}
