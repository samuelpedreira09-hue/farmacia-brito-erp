# DECISIONS — ADRs do Farmácia Brito ERP

Formato: `ADR-NNN — título` · data · status · contexto → decisão → consequências.

## ADR-000 — Inventário de skills (alirezarezvani/claude-skills, v2.14.11) · 2026-12-01 · aceito
Instaladas no Claude Code (plugin `engineering-skills`) e disponíveis no repositório local (`.codex/skills`, `.gemini/skills`, `engineering-team/`):
- Arquitetura: `senior-architect`, `migration-architect`, `tech-stack-evaluator`
- Frontend: `senior-frontend`, `epic-design` (não usar no ERP: é para landing page)
- Backend: `senior-backend`, `api-design-reviewer`, `api-test-suite-builder`
- Fullstack: `senior-fullstack`
- QA: `senior-qa`, `tdd-guide`, `playwright-pro` (em `engineering-team/playwright-pro`), `a11y-audit`, `performance-profiler`, `red-green-proof`
- Segurança: `senior-security`, `senior-secops`, `security-pen-testing`, `adversarial-reviewer`
- Banco de dados: `database-designer`, `database-schema-designer`, `sql-database-assistant`
- UI/UX: `ui-design-system`, `design-system`, `design-qa`, `ux-researcher-designer`, `frontend-design` (Anthropic)
- Produto: `product-manager-toolkit`, `agile-product-owner`, `product-discovery`
Uso: T2 → senior-backend, database-*, senior-security, tdd-guide. T3 → senior-frontend, ui-design-system, a11y-audit. T1 → senior-architect, code-reviewer, adversarial-reviewer.

## ADR-001 — Ambiente Windows + worktrees em C:\ · 2026-12-01 · aceito
O Maestri roda em Windows 11 (o briefing citava macOS). Main em `C:\ESTOQUE FARMA`; worktrees `C:\fb-backend` (feat/backend), `C:\fb-frontend` (feat/frontend), `C:\fb-suporte` (chore/suporte). Agentes sincronizam com `git merge main` antes de cada tarefa nova.

## ADR-002 — Modelo do T4 · 2026-12-01 · aceito
OpenCode com DeepSeek. Desejado: `opencode/deepseek-v4-pro`, mas a conta OpenCode está sem créditos (2026-12-01); usando `opencode/deepseek-v4.1-flash-free` até o usuário recarregar. Por isso o T4 recebe só tarefas pequenas e 100% especificadas.

## ADR-003 — pnpm + versões da stack · 2026-12-01 · aceito
Gerenciador: pnpm 12. Next 16.4 (App Router, Turbopack), React 19.3, TS 5.9 strict, Tailwind 4.3, shadcn 4 (estilo base-nova, sobre @base-ui/react), motion 14, TanStack Query 5 / Table 9, RHF 7 + @hookform/resolvers, Zod 4, Recharts 3, lucide-react, @supabase/ssr + supabase-js. Testes: Vitest 5 (projetos `node` e `dom`), Testing Library, Playwright 1.65. Infra de teste: @electric-sql/pglite. Utilitário: server-only.
Pré-aprovadas para o T3: `cmdk` (paleta Ctrl+K) e `sonner` (toasts), se o componente shadcn exigir. Qualquer outra: pedir ao Maestro.
Somente o agente da tarefa altera package.json/pnpm-lock.yaml na sua branch, e apenas com dependência aprovada.

## ADR-004 — Sem Docker: migrações testadas em PGlite · 2026-12-01 · aceito
Não há Docker na máquina → sem `supabase start`. As migrações reais rodam em Postgres embutido (PGlite) com stub mínimo do Supabase (`tests/db/harness.ts`: schema auth, auth.uid() via `request.jwt.claim.sub`, roles anon/authenticated). Cobre triggers, RLS e funções. Projeto Supabase na nuvem: criar quando o usuário aprovar; aí `database.types.ts` passa a ser gerado.

