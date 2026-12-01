# BOARD — Farmácia Brito ERP

Formato: `[ID] [AGENTE] [todo|doing|review|done] título` / `- contexto | arquivos permitidos | critério de aceite | depende de`

## Estado
- Fase atual: **F1 CONCLUÍDA** (01/12/2026, merge 84196c4). Próxima: F2 — aguardando planejamento do Maestro e decisões do usuário.
- Agentes: T2 BACKEND (Codex) em C:\fb-backend · T3B FRONTEND (Claude Code) em C:\fb-frontend — substitui o T3 FRONTEND (Antigravity), sem cota até ~08/12/2026 (fica parado no canvas) · T4 SUPORTE (OpenCode, DeepSeek V4.1 Flash Free) em C:\fb-suporte.
- Antes de começar: `git merge main` no seu worktree, depois `pnpm install`.
- Comandos de verificação (todos devem passar na entrega): `pnpm typecheck` · `pnpm lint` · `pnpm test`.
- Leitura obrigatória: AGENTS.md, DECISIONS.md (ADR-003 a 007), `/src/lib/contracts/*`, `supabase/migrations/*`.

## F0 — Fundação (Maestro)
[F0-01] [T1] [done] Passo 0: orquestra, worktrees, regras (CLAUDE.md, AGENTS.md, GEMINI.md)
[F0-02] [T1] [done] Scaffold Next.js 16 + Tailwind 4 + shadcn + Supabase config + CI (GitHub Actions) + Vitest/Playwright
[F0-03] [T1] [done] Schema + RLS (`supabase/migrations`), contratos (`src/lib/contracts`), tokens (`src/styles/tokens.css`), harness PGlite (`tests/db`)

## F1 — T2 BACKEND
[F1-T2-01] [T2] [done] Serviço de movimentações, saldo e FEFO (review 2 aprovado; merge junto com F1-T2-02)
- contexto: implementar as actions `stock.*` de `src/lib/contracts/api.ts` (registro `ACTIONS`). Separar: (a) domínio puro `src/server/stock/fefo.ts` — `planFefo(lots: {id, lot_number, expires_on, created_at, balance}[], quantity, today): PlanFefoOutput` (ADR-005: ignora vencidos e saldo ≤ 0; ordem expires_on, created_at, lot_number); (b) repositório Supabase `src/server/stock/repository.ts`; (c) actions `src/server/actions/stock.ts` ("use server", validam input com Zod do contrato, retornam `ActionResult`, traduzem SQLSTATE com `PG_ERROR_MAP`, mensagens pt-BR). Gravação sempre via `rpc('register_movements')`. Estorno via `reverses_movement_id`. `writeOffExpired` pula controlados se o usuário não for RT e lista em `skipped_rt_required`.
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: testes Vitest unitários do FEFO + integração em PGlite (importe `tests/db/harness.ts`; não altere tests/db) cobrindo: lote vencendo hoje (vendável), lote vencido (ignorado/bloqueado), saldo que ficaria negativo (falha inteira, nada gravado), dois lotes com a mesma validade (desempate determinístico), estorno (saldo volta; estornar estorno falha), venda que consome mais de um lote (movimentos por lote, soma = quantidade), shortfall. typecheck/lint/test verdes.
- depende de: F0-03
[F1-T2-02] [T2] [done] Alertas + busca de produtos (review 1: busca no banco, ADR-011)
- contexto: `alerts.list` (expired_with_stock, expiry_critical, expiry_warning, below_min, out_of_stock; usa limiares de `settings`; severidade: expired/out_of_stock=high, critical/below_min=medium, warning=low), `products.search` (EAN exato primeiro; depois nome/princípio ativo por prefixo e por contém, case/acento-insensível no TS se preciso), `products.getByEan`. Actions em `src/server/actions/alerts.ts` e `src/server/actions/products.ts`.
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: testes de integração em PGlite para cada tipo de alerta e para a ordem da busca; typecheck/lint/test verdes.
- depende de: F1-T2-01 (pode começar em paralelo)
[F1-T2-03] [T2] [done] Review das entregas do T3 (F1-T3-01 e F1-T3-02) — rodada 1: 5 bloqueantes + 2; rodada 2: 5/7 ok, faltam modais sobrepostos e PageQuery com q > 100 (review 3 aprovado)
- contexto: revisar tipos, uso dos contratos, chamadas à API (mocks compatíveis com os schemas), tratamento de erro (`ActionResult`), loading, estados vazios. Mandar o review direto ao T3 (`maestri ask "T3 FRONTEND" ...`) com cópia ao Maestro.
- arquivos permitidos: nenhum (só leitura de C:\fb-frontend)
- critério de aceite: lista de achados bloqueantes / não bloqueantes enviada.
- depende de: F1-T3-01/02 em review

