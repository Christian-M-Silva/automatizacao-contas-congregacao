import { describe, expect, it } from 'vitest'
import { classificarLinha } from './linhas.js'

describe('classificarLinha', () => {
  it.each(['', '   ', 'Bradesco Celular', 'Data: 31/07/2026 - 22h49', 'Nome: FULANO DE TAL', 'Data Histórico Docto. Crédito (R$) Débito (R$) Saldo (R$)'])(
    'ignora linha vazia ou de cabeçalho: "%s" (E-06)',
    (linha) => {
      expect(classificarLinha(linha)).toEqual([])
    },
  )

  it('lê o período da linha "Extrato de:" (E-11)', () => {
    const linha = 'Extrato de: Agência: 0000 | Conta: 0000000-0 | Movimentação entre: 02/07/2026 e 31/07/2026 Folha: 1/3'
    expect(classificarLinha(linha)).toEqual([
      { categoria: 'conta', periodo: { inicio: '2026-07-02', fim: '2026-07-31' }, ultimosLancamentos: false },
    ])
  })

  it('reconhece a folha de "Últimos Lançamentos" (E-13)', () => {
    const linha = 'Extrato de: Agência: 0000 | Conta: 0000000-0 | Últimos Lancamentos Folha: 3/3'
    expect(classificarLinha(linha)).toEqual([{ categoria: 'conta', periodo: null, ultimosLancamentos: true }])
  })

  it('data sozinha', () => {
    expect(classificarLinha('03/07/2026')).toEqual([{ categoria: 'data', data: '2026-07-03' }])
  })

  it('data + COD. LANC. 0 na mesma linha vira data e abertura (E-12)', () => {
    expect(classificarLinha('30/06/2026 COD. LANC. 0 0,00 1.110,79')).toEqual([
      { categoria: 'data', data: '2026-06-30' },
      { categoria: 'abertura', saldo: 111079 },
    ])
  })

  it('COD. LANC. 0 sem o 0,00 (seção Últimos Lançamentos)', () => {
    expect(classificarLinha('29/07/2026 COD. LANC. 0 1.593,57')).toContainEqual({ categoria: 'abertura', saldo: 159357 })
  })

  it('linha de valores: docto, valor e saldo', () => {
    expect(classificarLinha('0000049 149,90 1.547,98')).toEqual([
      { categoria: 'valores', docto: '0000049', valor: 14990, saldo: 154798 },
    ])
  })

  it('linha Total com 3 valores e com 2 valores', () => {
    expect(classificarLinha('Total 2.172,45 1.689,67 1.593,57')).toEqual([
      { categoria: 'total', valores: [217245, 168967, 159357] },
    ])
    expect(classificarLinha('Total 1.080,00 513,57')).toEqual([{ categoria: 'total', valores: [108000, 51357] }])
  })

  it.each(['PIX RECEBIDO', 'REM: FULANO 03/07', 'POUP FACIL-DEPOS A PARTIR 4/5/12', 'MP*SALVADORVARIE'])(
    'texto de histórico: "%s"',
    (linha) => {
      expect(classificarLinha(linha)).toEqual([{ categoria: 'texto', texto: linha }])
    },
  )
})