## ADR-005 — Regras de estoque no banco + FEFO no serviço · 2026-12-01 · aceito
- Saldo = soma de `stock_movements` (views `lot_balances`, `product_stock`). Movimentos imutáveis (trigger); correção só por estorno (`reverses_movement_id`, quantidade oposta, 1 estorno por movimento, não se estorna estorno).
- Trigger `stock_movements_guard` (última linha de defesa): lock do lote (`FOR UPDATE`), saldo nunca negativo, lote vencido bloqueado para venda, ajuste/perda/vencimento/inventário de controlado ou antimicrobiano só por RT, user_id = auth.uid().
- "Vence hoje" = 0 dias = CRÍTICO e ainda vendável; vencido = `expires_on < hoje (America/Bahia)`.
- T2 calcula o plano FEFO em TypeScript puro (testável) e grava tudo de uma vez com `rpc('register_movements', {p_movements})` (atômico).
- FEFO: ordem `expires_on asc, created_at asc, lot_number asc`; ignora vencidos e saldo ≤ 0.
- Erros do Postgres via SQLSTATE: P0001 regra, P0002 vencido, P0003 exige RT, P0004 saldo insuficiente, P0005 imutável → mapeados em `PG_ERROR_MAP`.

## ADR-006 — Papéis e preço · 2026-12-01 · aceito (confirmado pelo usuário em 01/12/2026)
Enum `app_role`: admin (ADMIN/GERENTE), pharmacist (RT), clerk (BALCONISTA), stock_keeper (ESTOQUISTA). Venda/devolução: admin, RT, balconista. Entrada/ajuste/perda/inventário: admin, RT, estoquista. Preço (custo/venda/PMC): só admin. Papel/ativo: só admin. Auditoria: leitura só admin.
Confirmado pelo usuário: antimicrobianos seguem a mesma regra de controlados para ajuste (só RT); admin NÃO finaliza dispensação (só RT).

## ADR-007 — Contratos · 2026-12-01 · aceito
`/src/lib/contracts`: enums, entities (Zod das linhas), api (input/output das actions + registro `ACTIONS`), result (`ActionResult<T>`, `Page<T>`, paginação), expiry (regra de faixas, igual ao SQL), format (BRL/data/fuso), database.types (provisório). Actions em `/src/server/actions/<grupo>.ts` com "use server", sempre retornando `ActionResult`.

## ADR-008 — Entrada atômica (register_entry) · 2026-12-01 · aceito
Pedido do T2: criar/reusar lote e lançar a entrada eram duas chamadas, e uma falha no movimento deixava o lote e a auditoria gravados. Nova RPC `register_entry` (migração 0300, security invoker): faz as duas coisas numa transação e retorna `{lot, movement, lot_created}`.
Regra: o número do lote é normalizado (trim + maiúsculas). Mesmo produto + lote com validade diferente, ou com fabricação diferente quando informada, é REJEITADO (P0001 → BUSINESS_RULE). Um lote tem uma única validade; divergência indica erro de digitação ou de NF.
A importação de NF-e (F2) deve usar a mesma RPC, passando `p_nfe_import_id`.

## ADR-009 — Regras de alertas e busca · 2026-12-01 · aceito
- `out_of_stock`: só produto ativo com `min_stock > 0` e saldo vendável 0 (o mesmo critério de `stockouts` no dashboard). Produto com mínimo 0 não é monitorado para ruptura.
- `below_min`: só produto ativo com `0 < saldo vendável < min_stock`. É exclusivo com `out_of_stock`: saldo 0 gera apenas ruptura.
- Os alertas de validade (`expired_with_stock`, `expiry_critical`, `expiry_warning`) são por lote com saldo > 0 e valem para qualquer produto, inclusive inativo, porque o estoque físico precisa ser retirado ou vendido.
- Saldo vendável não conta lotes vencidos. Um produto que só tem lote vencido gera ruptura (se tiver mínimo) e um `expired_with_stock` por lote.
- `products.search` e `products.getByEan`: só produtos ativos.

