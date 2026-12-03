import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { apiKeys, webhooks } from "@/db/schema";
import { CopyButton, SubmitButton } from "@/components/client";
import { Badge, Card, CardHeader, PageHeader, Table } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { revealSecret, WEBHOOK_EVENTS } from "@/lib/webhooks";
import { createWebhookAction, deleteWebhookAction, revokeApiKeyAction } from "../settings/actions";
import { ApiKeyForm } from "./api-key-form";

export const metadata: Metadata = { title: "Integrações" };

function Code({ children }: { children: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs leading-relaxed text-slate-100">{children}</pre>
      <div className="absolute right-2 top-2"><CopyButton value={children} /></div>
    </div>
  );
}

export default async function IntegrationsPage() {
  const user = await requirePermission("settings:manage");
  const base = process.env.APP_URL ?? "http://localhost:3000";
  const [keys, hooks] = await Promise.all([
    db.select().from(apiKeys).where(eq(apiKeys.orgId, user.orgId)).orderBy(desc(apiKeys.createdAt)),
    db.select().from(webhooks).where(eq(webhooks.orgId, user.orgId)).orderBy(desc(webhooks.createdAt)),
  ]);

  return (
    <>
      <PageHeader title="Integrações" subtitle="Conecte sites, anúncios e ferramentas — todo lead cai direto no funil" />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="xl:col-span-2">
          <CardHeader title="Chaves de API" subtitle="Use em formulários de site, landing pages, Zapier, Make, n8n e RD Station" />
          <ApiKeyForm />
          <Table>
            <thead className="bg-slate-50/60"><tr><th className="th">Nome</th><th className="th">Prefixo</th><th className="th">Permissões</th><th className="th">Último uso</th><th className="th">Status</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {keys.map((k) => (
                <tr key={k.id}>
                  <td className="td font-medium">{k.name}</td>
                  <td className="td"><code className="text-xs">{k.prefix}…</code></td>
                  <td className="td">{k.scopes.map((s) => <Badge key={s} tone="purple" className="mr-1">{s}</Badge>)}</td>
                  <td className="td text-slate-600">{fmtDateTime(k.lastUsedAt)}</td>
                  <td className="td">{k.revokedAt ? <Badge tone="red">Revogada</Badge> : <Badge tone="green">Ativa</Badge>}</td>
                  <td className="td text-right">{!k.revokedAt && <form action={revokeApiKeyAction}><input type="hidden" name="id" value={k.id} /><SubmitButton size="sm" variant="danger" confirm="Revogar esta chave? Integrações que a usam vão parar.">Revogar</SubmitButton></form>}</td>
                </tr>
              ))}
              {!keys.length && <tr><td className="td text-slate-500" colSpan={6}>Nenhuma chave criada.</td></tr>}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Receber leads via API" subtitle="POST /api/v1/leads" />
          <div className="space-y-3 p-5">
            <Code>{`curl -X POST ${base}/api/v1/leads \\
  -H "Authorization: Bearer SUA_CHAVE" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Maria Souza",
    "email": "maria@empresa.com.br",
    "phone": "11999998888",
    "company": "Empresa X",
    "source": "Landing page",
    "consent": true,
    "utm_source": "google", "utm_campaign": "black-friday"
  }'`}</Code>
            <p className="text-xs text-slate-500">Também aceita <code>application/x-www-form-urlencoded</code> e campos em português (nome, telefone, empresa). Leads repetidos (mesmo e-mail/telefone) são unificados. Limite: 120 req/min por chave.</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Meta Lead Ads (Facebook / Instagram)" />
          <div className="space-y-3 p-5 text-sm">
            <ol className="list-decimal space-y-1 pl-5 text-slate-600">
              <li>No app da Meta, em Webhooks, assine o objeto <b>Page</b> no campo <b>leadgen</b>.</li>
              <li>URL de callback: <code className="text-xs">{base}/api/integrations/meta</code></li>
              <li>Token de verificação: o valor de <code>META_VERIFY_TOKEN</code> no servidor.</li>
              <li>Defina <code>META_PAGE_ACCESS_TOKEN</code> e <code>META_APP_SECRET</code> para importar e validar a assinatura.</li>
            </ol>
            <p className="flex items-center gap-2">Status: {process.env.META_PAGE_ACCESS_TOKEN ? <Badge tone="green">Configurado</Badge> : <Badge tone="yellow">Aguardando credenciais</Badge>}</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="WhatsApp" />
          <div className="space-y-2 p-5 text-sm text-slate-600">
            <p><Badge tone="green">Ativo</Badge> Botões de conversa (wa.me) com mensagem pronta em oportunidades, contatos e cobranças vencidas.</p>
            <p><Badge tone="yellow">Próxima fase</Badge> WhatsApp Business Cloud API: envio automático de lembretes de cobrança e histórico de conversas no CRM (requer conta Meta Business verificada).</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Formulário HTML pronto (site/landing page)" />
          <div className="p-5">
            <Code>{`<form id="lead-form">
  <input name="name" placeholder="Nome" required>
  <input name="email" type="email" placeholder="E-mail">
  <input name="phone" placeholder="WhatsApp">
  <!-- anti-robô: deixe este campo oculto e vazio -->
  <input name="website_url" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
  <label><input type="checkbox" name="consent" value="true" required>
    Aceito a Política de Privacidade</label>
  <button>Quero falar com um especialista</button>
</form>
<script>
document.getElementById('lead-form').onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  data.source = 'Site'; data.utm_source = new URLSearchParams(location.search).get('utm_source');
  await fetch('${base}/api/v1/leads', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer CHAVE_SO_LEADS' },
    body: JSON.stringify(data) });
  e.target.innerHTML = 'Recebemos seu contato!';
};
</script>`}</Code>
            <p className="mt-2 text-xs text-slate-500">Use uma chave somente com permissão “Enviar leads” em páginas públicas. O campo oculto <code>website_url</code> barra robôs e cada IP pode enviar no máximo 20 leads por minuto.</p>
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Webhooks de saída" subtitle="Notifique outros sistemas (ERP, planilhas, automações) quando algo acontecer no CRM" />
          <form action={createWebhookAction} className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-5">
            <label className="min-w-72 flex-1"><span className="label">URL de destino (HTTPS)</span><input name="url" required placeholder="https://hooks.zapier.com/…" className="input" /></label>
            <div className="flex flex-wrap gap-3">{WEBHOOK_EVENTS.map((e) => <label key={e} className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="events" value={e} defaultChecked={e === "deal.won"} /> {e}</label>)}</div>
            <SubmitButton>Adicionar</SubmitButton>
          </form>
          <Table>
            <thead className="bg-slate-50/60"><tr><th className="th">URL</th><th className="th">Eventos</th><th className="th">Segredo (assinatura HMAC)</th><th className="th">Última entrega</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {hooks.map((h) => (
                <tr key={h.id}>
                  <td className="td max-w-xs truncate">{h.url}</td>
                  <td className="td text-xs">{h.events.join(", ")}</td>
                  <td className="td"><CopyButton value={revealSecret(h.secret)} label="Copiar segredo" /></td>
                  <td className="td text-xs">{h.lastDeliveryAt ? <>{fmtDateTime(h.lastDeliveryAt)} <Badge tone={h.lastStatus && h.lastStatus < 300 ? "green" : "red"}>{h.lastStatus || "falhou"}</Badge></> : "—"}</td>
                  <td className="td text-right"><form action={deleteWebhookAction}><input type="hidden" name="id" value={h.id} /><SubmitButton size="sm" variant="ghost" confirm="Remover webhook?">Remover</SubmitButton></form></td>
                </tr>
              ))}
              {!hooks.length && <tr><td className="td text-slate-500" colSpan={5}>Nenhum webhook configurado.</td></tr>}
            </tbody>
          </Table>
          <p className="px-5 py-3 text-xs text-slate-500">Cada entrega leva o cabeçalho <code>X-Proleads-Signature: sha256=HMAC(segredo, corpo)</code> para o destino validar a autenticidade.</p>
        </Card>
      </div>
    </>
  );
}
