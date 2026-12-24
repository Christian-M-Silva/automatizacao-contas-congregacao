# Spec: Automação do Fechamento Mensal de Contas

> **Status:** Rascunho v0.4
> **Autor:** Christian
> **Última atualização:** 24/12/2026
> **Marcador de dúvida:** itens com `[PRECISA ESCLARECER]` devem ser resolvidos antes de implementar a parte correspondente.

---

## 1. Visão geral

### 1.1 Problema
Todo fim de mês, o lançamento das contas no sistema web (Hub de contabilidade) é feito à mão, uma atividade por vez, a partir de:
- **recibos físicos** (donativos recolhidos);
- **extrato bancário em PDF** (depósitos, PIX, rendimentos e despesas).

Cada lançamento exige vários cliques (Adicionar Atividade → tipo → campos → Próximo → Salvar). Depois disso vem a conferência do saldo e o fechamento do mês, que também envolve consultar um segundo site para obter o número de confirmação da remessa.

### 1.2 Objetivo
Uma ferramenta que:
1. lê o extrato PDF e classifica cada transação;
2. recebe os recibos físicos digitados **de uma vez só**;
3. monta um **plano de lançamentos** que o usuário revisa e aprova;
4. preenche o site **em lote**;
5. confere o saldo do site com o saldo do extrato;
6. conduz o fechamento do mês, pedindo confirmação nas etapas críticas.

### 1.3 Objetivo de aprendizado (não funcional, mas importante)
O projeto serve para aprender: parsing de PDF, uso de LLM com saída estruturada, automação de navegador (Playwright) e, na V2, agents/MCP. A separação **IA para o ambíguo / código para o exato** deve ficar clara no código.

---

## 2. Escopo

### 2.1 V1 (dentro do escopo)
- Parsing do extrato PDF do Bradesco (formato da seção 4.2).
- Classificação das transações por regras + tabela de mapeamentos cadastrável.
- Entrada dos recibos físicos em lote (formulário/CLI ou arquivo).
- Modo **dry-run** (gera o plano sem tocar no site).
- Preenchimento automático no site, com login feito manualmente pelo usuário.
- Conferência de saldo (site × extrato).
- Fluxo de fechamento do mês com pausas para confirmação.
- **Zerar o mês**: apagar todas as atividades de um mês no site, para testar ou refazer (seção 7.1).

### 2.2 Fora do escopo da V1 (candidatos à V2)
- Leitura dos recibos físicos por foto (OCR/visão).
- Uso de LLM para sugerir a classificação de históricos desconhecidos.
- Orquestração do fluxo por um agent com ferramentas (MCP).
- Anexos nas atividades.
- Despesas de projeto de construção.
- Pagamento de despesas a partir de "entradas" (só existe pagamento via "conta" na V1).

---

## 3. Glossário

| Termo | Significado |
|---|---|
| **Atividade** | Um lançamento no site (ex.: um depósito, uma despesa). |
| **Histórico** | Coluna do extrato com a descrição da transação, em 2 linhas: *tipo* (ex.: `COMPRA CARTAO VISA`) e *detalhe* (ex.: `MP*SALVADORVARIE`). |
| **Mapeamento** | Regra cadastrada pelo usuário que associa um padrão de histórico a uma descrição amigável e a um tipo de despesa (ex.: `MP*SALVADORVARIE` → "Xerox"). |
| **Obra Mundial (OM)** | Parte do donativo destinada à obra mundial. |
| **Congregação** | Parte do donativo destinada à congregação local. |
| **Plano de lançamentos** | Lista de atividades que a ferramenta vai criar, gerada antes da execução para revisão. |
| **Mês de referência** | Mês que está sendo lançado/fechado. |
| **Zerar o mês** | Apagar todas as atividades do mês no site, deixando "Entradas" e "Conta" com "Nenhuma atividade", como antes de lançar. |

---

## 4. Entradas

### 4.1 Recibos físicos (entrada manual)
A organização dos recibos é manual. A ferramenta só precisa permitir **digitar todos de uma vez**.

Campos por recibo:

| Campo | Tipo | Obrigatório |
|---|---|---|
| Data da movimentação | data (dd/mm/aaaa) | sim |
| Valor Obra Mundial | decimal (R$) | sim (pode ser 0) |
| Valor Congregação | decimal (R$) | sim (pode ser 0) |

Formato sugerido de entrada: tabela editável na interface **ou** arquivo `recibos.csv`:
```csv
data,obra_mundial,congregacao
05/10/2026,120.00,80.00
12/10/2026,95.50,60.00
```

### 4.2 Extrato bancário (PDF)
Exemplos de referência (extrato Bradesco Celular):
- **Julho/2026** (3 folhas): o formato completo e o principal caso de teste. Tem período no cabeçalho, linha de saldo inicial e seção "Últimos Lançamentos".
- **Outubro/2026** (2 folhas): formato sem período, sem linha de saldo inicial e com lançamentos do mês seguinte.

Colunas: `Data | Histórico | Docto. | Crédito (R$) | Débito (R$) | Saldo (R$)`

**Regras de leitura observadas no exemplo real:**