## ADR-010 — Leituras paginadas no Postgres · 2026-12-01 · aceito
Listas (`stock.listLots`, `stock.listMovements` e as próximas) paginam, ordenam e filtram NO BANCO, com `.range()`, `.order()`, `.ilike('search_text', ...)` e `select('*', { count: 'exact' })`. É proibido carregar a tabela inteira e paginar em memória: `stock_movements` cresce a cada venda.
Views de apoio (migração 0400, security_invoker): `v_lot_rows` (contrato LotRow, mais `product_active` e `search_text`) e `v_movement_rows` (MovementRow, mais `search_text`). Ordenação permitida só por colunas da view (whitelist no T2).
Mensagens de erro: para SQLSTATE P0001–P0005, a action repassa `error.message` do banco, que já vem em pt-BR e com detalhes (lote, datas). Para os demais códigos, usa a mensagem genérica, para não vazar detalhes internos.

## ADR-011 — Busca de produtos no banco · 2026-12-01 · aceito
`products.search` não pode carregar o catálogo inteiro, porque roda a cada tecla do Ctrl+K. A migração 0500 cria `search_normalize(text)` (IMMUTABLE: lower + translate de acentos) e as colunas geradas `products.search_name` e `products.search_ingredient`, com índices `text_pattern_ops` parciais (`where active`).
A busca é feita em até 3 consultas limitadas: (1) `eq('ean', q)` quando q tem só dígitos; (2) prefixo: `.or('search_name.like.<t>*,search_ingredient.like.<t>*')`; (3) contém: `.or('search_name.like.*<t>*,search_ingredient.like.*<t>*')`. Cada uma com `.eq('active', true).limit(limit)`, onde `<t>` é o termo normalizado do mesmo jeito no TS (`normalizeSearch`) e com `%`, `_`, `*` e `,` escapados. Deduplicar e ranquear em TS (EAN > prefixo > contém > nome).
`alerts.list` pode continuar lendo `products` (id, name, min_stock, active) inteiro: é limitado pelo tamanho do catálogo, não cresce com as vendas. Revisitar na F4 (performance).

## ADR-012 — Projeto Supabase na nuvem + endurecimento · 2026-12-01 · aceito
Projeto `farmacia-brito-erp` (ref `pldblxsfpgajaulqtkwo`, região sa-east-1/São Paulo, org do usuário), criado com autorização do usuário. Migrações 0100–0700 aplicadas via MCP, na mesma ordem dos arquivos. `.env.local` (fora do git) com URL e chave publicável em main e worktrees. A chave secreta não foi gravada.
Os advisors apontaram coisas que o PGlite não mostra. O Supabase concede ALL (inclusive DELETE e TRUNCATE, que ignora RLS) a anon/authenticated por default privileges. A migração 0600 zera e regranteia o mínimo, tira EXECUTE das funções de trigger e fixa search_path. A 0700 reescreve as políticas com `(select auth.uid())` e cria os índices de FK. Teste de regressão: `tests/db/grants.test.ts`.
Avisos restantes, intencionais: `current_app_role`, `has_role` e `is_active_user` são SECURITY DEFINER executáveis por authenticated, porque as políticas RLS e o T2 usam. Os "índices não usados" são de projeto novo.
Toda migração nova: aplicar também no projeto e rodar os advisors (security e performance).

## ADR-013 — Tipos: curados como contrato, gerados para conferência · 2026-12-01 · aceito
`supabase gen types` marca toda coluna de view como anulável e tipa o retorno de `register_entry` como Json. Os tipos curados (`database.types.ts`) seguem como contrato: são mais estritos e já são usados pelo T2. A cada migração, o Maestro gera os tipos pelo MCP e confere colunas, enums e funções contra os curados. Na conferência de 2026-12-01 não houve divergência.

