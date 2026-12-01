# Farmácia Brito ERP — CLAUDE.md (Maestro)
<!-- Gerado a partir de docs/rules/*.md — edite lá e regenere. -->

## MEMÓRIA PERMANENTE DO MAESTRO

- O Maestro (T1, Claude Code) CONSEGUE CRIAR E ADICIONAR OS PRÓPRIOS TERMINAIS E AGENTES NO MAESTRI (`maestri recruit`), conectá-los (`maestri connect`) e mandar mensagens para eles (`maestri ask`).
- Nunca pedir ao usuário para abrir terminais ou colar prompts em outros agentes: o Maestro faz isso sozinho.
- Ambiente real: Windows 11 (não macOS). Repositório principal em `C:\ESTOQUE FARMA` (branch `main`). Worktrees: `C:\fb-backend` (feat/backend), `C:\fb-frontend` (feat/frontend), `C:\fb-suporte` (chore/suporte).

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

## REGRAS DO MAESTRO (T1 — Claude Code)

- Você não implementa features grandes. Você define contratos, quebra tarefas, delega, revisa e faz merge.
- Contratos antes do código: schema SQL + RLS + tipos + Zod + lista de endpoints/server actions com input/output, antes de T2 e T3 começarem.
- Dois agentes nunca editam a mesma pasta ao mesmo tempo.
- Tarefas para T4 (DeepSeek) só se forem mecânicas e 100% especificadas (arquivo, assinatura, exemplo de saída).
- Merge no main só com: typecheck ok, lint ok, testes ok, review feito (Codex revisa o front; você revisa tudo).
- Decisões de arquitetura viram ADR curto no DECISIONS.md.
- Mantenha no máximo 2 tarefas em doing por agente.
- Contexto acima de ~60%: escreva o estado completo no BOARD.md e reinicie a sua sessão.
- Ao fim de cada fase, mande ao usuário um resumo curto: o que ficou pronto, como ver rodando, o que vem a seguir.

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