| # | Regra |
|---|---|
| E-01 | A **data só aparece na primeira transação do dia**. As linhas seguintes sem data herdam a última data lida. |
| E-02 | O histórico ocupa **2 linhas**: a 1ª é o tipo (`PIX RECEBIDO`) e a 2ª é o detalhe (`REM: FULANO 05/10`). A data costuma aparecer alinhada à 2ª linha do bloco. |
| E-03 | Algumas transações **não têm linha de detalhe** (ex.: última linha do exemplo, `COMPRA CARTAO VISA` sem detalhe). |
| E-04 | Valores no formato brasileiro: `1.602,99` → `1602.99`. |
| E-05 | Cada transação tem crédito **ou** débito, nunca os dois. |
| E-06 | O cabeçalho (banco, data de emissão, nome, agência/conta, "Folha: x/y") se repete em cada folha e deve ser ignorado. |
| E-07 | Cada **seção** do extrato termina numa linha `Total`, com soma de créditos, soma de débitos e saldo. Um extrato pode ter **mais de uma seção** (E-13). |
| E-08 | O extrato **pode conter transações de outro mês** (no exemplo de outubro, há lançamentos de 03/11). |
| E-09 | A data dentro do detalhe do PIX (`REM: FULANO 03/10`) **não é** a data da movimentação. Usar sempre a coluna Data. |
| E-10 | **Saldo inicial**: se existir a linha `COD. LANC. 0` (E-12), usar o saldo dela. Se não existir, calcular: `saldo_inicial = saldo_1ª_linha − crédito_1ª_linha + débito_1ª_linha`. |
| E-11 | O cabeçalho pode trazer o período: `Movimentação entre: 02/07/2026 e 31/07/2026`. Se existir, usar para sugerir o mês de referência. |
| E-12 | A linha `COD. LANC. 0` (crédito 0,00) **não é transação**. É o saldo de abertura da seção. Na seção principal, ela é o **saldo inicial do mês**, e bate com "Saldo inicial" no site (julho: 1.110,79). |
| E-13 | Pode existir uma seção final **"Últimos Lançamentos"** (julho, folha 3), com sua própria linha `COD. LANC. 0`, suas transações e seu próprio `Total`. |
| E-14 | **Saldo final do extrato = saldo da última linha `Total` do PDF.** É esse valor que tem que bater com o "Saldo" do site (julho: 513,57). |

**Validação obrigatória após o parsing** (código, não IA), feita **por seção**:
- `Σ créditos lidos == Total Crédito da seção`
- `Σ débitos lidos == Total Débito da seção`
- `saldo_abertura + Σ créditos − Σ débitos == Total Saldo da seção`
- O saldo de cada linha deve bater com o saldo anterior ± o valor da linha.
- O saldo de abertura de uma seção é igual ao saldo final da seção anterior (julho: 1.593,57).

Se qualquer validação falhar, **parar** e mostrar onde está a divergência. Nunca seguir com um parsing errado.

> ⚠️ **Privacidade:** o extrato contém nomes de pessoas e dados da conta. Não versionar extratos nem planos gerados no Git (`.gitignore` para `/data`). Se o extrato for enviado a um LLM na V2, enviar só tipo, detalhe e valor, sem nomes de remetentes.

---

## 5. Classificação das transações

### 5.1 Tabela de classificação por tipo de histórico

| Tipo no histórico (linha 1) | Atividade no site | Observações |
|---|---|---|
| `DEP DINHEIRO ATM` | **Donativos depositados** | Verificar mês de referência (regra C-02). |
| `PIX RECEBIDO` | **Donativos eletrônicos recebidos** | Não registrar nome do remetente. Perguntar se há parte para OM (regra C-03). |
| `RENDIMENTOS` | **Outros fundos adicionados** → Categoria "Juros bancários" | Descrição padrão: "Rendimentos" (via mapeamento). |
| Qualquer **débito** (`COMPRA CARTAO VISA`, `PAGTO ELETRON COBRANCA`, `CONTA DE LUZ`, `CONTA DE AGUA E ESGOTO`, `PIX ENVIADO` etc.) | **Despesa paga** | Pagamento de: **Conta**. Tipo e descrição vêm do mapeamento (seção 6). Sem mapeamento: perguntar (C-06). |
| `TRANSF.POUP PARA C/C` com detalhe `ASSOCIACAO TORRE DE VIGIA...` | **Não lançar** | É a **remessa para Betel**. O site a registra sozinho no fechamento (aparece como "Outra atividade"). Serve para conferir o valor e sugerir a data da etapa 6 (C-07). |
| `COD. LANC. 0` | **Não lançar** | Saldo de abertura (E-12). |
| Crédito com tipo desconhecido | — | Perguntar ao usuário. Nunca classificar sozinho na V1. |

### 5.2 Regras de classificação