## ADR-014 — Operações atômicas da F2 · 2026-12-01 · aceito
Migração `20261202000100_f2_operations.sql`, testada em PGlite (`tests/db/f2-operations.test.ts`) e aplicada no Supabase.
- **Venda (`register_sale`)**: o T2 planeja o FEFO em TS e envia as alocações; o banco cria a venda, os itens e os movimentos numa transação. O preço SEMPRE vem de `products.sale_price`, nunca do cliente. Controlado e antimicrobiano são bloqueados no Balcão (P0003: "exige receita e dispensação"); esses produtos vão para o módulo Controlados (F3). GLP-1 por ora segue no balcão (pergunta aberta ao usuário).
- **Inventário**: tabelas `inventory_counts` / `inventory_count_items`; `record_inventory_count` (recontagem substitui a anterior); `close_inventory` lança `inventory` = contado − saldo NO FECHAMENTO. Diferença em controlado ou antimicrobiano exige RT (trigger).
- **NF-e (`confirm_nfe_import`)**: exige decisão para TODOS os itens; cria o fornecedor a partir de `parsed.emit` quando não existe e cria os produtos novos; lança cada lote via `register_entry` (custo do lote = vUnCom da nota) e marca `confirmed`. Não altera o custo do cadastro do produto (alteração de preço é só do admin). A chave de acesso duplicada é rejeitada pelo unique.
- **Dashboard (`dashboard_summary`)**: uma chamada que devolve o JSON exato de `DashboardSummary`. O valor usa o custo do lote, ou o custo do produto quando o lote não tem.
- **Lição (bug achado nos testes)**: `SELECT ... FOR UPDATE` passa pela política RLS de UPDATE. Para ler e validar o status, use SELECT simples; para travar, use `PERFORM ... FOR UPDATE` com `if not found`.
Contratos: `src/lib/contracts/api-f2.ts` (`ACTIONS_F2`).

## ADR-015 — Dependências aprovadas para a F2 · 2026-12-01 · aceito
- T2: `fast-xml-parser` (parse da NF-e 4.00; sem dependências nativas). Configure `ignoreAttributes: false` e `parseTagValue: false`, para que números e EAN permaneçam string e não percam zeros à esquerda.
- T3B: componentes do shadcn via `pnpm dlx shadcn add <componente>` (select, dialog, tabs, form, popover, calendar, sheet etc.). Se o shadcn pedir um pacote novo além de @base-ui/react, cmdk e sonner, pergunte antes.
- `recharts`, `react-hook-form`, `@hookform/resolvers` e `motion` já estão instalados.

## ADR-016 — Usuários de desenvolvimento e seed no projeto real · 2026-12-01 · aceito
Quatro usuários de dev no Supabase real, um por papel (gerente@, rt@, balcao@, estoque@ farmaciabrito.dev), com os mesmos UUIDs de `supabase/seed/00_users.sql`. As senhas são aleatórias, foram entregues ao usuário e NÃO ficam no repositório. O seed de catálogo e lotes foi carregado com `scripts/seed-remote.mts`: roda os seeds no PGlite e envia pela API logado como estoquista, então RLS, triggers e auditoria valem. Antes de usar o sistema em produção, apagar esses usuários e os dados de seed (ou criar um projeto de produção separado; recomendado).

## ADR-017 — Pedidos do T2 na F2: view de produtos, RPCs e limite do upload de NF-e · 2026-12-01 · aceito
- Migração `20261202000200_f2_views_rpcs.sql` (aplicada no Supabase): `v_product_rows` (ProductRow + manufacturer_id + search_text), `create_nfe_draft(p_import, p_items)` (cabeçalho + itens numa transação; o fornecedor é resolvido pelo CNPJ; `item_number` sequencial, um item por rastro), `cancel_sale(p_sale_id, p_reason)` (só no mesmo dia, em America/Bahia, e só o vendedor ou o admin; estorna cada movimento e marca cancelled).
- Contrato `updateProductInput`: no Zod 4, `.partial()` preserva `.default()`. O PATCH redefine `classification` e `min_stock` sem default; `controlled_list` aceita null, para limpar a lista; a regra controlado↔lista só vale quando `classification` vem no patch. Teste: `src/lib/contracts/api-f2.test.ts`.
- Upload da NF-e: as Server Actions limitam o corpo a 1 MB por padrão. `next.config.ts` passa a usar `experimental.serverActions.bodySizeLimit = "8mb"` e o contrato aceita até 3.000.000 caracteres. NF-e reais de distribuidora ficam bem abaixo disso. Aumentar só com justificativa (memória e risco de abuso).

