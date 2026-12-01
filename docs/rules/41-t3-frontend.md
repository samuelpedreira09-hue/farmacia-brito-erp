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
