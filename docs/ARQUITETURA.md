# Marketing CRM: arquitetura, decisões e roadmap

Documento técnico e de produto. Explica **por que** o sistema foi construído assim e o caminho para transformá-lo num SaaS comercial.

---

## 1. O que aproveitamos de cada sistema líder

| Referência | Ponto forte que incorporamos | Onde está no Marketing CRM |
|---|---|---|
| **Pipedrive** | Funil visual por atividade. Todo negócio precisa ter um próximo passo e um alerta de negócio “apodrecendo” | Kanban com zonas Ganho/Perdido, alerta “sem próxima tarefa”, `rottingDays` por etapa |
| **HubSpot** | Linha do tempo única por empresa/contato e captura de leads com UTM | Timeline unificada (nota, ligação, WhatsApp, reunião, sistema) e UTMs no contato |
| **Salesforce** | RBAC granular, trilha de auditoria e API como produto | 6 perfis, `audit_logs` imutável, API REST com chaves de escopo limitado |
| **RD Station CRM / Agendor / Ploomes** | Linguagem e realidade brasileiras: WhatsApp como canal principal, pt-BR, R$ | Botões wa.me com mensagem pronta (venda e cobrança), formatação pt-BR/BRL, CNPJ |
| **Omie / Conta Azul / Bling (ERP)** | Receita recorrente e contas a receber integradas ao comercial | Contratos → cobranças mensais sem duplicar → baixa → MRR/churn |
| **Gainsight / ChurnZero (CS)** | Saúde da conta e prevenção de churn | Health score 0–100 (inadimplência, dias sem contato, contrato pausado) |
| **Linear / Superhuman** | Velocidade percebida e atalhos | Ctrl+K para busca global, arrastar com atualização otimista, telas renderizadas no servidor |

**O diferencial para vender:** o mercado separa CRM (vendas) e ERP/financeiro. Agências e empresas de serviço recorrente precisam dos dois ligados. Aqui o **negócio ganho vira contrato, o contrato vira cobrança e a cobrança alimenta MRR, churn e saúde da conta**, tudo automático, sem planilha no meio.

---

## 2. Nuvem ou servidor interno?

**Decisão: nuvem (SaaS multi-tenant), com o banco hospedado no Brasil.** A opção de servidor próprio fica disponível via Docker para clientes que exigirem.

| Critério | Nuvem gerenciada | Servidor interno (on-premise) |
|---|---|---|
| Custo inicial | Baixo (US$ 0–50/mês no começo) | Alto (servidor, link, nobreak, backup) |
| Disponibilidade | 99,9%+ com SLA do provedor | Depende de infraestrutura e equipe própria |
| Backup e recuperação | Automático, *point-in-time* | Manual e frequentemente esquecido |
| Segurança | Criptografia em repouso e em trânsito, patches automáticos | Responsabilidade integral da empresa |
| Acesso remoto e mobile | Nativo | Exige VPN e expõe a rede |
| Escalar para vender | Pronto: multi-tenant | Cada cliente vira um projeto de implantação |
| LGPD (transferência internacional) | Resolvido escolhendo a **região São Paulo** | Dados ficam no local |

**Por que o Brasil:** a LGPD (arts. 33–36) restringe a transferência internacional de dados. Manter o banco em `sa-east-1` (São Paulo) simplifica a conformidade e o argumento de venda (“seus dados não saem do Brasil”), além de reduzir a latência para usuários brasileiros.

---

## 3. Arquitetura

```
Navegador ──HTTPS──► Next.js 16 (Server Components + Server Actions)
                         │  proxy.ts → barreira de sessão
                         │  requireUser/requirePermission → RBAC
                         │  src/server/* → regras de negócio (tenant-scoped)
                         ▼
                    PostgreSQL 16 (região São Paulo)
                         ▲
Sites / Zapier / Make ──►│ /api/v1/leads (Bearer + escopo + rate limit)
Meta Lead Ads ──────────►│ /api/integrations/meta (assinatura HMAC)
                         │
                         └──► Webhooks de saída assinados (deal.won, invoice.paid…)
```

**Por que esta stack:**

