# Fixtures de NF-e (XML)

Arquivos de teste para o parser e a importação de NF-e (F2-T2-03). Todos são NF-e **modelo 55, versão 4.00**, sem assinatura digital (`Signature`), com o emitente sendo a primeira distribuidora do seed (`supabase/seed/10_catalog.sql`) e o destinatário a Farmácia Brito.

| Arquivo | O que cobre |
| --- | --- |
| `nfe-basica.xml` | Caminho feliz: 3 itens com EAN de produtos que existem no seed, 1 `<rastro>` por item. Serve para testar parse completo, sugestão por EAN e conferência sem pendências. |
| `nfe-dois-lotes.xml` | 1 item com **2 `<rastro>`** (qLote 6 + 4 = qCom 10). Deve virar 2 itens de importação, um por lote. |
| `nfe-sem-gtin.xml` | 2 itens com `cEAN`/`cEANTrib` = `SEM GTIN` e **sem `<rastro>`**. EAN deve virar `null` e lote/validade ficam para a conferência preencher. |
| `nfe-invalida.xml` | XML bem-formado, porém **sem `<infNFe>`**. Deve falhar com erro de validação ("Arquivo não é uma NF-e válida"). |

## Dados fixos

- **Emitente**: Distribuidora Nordeste Farma Ltda — CNPJ `10000000000064`, IE `SE-1000000`, Feira de Santana-BA.
- **Destinatário**: FARMACIA BRITO LTDA — CNPJ `11222333000181`, Feira de Santana-BA.
- **Chaves de acesso**: as 3 NF-e válidas têm chaves de 44 dígitos diferentes entre si (com DV módulo 11).
- **`dhEmi`**: `2026-11-28T10:00:00-03:00` em todos os arquivos.
- **`dVal`**: sempre no futuro (2027–2028), para não nascerem vencidas nos testes.

## Onde são usados

- `tests/fixtures/nfe/fixtures.test.ts` — valida a estrutura dos próprios arquivos (não depende do parser).
- `tests/server/nfe-parse.test.ts` (T2) — cobre parse, 2 rastros, `SEM GTIN`, item sem rastro e XML inválido.
