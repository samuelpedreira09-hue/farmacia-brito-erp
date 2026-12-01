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