- **Next.js com Server Components:** as telas são montadas no servidor e chegam prontas. O navegador baixa JavaScript só para o que é interativo (Kanban, modais). Resultado: abertura rápida mesmo em computador simples e 4G.
- **Server Actions:** formulários funcionam sem API intermediária, com proteção nativa contra CSRF (verificação de origem) e validação no servidor.
- **PostgreSQL:** robusto, transacional (dinheiro exige ACID), com JSONB para dados flexíveis (UTM, metadados) e índices compostos. É o banco mais oferecido por provedores gerenciados.
- **Drizzle ORM:** TypeScript puro e consultas tipadas, sem binário nativo, o que deixa o build e o *cold start* leves. Migrações SQL versionadas e legíveis.
- **Gráficos em SVG puro:** nenhuma biblioteca de gráficos (economiza cerca de 100 KB de JS por página).

### Desempenho (o que deixa o sistema leve)

1. Renderização no servidor e consultas em paralelo (`Promise.all`) em cada tela.
2. Índices compostos começando por `org_id` em todas as tabelas grandes.
3. Paginação no servidor (25–50 por página). Nada de carregar a base inteira.
4. Kanban com **atualização otimista**: o card muda na hora e o servidor confirma em seguida.
5. Pool de conexões configurável (`DB_POOL_SIZE`), build `standalone` (imagem Docker enxuta).
6. `loading.tsx` com *skeleton*: o usuário nunca vê tela branca.

---

## 4. Modelo de dados

```
organizations ─┬─ users ── sessions
               ├─ companies ─┬─ contacts
               │             ├─ deals ── stages ── pipelines
               │             ├─ contracts ── invoices
               │             └─ activities (timeline + tarefas)
               ├─ api_keys, webhooks
               └─ audit_logs, data_requests (LGPD)
```

- **Multi-tenant por coluna** (`org_id` em todas as tabelas, filtrado em toda consulta). É o modelo de Salesforce e HubSpot, mais barato de operar que um banco por cliente.
- **Dinheiro em centavos** (inteiro). Nunca float.
- **Exclusão lógica** (`deleted_at`) para dados comerciais e **anonimização** para dados pessoais.
- **Idempotência financeira:** índice único `(contract_id, competence)` impede cobrar duas vezes o mesmo mês.

---

## 5. Segurança

> Lista completa e atualizada de controles e riscos aceitos: [`SECURITY.md`](../SECURITY.md).

