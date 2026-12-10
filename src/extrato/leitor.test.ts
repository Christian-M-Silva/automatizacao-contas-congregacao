import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lerExtrato } from './leitor.js'
import type { Extrato, Secao, Transacao } from './tipos.js'

// ---------- ajudantes ----------

const somar = (ts: Transacao[]) => ts.reduce((acc, t) => acc + t.valor, 0)
const doTipo = (ts: Transacao[], tipo: string) => ts.filter((t) => t.tipo === tipo)
const creditos = (ts: Transacao[]) => ts.filter((t) => t.natureza === 'credito')
const debitos = (ts: Transacao[]) => ts.filter((t) => t.natureza === 'debito')

function secao(extrato: Extrato, indice: number): Secao {
  const s = extrato.secoes[indice]
  if (!s) throw new Error(`seção ${indice} não encontrada`)
  return s
}

function porDocto(ts: Transacao[], docto: string): Transacao {
  const t = ts.find((x) => x.docto === docto)
  if (!t) throw new Error(`transação com docto ${docto} não encontrada`)
  return t
}

// ---------- regras isoladas, com extratos de mentira (podem ir pro Git) ----------

const CABECALHO = [
  'Bradesco Celular',
  'Data: 31/07/2026 - 22h49',
  'Nome: FULANO DE TAL',
  'Extrato de: Agência: 0000 | Conta: 0000000-0 | Movimentação entre: 01/07/2026 e 31/07/2026 Folha: 1/1',
  'Data Histórico Docto. Crédito (R$) Débito (R$) Saldo (R$)',
]

// saldo: 1.000,00 + 1.602,99 = 2.602,99 − 32,40 = 2.570,59
const DEPOSITO = ['02/07/2026', 'DEP DINHEIRO ATM', 'AG0000MAQ000000SEQ00000', '1111111 1.602,99 2.602,99']
const COMPRA_SEM_DETALHE = ['COMPRA CARTAO VISA', '2222222 32,40 2.570,59']
const ABERTURA = '30/06/2026 COD. LANC. 0 0,00 1.000,00'
const TOTAL = 'Total 1.602,99 32,40 2.570,59'

const montar = (...linhas: string[]) => linhas.join('\n') + '\n'
const MINI = montar(...CABECALHO, ABERTURA, ...DEPOSITO, ...COMPRA_SEM_DETALHE, TOTAL)

describe('regras de leitura (extrato de mentira)', () => {
  it('E-04: converte valor brasileiro para centavos (1.602,99 → 160299)', () => {
    const [deposito] = secao(lerExtrato(MINI), 0).transacoes
    expect(deposito?.valor).toBe(160299)
    expect(deposito?.saldo).toBe(260299)
  })

  it('E-02: lê tipo e detalhe do histórico', () => {
    const [deposito] = secao(lerExtrato(MINI), 0).transacoes
    expect(deposito?.tipo).toBe('DEP DINHEIRO ATM')
    expect(deposito?.detalhe).toBe('AG0000MAQ000000SEQ00000')
  })

  it('E-03: aceita transação sem linha de detalhe', () => {
    const compra = porDocto(secao(lerExtrato(MINI), 0).transacoes, '2222222')
    expect(compra.tipo).toBe('COMPRA CARTAO VISA')
    expect(compra.detalhe).toBeNull()
    expect(compra.valor).toBe(3240)
  })

  it('E-01: transação sem data herda a data da anterior', () => {
    const compra = porDocto(secao(lerExtrato(MINI), 0).transacoes, '2222222')
    expect(compra.data).toBe('2026-07-02')
  })

  it('E-05: descobre crédito ou débito pela variação do saldo', () => {
    const ts = secao(lerExtrato(MINI), 0).transacoes
    expect(porDocto(ts, '1111111').natureza).toBe('credito')
    expect(porDocto(ts, '2222222').natureza).toBe('debito')
  })

  it('E-12: COD. LANC. 0 não vira transação, vira saldo de abertura', () => {
    const extrato = lerExtrato(MINI)
    expect(extrato.saldoInicial).toBe(100000)
    expect(secao(extrato, 0).transacoes).toHaveLength(2)
  })

  it('E-06: ignora o cabeçalho repetido no meio do extrato (troca de folha)', () => {
    const comTrocaDeFolha = montar(...CABECALHO, ABERTURA, ...DEPOSITO, ...CABECALHO, ...COMPRA_SEM_DETALHE, TOTAL)
    expect(secao(lerExtrato(comTrocaDeFolha), 0).transacoes).toHaveLength(2)
  })

  it('E-11: lê o período do cabeçalho', () => {
    expect(lerExtrato(MINI).periodo).toEqual({ inicio: '2026-07-01', fim: '2026-07-31' })
  })

  // A mensagem do erro precisa dizer ONDE está a divergência (spec 4.2).
  it('validação: para quando a soma dos débitos não bate com o Total', () => {
    const totalErrado = montar(...CABECALHO, ABERTURA, ...DEPOSITO, ...COMPRA_SEM_DETALHE, 'Total 1.602,99 99,99 2.570,59')
    expect(() => lerExtrato(totalErrado)).toThrow(/débito/i)
  })

  it('validação: para quando o saldo de uma linha não fecha com a anterior', () => {
    const saldoErrado = montar(...CABECALHO, ABERTURA, ...DEPOSITO, 'COMPRA CARTAO VISA', '2222222 32,40 2.500,00', TOTAL)
    expect(() => lerExtrato(saldoErrado)).toThrow(/2222222/)
  })
})

