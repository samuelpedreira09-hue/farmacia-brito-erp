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