| # | Regra |
|---|---|
| C-01 | Transações com data fora do mês de referência (anterior ou posterior) são marcadas **"fora do mês"**. Durante o fluxo, a ferramenta **pergunta uma a uma** se cada uma deve ser considerada, porque isso varia de mês para mês. Não há regra fixa. |
| C-02 | Para `DEP DINHEIRO ATM`: a ferramenta **sempre pergunta** se o **primeiro** e o **último** depósito do extrato pertencem ao mês de referência. Um depósito feito no dia 30 pode aparecer só no dia 1, 2 ou 3 do mês seguinte, e um depósito do início do mês pode ser do mês anterior. |
| C-03 | Para `PIX RECEBIDO`: depois de listar os PIX, perguntar **quais têm valor para Obra Mundial e quanto**. O valor OM não pode passar do valor do PIX. O valor OM é registrado no campo **Obs.** no formato `{valor} obra mundial` (ex.: `50,00 obra mundial`). |
| C-04 | Para `RENDIMENTOS`: cada linha do extrato vira **uma atividade separada**, mesmo quando há vários no mesmo dia. Nunca somar. |
| C-05 | Rendimentos (e qualquer outro lançamento) com data fora do mês seguem a regra C-01: perguntar durante o fluxo. |
| C-06 | Débito sem mapeamento cadastrado → perguntar ao usuário tipo de despesa e descrição, e oferecer **salvar como novo mapeamento**. |
| C-07 | Remessa para Betel no extrato (`TRANSF.POUP PARA C/C` / `ASSOCIACAO TORRE DE VIGIA`): o valor deve ser igual ao total de "Valores a serem enviados para Betel" (etapa 5). Se for diferente, avisar. A data dela é sugerida como "Data da movimentação" na etapa 6. |

---

## 6. Cadastro de mapeamentos (descrição da movimentação)

### 6.1 Necessidade
O histórico do banco é pouco descritivo (`MP*SALVADORVARIE`). O usuário quer associar um padrão de histórico a uma descrição amigável ("Xerox"), uma vez só, e reaproveitar todo mês.

### 6.2 Estrutura do mapeamento

| Campo | Exemplo | Descrição |
|---|---|---|
| `padrao` | `MP*SALVADORVARIE` | Texto procurado no histórico (tipo + detalhe). |
| `tipo_match` | `contem` | `contem` \| `igual` \| `comeca_com`. |
| `atividade` | `Despesa paga` | Atividade do site. |
| `tipo_despesa` | `Outras despesas da congregação` | Só para despesas. |
| `descricao` | `Xerox` | Vai no campo "Descrição da movimentação". |

Exemplo de arquivo `mapeamentos.json`:
```json
[
  { "padrao": "RENDIMENTOS", "tipo_match": "comeca_com", "atividade": "Outros fundos adicionados", "categoria": "Juros bancários", "descricao": "Rendimentos" },
  { "padrao": "MP*SALVADORVARIE", "tipo_match": "contem", "atividade": "Despesa paga", "tipo_despesa": "Despesa operacional do Salão do Reino", "descricao": "Xerox" },
  { "padrao": "CONTA DE LUZ", "tipo_match": "comeca_com", "atividade": "Despesa paga", "tipo_despesa": "Despesa operacional do Salão do Reino", "descricao": "Conta de luz" }
]
```

### 6.3 Regras
| # | Regra |
|---|---|
| M-01 | Se mais de um mapeamento casar, vale o **mais específico** (padrão mais longo). Se continuar empatado, perguntar. |
| M-02 | O usuário pode criar, editar e remover mapeamentos pela ferramenta, sem editar o arquivo na mão. |
| M-03 | Mapeamentos novos criados durante a execução (regra C-06) são salvos só depois de confirmados. |

### 6.4 Despesas operacionais fixas (mapeamentos iniciais)
São exatamente 4. Todas usam **Tipo de despesa = Despesa operacional do Salão do Reino** e já vêm cadastradas na primeira execução:

| Histórico (tipo + detalhe) | Padrão do mapeamento | Descrição |
|---|---|---|
| `COMPRA CARTAO VISA` + `MP*SALVADORVARIE` | `MP*SALVADORVARIE` (contém) | Xerox |
| `PAGTO ELETRON COBRANCA` + `7LINK PROVEDORES LTDA` | `7LINK PROVEDORES` (contém) | Internet |
| `CONTA DE LUZ` + `BRADESCO C-LIGHT/RJ` | `C-LIGHT/RJ` (contém) | Luz |
| `CONTA DE AGUA E ESGOTO` + `BRADESCO C-RIO+ SANEAMENTO` | `C-RIO+ SANEAMENTO` (contém) | Água |

Atenção: `COMPRA CARTAO VISA` sozinho **não** identifica a despesa, porque várias compras diferentes usam esse tipo. Para o Xerox, o mapeamento casa pelo detalhe (`MP*SALVADORVARIE`).

Qualquer outro débito (ex.: gráfica, presentes, compras avulsas no cartão) **não** é operacional por padrão. A ferramenta pergunta o tipo e a descrição (regra C-06). A sugestão inicial é "Outras despesas da congregação".

---

## 7. Fluxo completo

```
[0] Preparar dados ──► [1] Abrir mês no site ──► [2] Donativos recolhidos (recibos)
        │                                                  │
        ▼                                                  ▼
  Plano de lançamentos                      [3] Lançamentos do extrato
  (revisão + aprovação)                                    │
                                                           ▼
                                            [4] Conferência de saldo
                                                           │
                                                           ▼
                                            [5] Preparar fechamento
                                                           │
                                                           ▼
                                            [6] Nº de confirmação (site 2)
                                                           │
                                                           ▼
                                            [7] Registrar remessa e fechar
```

