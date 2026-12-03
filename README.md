# Marketing CRM

CRM e gestão de clientes para agências e empresas de serviço recorrente. O funil comercial, a gestão das contas, o financeiro recorrente, os relatórios e as integrações ficam em um só sistema, que é multiempresa (multi-tenant), segue a LGPD e foi pensado para virar um SaaS vendável.

> Arquitetura, comparativo de mercado e roadmap: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md)

## Módulos

| Módulo | O que faz |
|---|---|
| **Painel** | MRR, pipeline ponderado, conversão, ciclo de vendas, inadimplência, faturamento de 6 meses, tarefas do dia e origem dos leads |
| **Funil de vendas** | Kanban com arrastar e soltar e zonas de *Ganho/Perdido*. Alertas de negócio parado, sem próxima tarefa ou com tarefa atrasada. Atalho para o WhatsApp. **Ao ganhar**, a empresa vira cliente e o sistema cria o contrato recorrente e um checklist de onboarding com 4 tarefas |
| **Empresas** | Cadastro único de lead → prospect → cliente → cancelado. Visão 360° com contatos, negócios, contratos, cobranças, histórico, LTV e **saúde da conta** (0–100). Filtros, ordenação por risco e MRR, reatribuição em massa e exportação CSV |
| **Contatos** | Base legal LGPD por contato, consentimento com data e origem, UTMs, **exportação** (portabilidade) e **anonimização** (eliminação) |
| **Tarefas** | Atrasadas / hoje / próximas, por usuário ou equipe |
| **Financeiro** | Contratos recorrentes, cobranças geradas por mês sem risco de duplicar, baixa de pagamento, cobrança avulsa, inadimplência e **cobrança via WhatsApp** com mensagem pronta. Cancelar o contrato registra o churn e o motivo |
| **Relatórios** | Evolução do MRR (novo × cancelado), conversão por origem, desempenho da equipe, motivos de perda e CSV |
| **Integrações** | API REST com chaves de escopo limitado, captura de leads (site, Zapier, Make, RD Station), webhook do **Meta Lead Ads**, webhooks de saída assinados (HMAC) e formulário HTML pronto |
| **Importação** | Planilha CSV (Excel/Google): mapeamento automático das colunas, simulação antes de gravar, deduplicação por CNPJ/nome, contratos e MRR criados para clientes ativos |
| **Segurança** | 2FA (TOTP) exigível para a equipe, recuperação de senha por e-mail, troca obrigatória de senha provisória, auditoria imutável. Detalhes em [`SECURITY.md`](SECURITY.md) |
| **Configurações** | Troca de senha, sessões ativas, equipe com 6 perfis de acesso, painel LGPD (solicitações de titulares com prazo de 15 dias) e trilha de auditoria |

## Stack

- **Next.js 16** (App Router, Server Components e Server Actions): pouco JavaScript no navegador e telas renderizadas no servidor
- **PostgreSQL 16** + **Drizzle ORM** (TypeScript puro, sem binários, consultas tipadas)
- **Tailwind CSS 4** e ícones Lucide. Os gráficos são em SVG puro, sem biblioteca pesada
- **Zod** para validar todas as entradas

## Rodando localmente

Pré-requisitos: Node 22+ e PostgreSQL 16 (ou Docker).

```bash
cp .env.example .env          # ajuste DATABASE_URL
npm install
npm run db:migrate            # cria as tabelas
npm run db:seed               # cria a organização, o admin e dados de demonstração
npm run dev                   # http://localhost:3000
```

Em produção, defina antes as variáveis obrigatórias de [`SECURITY.md`](SECURITY.md#configuração-obrigatória-em-produção): sem `APP_ENCRYPTION_KEY` e `APP_URL` com https o servidor se recusa a iniciar.

O nome exibido no sistema vem de `NEXT_PUBLIC_APP_NAME` (padrão “Marketing CRM”). O seed imprime o login do administrador; a organização inicial usa `SEED_ORG_NAME` e `SEED_ADMIN_EMAIL`. Para definir a senha: `SEED_ADMIN_PASSWORD='SuaSenhaForte1' npm run db:seed`.
Para criar só a estrutura, sem dados de exemplo: `SEED_DEMO=false npm run db:seed`.

| Script | Função |
|---|---|
| `npm run build` / `npm start` | Build de produção (standalone) e servidor |
| `npm run db:generate` | Gera a migração após alterar `src/db/schema.ts` |
| `npm run db:migrate` | Aplica as migrações |
| `npm run db:reset` | **Só em desenvolvimento.** Apaga e recria o banco |
| `npm run lint` | Checagem de tipos |
| `npm test` | Testes de segurança e regras de negócio (Vitest) |

## Deploy

**Opção A, nuvem gerenciada (recomendada):** Vercel (região `gru1`, São Paulo) + Supabase ou Neon (região `sa-east-1`). Configure `DATABASE_URL`, `DATABASE_SSL=true` e `APP_URL`, e rode `npm run db:migrate` no primeiro deploy.

**Supabase sem token de API:** gere o script de instalação e rode no *SQL Editor* do painel. Ele aplica as migrações, bloqueia a API pública da Supabase (RLS + revogação para `anon`/`authenticated`) e cria o usuário de banco `crm_app`, que lê e grava dados mas não altera estrutura nem a auditoria:

```bash
APP_DB_PASSWORD=<32 letras/números> ADMIN_EMAIL=voce@empresa.com ADMIN_TEMP_PASSWORD=<provisória> npx tsx scripts/supabase-setup-sql.ts > setup.sql
```

Conexão da aplicação: `postgres://crm_app.<ref-do-projeto>:<senha>@<host-do-pooler>:6543/postgres` com `DATABASE_SSL=true`. Migrações futuras devem rodar com o usuário `postgres`, porque o `crm_app` não altera tabelas.

**Opção B, servidor próprio/VPS:** `docker compose up -d` (veja `docker-compose.yml`), com um proxy HTTPS na frente (Caddy ou Nginx).

Detalhes, custos e o checklist de produção estão em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md#8-deploy-e-operação).

## API (resumo)

Autenticação: `Authorization: Bearer mk_live_…` (gere em **Integrações**). Valores monetários em centavos.

| Método | Rota | Escopo |
|---|---|---|
| `POST` | `/api/v1/leads` | `leads:write`: cria o lead, deduplica por e-mail/telefone e abre a oportunidade e a tarefa de 1º contato |
| `GET` | `/api/v1/companies?status=&q=&updated_since=` | `crm:read` |
| `GET` | `/api/v1/deals?status=` | `crm:read` |
| `GET/POST` | `/api/integrations/meta` | Webhook do Meta Lead Ads |
| `GET` | `/api/health` | Monitoramento (uptime) |

Eventos de webhook de saída: `lead.created`, `deal.won`, `deal.lost`, `company.churned`, `invoice.paid`. Assinatura: `X-Webhook-Signature: sha256=HMAC(segredo, corpo)`.

## Estrutura

```
src/
  app/
    (app)/          telas autenticadas (painel, funil, empresas, financeiro…)
      actions.ts    server actions de CRM/financeiro/LGPD (validação + permissão + auditoria)
    api/            API pública, webhooks, exportações
    login/          autenticação
  server/           regras de negócio (leads, deals, finance, metrics)
  lib/              auth, crypto, permissões, auditoria, webhooks, formatação pt-BR
  db/               schema, migrações, seed
drizzle/            migrações SQL versionadas
```