## ADR-018 — Unidade de embalagem na NF-e e GLP-1 no Balcão · 2026-12-01 · aceito (decisões do usuário)
- **Quantidade tributável.** O item da NF-e guarda a quantidade e o custo COMERCIAIS (qCom ou qLote, vUnCom) e o fator `units_per_package`. O parser sugere o fator como qTrib/qCom quando uTrib é unidade ("UN", "UND", "UNID", "UNIDADE", "FR", "AMP", "CP", "COMP") e a divisão é inteira; senão usa 1. A tela de conferência mostra o fator e permite corrigir (`confirmNfeInput.items[].units_per_package`). Na confirmação: entrada = quantity × fator; custo do lote = unit_cost ÷ fator (4 casas). Migração `20261202000300_nfe_units_glp1.sql`.
- **GLP-1 bloqueado no Balcão.** Segue a mesma regra de controlados e antimicrobianos: `register_sale` recusa com P0003 "exige receita e dispensação pelo farmacêutico RT". Na F3, o fluxo de receita/dispensação cobre `controlled`, `antimicrobial` e `glp1`.

## ADR-019 — Dispensação de controlados, antimicrobianos e GLP-1 (F3) · 2026-12-01 · aceito (as regras de receita devem ser revisadas pelo RT)
Migração `20261203000100_f3_dispensation.sql`, testada em PGlite (`tests/db/f3-dispensation.test.ts`); contrato em `src/lib/contracts/api-f3.ts`.
- Fluxo em 2 passos: `create_dispensation` (balconista, RT ou admin registra a receita e os itens com os lotes FEFO; fica pendente e NÃO baixa o estoque) → `finalize_dispensation` (SÓ o RT: baixa por lote, cria a venda com o preço do cadastro e finaliza) | `cancel_dispensation` (só pendente).
- Tipo de receita por produto: lista A → notificação A; B1/B2 → notificação B; C/D → controle especial; antimicrobiano → receita de antimicrobiano ou controle especial; GLP-1 → controle especial ou receita simples retida. Validade: 30 dias (antimicrobiano: 10). Listas A e B exigem CPF do paciente e o número da notificação. Produto que não exige receita é recusado ("venda pelo Balcão").
- Escrituração: view `v_controlled_ledger` (movimentos de controlados e antimicrobianos com lote, NF e receita), base do XML do SNGPC (próxima tarefa da F3).
- Não modelado ainda (perguntar ao RT): limites de quantidade por receita (ex.: 60 dias de tratamento nas listas B/C), receita de outra UF para lista A, dispensação parcial.