| Controle | Implementação |
|---|---|
| Senhas | `scrypt` (N=2¹⁵) com salt e comparação em tempo constante. Política de 10+ caracteres com letras e números |
| Sessões | Token aleatório de 256 bits. O banco guarda só o **hash** SHA-256. Cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Sessões revogáveis, e trocar a senha encerra as demais |
| Força bruta | Rate limit por IP + **bloqueio de 15 min após 5 erros** + resposta genérica com tempo equalizado (não revela se o e-mail existe) |
| Autorização | RBAC com 6 perfis e verificação **no servidor** em toda ação e página |
| Isolamento entre clientes | Toda consulta filtrada por `org_id` da sessão (testado: outra organização recebe 404 e lista vazia) |
| API | Chaves `mk_live_…` guardadas só como hash, escopos (`leads:write`, `crm:read`), revogáveis, 120 req/min |
| Webhooks | Saída assinada com HMAC-SHA256. Entrada do Meta validada por `X-Hub-Signature-256`. Bloqueio de destinos internos (SSRF) |
| Cabeçalhos | CSP, HSTS (preload), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` |
| Entradas | Zod em todas as ações. SQL sempre parametrizado (Drizzle). CSV protegido contra injeção de fórmulas |
| Auditoria | Login, falhas de login, exportações, alterações, LGPD, chaves de API: quem, o quê, quando e IP |

---

## 6. LGPD

| Exigência | Como o sistema atende |
|---|---|
| Base legal (art. 7º) | Campo obrigatório por contato: consentimento, legítimo interesse, contrato ou obrigação legal |
| Prova do consentimento (art. 8º) | Data, origem e texto do consentimento. Opt-in de marketing separado |
| Direitos do titular (art. 18) | Exportação JSON (acesso/portabilidade), edição (correção), anonimização (eliminação) |
| Prazo de resposta (art. 19) | Painel de solicitações com prazo automático de 15 dias e alerta de vencido |
| Registro das operações (art. 37) | Trilha de auditoria |
| Segurança (art. 46) | Seção 5 |
| Encarregado/DPO (art. 41) | E-mail do DPO configurável |
| Retenção (art. 16) | Prazo configurável por organização. A anonimização preserva os dados fiscais e contratuais exigidos por lei |

> Para vender como SaaS, a empresa que opera o sistema passa a ser **operadora** dos dados dos clientes dela (que são os controladores). Será necessário um **DPA (acordo de processamento de dados)** no contrato, a Política de Privacidade e o registro de suboperadores (provedor de nuvem, e-mail).

---

## 7. Roadmap para virar produto

### Fase 1: uso interno (pronto)
CRM + funil + financeiro recorrente + relatórios + API + Meta Ads + LGPD + auditoria.

### Fase 2: robustez para o primeiro cliente externo (4–6 semanas)
- [x] **2FA (TOTP)** com códigos de recuperação e exigência por organização
- [ ] Login com Google (SSO)
- [ ] **Row Level Security** no Postgres como segunda camada de isolamento entre clientes
- [ ] Rate limit e filas no **Redis/Upstash** (webhooks com reenvio automático)
- [x] Recuperação de senha por e-mail (Resend) e troca obrigatória de senha provisória
- [ ] Notificações de tarefas por e-mail
- [x] Editor de etapas do funil pela interface
- [ ] Múltiplos funis (ex.: Onboarding)
- [ ] Campos personalizados por organização (JSONB + definição de campos)
- [x] Importação de planilha CSV com mapeamento de colunas, simulação e deduplicação
- [x] Testes automatizados (Vitest) e CI no GitHub Actions com auditoria de dependências
- [ ] Monitoramento: Sentry (erros) + uptime em `/api/health` + backups diários verificados

### Fase 3: SaaS comercial (6–10 semanas)
- [ ] **Cadastro self-service** (trial de 14 dias) e onboarding guiado
- [ ] **Cobrança da assinatura** via Asaas/Iugu/Stripe (PIX, boleto, cartão), com planos e limites por usuário
- [ ] **Emissão de boleto/PIX nas cobranças dos clientes** (integração Asaas/Inter/Efí) com baixa automática por webhook. É o maior diferencial frente a CRMs puros
- [ ] **NFS-e** automática (via eNotas/Focus NFe)
- [ ] **WhatsApp Business Cloud API**: histórico de conversas no CRM, lembretes automáticos de cobrança e de reunião
- [ ] Integrações nativas: Google Calendar, Gmail/Outlook, RD Station Marketing, Google Ads (conversões offline)
- [ ] Automação “se isso, então aquilo” (ex.: sem resposta em 3 dias → tarefa de follow-up)
- [ ] White-label para agências revenderem (domínio e logo próprios)
- [ ] App mobile (PWA primeiro)

### Fase 4: diferenciais de IA
- [ ] Resumo automático de reuniões e ligações na linha do tempo
- [ ] Previsão de churn usando o health score + uso + pagamentos
- [ ] Sugestão de próxima melhor ação por oportunidade
- [ ] Qualificação automática de leads de formulário

---

## 8. Deploy e operação

### Opção recomendada (custo baixo, escala automática)
| Componente | Serviço | Região | Custo inicial estimado |
|---|---|---|---|
| Aplicação | Vercel Pro **ou** Railway/Render | São Paulo (`gru1`) | ~US$ 20/mês |
| Banco | Supabase Pro **ou** Neon | `sa-east-1` | US$ 0–25/mês |
| Domínio + DNS + WAF | Cloudflare | — | Grátis |
| Erros | Sentry | — | Grátis até 5 mil eventos |

### Checklist de produção
- [ ] `DATABASE_URL` com usuário de privilégio mínimo e `DATABASE_SSL=true`
- [ ] HTTPS obrigatório (o HSTS já está configurado)
- [ ] Backups automáticos com retenção de 30 dias + teste de restauração mensal
- [ ] `npm run db:migrate` no pipeline de deploy
- [ ] Trocar a senha do admin gerada pelo seed
- [ ] Configurar `META_*` se for usar o Meta Lead Ads
- [ ] Monitor de uptime apontando para `/api/health`