### Etapa 0: Preparar dados (sem tocar no site)
1. Usuário informa o **mês de referência**.
2. Usuário envia o **extrato PDF**.
3. Ferramenta faz o parsing e roda as validações da seção 4.2.
4. Ferramenta classifica as transações (seção 5) e faz as perguntas:
   - primeiro/último depósito pertencem ao mês? (C-02)
   - transações fora do mês entram? (C-01, C-05)
   - quais PIX têm valor para OM e quanto? (C-03)
   - débitos sem mapeamento (C-06)
5. Usuário digita os **recibos físicos** em lote (4.1).
6. Ferramenta gera o **plano de lançamentos** e o mostra agrupado por atividade, com totais.
7. Usuário **aprova** o plano. Sem aprovação, nada é executado.

> Modo `--dry-run`: para na etapa 0 e salva o plano em arquivo.

### Etapa 1: Selecionar e abrir o mês
- URL: `https://hub.jw.org/field-accounting/pt/{CONGREGATION_ID}/congregation/sheets` (ID fica em `.env`).
- Login é feito **manualmente pelo usuário** no navegador aberto pela ferramenta. A ferramenta não guarda senha. Pode reaproveitar a sessão (storage state) entre execuções.
- Selecionar o mês de referência.
- Se o mês estiver **fechado**: pedir confirmação ao usuário antes de clicar em **Reabrir mês**. Se houver meses **seguintes** fechados, o site reabre todos eles junto: avisar isso na confirmação.

### Etapa 2: Donativos recolhidos (um por recibo)
Para cada recibo:
1. **Adicionar Atividade** → **Donativos recolhidos**
2. Preencher: Data da movimentação, Valor Obra Mundial, Valor Congregação
3. **Próximo**
4. Anexo: não incluir
5. **Salvar**

### Etapa 3: Lançamentos do extrato

**3a. Donativos depositados** (cada `DEP DINHEIRO ATM` aprovado)
1. Adicionar Atividade → Donativos depositados
2. Data da movimentação, Valor
3. Descrição da movimentação: **já vem preenchida**, não alterar
4. Observações: não preencher
5. **Próximo**
6. Anexo: não incluir
7. **Salvar**

**3b. Donativos eletrônicos recebidos** (cada `PIX RECEBIDO`)
1. Adicionar Atividade → Donativos eletrônicos recebidos
2. Data da movimentação, Valor
3. Obs.: só se houver valor OM (C-03), no formato `{valor} obra mundial` (ex.: `50,00 obra mundial`)
4. Salvar

**3c. Outros fundos adicionados** (cada `RENDIMENTOS`)
1. Adicionar Atividade → Outros fundos adicionados
2. Data da movimentação, Categoria = **Juros bancários**, Descrição = "Rendimentos" (mapeamento), Valor
3. Próximo → Salvar

**3d. Despesa paga** (cada débito)
1. Adicionar Atividade → Despesa paga
2. Pagamento de: **Conta**
3. Data da movimentação
4. Tipo de despesa: do mapeamento (`Despesa operacional do Salão do Reino` \| `Outras despesas da congregação`)
5. Descrição da movimentação: do mapeamento
6. Valor
7. Próximo → Salvar

### Etapa 4: Conferência de saldo
**Regra principal:** o **Saldo** do "Resumo da atividade" no site tem que ser igual ao **saldo da última linha `Total` do PDF** (E-14). Se não bater, a ferramenta **avisa o que aconteceu** e para. A correção é manual.

**Conferência linha a linha.** Além do saldo, cada linha do "Resumo da atividade" corresponde a uma soma do extrato. Assim, quando o saldo não bate, o relatório mostra **em qual linha** está a diferença:

| Linha no site | Origem no extrato / plano | Julho/2026 |
|---|---|---|
| Saldo inicial | Linha `COD. LANC. 0` da seção principal | 1.110,79 |
| Donativos depositados | Σ `DEP DINHEIRO ATM` considerados | 1.590,00 |
| Donativos eletrônicos | Σ `PIX RECEBIDO` considerados | 575,00 |
| Despesas pagas | Σ débitos da seção principal (exceto remessa) | − 1.689,67 |
| Reembolsos recebidos | Σ `RENDIMENTOS` considerados (lançados como "Outros fundos adicionados / Juros bancários") | 7,45 |
| Outra atividade | Remessa para Betel (`TRANSF.POUP` / `ASSOCIACAO TORRE DE VIGIA`) | − 1.080,00 |
| **Saldo** | **Última linha `Total` do PDF** | **513,57** |

Verificação extra (aviso, não bloqueio):
- **Recolhido** (soma dos recibos) deve ser igual a **Depositado**, e **Não depositado** deve ser 0,00. Se não for, avisar: pode faltar recibo ou depósito.

**Momento da conferência.** A "Outra atividade" (remessa para Betel) só aparece no site depois do fechamento (etapas 5 e 6). Por isso a conferência roda em dois momentos:
1. **Etapa 4 (antes do fechamento):** saldo esperado = `último Total + remessa para Betel` (julho: 513,57 + 1.080,00 = **1.593,57**). Todas as outras linhas da tabela já devem bater.
2. **Etapa 7 (antes de fechar o mês):** saldo esperado = **último Total** (julho: **513,57**).

