import { logoutAction } from "../login/actions";

/** Telas de segurança obrigatórias: acessíveis mesmo com pendências (troca de senha, 2FA). */
export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex h-14 items-center justify-between bg-slate-900 px-6 text-white">
        <span className="flex items-center gap-2 font-semibold"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-sm">P</span>Proleads <span className="font-normal text-slate-400">CRM</span></span>
        <form action={logoutAction}><button className="text-sm text-slate-300 hover:text-white">Sair</button></form>
      </header>
      <main className="mx-auto max-w-xl p-6 lg:py-12">{children}</main>
    </div>
  );
}
