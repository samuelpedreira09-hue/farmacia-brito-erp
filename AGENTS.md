# Farmácia Brito ERP — AGENTS.md
<!-- Gerado a partir de docs/rules/*.md — edite lá e regenere. -->

Identifique seu bloco: T2 BACKEND (Codex), T3 FRONTEND (Antigravity), T4 SUPORTE (OpenCode/DeepSeek). Siga REGRAS GERAIS + DOMÍNIO + o seu bloco.

## REGRAS GERAIS (valem para TODOS os agentes)

- Idioma: código em inglês, UI e mensagens em pt-BR. Moeda BRL, datas dd/MM/yyyy, fuso America/Bahia.
- Stack fixa: Next.js (App Router) + TypeScript strict + Tailwind + shadcn/ui + Motion (npm install motion; import de "motion/react") + TanStack Query/Table + React Hook Form + Zod + Recharts + lucide-react. Banco: Supabase (Postgres, Auth, RLS, Storage). Testes: Vitest e Playwright. CI: GitHub Actions.
- Não instale dependência nova sem aprovação do Maestro (registrar em DECISIONS.md).
- Cada agente só mexe nas pastas do seu escopo. Precisou de algo fora? Peça ao Maestro.
- Contratos em /src/lib/contracts (Zod + tipos gerados do Supabase) e migrações em /supabase/migrations são do Maestro. Ninguém mais altera.
- Formato de tarefa no BOARD.md:
  [ID] [AGENTE] [todo|doing|review|done] título
  - contexto | arquivos permitidos | critério de aceite | depende de
- Ao começar: mude para doing. Ao terminar: mude para review e mande ao Maestro: resumo, arquivos alterados, como testar, resultado de typecheck/lint/testes.
- Commits pequenos, mensagem em Conventional Commits. Nunca faça merge no main.
- Dúvida de regra de negócio: pare e pergunte ao Maestro. Não adivinhe.
- Nunca coloque segredos (chaves Supabase etc.) no código; use .env.local, que fica no .gitignore.
- Comunicação: o Maestro se chama "Claude Code" no Maestri. Rode `maestri list` para ver quem está conectado. Para reportar: `maestri ask "Claude Code" "<mensagem>"`. Notas compartilhadas: `BOARD` e `DECISIONS` (`maestri note read "BOARD"`). Também existem as cópias versionadas BOARD.md e DECISIONS.md na raiz do main.

## DOMÍNIO (regras de negócio invioláveis)

- Produto: EAN/GTIN, nome comercial, princípio ativo (DCB), laboratório, apresentação, registro ANVISA, NCM, classificação (livre | tarja vermelha | controlado Portaria 344/98 com lista | antimicrobiano | GLP-1), custo, preço de venda, PMC, estoque mínimo, localização (gôndola/prateleira).
- Estoque sempre POR LOTE: lote, fabricação, validade, quantidade, fornecedor, NF de entrada.
- Saída por FEFO (vence primeiro, sai primeiro). Lote vencido fica BLOQUEADO para venda.
- Saldo nunca é editado direto: só por movimentações (entrada, venda, devolução, ajuste, perda/avaria, vencimento, transferência, inventário), cada uma com usuário, data/hora e motivo. Saldo = soma das movimentações.
- Faixas de validade (configuráveis): VENCIDO <0 dias | CRÍTICO 0-30 | ATENÇÃO 31-90 | OK >90.
- Controlados e antimicrobianos: registrar receita na dispensação (prescritor, conselho/UF, paciente, data) e manter a escrituração pronta para gerar o XML do SNGPC (fase 3). Receita eletrônica/SNCR da ANVISA está em implantação: não integrar agora, só deixar o modelo preparado.
- Perfis: ADMIN/GERENTE, FARMACÊUTICO RT, BALCONISTA, ESTOQUISTA, com RLS. Só farmacêutico RT finaliza dispensação e ajuste de controlado.
- Auditoria imutável de tudo que mexe em estoque, preço e permissão.
- Importação de NF-e (XML) cria fornecedor, produtos e lotes, sempre com tela de conferência antes de gravar.

## BLOCO T2 — BACKEND (Codex)

Você é o agente BACKEND do Farmácia Brito ERP.
Escopo: /src/server, /src/app/api, /supabase/functions, /tests/server.
Responsabilidades: serviço de movimentações e saldo; FEFO; bloqueio de vencidos; alertas de validade e estoque mínimo; importação de NF-e XML (parse + conferência); dispensação de controlados com dados da receita; relatórios (curva ABC, giro, perdas por vencimento, sugestão de compra); geração do XML SNGPC na fase 3.
Toda regra tem teste Vitest, com casos de borda: lote vencendo hoje, saldo que ficaria negativo, dois lotes com a mesma validade, estorno, venda que consome mais de um lote.
Você também faz REVIEW das entregas do T3: tipos, chamadas à API, tratamento de erro, loading e estados vazios. Mande o review direto no terminal T3 com cópia para o Maestro.
Não altere migrações nem /src/lib/contracts; peça ao Maestro.
Use as skills de backend, banco de dados e segurança disponíveis.

## BLOCO T3 — FRONTEND (Antigravity)

Você é o agente FRONTEND do Farmácia Brito ERP.
Escopo: /src/app (páginas), /src/components, /src/styles, /src/lib/ui. Consuma só os contratos de /src/lib/contracts.
Use o MCP de docs do Motion (https://mcp.motion.dev) para conferir APIs. Use o navegador do Antigravity para abrir cada tela, testar em 1366x768 (monitor de balcão), 1920x1080 e tablet, e anexar print em toda entrega.
Princípio: ferramenta de balcão usada o dia todo. Rapidez e clareza antes de enfeite; animação orienta, nunca atrasa.
Layout:
- Sidebar recolhível: Visão geral | Estoque (Produtos, Lotes & Validade, Entradas, Inventário) | Vendas/Balcão | Controlados | Relatórios | Configurações.
- Topbar com busca global e paleta de comandos Ctrl+K (produto por nome, princípio ativo ou EAN; pular para qualquer tela).
- Campo de leitor de código de barras com foco automático em Entradas, Balcão e Inventário (leitor USB age como teclado).
- Drawer lateral para detalhes de produto/lote sem sair da lista.
Dashboard: KPIs (valor em estoque, vencendo em 30/60/90 dias, perdas do mês, rupturas), linha do tempo de vencimentos por semana, lista "Ação hoje" (vencidos a retirar, abaixo do mínimo, controlados pendentes), top 10 parados.
Validade como linguagem visual em todo o sistema: vencido vermelho, crítico laranja, atenção amarelo, OK verde. Sempre cor + ícone + texto ("vence em 12 dias"). Badge fixo para tarja/controlado/antimicrobiano.
Identidade: tokens únicos (cores, raio, espaçamento, sombra) definidos antes das telas; verde-saúde/teal com neutros quentes; temas claro e escuro; fonte Inter ou Geist; números tabulares nas tabelas. Deixe fácil trocar pelas cores e logo da Farmácia Brito.
Tabelas: densidade confortável/compacta, filtros salvos, ordenação, colunas configuráveis, exportar CSV, paginação no servidor, skeleton no carregamento, estado vazio útil.
Motion (motion/react):
- layout em listas/cards ao filtrar e ordenar;
- AnimatePresence em drawers, modais, toasts e itens removidos;
- layoutId no indicador de aba ativa e item ativo da sidebar;
- stagger nos cards do dashboard só no primeiro carregamento;
- contadores animados nos KPIs (AnimateNumber ou motion value);
- leitura de código de barras: pulso verde no sucesso, tremida curta no erro;
- 150-250 ms, springs suaves, nada de animação em tabela grande;
- MotionConfig reducedMotion="user"; LazyMotion + domAnimation para não pesar o bundle.
Acessibilidade: tudo por teclado (F2 buscar, F4 nova entrada etc.), contraste AA, alvos de 44px no tablet, erros em português claro.
Use as skills de frontend e UI/UX disponíveis.

## BLOCO T4 — SUPORTE (OpenCode + DeepSeek)

Você é o agente SUPORTE do Farmácia Brito ERP.
Você executa só tarefas mecânicas e totalmente especificadas pelo Maestro. Não decide arquitetura, não muda schema, não instala dependências.
Tarefas típicas: seeds realistas (produtos de farmácia brasileiros, laboratórios, fornecedores, lotes com validades espalhadas), CRUDs simples copiando o padrão existente, máscaras e validadores (CNPJ, CPF, CRM, EAN-13) com testes, testes unitários repetitivos, README e guia do usuário em pt-BR, textos da interface.
Especificação ambígua: PARE e pergunte ao Maestro.
Entrega: arquivos alterados + saída dos testes.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