> Premissa a validar na primeira execução real: que a "Outra atividade" é criada pelo registro da transferência na etapa 6.

**Relatório** (sempre gerado, batendo ou não):
- ✅ Tudo bateu: seguir (com confirmação).
- ❌ Não bateu: mostrar as linhas divergentes, o valor esperado, o valor do site e a diferença. Se houver lançamentos marcados "fora do mês" e não considerados (C-01), listar como possível causa. **Não seguir para o fechamento.**

### Etapa 5: Preparar fechamento
1. Clicar em **Preparar fechamento do mês**.
2. Tela **Valores a serem enviados para Betel**:
   - **Resolução de donativo mensal**: já vem preenchida. Não alterar, só registrar o valor no log.
   - **Pagamento de débitos** = **soma dos valores OM informados nos PIX** (C-03).
3. **Salvar**.

### Etapa 6: Registro de transferência de fundos
1. Na tela **Registro de transferência de fundos**, clicar em **Salvar** para avançar.
2. **Data da movimentação**: se o extrato tiver a remessa para Betel (C-07), **sugerir a data dela** (julho: 31/07/2026) e pedir confirmação. Se não tiver, perguntar ao usuário.
3. **Número de confirmação**, obtido assim:
   1. Acessar `https://apps.jw.org/T_XFNDTRANSCONG`
   2. Menu lateral → **Visualizar histórico**
   3. Campo Tipo → **Associação Torre de Vigia de Bíblias e Tratados** → **Selecionar**
   4. A lista de remessas vem da mais recente para a mais antiga. Comparar o **Total** das primeiras linhas com o total de "Valores a serem enviados para Betel".
   5. Se achar total igual: usar o número de confirmação dessa linha.
   6. Se não achar entre as mais recentes: o número provavelmente ainda não saiu (costuma aparecer alguns dias depois do início do mês seguinte).
4. **Com número**: preencher e **Salvar**, depois seguir para a etapa 7.
5. **Sem número**: o campo é obrigatório. Clicar em **Anterior** duas vezes, sair sem salvar e informar: *"Fechamento pendente: aguardando número de confirmação."* A execução termina aqui e pode ser retomada depois a partir da etapa 6.

**Remessas com o mesmo total.** Pode acontecer de dois meses terem o mesmo valor enviado (ex.: R$ 1.080,00 em julho e em agosto). Nesse caso, a comparação só pelo total acharia duas linhas. Critério:
1. Considerar só remessas com total igual.
2. Entre elas, escolher a de **data mais próxima** da remessa no extrato (C-07).
3. Se ainda houver empate ou dúvida, **mostrar as opções** e o usuário escolhe.

### Etapa 7: Revisar e fechar
1. Na tela de preparar fechamento, último item: **Revisar movimentação final e fechar o mês**.
2. Mostrar ao usuário um resumo final e **pedir confirmação explícita**. Essa ação fecha o mês.
3. Clicar em **Registrar remessa e fechar o mês**.
4. Informar: *"Mês fechado. Confira no site."*

### 7.1 Fluxo separado: zerar o mês

**Para que serve:** testar a ferramenta, ou apagar um mês e lançar tudo de novo com a automação.

É um comando próprio (ex.: `zerar --mes 2026-12`). **Nunca** roda dentro do fluxo normal (etapas 0 a 7) nem é sugerido como correção de erro.

**Estado final esperado** (exemplo: dezembro/2026 antes de qualquer lançamento):

| Onde no site | Como deve ficar |
|---|---|
| Detalhes da atividade → **Entradas** | "Nenhuma atividade", saldo R$ 0,00 |
| Detalhes da atividade → **Conta** | "Nenhuma atividade", saldo igual ao saldo inicial (930,06) |
| Resumo → Recolhido, Não depositado, Depositado | 0,00 |
| Resumo → Donativos depositados, Donativos eletrônicos, Despesas pagas | 0,00 |
| Resumo → **Saldo** | Igual ao **Saldo inicial** (930,06) |
| **Movimentação final (RASCUNHO)** → Para Betel | **Continua aparecendo** (520,00). Não é atividade lançada, então a ferramenta não mexe nela. |

**Passos:**
1. Usuário informa o mês. Não existe mês padrão: sem o mês, o comando não roda.
2. Login manual e smoke check (RNF-11), como na etapa 1.
3. Se o mês estiver **fechado**: parar e avisar que ele precisa ser reaberto no site antes. Por enquanto, só zera mês **aberto** (Z-09).
4. Ler todas as atividades de "Entradas" e "Conta" e guardar o saldo inicial.
5. Se não houver nenhuma: informar *"O mês já está zerado"* e terminar.
6. Salvar uma **cópia de segurança** das atividades em `/data/backups/` (Z-02).
7. Mostrar a lista do que será apagado, com quantidade e total por tipo, destacando as atividades que **não** foram lançadas pela ferramenta (Z-04).
8. Pedir confirmação: o usuário **digita o mês** (ex.: `12/2026`). Um simples "sim" não basta.
9. Apagar uma atividade por vez:
   1. Em "Detalhes da atividade", abrir o bloco **Entradas** ou **Conta**, se estiver recolhido.
   2. Clicar na descrição da atividade (ex.: **Donativos recolhidos**). Abre a tela da atividade.
   3. Conferir se a data e o valor são os da atividade esperada (Z-10).
   4. Clicar em **Excluir** (ao lado de "Editar").
   5. Abre a tela de confirmação, com o aviso *"Você quer excluir isso?"*. Só com esse aviso na tela, clicar no **Excluir** vermelho (ao lado de "Cancelar").
   6. Voltar ao mês e conferir que a atividade sumiu da lista antes de ir para a próxima.