## F1 — T3 FRONTEND
[F1-T3-01] [T3B] [done] Shell do app: sidebar, topbar, Ctrl+K, providers
- contexto: grupo de rotas `src/app/(app)/` com layout do shell e páginas placeholder para todos os itens do menu (Visão geral `/`, `/estoque/produtos`, `/estoque/lotes`, `/estoque/entradas`, `/estoque/inventario`, `/balcao`, `/controlados`, `/relatorios`, `/configuracoes`). Sidebar recolhível (estado salvo em localStorage, ícones lucide, item ativo com `layoutId`), topbar com busca global, paleta Ctrl+K (busca produto por nome/princípio ativo/EAN usando mock tipado `SearchProductsOutput` em `src/lib/ui/mocks/`; navegação para telas), atalhos F2 (foca busca) e F4 (nova entrada). Providers: TanStack Query, `MotionConfig reducedMotion="user"` + `LazyMotion features={domAnimation}` (use `m.*`, não `motion.*`), tema claro/escuro por classe `.dark` no `<html>` sem dependência nova. Pode refinar `src/styles/tokens.css` sem renomear tokens e mantendo o contraste AA. Mover a home atual (`src/app/page.tsx`) para dentro do grupo.
- arquivos permitidos: src/app/** (exceto src/app/api), src/components/**, src/styles/**, src/lib/ui/**, src/hooks/**, components.json; package.json/pnpm-lock.yaml só para `cmdk`/`sonner` (ADR-003)
- critério de aceite: navegação completa por teclado; prints em 1366x768, 1920x1080 e tablet (claro e escuro) anexados em `docs/screens/F1-T3-01/`; typecheck/lint/test verdes; `pnpm build` ok.
- depende de: F0-03
[F1-T3-02] [T3B] [done] Componentes base
- contexto: em `src/components/`: `DataTable` (TanStack Table v9; recebe `Page<T>` e emite `PageQuery` — paginação/ordenação no servidor; densidade confortável/compacta via `--row-h-*`; colunas configuráveis; filtros salvos em localStorage; exportar CSV (`;` separador, BOM UTF-8 para Excel pt-BR); skeleton; estado vazio com ação; sem animação em linhas), `BadgeValidade` (usa `getExpiryStatus` + `expiryLabel` dos contratos; sempre cor + ícone + texto), `BadgeClasse` (tarja vermelha, controlado com lista, antimicrobiano, GLP-1), `KpiCard` (contador animado via motion value / AnimateNumber; stagger só no 1º carregamento), `Drawer` lateral (AnimatePresence, foco preso, Esc fecha), `ScannerInput` (autofoco, detecta leitor USB: teclas rápidas + Enter; valida EAN com dígito verificador; pulso verde no sucesso, tremida curta no erro; 150–250 ms). Página de vitrine `src/app/(app)/dev/componentes/page.tsx` com todos os estados.
- arquivos permitidos: os mesmos de F1-T3-01, mais tests/ui/**
- critério de aceite: testes Vitest (projeto `dom`) de BadgeValidade (4 faixas + "vence hoje"), ScannerInput (leitura válida/ inválida) e DataTable (vazio, skeleton, CSV); prints da vitrine nos 3 tamanhos; typecheck/lint/test verdes.
- depende de: F0-03

## F1 — T4 SUPORTE
[F1-T4-01] [T4] [done] Validadores e máscaras com testes
- contexto: criar `src/lib/validators/` com um arquivo por documento, funções puras, sem dependências:
  - `cnpj.ts`: `onlyDigits(v: string): string`, `isValidCnpj(v: string): boolean` (14 dígitos, rejeita todos iguais, 2 dígitos verificadores módulo 11 com pesos 5,4,3,2,9,8,7,6,5,4,3,2 e 6,5,4,3,2,9,8,7,6,5,4,3,2), `formatCnpj(v)` → "12.345.678/0001-95".
  - `cpf.ts`: `isValidCpf(v)` (11 dígitos, rejeita todos iguais, DV módulo 11), `formatCpf(v)` → "123.456.789-09".
  - `ean.ts`: `isValidEan(v)` aceita GTIN-8/12/13/14 (DV: pesos 3 e 1 a partir da direita, excluindo o DV), `ean13CheckDigit(first12: string): number`.
  - `crm.ts`: `isValidCrm(numero: string, uf: string)` → número 4 a 7 dígitos e UF na lista das 27 UFs; exporte `UFS` (array das 27 siglas).
  - `index.ts` reexporta tudo.
  Exemplos: `isValidCnpj("11.222.333/0001-81") === true`, `isValidCnpj("11.222.333/0001-80") === false`, `isValidCpf("529.982.247-25") === true`, `isValidEan("7891234567895") === true`, `ean13CheckDigit("789123456789") === 5`, `isValidCrm("123456","BA") === true`, `isValidCrm("12","BA") === false`.
- arquivos permitidos: src/lib/validators/**, tests/unit/validators/**
- critério de aceite: testes em `tests/unit/validators/*.test.ts` com ao menos 5 casos válidos e 5 inválidos por função (incluindo string vazia, com máscara, sem máscara, todos dígitos iguais); `pnpm test`, `pnpm typecheck`, `pnpm lint` verdes. Entrega: lista de arquivos + saída dos testes.
- depende de: F0-03
[F1-T4-02] [T4] [done] Seeds realistas
- contexto: escrever SQL puro em `supabase/seed/10_catalog.sql` e `supabase/seed/20_lots.sql` (o `00_users.sql` é do Maestro: use os IDs fixos de lá — estoquista `00000000-0000-4000-8000-000000000004` como `created_by`/`user_id`).
  - 15 laboratórios (`manufacturers`): EMS, Eurofarma, Aché, Medley, Neo Química, Germed, Cimed, Prati-Donaduzzi, Biolab, Libbs, Sanofi, Novo Nordisk, Bayer, Hypera, Teuto. CNPJ pode ser null.
  - 10 fornecedores (`suppliers`): distribuidoras fictícias com CNPJ VÁLIDO (use `isValidCnpj` de F1-T4-01 para gerar/verificar), endereço em Feira de Santana-BA ou Salvador-BA em `address` jsonb `{"logradouro","numero","bairro","cidade","uf","cep"}`.
  - 200 produtos (`products`) reais do mercado brasileiro (nome comercial + DCB + apresentação), EAN-13 começando com 789 e DV correto, NCM 30049099 (ou 30049069 etc.), `anvisa_registry` com 13 dígitos, preços coerentes (cost < sale ≤ pmc), `min_stock` 0–20, `location_aisle` "G01".."G12", `location_shelf` "P1".."P5". Classificação: 150 entre `free` e `red_label`; 20 `controlled` com `controlled_list` (B1 p/ benzodiazepínicos, C1 p/ antidepressivos/anticonvulsivantes, A1 só 2 itens); 25 `antimicrobial`; 5 `glp1`.
  - Lotes (`20_lots.sql`): 1 a 3 lotes por produto; `expires_on` relativo: `current_date + N` com distribuição ≈ 5% vencidos (N<0), 10% críticos (0–30), 15% atenção (31–90), 70% ok (91–720). Para cada lote, 1 movimento `entry` em `stock_movements` com quantidade 5–120 e `reason` = 'Carga inicial (seed)'. Use CTEs ou `insert ... select` para referenciar ids por EAN/lot_number (sem UUID fixo para produtos/lotes).
- arquivos permitidos: supabase/seed/10_catalog.sql, supabase/seed/20_lots.sql, tests/seed/**
- critério de aceite: `tests/seed/seed.test.ts` que usa `createTestDb()` de `tests/db/harness.ts`, executa os 3 arquivos de seed em ordem e verifica: 15 manufacturers, 10 suppliers com CNPJ válido, 200 products com EAN válido e únicos, contagem por classificação exata, todo produto com ≥1 lote, nenhum saldo negativo, ao menos 1 lote em cada faixa de validade. `pnpm test` verde.
- depende de: F1-T4-01

## Perguntas abertas ao usuário
- ~~Criar o projeto Supabase~~ FEITO (ADR-012)
- ADR-006: antimicrobiano segue regra de controlado para ajuste? Admin pode finalizar dispensação?
- Recarregar créditos do OpenCode para usar DeepSeek V4 Pro no T4?
