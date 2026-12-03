# Segurança do Proleads CRM

## Como reportar uma vulnerabilidade
Não abra issue pública. Envie os detalhes ao responsável técnico da Proleads por canal privado. Resposta inicial em até 2 dias úteis.

## Controles implementados

| Camada | Controle |
|---|---|
| **Autenticação** | Senhas com scrypt (N=2¹⁵) + salt; política de 10+ caracteres com letras e números, bloqueio de senhas comuns e do próprio nome/e-mail |
| | **2FA (TOTP)** compatível com Google/Microsoft Authenticator, anti-replay, 10 códigos de recuperação (guardados só como hash), exigível para toda a organização |
| | Bloqueio da conta por 15 min após 5 erros; rate limit por IP; mensagens e tempo de resposta que não revelam se o e-mail existe |
| | Recuperação de senha por e-mail: token aleatório de 256 bits, guardado como hash, uso único, 30 min, encerra todas as sessões |
| | Senha provisória de convite/redefinição exibida uma única vez e **troca obrigatória** no 1º acesso |
| **Sessão** | Cookie `__Host-` HttpOnly/Secure/SameSite=Lax; banco guarda só o hash; expira em 7 dias ou 12 h sem uso; revogável; troca de senha encerra as demais |
| **Autorização** | RBAC com 6 perfis verificado no servidor em toda página, ação e rota; exportação/importação em massa só para gestores; organização sempre tem ao menos um proprietário ativo |
| **Isolamento (multi-tenant)** | Todo ID recebido do navegador é validado contra a organização da sessão antes de ser gravado (anti-IDOR); consultas sempre filtradas por organização |
| **Navegador** | CSP estrita com nonce por requisição (`strict-dynamic`), HSTS preload, X-Frame-Options DENY, COOP/CORP same-origin, Permissions-Policy, sem cache em páginas autenticadas |
| **Entradas** | Validação com Zod em todas as ações; SQL parametrizado; proteção contra open redirect; CSV com neutralização de fórmulas; limites de tamanho |
| **Integrações** | Chaves de API só como hash, com escopo e revogáveis; limite por chave e por IP; honeypot anti-robô; webhooks de saída assinados (HMAC) com proteção SSRF (IP validado no momento da conexão, sem seguir redirecionamentos); webhook do Meta exige assinatura |
| **Dados em repouso** | Segredos de 2FA e webhooks cifrados com AES-256-GCM (`APP_ENCRYPTION_KEY`) |
| **Auditoria** | Logins, falhas, bloqueios, 2FA, exportações, importações, LGPD e alterações; tabela **imutável** (trigger no banco bloqueia UPDATE/DELETE) |
| **Operação** | Servidor recusa iniciar em produção sem chave de criptografia, HTTPS e banco configurados; CI com testes, auditoria de dependências e Dependabot |

## Configuração obrigatória em produção
- `APP_ENCRYPTION_KEY` (32 bytes base64, em cofre de segredos)
- `APP_URL` com https
- `TRUSTED_IP_HEADER` de acordo com o proxy de borda (`x-real-ip` na Vercel/Nginx, `cf-connecting-ip` no Cloudflare)
- `RESEND_API_KEY` e `MAIL_FROM` com domínio verificado (SPF, DKIM, DMARC)
- Usuário do banco com privilégio mínimo, SSL e backups com retenção de 30 dias
- Ativar “Exigir 2FA de toda a equipe” em Configurações

## Riscos conhecidos e aceitos
- **Rate limit em memória:** vale por instância. Com várias instâncias, migrar para Redis/Upstash.
- **`esbuild` (moderada, GHSA-67mh-4wv8-2f99) em `drizzle-kit`:** ferramenta só de desenvolvimento; a falha afeta o servidor de desenvolvimento do esbuild, que o projeto não usa. Dependências de produção: 0 vulnerabilidades.
- **`style-src 'unsafe-inline'`:** necessário para estilos inline do React; scripts seguem estritos por nonce.
- **Row Level Security no Postgres:** planejado como 2ª camada de isolamento (hoje o isolamento é garantido na aplicação e coberto por testes).