10. Conferir o estado final com a tabela acima e gerar o relatório.

**Regras:**

| # | Regra |
|---|---|
| Z-01 | Apaga **todas** as atividades do mês, inclusive as lançadas à mão. Nunca toca em outro mês: antes de cada exclusão, confere se a tela é a do mês informado. |
| Z-02 | Sem cópia de segurança salva, não apaga nada. A cópia guarda, de cada atividade: tipo, data, valor, descrição e observação. Serve para consulta e para relançar à mão se preciso; restaurar automaticamente fica fora da V1. |
| Z-03 | Não altera a "Movimentação final" nem a resolução mensal. |
| Z-04 | A origem de cada atividade (ferramenta ou manual) vem do log de execução (RNF-07). Se não estiver no log, é tratada como manual. |
| Z-05 | Depois de zerar, os registros daquele mês no log de execução passam para o status **zerado**. Sem isso, a retomada (RNF-06) acharia que as atividades ainda estão lançadas. |
| Z-06 | Se falhar no meio: parar, tirar screenshot e mostrar o que foi e o que não foi apagado. Rodar de novo apaga só o que restou, sem sobrescrever a cópia de segurança anterior. |
| Z-07 | Se o saldo final for diferente do saldo inicial, ou o saldo inicial tiver mudado, avisar e mostrar a diferença. |
| Z-08 | Com `--dry-run`, mostra a lista do que seria apagado e para, sem apagar nada. |
| Z-09 | Só funciona em mês aberto. Zerar mês fechado fica para depois: reabrir um mês reabre também os seguintes, e isso afeta mais do que o mês escolhido. |
| Z-10 | Antes de cada exclusão, a data e o valor na tela têm que ser iguais aos da atividade lida no passo 4. Se não forem, clicar em **Cancelar** (ou voltar) e parar. |

> ⚠️ O site é o sistema real, não um ambiente de teste. Para testar, preferir um mês **aberto e ainda vazio**: assim, zerar só apaga o que o próprio teste criou.

---

## 8. Requisitos funcionais

| ID | Requisito |
|---|---|
| RF-01 | Fazer o parsing do extrato PDF seguindo as regras E-01 a E-14. |
| RF-02 | Validar os totais do parsing e parar se houver divergência. |
| RF-03 | Classificar transações conforme a seção 5. |
| RF-04 | Permitir cadastrar, editar e remover mapeamentos (seção 6). |
| RF-05 | Receber os recibos físicos em lote. |
| RF-06 | Gerar o plano de lançamentos e exigir aprovação antes de executar. |
| RF-07 | Ter modo dry-run. |
| RF-08 | Preencher o site em lote conforme as etapas 1 a 3. |
| RF-09 | Conferir o saldo e gerar relatório (etapa 4). |
| RF-10 | Conduzir o fechamento (etapas 5 a 7) com pausas de confirmação. |
| RF-11 | Permitir retomar a execução a partir de uma etapa (ex.: só a etapa 6, quando o número de confirmação sair). |
| RF-12 | Zerar um mês no site, com cópia de segurança e confirmação reforçada (seção 7.1). |

---

## 9. Requisitos não funcionais

### 9.1 Segurança e confirmações
| ID | Requisito |
|---|---|
| RNF-01 | Nenhuma senha é armazenada. Login é sempre manual. |
| RNF-02 | Pedir confirmação explícita antes de: reabrir mês, executar o plano, salvar o fechamento, **fechar o mês** e **zerar o mês** (nesse caso, digitando o mês). |
| RNF-03 | Extratos, planos e logs ficam fora do Git. |
| RNF-04 | Sem nomes de remetentes de PIX nos lançamentos nem em logs persistidos. |

### 9.2 Idempotência e falhas
| ID | Requisito |
|---|---|
| RNF-05 | Antes de lançar, ler as atividades já existentes no mês e **não duplicar** (chave: atividade + data + valor + descrição). |
| RNF-06 | Se a execução falhar no meio, rodar de novo continua de onde parou, sem duplicar. |
| RNF-07 | Cada atividade lançada é registrada num log de execução (status: planejado / lançado / erro / zerado). |
| RNF-08 | Em erro: tirar screenshot, salvar o log e parar. Não tentar "adivinhar" o próximo passo. |

### 9.3 Manutenção quando o site mudar
O site pode ser atualizado de tempos em tempos. **Decisão: a automação não se corrige sozinha.**

Trade-off:
- **Autocorreção automática** (IA reescreve os seletores sozinha): parece prático, mas num sistema financeiro um clique errado lança valor no lugar errado sem ninguém perceber. Risco alto.
- **Falha segura + correção assistida**: a ferramenta para, mostra o que mudou e você (com ajuda da IA) ajusta. Um pouco mais de trabalho, mas nunca lança errado.

