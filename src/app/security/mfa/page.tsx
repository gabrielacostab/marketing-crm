import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { db } from "@/db";
import { users } from "@/db/schema";
import { Badge, Card } from "@/components/ui";
import { MfaConfirmForm, MfaManage } from "@/components/security-forms";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { decrypt, encrypt } from "@/lib/secure";
import { generateTotpSecret, otpauthUrl } from "@/lib/totp";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

export default async function MfaSetupPage() {
  const user = await requireUser({ allowPending: true });
  if (user.mustChangePassword) {
    return <p className="text-slate-600">Primeiro <Link className="font-medium text-brand-600" href="/security/password">defina sua senha pessoal</Link>.</p>;
  }
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row) return null;

  if (row.mfaEnabledAt) {
    return (
      <>
        <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-900">Verificação em duas etapas <Badge tone="green">Ativa</Badge></h1>
        <p className="mt-1 mb-6 text-slate-500">Ativada em {fmtDateTime(row.mfaEnabledAt)} · {row.mfaRecoveryCodes?.length ?? 0} código(s) de recuperação restantes.</p>
        <Card className="p-5"><MfaManage canDisable={!user.orgRequiresMfa} /></Card>
        <Link href="/settings" className="mt-4 inline-block text-sm font-medium text-brand-600">← Voltar às configurações</Link>
      </>
    );
  }

  // Segredo pendente (ainda não confirmado) — criado uma vez e guardado cifrado.
  let secret: string;
  if (row.mfaSecret) secret = decrypt(row.mfaSecret);
  else {
    secret = generateTotpSecret();
    await db.update(users).set({ mfaSecret: encrypt(secret) }).where(eq(users.id, user.id));
  }
  // QR gerado no servidor: o segredo nunca é enviado a serviços externos de QR code.
  const svg = await QRCode.toString(otpauthUrl(secret, user.email), { type: "svg", margin: 1, width: 200, errorCorrectionLevel: "M" });

  return (
    <>
      <h1 className="text-xl font-semibold text-slate-900">Ative a verificação em duas etapas</h1>
      <p className="mt-1 mb-6 text-slate-500">
        {user.orgRequiresMfa ? "Sua organização exige 2FA para acessar o CRM. " : ""}Mesmo que alguém descubra sua senha, não conseguirá entrar sem o código do seu celular.
      </p>
      <Card className="space-y-5 p-5">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>Instale um aplicativo autenticador: Google Authenticator, Microsoft Authenticator ou 1Password.</li>
          <li>Escaneie o QR code abaixo (ou digite a chave manualmente).</li>
          <li>Digite o código de 6 dígitos que aparecer no aplicativo.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-5">
          <div className="h-[200px] w-[200px] rounded-lg border border-slate-200 bg-white" dangerouslySetInnerHTML={{ __html: svg }} />
          <div className="min-w-0 flex-1">
            <p className="label">Chave manual</p>
            <code className="block break-all rounded bg-slate-100 px-2 py-1.5 text-sm">{secret.match(/.{1,4}/g)?.join(" ")}</code>
          </div>
        </div>
        <MfaConfirmForm />
      </Card>
      {!user.orgRequiresMfa && <Link href="/settings" className="mt-4 inline-block text-sm font-medium text-brand-600">← Agora não</Link>}
    </>
  );
}