// ---------- extrato real de julho (spec 11.1) ----------
// O arquivo fica em data/, fora do Git. Gere com:
//   pdftotext -raw -enc UTF-8 data/extrato-julho.pdf data/julho.txt

const JULHO = 'data/julho.txt'

describe.skipIf(!existsSync(JULHO))('extrato real de julho/2026 (spec 11.1)', () => {
  const julho = () => lerExtrato(readFileSync(JULHO, 'utf-8'))

  it('lê o período 02/07 a 31/07', () => {
    expect(julho().periodo).toEqual({ inicio: '2026-07-02', fim: '2026-07-31' })
  })

  it('encontra 2 seções: principal e Últimos Lançamentos (E-13)', () => {
    expect(julho().secoes.map((s) => s.nome)).toEqual(['principal', 'ultimos-lancamentos'])
  })

  it('saldo inicial é 1.110,79 e saldo final é 513,57 (E-12, E-14)', () => {
    const extrato = julho()
    expect(extrato.saldoInicial).toBe(111079)
    expect(extrato.saldoFinal).toBe(51357)
  })

  describe('seção principal', () => {
    const principal = () => secao(julho(), 0)

    it('tem 30 transações (15 créditos + 15 débitos)', () => {
      const ts = principal().transacoes
      expect(ts).toHaveLength(30)
      expect(creditos(ts)).toHaveLength(15)
      expect(debitos(ts)).toHaveLength(15)
    })

    it('lê a linha Total: créditos 2.172,45, débitos 1.689,67, saldo 1.593,57', () => {
      expect(principal().total).toEqual({ credito: 217245, debito: 168967, saldo: 159357 })
    })

    it('soma dos créditos = 2.172,45 e dos débitos = 1.689,67', () => {
      const ts = principal().transacoes
      expect(somar(creditos(ts))).toBe(217245)
      expect(somar(debitos(ts))).toBe(168967)
    })

    it('6 DEP DINHEIRO ATM somando 1.590,00', () => {
      const deps = doTipo(principal().transacoes, 'DEP DINHEIRO ATM')
      expect(deps).toHaveLength(6)
      expect(somar(deps)).toBe(159000)
    })

    it('5 PIX RECEBIDO somando 575,00', () => {
      const pix = doTipo(principal().transacoes, 'PIX RECEBIDO')
      expect(pix).toHaveLength(5)
      expect(somar(pix)).toBe(57500)
    })

    it('4 RENDIMENTOS somando 7,45, cada um separado (C-04)', () => {
      const rend = doTipo(principal().transacoes, 'RENDIMENTOS')
      expect(rend).toHaveLength(4)
      expect(somar(rend)).toBe(745)
    })

    it('5 PIX ENVIADO, todos débitos', () => {
      const enviados = doTipo(principal().transacoes, 'PIX ENVIADO')
      expect(enviados).toHaveLength(5)
      expect(enviados.every((t) => t.natureza === 'debito')).toBe(true)
    })

    it('internet: 149,90 em 06/07, com tipo e detalhe certos', () => {
      expect(porDocto(principal().transacoes, '0000049')).toEqual({
        data: '2026-07-06',
        tipo: 'PAGTO ELETRON COBRANCA',
        detalhe: '7LINK PROVEDORES LTDA',
        docto: '0000049',
        natureza: 'debito',
        valor: 14990,
        saldo: 154798,
      })
    })

    it('E-01: o 2º lançamento do dia 03/07 (DEP 30,00) herda a data', () => {
      expect(porDocto(principal().transacoes, '6499678').data).toBe('2026-07-03')
    })

    it('E-09: PIX com "04/07" no detalhe usa a data da coluna (06/07)', () => {
      const pix = porDocto(principal().transacoes, '1014576')
      expect(pix.detalhe).toContain('04/07')
      expect(pix.data).toBe('2026-07-06')
    })

    it('COD. LANC. 0 não aparece como transação', () => {
      expect(principal().transacoes.some((t) => t.tipo.includes('COD. LANC'))).toBe(false)
    })
  })

  describe('seção Últimos Lançamentos', () => {
    const ultimos = () => secao(julho(), 1)

    it('abre com o saldo final da seção principal (1.593,57)', () => {
      expect(ultimos().saldoAbertura).toBe(159357)
    })

    it('tem só a remessa para Betel: débito de 1.080,00 em 31/07', () => {
      const ts = ultimos().transacoes
      expect(ts).toHaveLength(1)
      expect(ts[0]).toMatchObject({
        data: '2026-07-31',
        tipo: 'TRANSF.POUP PARA C/C',
        natureza: 'debito',
        valor: 108000,
        saldo: 51357,
      })
    })

    it('lê a linha Total sem crédito: crédito 0, débito 1.080,00, saldo 513,57', () => {
      expect(ultimos().total).toEqual({ credito: 0, debito: 108000, saldo: 51357 })
    })
  })
})