Requisitos:
| ID | Requisito |
|---|---|
| RNF-09 | Seletores por papel/rótulo visível (`getByRole`, `getByLabel`), não por CSS/XPath frágil. |
| RNF-10 | Cada tela do site isolada num *Page Object*: se o site mudar, só um arquivo muda. |
| RNF-11 | **Smoke check** no início de cada execução: verificar se os elementos esperados existem antes de lançar qualquer coisa. |
| RNF-12 | Se o smoke check falhar: parar e gerar relatório (screenshot + elemento não encontrado). Na V2, um agent pode **sugerir** a correção como diff para revisão humana, nunca aplicar sozinho. |

---

## 10. Casos de borda

| Caso | Comportamento esperado |
|---|---|
| Extrato com lançamentos do mês anterior ou seguinte | Marcar "fora do mês" e perguntar um a um (C-01). |
| Depósito do dia 30 aparecendo no dia 1–3 do mês seguinte | Perguntar sobre primeiro/último depósito (C-02). |
| Transação sem linha de detalhe | Aceitar e classificar só pelo tipo. |
| Vários rendimentos no mesmo dia | Uma atividade por linha (ver C-04). |
| Débito com histórico nunca visto | Perguntar e oferecer salvar mapeamento. |
| Valor OM informado maior que o PIX | Rejeitar e pedir de novo. |
| Mês já fechado | Pedir confirmação para reabrir, avisando que os meses seguintes fechados serão reabertos junto. |
| Atividade já lançada no mês | Pular (RNF-05) e registrar no log. |
| Número de confirmação ainda não disponível | Sair da etapa 6 sem salvar e marcar pendência (etapa 6, passo 5). |
| Sessão expirada no meio da execução | Pausar, pedir novo login, retomar. |
| Saldo do site diferente do último Total do PDF | Relatório linha a linha da divergência, bloquear fechamento. Correção manual. |
| Extrato com seção "Últimos Lançamentos" | Ler como seção separada. O saldo final é o do último Total (E-13, E-14). |
| Linha `COD. LANC. 0` | Não lançar. É saldo de abertura (E-12). |
| Remessa para Betel no extrato | Não lançar. Conferir com o valor da etapa 5 e sugerir a data na etapa 6 (C-07). |
| Recolhido diferente de Depositado | Avisar (pode faltar recibo ou depósito), sem bloquear. |
| Zerar um mês que já está vazio | Informar e terminar, sem erro. |
| Zerar um mês com atividades lançadas à mão | Apagar também, mas destacar na lista antes da confirmação (Z-01, Z-04). |
| Zerar um mês fechado | Parar e avisar que é preciso reabrir no site antes (Z-09). |
| Falha no meio da limpeza | Parar e mostrar o que restou. Rodar de novo continua (Z-06). |

---

## 11. Critérios de aceite

Os dois extratos de exemplo viram **testes automatizados** (fixtures anonimizadas).

### 11.1 Julho/2026 (caso principal)

**Seção principal (folhas 1–2):**

| Grupo | Qtde | Total (R$) |
|---|---|---|
| Saldo inicial (`COD. LANC. 0`, 30/06) | — | 1.110,79 |
| `DEP DINHEIRO ATM` | 6 | 1.590,00 |
| `PIX RECEBIDO` | 5 | 575,00 |
| `RENDIMENTOS` | 4 | 7,45 |
| **Total créditos** | 15 | **2.172,45** |
| Débitos (despesas, incluindo 5 `PIX ENVIADO`) | 15 | **1.689,67** |
| **Saldo da seção** | — | **1.593,57** |

**Seção "Últimos Lançamentos" (folha 3):**

| Item | Valor (R$) |
|---|---|
| Saldo de abertura | 1.593,57 |
| Remessa para Betel (`TRANSF.POUP PARA C/C`, 31/07) | − 1.080,00 |
| **Saldo final do extrato (último Total)** | **513,57** |

Cenários:
- **Dado** o extrato de julho, **quando** o parsing roda, **então** são identificadas 2 seções, os totais acima batem e a validação por seção passa.
- **Dado** a linha `COD. LANC. 0`, **quando** o parsing roda, **então** ela não vira transação e 1.110,79 é o saldo inicial.
- **Dado** os 4 mapeamentos operacionais, **quando** a classificação roda, **então** 149,90 vira "Internet", 103,84 vira "Luz" e 128,13 vira "Água". As outras 12 despesas (5 `PIX ENVIADO` + 7 compras no cartão) geram pergunta.
- **Dado** a remessa de 1.080,00, **quando** a classificação roda, **então** ela **não** entra no plano de lançamentos e 31/07/2026 é sugerida como data na etapa 6.
- **Dado** o site com os lançamentos de julho, **quando** a conferência roda antes do fechamento, **então** o saldo esperado é 1.593,57. Depois do fechamento, é 513,57, igual ao print do "Resumo da atividade".

### 11.2 Outubro/2026 (formato alternativo)

