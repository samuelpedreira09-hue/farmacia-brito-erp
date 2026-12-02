# Deploy e backup — Farmácia Brito ERP

Status: **plano**. Nada foi publicado. Cada passo marcado com (USUÁRIO) exige decisão ou conta do usuário.

## 1. Ambientes
| Ambiente | Banco | App |
|---|---|---|
| Desenvolvimento | Supabase `farmacia-brito-erp` (ref `pldblxsfpgajaulqtkwo`), com seed e usuários de dev (ADR-016) | `pnpm dev` local |
| Produção (USUÁRIO) | **Projeto Supabase NOVO**, sem seed e sem usuários de dev | Vercel |

Não promova o projeto de desenvolvimento a produção: ele tem senhas de dev e dados fictícios.

## 2. Banco de produção
1. (USUÁRIO) Criar o projeto Supabase de produção (região sa-east-1), de preferência no plano Pro (backups diários).
2. Aplicar TODAS as migrações de `supabase/migrations/` em ordem de nome (o Maestro faz via MCP ou `supabase db push`).
3. Rodar os advisors de segurança e performance; o esperado é só current_app_role/has_role/is_active_user (intencionais) + proteção de senhas vazadas.
4. (USUÁRIO) Ligar a proteção de senhas vazadas (Authentication → Policies).
5. Criar o primeiro gerente: convidar pelo painel do Supabase Auth e inserir o `profiles` com role `admin`. Depois disso, os demais usuários entram pela tela Configurações → Usuários.
6. Preencher em Configurações → SNGPC: CNPJ da farmácia (settings.pharmacy_cnpj), CPF do RT transmissor e os códigos de documento (XSD oficial).

## 3. App na Vercel
1. (USUÁRIO) Conta/projeto na Vercel ligado ao repositório GitHub (o repositório ainda não tem remoto).
2. Variáveis de ambiente (Production):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (do projeto de produção)
   - `SUPABASE_SECRET_KEY` (só servidor; Sensitive)
   - `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` (chave estável; necessária com mais de uma instância)
   - NUNCA definir `NEXT_PUBLIC_DATA_SOURCE` em produção (o modo mock é só para desenvolvimento).
3. Região da função: `gru1` (São Paulo), perto do banco sa-east-1.
4. Domínio próprio (USUÁRIO) e HTTPS (automático na Vercel).

## 4. Backup
- **Plano Pro do Supabase:** backups diários automáticos com 7 dias de retenção; PITR é opcional (pago).
- **Cópia independente (recomendado):** GitHub Action semanal com `pg_dump` usando a connection string de produção em um secret (`SUPABASE_DB_URL`), guardando o dump criptografado como artifact privado ou num bucket próprio. O Maestro escreve a Action quando houver repositório remoto e o secret.
- **Teste de restauração:** pelo menos uma vez por trimestre, restaurar o dump num projeto descartável e rodar `pnpm db:test` contra ele.
- **SNGPC:** os XML gerados ficam em `sngpc_exports` (estão dentro do backup do banco).

## 5. Antes de publicar (checklist)
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` verdes no main
- [ ] E2E com credenciais de um usuário de teste do ambiente de produção (ou staging)
- [ ] Auditoria de segurança da F4 sem bloqueantes
- [ ] Advisors de produção sem achados novos
- [ ] Senhas de dev nunca usadas em produção
