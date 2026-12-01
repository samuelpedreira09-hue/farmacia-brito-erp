# SNGPC — layout XML de movimentação e inventário (v2.x)

Fonte: **Guia SNGPC, Anvisa, versão 2.3** (gov.br/anvisa → Fiscalização e monitoramento → SNGPC → informes → `GuiaSNGPC.pdf`).
Lido em 01/12/2026. O guia é da implantação da v2.0 (2013). Em set/2025 a Anvisa lançou uma **API nova** para envio dos XML (`sngpc-api.anvisa.gov.br`, Swagger), e o webservice antigo tem descontinuação prevista. **Antes de implementar a transmissão, conferir na API nova se o XSD mudou.** A geração do arquivo (este documento) vale para os dois canais.

## Arquivos
- Codificação `iso-8859-1`, namespace `urn:sngpc-schema`. Envio **compactado em .zip** (só .zip é aceito).
- **Movimentação:** raiz `<mensagemSNGPC>` → `<cabecalho>` (`cnpjEmissor`, `cpfTransmissor`, `dataInicio`, `dataFim`, formato AAAA-MM-DD) + `<corpo><medicamentos>…</medicamentos><insumos>…</insumos></corpo>`.
- **Inventário:** raiz `<mensagemSNGPCInventario>` → `<cabecalho>` (`cnpjEmissor`, `cpfTransmissor`, `data`) + `<corpo><medicamentos><entradaMedicamentos><medicamentoEntrada>…`. O inventário só é confirmado via XML validado. XSD de exemplo citado: `sngpcInventario201111v2_0.xml`.

## Operações de medicamentos (o que a farmácia/drogaria usa)
| Operação | Bloco | Itens |
|---|---|---|
| Entrada (compra/transferência recebida) | `entradaMedicamentos` → `notaFiscalEntradaMedicamento` (`numeroNotaFiscal`, `tipoOperacaoNotaFiscal`, `dataNotaFiscal`, `cnpjOrigem`, `cnpjDestino`) + N `medicamentoEntrada` + `dataRecebimentoMedicamento` | `medicamentoEntrada`: `classeTerapeutica`, `registroMSMedicamento` (13 díg.), `numeroLoteMedicamento`, `quantidadeMedicamento`, `unidadeMedidaMedicamento` |
| Venda ao consumidor | `saidaMedicamentoVendaAoConsumidor` → `tipoReceituarioMedicamento`, `numeroNotificacaoMedicamento`, `dataPrescricaoMedicamento`, `prescritorMedicamento` (`nomePrescritor`, `numeroRegistroProfissional`, `conselhoProfissional`, `UFConselho`), `usoMedicamento`, `compradorMedicamento` (`nomeComprador`, `tipoDocumento`, `numeroDocumento`, `orgaoExpedidor`, `UFEmissaoDocumento`), `pacienteMedicamento` (`nome`, `idade`, `unidadeIdade`, `sexo`, `cid`), N `medicamentoVenda` + `dataVendaMedicamento` | `medicamentoVenda`: `usoProlongado`, `registroMSMedicamento`, `numeroLoteMedicamento`, `quantidadeMedicamento` (máx. 999), `unidadeMedidaMedicamento` |
| Transferência (saída) | `saidaMedicamentoTransferencia` → `notaFiscalTransferenciaMedicamento` (mesmos campos de NF) + N `medicamentoTransferencia` + `dataTransferenciaMedicamento` | registro, lote, quantidade, unidade |
| Perda | `saidaMedicamentoPerda` → `motivoPerdaMedicamento` + N `medicamentoPerda` + `dataPerdaMedicamento` | registro, lote, quantidade, unidade |
| Transformação (só farmácia de manipulação) | `entradaMedicamentoTransformacao`, `saidaMedicamentoTransformacao…` | — **não se aplica a drogaria** |

## Regras do guia
- `classeTerapeutica`: 1 = antimicrobiano, 2 = sujeito a controle especial (informada na entrada).
- **Controlado → dados do COMPRADOR obrigatórios.** **Antimicrobiano → dados do PACIENTE obrigatórios** (CID ainda opcional).
- `numeroNotificacao` não é obrigatório para "Receita antimicrobiano em 2 vias".
- Conselhos: antimicrobiano aceita COREN, CRO, CRF, CRM, CRMV e RMS; controlado de uso humano aceita CRO, CRF, CRM e RMS; uso veterinário só CRMV.
- `usoProlongado` (S/N) só para antimicrobiano; nulo para controlado.

## Tipos enumerados (st_*)
- `st_TipoReceituario`: 1 Receita de Controle Especial em 2 vias (branca) · 2 Notificação de Receita B (azul) · 3 Notificação de Receita Especial (branca) · 4 Notificação de Receita A (amarela) · 5 Receita Antimicrobiano em 2 vias
- `st_TipoUsoMedicamento`: 1 Humano · 2 Veterinário
- `st_TipoOperacaoNotaFiscal`: 1 Compra · 2 Transferência · 3 Venda
- `st_ConselhoProfissional`: COREN · CRM · CRMV · CRO · CRF · RMS
- `st_TipoMotivoPerda`: 1 Furto/Roubo · 2 Avaria · 3 Vencimento · 4 Apreensão/Recolhimento pela Visa · 5 Perda no processo · 6 Coleta para controle de qualidade · 7 Perda de exclusão da Portaria 344 · 8 Por desvio de qualidade · 9 Recolhimento do Fabricante
- `st_UnidadeMedidaMedicamento`: **1 Caixas · 2 Frascos**
- `st_UnidadeIdade`: 1 Anos · 2 Meses · `st_Sexo`: 1 Masculino · 2 Feminino
- `tipoDocumento` (comprador): não está listado neste guia, que remete ao anexo "Guia para geração do padrão de transmissão SNGPC" → **pegar no XSD de simpleTypes**.

## Impacto no nosso modelo (ver ADR-020)
1. **Unidade:** o SNGPC escritura em CAIXAS ou FRASCOS (inteiros). Nosso estoque é por unidade (ADR-018). Controlados e antimicrobianos precisam de estoque na embalagem, ou de uma conversão exata para ela.
2. **Prescrição:** faltam `usage` (humano/veterinário), `buyer_document_type`, `buyer_document_issuer` e `buyer_document_uf`; o paciente precisa de idade e unidade (derivável da data de nascimento); `prolonged_use` por item de antimicrobiano; motivo de perda codificado.
3. **Enums:** `prescription_kind` precisa de "Notificação de Receita Especial" (código 3); o conselho `OTHER` precisa virar `RMS`.
4. **Fora do SNGPC:** GLP-1 (não é controlado nem antimicrobiano) segue com receita retida no sistema, mas não entra no XML.