| Grupo | Qtde | Total (R$) |
|---|---|---|
| `DEP DINHEIRO ATM` | 6 | 1.451,00 |
| `PIX RECEBIDO` | 5 | 690,00 |
| `RENDIMENTOS` (outubro) | 5 | 7,50 |
| `RENDIMENTOS` (novembro, "fora do mês") | 2 | 6,66 |
| **Total créditos** | 18 | **2.155,16** |
| Débitos (despesas) | 11 | **700,91** |
| Saldo inicial (calculado, E-10) | — | 1.127,99 |
| **Saldo final** | — | **2.582,24** |

Cenários:
- **Dado** um extrato sem `COD. LANC. 0`, **quando** o parsing roda, **então** o saldo inicial é calculado (1.127,99).
- **Dado** que a linha `COMPRA CARTAO VISA` de 03/11 não tem detalhe, **quando** o parsing roda, **então** ela é lida com valor 32,40 e data 03/11.
- **Dado** os mapeamentos operacionais, **quando** a classificação roda, **então** as 2 compras `MP*SALVADORVARIE` (49,40 e 4,00) viram "Xerox", 149,90 vira "Internet", 151,12 vira "Luz" e 128,13 vira "Água".
- **Dado** os 7 rendimentos, **quando** a classificação roda, **então** são 7 atividades separadas, e os 2 de 03/11 geram pergunta "considerar ou não?".

### 11.3 Gerais
- **Dado** o modo dry-run, **quando** a ferramenta roda, **então** nenhuma ação é feita no site.
- **Dado** que uma atividade já existe no site, **quando** o plano é executado, **então** ela não é duplicada.

### 11.4 Zerar o mês
- **Dado** um mês com atividades, **quando** o usuário confirma digitando o mês, **então** "Entradas" e "Conta" ficam com "Nenhuma atividade" e o Saldo fica igual ao Saldo inicial.
- **Dado** um mês com atividades, **quando** o usuário digita um mês diferente ou só "sim", **então** nada é apagado.
- **Dado** que a cópia de segurança não pôde ser salva, **quando** o comando roda, **então** nada é apagado.
- **Dado** um mês zerado, **quando** o fluxo normal roda de novo, **então** todas as atividades do plano são lançadas outra vez.
- **Dado** o rascunho "Para Betel" na movimentação final, **quando** o mês é zerado, **então** o rascunho não é alterado pela ferramenta.

---

## 12. Questões em aberto

Nenhuma questão bloqueante. Itens a validar na primeira execução real:
- A "Outra atividade" (remessa) é criada pelo registro da transferência na etapa 6? (Etapa 4, momento da conferência)
- O nome do campo e as telas batem com o descrito? (Smoke check, RNF-11)

### Adicionado na v0.4
- ✅ Fluxo para zerar o mês no site (seção 7.1, RF-12).
- ✅ Excluir atividade: clicar na atividade → **Excluir** → confirmar em **Excluir** (7.1, passo 9).
- ✅ Ao reabrir um mês, a remessa para Betel volta a ser rascunho sozinha.
- ✅ Não dá para reabrir um mês sem reabrir os seguintes. O próprio site sugere e faz isso.

### Resolvidas na v0.3
- ✅ Conferência: Saldo do site = saldo da **última linha Total** do PDF. Se não bater, avisar e parar (Etapa 4).
- ✅ Campos de "Donativos depositados": Data e Valor. Descrição já vem preenchida (3a).
- ✅ Obs. do PIX: `{valor} obra mundial` (C-03).
- ✅ Remessas com mesmo total: data mais próxima da remessa no extrato; se houver dúvida, o usuário escolhe (Etapa 6).
- ✅ Novos formatos do extrato: `COD. LANC. 0`, seção "Últimos Lançamentos", `PIX ENVIADO`, remessa para Betel (E-11 a E-14, C-07).

### Resolvidas na v0.2
- ✅ Rendimentos: uma atividade por linha (C-04).
- ✅ Lançamentos fora do mês: perguntar um a um durante o fluxo (C-01).
- ✅ Despesas operacionais fixas: Xerox, Internet, Luz e Água (6.4).

---

## 13. Proposta técnica (a validar)

| Peça | Escolha sugerida | Por quê |
|---|---|---|
| Linguagem | TypeScript (Node) | Playwright e SDKs de IA mais maduros; já usa no Adonis. |
| Parsing PDF | `pdfjs-dist` ou `pdftotext -layout` + parser próprio | O layout é estável. Código determinístico é testável e não erra conta. |
| Automação | Playwright (modo com janela visível) | Você acompanha a execução e faz login manual. |
| Dados | Arquivos JSON locais (`/data`, fora do Git) | Simples para a V1. |
| Testes | Vitest + fixture do extrato anonimizado | Garante o parsing antes de tocar no site. |
| IA (V2) | LLM com saída estruturada para sugerir classificação; agent com tools via MCP | Entra só onde há ambiguidade. |

### Ordem de implementação sugerida
1. Parser do PDF + validações + teste com a fixture.
2. Classificação + mapeamentos.
3. Entrada dos recibos + plano de lançamentos + dry-run.
4. Playwright: login manual + smoke check + etapa 2 (recibos).
5. Zerar o mês (7.1). Vem logo depois dos primeiros lançamentos porque permite testar as etapas seguintes várias vezes.
6. Etapa 3 (extrato) + idempotência.
7. Etapa 4 (conferência).
8. Etapas 5 a 7 (fechamento) + retomada.
