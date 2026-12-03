# BOARD — Farmácia Brito ERP

Formato: `[ID] [AGENTE] [todo|doing|review|done] título` / `- contexto | arquivos permitidos | critério de aceite | depende de`

## Estado
- Fase atual: **F3 CONCLUÍDA** (02/12/2026, merge eed1bb1; 463 testes; E2E 5/5). Próxima: F4 (E2E amplo, auditoria de RLS/segurança, acessibilidade, performance, deploy, backup). Pendências do usuário: SUPABASE_SECRET_KEY (convite de usuários), XSD do SNGPC (códigos de documento), credenciais para prints.
- (histórico) F2 CONCLUÍDA (merge 4f1bc4d + E2E d135e61). Pendências da F2: prints logados (credenciais), F2-T2-07 + Drawer por lot_id exato. **F3 em preparação** (dispensação no banco; SNGPC aguarda decisão da unidade).
- (histórico) F2 (telas operacionais). F1 concluída (merge 84196c4). Contratos da F2 no main (commit 81b0992): `src/lib/contracts/api-f2.ts` + migração `20261202000100_f2_operations.sql` (ADR-014). Supabase real: ADR-012.
- Agentes: T2 BACKEND (Codex) em C:\fb-backend · T3B FRONTEND (Claude Code) em C:\fb-frontend · T3 FRONTEND (Antigravity, de volta em 02/12) em C:\fb-frontend-reports (branch feat/frontend-reports) — frontend dividido para poupar tokens do Claude · T4 SUPORTE (OpenCode, DeepSeek V4.1 Flash Free) em C:\fb-suporte.
- Antes de começar: `git merge main` no seu worktree, depois `pnpm install`.
- Comandos de verificação (todos devem passar na entrega): `pnpm typecheck` · `pnpm lint` · `pnpm test`.
- Leitura obrigatória: AGENTS.md, DECISIONS.md (todos os ADRs, em especial 005, 009, 010, 011, 014 e 015), `/src/lib/contracts/*`, `supabase/migrations/*`.
- Next 16: confira APIs em `node_modules/next/dist/docs/` antes de usar (ex.: `middleware` virou `proxy`).

## Estado do Maestro (para retomar em sessão nova) — atualizado 01/12/2026
- **Supabase real:** projeto `farmacia-brito-erp`, ref `pldblxsfpgajaulqtkwo` (sa-east-1). Migrações aplicadas via MCP: 0100–0700 e 20261202000100/0200/0300 + 20261203000100/0200/0250/0300/0400/0500 (TODAS as de `supabase/migrations`). Seed carregado (200 produtos, 401 lotes) com `scripts/seed-remote.mts`. 4 usuários de dev (ADR-016); as senhas estão com o usuário, NÃO no repo. A cada migração nova: aplicar no projeto, rodar advisors (security + performance) e conferir os tipos gerados (ADR-013).
- **Integração da F2 FEITA:** merge f35d1c9 (backend inteiro + login + Dashboard + registry real). E2E com login real verde (f936362), rodando com E2E_EMAIL/E2E_PASSWORD da conta estoque@.
- **Depois do merge:** o T3B segue com F2-T3-02 (dados reais), depois F2-T3-04 (Entradas/NF-e com units_per_package, ADR-018) e F2-T3-05 (Balcão com bloqueio de controlado/antimicrobiano/GLP-1 + Inventário). O T2 faz os reviews (F2-T2-05). O T4 está livre.
- **Cotas:** o T3 (Antigravity) volta por volta de 08/12 (aí o frontend pode voltar a ele). O Codex (T2) tem limite de 5 h e estoura com frequência. O T4 usa DeepSeek grátis.
- **Lições:** (1) só commitar com `pnpm typecheck` em exit 0 (houve 2 deslizes); (2) `SELECT ... FOR UPDATE` passa pela política RLS de UPDATE (ADR-014); (3) Zod 4: `.partial()` preserva `.default()` (ADR-017); (4) o Supabase concede DELETE/TRUNCATE por padrão (ADR-012); (5) sem Python nem Docker na máquina; Node 26 roda .mts nativo.
- **Próxima fase (F3):** Controlados (receita + dispensação para controlled/antimicrobial/glp1, escrituração e XML SNGPC), Relatórios, Usuários e permissões, Auditoria. Contratos e migração do Maestro ANTES de delegar.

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

## F2 — Maestro
[F2-T1-01] [T1] [done] Contratos F2 + migração (ADR-014) + 4 usuários de dev e seed no Supabase real (scripts/seed-remote.mts)
[F2-T1-02] [T1] [todo] Merge e revisão de cada entrega; conferência dos tipos gerados a cada migração (ADR-013)