## ADR-020 — SNGPC: o que o layout oficial exige do modelo · 2026-12-01 · ACEITO pelo Maestro em 02/12/2026 (usuário pediu para seguir sem ele; recomendação adotada; revisável)
Referência: `docs/sngpc/layout-v2.md` (Guia SNGPC v2.3 da Anvisa, lido em 01/12/2026). Pontos que mudam o modelo:
1. **Unidade de escrituração = embalagem** (`st_UnidadeMedidaMedicamento`: 1 caixa, 2 frasco; quantidades inteiras). Proposta: para controlado e antimicrobiano, o estoque é contado na EMBALAGEM. Na importação da NF-e, o fator fica 1 para essas classes, e o produto ganha `sngpc_unit` (caixa/frasco). Fracionamento fica fora (é regime próprio).
2. **Receita/comprador:** adicionar `usage` (humano/veterinário), `buyer_document_type`, `buyer_document_issuer` e `buyer_document_uf`; tornar obrigatórios os dados do comprador para controlado e os do paciente (nome, idade/unidade, sexo) para antimicrobiano; `prolonged_use` por item de antimicrobiano.
3. **Enums:** incluir `notification_special` (Notificação de Receita Especial, código 3) e trocar `OTHER` por `RMS` no conselho; motivo de perda com os 9 códigos oficiais.
4. **Transmissão:** gerar o XML (iso-8859-1, `urn:sngpc-schema`) + .zip; o envio usa a API nova da Anvisa (set/2025). Conferir o XSD vigente na API antes de implementar.
Implementação (branch `feat/sngpc-model`, migrações `20261203000250_sngpc_enums.sql` + `20261203000300_sngpc_model.sql`):
- `products.sngpc_unit` (caixa/frasco), com padrão automático "caixa" para controlado e antimicrobiano. Na NF-e, o fator fica forçado a 1 para essas classes (entra a quantidade da nota, em embalagens).
- Receita: `usage`, `patient_age(_unit)`, `buyer_document_type/issuer/uf`. O documento do comprador deixa de ser só CPF (o SNGPC aceita RG etc.).
- `create_dispensation`: controlado exige comprador completo; antimicrobiano exige idade e sexo do paciente e `prolonged_use` por item; conselho de controlado humano ∈ {CRM, CRO, CRF, RMS}; uso veterinário só com CRMV; quantidade ≤ 999.
- `stock_movements.loss_reason_code` (1..9): obrigatório em perda de controlado/antimicrobiano (trigger). `register_movements` aceita o campo.
- Enums: `notification_special` (C2 → Notificação de Receita Especial) e conselho `OTHER` → `RMS`.
- Contratos: os campos novos entram como opcionais nos tipos (o banco valida), para não quebrar quem ainda não os envia.
- O merge no main e a aplicação no Supabase acontecem juntos, depois que o T2 (actions e testes) e o T3B (formulário) se adaptarem.
- **Tipo do documento do comprador:** guardado como valor semântico (rg, cpf, cnh, passport, professional_id, other). O XSD oficial (`sngpcSimpleTypes.xsd`, st_TipoDocumento) respondeu 403 ao acesso automático. O mapeamento para o código numérico do SNGPC fica pendente até alguém baixar o XSD pelo navegador (fonte secundária indica 2 = carteira de identidade, NÃO confirmado).

## ADR-021 — Relatórios (F3) · 2026-12-02 · aceito
Migração `20261203000400_reports.sql` (na branch feat/sngpc-model, porque usa `loss_reason_code`), testada em `tests/db/f3-reports.test.ts`; contrato em `api-f3.ts` (`ACTIONS_F3_REPORTS`). Funções só de leitura, security invoker:
- `report_abc(from, to)`: faturamento das vendas concluídas no período; A = até 80% acumulado, B = até 95%, C = resto.
- `report_turnover(from, to)`: unidades vendidas, saldo vendável, venda média diária, cobertura (dias) e giro (vendido ÷ saldo atual, uma aproximação documentada).
- `report_losses(from, to)`: perda + vencimento por mês, produto e motivo, valorizados pelo custo do lote (ou do cadastro).
- `report_purchase_suggestion(cover_days=30, history_days=90)`: ceil(mínimo + média diária × cobertura − saldo vendável), só os > 0, com o fornecedor e o custo do último lote.

- Lição (02/12/2026): os default privileges da 0600 não cobrem funções criadas por outro papel (ex.: via MCP). Toda função de TRIGGER nova precisa de `revoke all on function ... from public, anon, authenticated` na própria migração (0500 corrigiu as duas da F3) e de uma checagem em tests/db/grants.test.ts.

