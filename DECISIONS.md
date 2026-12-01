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
