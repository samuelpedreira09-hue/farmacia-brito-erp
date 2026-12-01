# Farmácia Brito ERP

Sistema de gestão para farmácia de balcão: cadastro de produtos com classificação ANVISA (livre, tarja vermelha, controlado da Portaria 344/98 com lista, antimicrobiano e GLP-1), estoque **por lote** com saída FEFO e bloqueio de lote vencido, entradas manuais e por NF-e com tela de conferência, vendas no balcão, dispensação de controlados com receita, inventário, alertas de validade/estoque mínimo e relatórios. O acesso é multiusuário (gerente, farmacêutico RT, balconista e estoquista) com RLS no banco e auditoria imutável de estoque, preço e permissões.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript strict
- Tailwind CSS 4 + shadcn/ui (sobre `@base-ui/react`)
- Motion (`motion/react`)
- TanStack Query 5 + TanStack Table 9
- React Hook Form + Zod
- Recharts + lucide-react
- Supabase (Postgres, Auth, RLS, Storage)
- Testes: Vitest 5 (com PGlite) e Playwright; CI no GitHub Actions

## Como rodar

1. `pnpm install`
2. Copie `.env.example` para `.env.local` e preencha a URL e a chave publicável do projeto Supabase (Supabase → Project Settings → API)
3. `pnpm dev`
4. Abra http://localhost:3000

## Scripts

| Comando | O que faz |
| --- | --- |
| `pnpm dev` | Sobe o servidor de desenvolvimento |
| `pnpm build` | Gera o build de produção |
| `pnpm start` | Serve o build de produção |
| `pnpm typecheck` | Gera os tipos de rota do Next e roda `tsc --noEmit` |
| `pnpm lint` | Roda o ESLint |
| `pnpm test` | Roda todos os testes do Vitest (unitários, banco em PGlite e UI) |
| `pnpm test:watch` | Vitest em modo watch |
| `pnpm test:e2e` | Playwright (exige os navegadores do Playwright já instalados no ambiente) |
| `pnpm db:test` | Roda só os testes de banco (migrações e RLS em PGlite) |

## Estrutura

```text
src/app/             Rotas e telas (App Router); o grupo (app) é o shell com sidebar e topbar
src/components/      Componentes de UI (DataTable, badges, drawer, scanner, shell)
src/server/          Actions ("use server"), repositórios e regras de domínio
src/lib/contracts/   Contratos Zod e tipos das actions — fonte da verdade da API
src/lib/validators/  Validadores de CNPJ, CPF, EAN/GTIN e CRM
supabase/migrations/ Migrações SQL (schema, RLS, funções) — dono: Maestro
supabase/seed/       Seeds de desenvolvimento (usuários, catálogo, lotes)
tests/db/            Testes de migrações, triggers e RLS em PGlite
tests/server/        Testes das actions e regras de backend
tests/ui/            Testes de componentes (jsdom)
tests/e2e/           Testes de ponta a ponta (Playwright)
tests/unit/          Testes unitários de utilitários (validadores etc.)
tests/seed/          Validação dos seeds
tests/fixtures/      Dados de teste (ex.: XMLs de NF-e)
```

## Banco de dados

- O banco é Supabase (Postgres + Auth + RLS + Storage). Schema, políticas e funções ficam em `supabase/migrations` e são aplicados na ordem dos arquivos.
- As migrações, triggers e políticas são testadas localmente em Postgres embutido (PGlite) por `tests/db/harness.ts` — não é preciso Docker.
- Segredos ficam só em `.env.local`, que é ignorado pelo git. `.env.example` contém apenas placeholders. **Nunca commite chaves.**
- As regras críticas são garantidas no próprio banco: saldo = soma das movimentações (imutáveis, correção só por estorno), FEFO, lote vencido bloqueado para venda, ajuste de controlado/antimicrobiano só pelo RT e auditoria imutável.

## Time de agentes

O projeto é construído por agentes que trabalham em worktrees separados, coordenados pelo Maestro:

- **T1 MAESTRO** (Claude Code) — branch `main` em `C:\ESTOQUE FARMA`
- **T2 BACKEND** (Codex) — worktree `C:\fb-backend`
- **T3B FRONTEND** (Claude Code) — worktree `C:\fb-frontend`
- **T4 SUPORTE** (OpenCode/DeepSeek) — worktree `C:\fb-suporte`

O andamento das tarefas fica em `BOARD.md` e as decisões de arquitetura em `DECISIONS.md`, ambos na raiz do repositório (também disponíveis nas notas compartilhadas `BOARD` e `DECISIONS` do Maestri). As regras de cada agente e as regras de negócio invioláveis estão em `AGENTS.md` e em `docs/rules/`.