## ADR-022 — Auditoria e Usuários (F3) · 2026-12-02 · aceito
- `v_audit_rows` (migração 0600): o log imutável em forma legível. Autor ("Sistema" quando não há usuário), `changed_fields` (chaves alteradas em UPDATE, ignorando updated_at e as colunas geradas), dados antes/depois e `search_text`. Só admin lê (RLS do audit_log).
- Usuários (0700): `profiles.email` (backfill do auth.users + trigger que copia o e-mail em todo perfil novo); `v_user_rows`; trava `profiles_last_admin_guard`, que não deixa rebaixar nem desativar o último gerente ativo.
- O convite de usuário (`users.invite`) usa a API admin do Supabase Auth com `SUPABASE_SECRET_KEY` só no servidor. Sem a chave, a action devolve INTERNAL com uma mensagem clara (o usuário ainda não forneceu a chave).
- Reforço pedido pelo T2: `report_purchase_suggestion` verifica o papel no banco (42501 → FORBIDDEN) e não só na action.
- Contratos: `api-f3.ts` (`ACTIONS_F3_ADMIN`: audit.list, users.list/invite/update).

## ADR-023 — Exportação do XML do SNGPC · 2026-12-02 · aceito
Migração 0800: `settings.sngpc_transmitter_cpf`, `settings.sngpc_document_codes` (o gerente preenche os códigos de st_TipoDocumento a partir do XSD oficial, que não pôde ser lido automaticamente), tabela `sngpc_exports` (XML guardado; status generated → sent → accepted/rejected; só admin/RT) e view `v_sngpc_movements` (escrituração com NF, fornecedor, receita, comprador e unidade). Contrato: `ACTIONS_F3_SNGPC` em api-f3.ts. Montagem do XML (T2, em TS puro testável) segue `docs/sngpc/layout-v2.md`:
- Cabeçalho: cnpjEmissor = settings.pharmacy_cnpj; cpfTransmissor = settings.sngpc_transmitter_cpf; dataInicio/dataFim = período (máx. 31 dias).
- Conversões: classeTerapeutica (antimicrobial 1, controlled 2); unidadeMedidaMedicamento (box 1, bottle 2); tipoReceituario (special_control 1, notification_b 2, notification_special 3, notification_a 4, antimicrobial 5); usoMedicamento (human 1, veterinary 2); sexo (M 1, F 2); unidadeIdade (years 1, months 2); usoProlongado S/N só para antimicrobiano; tipoOperacaoNotaFiscal 1 (compra) nas entradas; motivoPerdaMedicamento = loss_reason_code, e 3 para type expiry; tipoDocumento = settings.sngpc_document_codes[buyer_document_type].
- Agrupamento: entradas por NF (notaFiscalEntradaMedicamento + N medicamentoEntrada); vendas por dispensação (um saidaMedicamentoVendaAoConsumidor por receita); perdas por (motivo, data).
- Estornos: um movimento e o seu estorno dentro do período se anulam (nenhum dos dois entra). Estorno de movimento de outro período → aviso (warnings); o RT trata manualmente.
- Fora do XML de movimentação, com aviso: `adjustment` e `inventory` de controlados (não existe operação equivalente; vão para o XML de inventário) e GLP-1 (não é SNGPC).
- Validação: faltou CNPJ, CPF do transmissor, registro ANVISA de produto ou código de documento → BUSINESS_RULE listando tudo o que falta; nada é gravado.
- Codificação: o XML é gerado como texto e convertido para ISO-8859-1 na hora do download. O .zip é montado no servidor com uma dependência a aprovar (ADR à parte) ou no navegador; decidir na implementação (perguntar ao Maestro).