## F2 — T2 BACKEND (máx. 2 em doing; ordem: 01+02, depois 03, depois 04)
[F2-T2-01] [T2] [done] Autenticação e sessão (APROVADO no commit 215db29; merge junto com F2-T3-01, porque sem /login o proxy deixaria o main inutilizável)
- contexto: actions `auth.signIn` (supabase.auth.signInWithPassword; mensagem pt-BR "E-mail ou senha incorretos" sem revelar qual), `auth.signOut`, `auth.getSession` (SessionInfo; perfil inativo → null). Proteção de rotas com o arquivo `src/proxy.ts` do Next 16 (confira nome/assinatura em node_modules/next/dist/docs): renova a sessão (@supabase/ssr) e redireciona quem não tem sessão para `/login?next=<rota>`. Liberar `/login`, assets e `/_next`. Usuário logado em `/login` → `/`.
- arquivos permitidos: src/server/**, src/proxy.ts, tests/server/**
- critério de aceite: testes unitários do proxy (rota protegida sem sessão → redirect; /login liberado) e das actions com client mockado; typecheck/lint/test verdes.
- depende de: F2-T1-01
[F2-T2-02] [T2] [done] Produtos, catálogo e dashboard (APROVADO em ab37319; merge junto com F2-T2-01/F2-T3-01)
- contexto: `products.list` (paginação no banco, ADR-010; junte product_stock + manufacturer; filtros do contrato; `below_min`), `products.get` (produto + stock + lotes com saldo em ordem FEFO via v_lot_rows), `products.create`, `products.update` (só envia campos presentes; preço por não-admin → o banco devolve P0003 → RT_REQUIRED com a mensagem do banco), `catalog.listManufacturers`, `catalog.listSuppliers` (ativos, ordem alfabética), `dashboard.getSummary` (rpc dashboard_summary, valida com o tipo do contrato; números vêm como numeric → converta para number).
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: integração em PGlite para list (filtros, paginação, below_min), create (controlado sem lista → VALIDATION), update de preço por estoquista → RT_REQUIRED, dashboard (shape completo); typecheck/lint/test verdes.
- depende de: F2-T1-01
[F2-T2-03] [T2] [done] Importação de NF-e (XML) (APROVADO em 63f5c71; merge com o login)
- contexto: parser em `src/server/nfe/parse.ts` com fast-xml-parser (ADR-015): chave (infNFe@Id sem "NFe", 44 dígitos), ide (nNF, serie, dhEmi), emit (CNPJ, xNome, xFant, IE, fone, enderEmit → address {logradouro,numero,bairro,cidade,uf,cep}), det/prod (nItem, cProd, cEAN ou cEANTrib — "SEM GTIN" → null, xProd, NCM, qCom inteiro, vUnCom), med (cProdANVISA, vPMC), rastro (nLote, qLote, dFab, dVal). Um `det` com N `rastro` vira N itens (um por lote, quantidade = qLote). Sem rastro: lote/validade ficam vazios para a conferência preencher. Erros de XML → VALIDATION com mensagem pt-BR ("Arquivo não é uma NF-e válida", "NF-e sem itens"...). Actions: `nfe.upload` (parse → insere nfe_imports(draft, parsed com emit) + itens → sugestões: EAN exato em products, senão nome normalizado), `nfe.get`, `nfe.confirm` (rpc confirm_nfe_import), `nfe.cancel`, `nfe.list`. Duplicada (23505) → CONFLICT "Esta NF-e já foi importada".
- arquivos permitidos: src/server/**, tests/server/**, package.json/pnpm-lock.yaml (só fast-xml-parser)
- critério de aceite: testes do parser com os XMLs de `tests/fixtures/nfe/` (F2-T4-01) cobrindo: 2 rastros no mesmo det, SEM GTIN, sem rastro, XML inválido; integração upload→confirm em PGlite; typecheck/lint/test verdes.
- depende de: F2-T4-01
[F2-T2-04] [T2] [done] Vendas e inventário (APROVADO em 1200703; merge com o login)
- contexto: `sales.register` (para cada item, planFefo; shortfall → INSUFFICIENT_STOCK com o nome do produto; depois rpc register_sale com as alocações), `sales.cancel` (só no mesmo dia em America/Bahia e só o vendedor ou admin: estorna cada movimento via register_movements com reverses_movement_id e marca a venda cancelled com cancel_reason), `inventory.start/get/recordCount/close` (get monta InventoryLine com o saldo atual de cada lote contado + lotes com saldo ainda não contados dos mesmos produtos).
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: integração em PGlite: venda multi-lote, controlado bloqueado (RT_REQUIRED), venda acima do saldo, cancelamento (saldo volta), cancelamento em outro dia → BUSINESS_RULE; inventário com recontagem e fechamento; typecheck/lint/test verdes.
- depende de: F2-T2-02
[F2-T2-06] [T2] [done] (APROVADO em bb9895b; merge com o login) Decisões do usuário: unidade de embalagem na NF-e e GLP-1 (ADR-018)
- contexto: (a) parser: para cada item, `units_per_package` = qTrib/qCom quando uTrib (normalizado em maiúsculas) ∈ {UN, UND, UNID, UNIDADE, FR, AMP, CP, COMP} e a divisão é inteira ≥ 1; senão 1. `quantity` continua a COMERCIAL (qCom, ou qLote quando há rastro) e `unit_cost` = vUnCom. Envie `units_per_package` em cada item do create_nfe_draft (a RPC já aceita). As sugestões (NfeItemSuggestion.item) passam a trazer o campo. (b) `nfe.confirm` repassa `units_per_package` da decisão, quando vier. (c) `planSaleLines`: bloquear também `glp1` (mesma mensagem e RT_REQUIRED); o banco já bloqueia.
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: testes do parser (uTrib UN com qTrib = 12 × qCom → fator 12; uTrib CX → 1; divisão não inteira → 1); integração confirm com fator corrigido; venda de GLP-1 → RT_REQUIRED; typecheck/lint/test verdes.
- depende de: migração 20261202000300 (no main e no Supabase)
[F2-T2-07] [T2] [done] (2d8ba64, no main) stock.listLots com filtro lot_id (contrato f7f8205) + 1 teste — destrava o Drawer do lote (F2-T3-02)
[F2-T2-05] [T2] [doing] Reviews das entregas do T3B (F2-T3-*), como na F1. Direto ao T3B, com cópia ao Maestro.

## F2 — T3B FRONTEND (máx. 2 em doing; ordem: 02+03, depois 01, 04, 05)
Regras gerais da F2 para telas: dados SÓ via actions dos contratos (TanStack Query, chaves estáveis); enquanto a action do T2 não estiver no main, use mock tipado em src/lib/ui/mocks/ com a MESMA assinatura e troque quando sair. Toda tela: loading (skeleton), vazio útil, erro com "Tentar novamente", textos pt-BR, BRL/datas via `format.ts`, prints 1366x768 + 1920x1080 + tablet em docs/screens/<ID>/.
[F2-T3-01] [T3B] [done] Login e sessão no shell (review 1: falha fechada sem loader + safeNext com URL; commit de integração com feat/backend)
- contexto: `/login` (fora do grupo (app); RHF + zod `signInInput`; Enter envia; erro inline; após login vai para `next` — SÓ se começar com "/" e não com "//" (evita open redirect; senão vai para "/")), menu do usuário na topbar (nome, papel com APP_ROLE_LABEL, Sair), shell esconde itens que o papel não usa (ex.: Balcão para estoquista) — só UX; a segurança é do banco.
- arquivos permitidos: src/app/** (exceto src/app/api), src/components/**, src/lib/ui/**, src/styles/**, tests/ui/**
- critério de aceite: testes dom do formulário (validação, erro, submit); E2E local só se houver usuário de dev; prints.
- depende de: F2-T2-01
[F2-T3-02] [T3B] [done] Produtos, Lotes & Validade e Alertas (merge até f6c2676 com busca interina do lote; a troca para lot_id exato vem com a F2-T2-07; PRINTS PENDENTES: credenciais)
- contexto: `/estoque/produtos` (DataTable com products.list; filtros por classificação/ativo/abaixo do mínimo; Drawer com products.get: dados, BadgeClasse, saldo, lotes FEFO com BadgeValidade; botão Novo/Editar → formulário RHF com createProductInput/updateProductInput; preços desabilitados para quem não é admin, com dica). `/estoque/lotes` (stock.listLots; filtro por faixa; ação "Baixar vencidos" com confirmação → stock.writeOffExpired, mostrando os controlados pulados por exigir RT; Drawer com extrato stock.listMovements e ação Estornar com motivo). `/alertas` (nova rota + item na sidebar: alerts.list agrupado por tipo, link para o produto/lote).
- arquivos permitidos: os de F2-T3-01
- critério de aceite: testes dom do formulário de produto (regra controlado↔lista, venda ≤ PMC) e do fluxo de baixa (confirmação, resultado); prints.
- depende de: F2-T1-01
[F2-T3-03] [T3B] [done] Dashboard (Visão geral) (APROVADO pelo T2 em 1ab7063; merge com a integração)
- contexto: `/` com dashboard.getSummary: KPIs (KpiCard com contador animado: valor em estoque, vencendo 30/60/90, perdas do mês, rupturas), linha do tempo de vencimentos por semana (Recharts BarChart, 12 semanas, eixo dd/MM, tooltip BRL/unidades, cores dos tokens), "Ação hoje" (vencidos a retirar → /estoque/lotes?status=expired, abaixo do mínimo → /alertas, controlados pendentes → /controlados), top 10 parados (tabela compacta). Stagger só no 1º carregamento; refetch a cada 5 min.
- arquivos permitidos: os de F2-T3-01
- critério de aceite: teste dom do dashboard com mock (render dos 6 KPIs, timeline com 12 barras, estados loading/erro); prints claro e escuro.
- depende de: F2-T1-01
[F2-T3-04] [T3B] [done] Entradas (manual e NF-e) — merge 4f1bc4d; review só do Maestro (T2 sem cota: exceção); prints pendentes
- contexto: `/estoque/entradas` com duas abas (layoutId no indicador). Manual: ScannerInput com foco automático → products.getByEan → formulário lote/validade (dd/MM/yyyy com parseDateBR)/fabricação/quantidade/custo/fornecedor → stock.registerEntry; erro "validade diferente para o mesmo lote" exibido no campo. NF-e: upload do XML (arrastar ou escolher; lê o texto no navegador e envia em nfe.upload) → TELA DE CONFERÊNCIA (tabela dos itens: descrição da nota, sugestão com tipo de match, escolher outro produto via busca, ou "cadastrar novo" com mini-formulário; lote/validade editáveis e obrigatórios; destaque para itens sem sugestão) → Confirmar (nfe.confirm) só habilita com todos decididos; Cancelar rascunho; histórico (nfe.list). F4 abre a aba Manual.
- arquivos permitidos: os de F2-T3-01
- critério de aceite: testes dom da conferência (botão Confirmar bloqueado até decidir tudo; erro de validade); prints.
- depende de: F2-T2-03 (manual já pode ir com stock.registerEntry)
[F2-T3-05] [T3B] [done] Balcão e Inventário — merge 4f1bc4d com guard contra venda em dobro; review só do Maestro (exceção); prints pendentes
- contexto: `/balcao`: ScannerInput sempre focado; cada leitura soma 1 ao item (ou adiciona); busca por nome via Ctrl+K/F2; carrinho com quantidade editável, preço do cadastro, total BRL; controlado/antimicrobiano → aviso bloqueante "Exige receita — encaminhe ao farmacêutico" (não entra no carrinho); Finalizar (F9) → sales.register; sucesso → toast + carrinho limpo + foco no scanner. `/estoque/inventario`: iniciar (descrição), bipar EAN → escolher o lote (lista FEFO) → digitar a contagem; lista com saldo do sistema × contado × diferença colorida; Fechar inventário com resumo das diferenças e confirmação; diferença em controlado avisa que exige RT.
- arquivos permitidos: os de F2-T3-01
- critério de aceite: testes dom: leitura dupla soma quantidade, bloqueio de controlado, F9 finaliza; inventário mostra diferença; prints.
- depende de: F2-T2-04

## F2 — T4 SUPORTE
[F2-T4-01] [T4] [done] Fixtures de NF-e (XML) para testes
- contexto: criar 4 arquivos em `tests/fixtures/nfe/`, todos NF-e modelo 55, versão 4.00, com a estrutura `<nfeProc><NFe><infNFe Id="NFe{44 dígitos}" versao="4.00"><ide>…</ide><emit>…</emit><dest>…</dest><det nItem="1"><prod>…</prod><imposto/></det>…<total><ICMSTot><vNF>…</vNF></ICMSTot></total></infNFe></NFe></nfeProc>` (sem assinatura). Emitente: uma das distribuidoras de `supabase/seed/10_catalog.sql` (mesmo CNPJ, xNome, xFant, IE, enderEmit com xLgr, nro, xBairro, xMun, UF, CEP, fone). Destinatário: "FARMACIA BRITO LTDA", CNPJ 11222333000181, Feira de Santana-BA. Em cada `prod`: cProd, cEAN, cEANTrib, xProd (maiúsculas), NCM, CFOP 5405, uCom "UN", qCom com 4 casas ("10.0000"), vUnCom com 10 casas, vProd; e `<med><cProdANVISA>13 dígitos</cProdANVISA><vPMC>…</vPMC></med>` e `<rastro><nLote>…</nLote><qLote>…</qLote><dFab>AAAA-MM-DD</dFab><dVal>AAAA-MM-DD</dVal></rastro>`.
  - `nfe-basica.xml`: 3 itens com EAN de produtos que EXISTEM no seed (copie EAN, nome e registro ANVISA de lá), 1 rastro cada.
  - `nfe-dois-lotes.xml`: 1 item com 2 `<rastro>` (qLote 6 e 4, qCom 10).
  - `nfe-sem-gtin.xml`: 2 itens com cEAN e cEANTrib = "SEM GTIN" e sem `<rastro>`.
  - `nfe-invalida.xml`: XML bem-formado mas sem `<infNFe>`.
  As chaves de acesso dos 3 válidos devem ser diferentes entre si (44 dígitos). Datas dVal no futuro (2027–2028); dhEmi = "2026-11-28T10:00:00-03:00".
  Também `tests/fixtures/nfe/README.md` listando cada arquivo e o que ele cobre (pt-BR).
- arquivos permitidos: tests/fixtures/nfe/**
- critério de aceite: os 4 arquivos abrem como XML válido (teste `tests/fixtures/nfe/fixtures.test.ts` que só lê cada arquivo e verifica: os 3 válidos contêm `<infNFe` com Id de 44 dígitos e ao menos 1 `<det`; o inválido não contém `<infNFe`; os EAN do nfe-basica existem em 10_catalog.sql). `pnpm test` verde.
- depende de: —
[F2-T4-02] [T4] [done] README.md em pt-BR
- contexto: reescrever `README.md` da raiz com: o que é o sistema (1 parágrafo); stack (lista da AGENTS.md); como rodar (pnpm install, copiar .env.example → .env.local, pnpm dev, http://localhost:3000); scripts (`pnpm typecheck`, `lint`, `test`, `test:e2e`, `db:test`); estrutura de pastas (src/app, src/components, src/server, src/lib/contracts, supabase/migrations, supabase/seed, tests/*) com 1 linha cada; banco (Supabase; migrações testadas em PGlite; nunca commitar chaves); time de agentes (T1–T4, worktrees) e onde ficam BOARD.md e DECISIONS.md. Sem inventar comandos: use só os do package.json.
- arquivos permitidos: README.md
- critério de aceite: README renderiza sem erros de markdown; todos os comandos citados existem no package.json.
- depende de: —

## F3 — Controlados, Relatórios, Usuários, Auditoria (em preparação)
[F3-T1-01] [T1] [done] Dispensação: migração 20261203000100 + contrato api-f3.ts (ADR-019), no main e no Supabase
[F3-T1-02] [T1] [done] SNGPC (modelo, exportação), Relatórios, Usuários/permissões, Auditoria — contratos e migrações no main e no Supabase
[F3-T2-02] [T2] [done] Adaptar o backend ao modelo SNGPC — no main (merge f229e9d)
- contexto: faça `git merge feat/sngpc-model` (a97fc24, branch do Maestro). Ajuste: (a) tests/server/dispensation.integration.test.ts e as fixtures para os campos novos (controlado → comprador completo: buyer_name, buyer_document, buyer_document_type semântico, buyer_document_issuer, buyer_document_uf; antimicrobiano → patient_age + patient_age_unit + patient_sex e prolonged_use por item; conselho RMS no lugar de OTHER); (b) `dispensation.create` repassa prolonged_use de cada item em p_lines; (c) `stock.registerLotMovement` e `stock.consumeFefo` repassam loss_reason_code; perda de controlado/antimicrobiano sem motivo → BUSINESS_RULE com a mensagem do banco; (d) `products.*` aceitam/retornam sngpc_unit.
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: suíte completa verde NA BRANCH feat/backend com a feat/sngpc-model mesclada; testes novos para comprador obrigatório (controlado), idade/sexo (antimicrobiano), loss_reason_code.
- depende de: feat/sngpc-model (a97fc24)
[F3-T3-02] [T3B] [done] (no main, merge f229e9d) Formulário da receita com os campos do SNGPC (ADR-020)
- contexto: faça `git merge feat/sngpc-model`. (a) Troque OTHER → RMS (conselho) no formulário e no mock; inclua o tipo "Notificação de Receita Especial" (notification_special, lista C2) nas regras espelhadas (prescription-rules.ts: C2 → notification_special). (b) Seção Receita: "Uso" humano/veterinário (padrão humano; veterinário exige CRMV). (c) Seção Paciente: idade + unidade (anos/meses), obrigatórias com sexo quando houver antimicrobiano. (d) Seção Comprador: OBRIGATÓRIA quando houver controlado: nome, tipo do documento (BUYER_DOCUMENT_TYPE_LABEL), número (texto, não só CPF), órgão expedidor, UF. (e) Item de antimicrobiano: "Uso prolongado?" Sim/Não obrigatório. (f) Conselho: para controlado de uso humano, ofereça só CRM/CRO/CRF/RMS. (g) Perda de controlado/antimicrobiano (onde a UI lança perda) exige o motivo oficial (LOSS_REASON_LABEL). (h) Cadastro de produto: campo "Unidade SNGPC" (caixa/frasco) para controlado/antimicrobiano. Mensagens do banco em pt-BR.
- arquivos permitidos: src/app/**, src/components/**, src/lib/ui/**, tests/ui/**
- critério de aceite: testes dom para cada regra acima; suíte verde NA BRANCH feat/frontend com feat/sngpc-model + feat/backend (depois da F3-T2-02) mescladas.
- depende de: feat/sngpc-model (a97fc24); integra com a F3-T2-02
[F3-T2-01] [T2] [done] Actions de dispensação (no main via integração)
- contexto: `dispensation.create` (valida com createDispensationInput; para cada item, planeja FEFO só com lotes não vencidos e com saldo, igual à venda; shortfall → INSUFFICIENT_STOCK; chama rpc create_dispensation com as alocações), `dispensation.finalize` (rpc finalize_dispensation; P0003 → RT_REQUIRED), `dispensation.cancel`, `dispensation.list` (DispensationRow, paginação no banco; pendentes primeiro; junte profiles, prescriptions e dispensation_items/lots/products). Mensagens do banco repassadas (ADR-010).
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: integração em PGlite: fluxo completo balconista → RT, lista B sem CPF → BUSINESS_RULE, finalizar por balconista → RT_REQUIRED, receita vencida, GLP-1 com receita comum; typecheck/lint/test verdes.
- depende de: F3-T1-01
[F3-T3-01] [T3B] [done] Tela de Controlados (dispensação com receita) — merge da integração 36d2de4 (com F3-T2-01)
- contexto: rota `/controlados` com 2 abas. (1) "Nova dispensação" (balconista, RT, admin): itens por ScannerInput/Ctrl+K, aceitando SÓ controlled/antimicrobial/glp1 (produto livre → "Venda pelo Balcão"); quantidade inteira 1–999; formulário da receita com RHF + `prescriptionInputSchema` (api-f3.ts): tipo de receita com PRESCRIPTION_KIND_LABEL, filtrando os tipos aceitos pelos itens (espelhe public.required_prescription_kinds: A1–A3 → notificação A; B1/B2 → notificação B; demais listas → controle especial; antimicrobiano → antimicrobiano ou controle especial; GLP-1 → controle especial ou simples); prescritor (nome, conselho, número, UF); paciente (nome; CPF com isValidCpf de @/lib/validators, obrigatório se houver item de lista A/B, junto com o nº da notificação); data da receita dd/mm/aaaa (não futura; aviso de validade: 30 dias, ou 10 para antimicrobiano); comprador opcional. Enviar → dispensation.create → toast "Dispensação registrada — aguardando o farmacêutico RT". (2) "Fila do RT": DataTable de dispensation.list (pendentes primeiro; busca por paciente/prescritor/produto), com Drawer de detalhe; "Finalizar" só aparece habilitado para pharmacist (os demais veem "Aguardando o RT"), "Cancelar" só em pendente; useSingleFlight nos dois. Erros do banco em pt-BR (receita vencida, tipo incompatível, CPF faltando).
- ATENÇÃO: o ADR-020 (SNGPC) pode acrescentar campos à receita (uso humano/veterinário, documento do comprador com tipo/órgão/UF, uso prolongado). Monte o formulário em seções para encaixar sem refazer.
- dados: dispensation.create/finalize/cancel/list ainda estão com o T2 (F3-T2-01); use mocks tipados com a MESMA assinatura do contrato e troque quando sair.
- arquivos permitidos: src/app/**, src/components/**, src/lib/ui/**, tests/ui/**
- critério de aceite: testes dom (filtro dos tipos de receita por item; CPF obrigatório para lista B; data futura recusada; botão Finalizar só para RT; clique duplo → 1 chamada); typecheck/lint/test verdes. Prints quando houver credenciais.
- depende de: F3-T1-01 (contrato) — as actions reais virão da F3-T2-01
[F3-T3-03] [T4] [done] Telas de Relatórios (REATRIBUÍDA ao T4 em 02/12: Antigravity sem cota por ~6 dias; worktree C:\fb-frontend-reports, branch feat/frontend-reports)
- contexto: rota `/relatorios` com abas (layoutId): Curva ABC | Giro e cobertura | Perdas | Sugestão de compra. Contrato: `src/lib/contracts/api-f3.ts` (reportAbcInput, reportTurnoverInput, reportLossesInput, reportPurchaseSuggestionInput e as interfaces *Row; ADR-021). Filtro de período dd/mm/aaaa (padrão: últimos 30 dias; "até" ≥ "de") com parseDateBR. ABC: tabela (DataTable, sem paginação no servidor; são agregados) com classe A/B/C em badge + gráfico de Pareto (Recharts: barras de faturamento + linha do % acumulado, cores dos tokens). Giro: tabela com cobertura em dias (destaque < 7 dias e "sem venda"). Perdas: total do período em KpiCard + tabela por mês/produto/motivo (LOSS_REASON_LABEL; "Vencimento" para type expiry). Sugestão: campos cobertura (dias, padrão 30) e histórico (padrão 90), tabela com quantidade sugerida, custo e fornecedor, e "Exportar CSV" (; + BOM). Números BRL/datas via format.ts; loading/vazio/erro com "Tentar novamente".
- dados: as actions reports.* ainda não existem (o T2 as fará). Use mocks tipados com a MESMA assinatura em src/lib/ui/mocks/reports.ts e o registry callAction (src/lib/ui/api.ts) só no MOCKS por enquanto (falha fechada fora do modo mock, como já é o padrão).
- regras: leia AGENTS.md (bloco T3), siga o padrão de componentes existente (DataTable, KpiCard, BadgeValidade), não instale dependência, commits pequenos. NÃO edite src/lib/contracts nem supabase.
- arquivos permitidos: src/app/(app)/relatorios/**, src/components/reports/**, src/lib/ui/mocks/reports.ts, src/lib/ui/api.ts (só MOCKS/tipos de reports.*), tests/ui/reports*.test.tsx
- critério de aceite: testes dom (ABC: classes e % acumulado; período inválido bloqueia; sugestão: CSV com BOM e ;; estados loading/erro); typecheck/lint/test com exit 0 (a branch base ainda tem 2 erros de OTHER em new-dispensation.tsx/mocks/dispensation.ts que o T3B corrige; não mexa neles; reporte só se surgirem erros NOVOS).
- depende de: contrato 638566b
[F3-T2-03] [T2] [done] Actions dos relatórios (APROVADO em 4891f39; merge junto com as telas do T4)
[F3-T2-04] [T2] [done] Actions de Auditoria e Usuários (APROVADO em 82a9413; entra no main com a integração do T4, que mescla feat/backend)
- contexto: contrato no fim de api-f3.ts (ACTIONS_F3_ADMIN), ADR-022, migrações 0600/0700 (no main e no Supabase). `audit.list` (v_audit_rows, paginação no banco, filtros tables/actions/changed_by/record_id/from/to; q via search_text; só admin → os demais FORBIDDEN). `users.list` (v_user_rows; só admin), `users.update` (profiles; repasse da mensagem do banco para "último gerente"; papel/ativo só admin → trigger), `users.invite`: cria pelo Supabase Auth Admin (`auth.admin.inviteUserByEmail`) com um client de servidor que usa `process.env.SUPABASE_SECRET_KEY` (arquivo novo src/server/supabase-admin.ts, `import "server-only"`; NUNCA expor ao cliente); depois insere o profile (role, full_name, crf, email). Sem a chave → INTERNAL "Convite indisponível: configure a chave secreta do Supabase no servidor." Se o insert do perfil falhar, desfaça o usuário do Auth (deleteUser) para não deixar órfão.
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: integração em PGlite (audit.list por admin e FORBIDDEN para clerk; users.update rebaixando o último admin → BUSINESS_RULE; invite sem chave → INTERNAL; invite com client admin mockado cria perfil e desfaz em falha); suíte verde.
- depende de: contratos 366e4e0 + tipos cfa805e

- contexto: `reports.abc`, `reports.turnover`, `reports.losses`, `reports.purchaseSuggestion` em src/server/actions/reports.ts, chamando rpc report_* (migração 20261203000400, ADR-021) e validando com os schemas do contrato (api-f3.ts, fim do arquivo). numeric → number. Papéis: admin e pharmacist veem tudo; os demais também podem ler (RLS já limita), mas a sugestão de compra é para admin/pharmacist/stock_keeper → FORBIDDEN para clerk.
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: integração em PGlite (ABC com 3 produtos; período invertido → VALIDATION; clerk na sugestão → FORBIDDEN); suíte verde.
- depende de: contrato no main (0a72655)
[F3-T2-05] [T2] [done] Exportação do XML do SNGPC (no main, 93a3341)
- contexto: ADR-023 (regras de conversão, agrupamento, estornos e avisos) + docs/sngpc/layout-v2.md + contrato ACTIONS_F3_SNGPC (api-f3.ts) + migração 0800 (no main e no Supabase). Separe: (a) src/server/sngpc/build-movement.ts e build-inventory.ts, funções PURAS (linhas de v_sngpc_movements + settings → { xml, warnings, count }), com escape XML; (b) src/server/sngpc/encode.ts: texto → bytes ISO-8859-1 + zip com fflate (dependência aprovada); (c) actions em src/server/actions/sngpc.ts (só admin/pharmacist; updateSettings só admin; generate grava em sngpc_exports; getXml devolve o XML guardado).
- arquivos permitidos: src/server/**, tests/server/**, package.json/pnpm-lock.yaml (só fflate)
- critério de aceite: testes unitários do builder com casos de entrada por NF, venda com receita B (comprador), antimicrobiano (paciente + usoProlongado), perda com motivo, vencimento (3), par venda+estorno no período (some), ajuste de inventário (aviso), falta de código de documento (BUSINESS_RULE com a lista); teste do encode (acento em ISO-8859-1, zip abre e contém o .xml); integração em PGlite do generate; suíte verde.
- depende de: 83d6cae
[F3-T3-04] [T4] [done] Telas de Auditoria, Usuários e Configurações do SNGPC + Data da NF (merge eed1bb1)
- contexto: em C:\fb-frontend-reports (branch feat/frontend-reports): `git merge main` antes. Rotas em src/app/(app)/configuracoes/: `usuarios` (DataTable de users.list; filtros papel/ativo; "Convidar usuário" → formulário com inviteUserInput (CRF obrigatório para RT); editar papel/ativo/nome/CRF → users.update; mensagem do banco "último gerente" no formulário; useSingleFlight), `auditoria` (DataTable de audit.list; filtros tabela/ação/período/q; Drawer com antes × depois destacando changed_fields), `sngpc` (CPF do transmissor + códigos de documento por tipo, com BUSINESS_RULE/erros em pt-BR, via sngpc.updateSettings; ACTIONS_F3_SNGPC ainda sem action real: use mock). A página /configuracoes vira um índice com links para as três. Só admin vê usuários/auditoria (outros: "Acesso restrito ao gerente"). Registre audit.list e users.* no SERVER (já existem no main: @/server/actions/audit e @/server/actions/users) e os sngpc.* só no MOCKS. Atualize o teste do registry (ACTIONS_F3_ADMIN e ACTIONS_F3_SNGPC).
- arquivos permitidos: src/app/(app)/configuracoes/**, src/components/admin/**, src/lib/ui/mocks/admin.ts, src/lib/ui/api.ts, tests/ui/admin*.test.tsx, tests/ui/action-registry.test.ts
- critério de aceite: testes dom (convite com CRF obrigatório para RT; erro do último gerente aparece; auditoria mostra os campos alterados; não-admin vê acesso restrito); typecheck/lint/test exit 0.
- depende de: main 83d6cae
## F4 — Qualidade, segurança e deploy
[F4-T2-01] [T2] [review] Auditoria de segurança do backend
- contexto: revise TODAS as actions em src/server/actions/** e o src/proxy.ts: (a) toda action passa por runAction e checa o papel quando o contrato exige (lista de quem pode o quê no BOARD/ADRs); (b) nenhuma action aceita campo fora do schema (spread de input em insert/update); (c) erros INTERNAL não vazam mensagem do Postgres/stack; (d) SUPABASE_SECRET_KEY só em src/server/supabase-admin.ts com server-only; (e) RLS: escreva tests/server/rls-matrix.integration.test.ts em PGlite com a matriz papel × tabela (select/insert/update/delete) para products, lots, stock_movements, sales, prescriptions, dispensations, audit_log, settings, sngpc_exports, profiles, inventory_counts, nfe_imports — o esperado vem das políticas (supabase/migrations). Achados que exigem migração → me mande (escopo do Maestro), não altere.
- arquivos permitidos: src/server/**, tests/server/**
- critério de aceite: relatório de achados (bloqueante / não bloqueante) + correções no escopo + matriz RLS verde; suíte verde.
[F4-T4-01] [T4] [todo] E2E Playwright dos fluxos principais
- contexto: em C:\fb-frontend-reports, `git merge main` antes. Crie tests/e2e/flows.spec.ts no padrão de tests/e2e/smoke.spec.ts (função login, test.skip sem credenciais). Use variáveis por papel: E2E_EMAIL_CLERK/E2E_PASSWORD_CLERK (balcão), E2E_EMAIL_STOCK/E2E_PASSWORD_STOCK (estoque), E2E_EMAIL_RT/E2E_PASSWORD_RT (RT), E2E_EMAIL/E2E_PASSWORD (gerente). Fluxos: (1) estoque: entrada manual de produto LIVRE (EAN de um produto do seed via products.search) e o lote aparece em /estoque/lotes; (2) balcão: bipa o mesmo EAN, F9 finaliza, toast "Venda registrada"; (3) balcão: produto controlado mostra "Exige receita"; (4) gerente: /relatorios abre a curva ABC; (5) gerente: /configuracoes/auditoria lista eventos. Cada teste cria seus próprios dados com sufixo aleatório no lote (o banco é compartilhado). Não use dados fixos de lote. Seletores por role/label (getByRole/getByLabel), nunca por classe CSS.
- arquivos permitidos: tests/e2e/**, playwright.config.ts (só se precisar de projeto novo)
- critério de aceite: `pnpm exec playwright test --list` lista os testes; typecheck/lint verdes; os testes se pulam sem credenciais. O Maestro roda com credenciais reais.
[F4-T4-02] [T4] [todo] Acessibilidade (axe) — depois da F4-T4-01
[F4-T1-01] [T1] [doing] Performance (advisors, índices, consultas), plano de deploy e backup

## Perguntas abertas ao usuário
- ~~Criar o projeto Supabase~~ FEITO (ADR-012)
- ~~ADR-006~~ CONFIRMADO pelo usuário (01/12/2026)
- Recarregar créditos do OpenCode para usar DeepSeek V4 Pro no T4?
- ~~Unidade de embalagem na NF-e~~ DECIDIDO: quantidade tributável + correção na conferência (ADR-018)
- ~~GLP-1~~ DECIDIDO: bloqueado no Balcão, vai para o fluxo de receita (ADR-018)
- Para o RT (ADR-019): limite de quantidade por receita (ex.: 60 dias de tratamento em B/C)? receita de lista A de outra UF? dispensação parcial?