- Dependência aprovada (ADR-023): `fflate` para montar o .zip do SNGPC no servidor (pure JS, sem nativo). ISO-8859-1: converter o texto caractere a caractere (code point ≤ 255; fora disso, transliterar ou recusar com aviso).
- Contrato (02/12, pedido do T2): `GenerateSngpcOutput` e `GetSngpcXmlOutput` trazem `zip_base64` (o .zip é montado no servidor com fflate; não é gravado; é recalculado a partir do XML guardado). Transferência sem a NF correspondente no modelo sai com aviso (warnings), nunca com dados inventados.
- Migração 0900 (02/12): `lots.invoice_date` + NOVA SOBRECARGA de `register_entry` com `p_invoice_date` obrigatório e como PRIMEIRO parâmetro (posicional antigo, com uuid primeiro, nunca casa com ela; 6 argumentos posicionais com data no 6º eram ambíguos e o teste pegou) (sem DROP: o Supabase exige confirmação humana para DROP e ela expirou na ausência do usuário). Sempre chamar `register_entry` com parâmetros NOMEADOS (o supabase-js já faz isso); a view `v_sngpc_movements` ganha `invoice_issued_on` (date, fuso da farmácia: NF-e importada ou data da entrada manual). Use `invoice_issued_on` para dataNotaFiscal: converter date→timestamptz desloca o dia em UTC-3 (bug pego no teste).

## ADR-024 — F4 · 2026-12-02 · aceito
- Dependência aprovada: `@axe-core/playwright` (devDependency) para auditoria de acessibilidade nos E2E.
- E2E autenticados só rodam com credenciais no ambiente (E2E_EMAIL/E2E_PASSWORD e variantes por papel); nunca no repositório.
- Deploy (Vercel + Supabase de produção) e backup exigem confirmação do usuário antes de qualquer publicação.

## ADR-025 — Performance do saldo e índices (F4) · 2026-12-02 · aceito
- Advisors (02/12): 27 índices "não usados" (esperado; projeto sem tráfego) e 12 FKs de autoria sem índice (created_by/finalized_by/...: raramente filtradas; NÃO indexadas para não onerar escrita).
- Saldo = soma das movimentações (ADR-005), sempre recalculado nas views. Estimativa: ~500 vendas/dia ≈ 200 mil movimentos/ano. A soma por lote usa `stock_movements_lot_idx`, e as agregações do dashboard e do catálogo varrem a tabela. Aceitável por ~1–2 anos.
- Gatilho para mudar: dashboard ou lista de produtos acima de 500 ms em produção. Plano: tabela de cache `lot_stock(lot_id, balance)` mantida por trigger AFTER INSERT em stock_movements (no mesmo statement; não quebra "saldo nunca editado direto", porque o cache é derivado e verificável por um job que compara com a soma).
- Deploy e backup: plano em `docs/deploy.md` (projeto Supabase de PRODUÇÃO separado, Vercel gru1, pg_dump semanal). Nada publicado sem confirmação do usuário (ADR-024).

## ADR-026 — Guardas de integridade (auditoria F4-T2-01) · 2026-12-02 · aceito
- Vendas, itens, receitas, dispensações, inventário (itens e fechamento) e confirmação de NF-e: escrita só pelas RPCs oficiais. Cada RPC pública é um wrapper que liga `app.trusted_op` (set_config local à transação) e chama a `_impl`. Triggers BEFORE recusam escrita sem o marcador (42501). Exceções: INSERT em inventory_counts e NF-e draft para cancelled. Chamar `_impl` direto não fura a regra: sem o marcador, o trigger recusa.
- Último gerente: guarda serializada com pg_advisory_xact_lock.
- E-mail e CRF do perfil: só gerente altera.
- Pendente (F4, próxima migração): restringir leitura de settings (CPF do transmissor) e de v_sngpc_movements ao gerente/RT; amarrar saída de controlado/antimicrobiano/GLP-1 em stock_movements a uma dispensação finalizada.
- ADR-026 (adendo, 03/12): v_sngpc_movements restrita a gerente/RT (migração 0200_sngpc_view_scope). O CPF do transmissor em settings segue legível por usuários ativos, porque as views de validade leem settings como invoker; risco aceito (dado de funcionário, visível só internamente). Se necessário, mover para tabela sngpc_settings com RLS. A amarração da saída de controlado à dispensação no stock_movements_guard fica no backlog; hoje register_sale bloqueia controlado/antimicrobiano/GLP-1 e as escritas diretas são negadas pelos guardas.
