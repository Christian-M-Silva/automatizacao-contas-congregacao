import { paraCentavos, paraDataISO } from './conversao.js'
import type { Centavos, DataISO, Periodo } from './tipos.js'

/**
 * O que uma linha do texto do extrato pode ser.
 *
 * Isso é uma "união discriminada": o campo `categoria` diz qual é o caso, e o
 * TypeScript sabe quais outros campos existem em cada um. Num `switch
 * (linha.categoria)`, dentro de `case 'valores'` dá para usar `linha.docto`
 * sem nenhum `if`.
 */
export type Linha =
  /** Linha "Extrato de: ...": pode trazer o período (E-11) e diz se a folha é de "Últimos Lançamentos" (E-13). */
  | { categoria: 'conta'; periodo: Periodo | null; ultimosLancamentos: boolean }
  /** Data da coluna Data. Vale para as transações seguintes até aparecer outra (E-01). */
  | { categoria: 'data'; data: DataISO }
  /** Linha "COD. LANC. 0": não é transação, é o saldo de abertura da seção (E-12). */
  | { categoria: 'abertura'; saldo: Centavos }
  /** "docto valor saldo": fecha uma transação. */
  | { categoria: 'valores'; docto: string; valor: Centavos; saldo: Centavos }
  /** Linha "Total": 3 valores (crédito, débito, saldo) ou menos, quando falta algum (E-07). */
  | { categoria: 'total'; valores: Centavos[] }
  /** Qualquer outro texto: é uma linha do histórico (tipo ou detalhe). */
  | { categoria: 'texto'; texto: string }

// Linhas do cabeçalho que se repetem em toda folha e não interessam (E-06).
// "Extrato de:" fica de fora porque tem o período, e é tratada à parte.
const CABECALHO_IGNORADO = ['Bradesco Celular', 'Data:', 'Nome:', 'Data Histórico']

const VALOR = String.raw`-?[\d.]+,\d{2}`
// Data no começo da linha, sozinha ou seguida de mais texto ("30/06/2026 COD. LANC. 0 ...").
const RE_DATA = /^(\d{2}\/\d{2}\/\d{4})(?: (.+))?$/
// "0000049 149,90 1.547,98" → docto, valor, saldo.
const RE_VALORES = new RegExp(`^(\\d+) (${VALOR}) (${VALOR})$`)
const RE_PERIODO = /Movimentação entre: (\d{2}\/\d{2}\/\d{4}) e (\d{2}\/\d{2}\/\d{4})/
const RE_ULTIMOS = /Últimos Lan[cç]amentos/i

/**
 * Diz o que é uma linha do texto gerado por `pdftotext -raw`.
 *
 * Devolve uma LISTA porque uma linha pode ter duas coisas: no extrato real,
 * "30/06/2026 COD. LANC. 0 0,00 1.110,79" é uma data E um saldo de abertura.
 * Linha vazia ou de cabeçalho devolve lista vazia.
 */
export function classificarLinha(linhaBruta: string): Linha[] {
  const linha = linhaBruta.trim()

  if (linha === '') return []
  if (linha.startsWith('Extrato de:')) return [lerLinhaConta(linha)]
  if (CABECALHO_IGNORADO.some((inicio) => linha.startsWith(inicio))) return []

  const data = RE_DATA.exec(linha)
  if (data) {
    const [, dataBr = '', resto = ''] = data
    // O que vem depois da data é classificado de novo, como se fosse outra linha.
    return [{ categoria: 'data', data: paraDataISO(dataBr) }, ...classificarLinha(resto)]
  }

  if (linha.startsWith('COD. LANC. 0')) {
    // Às vezes vem "COD. LANC. 0 0,00 1.110,79", às vezes "COD. LANC. 0 1.593,57".
    // Nos dois casos, o saldo é o último número.
    return [{ categoria: 'abertura', saldo: paraCentavos(ultimaPalavra(linha)) }]
  }

  if (linha.startsWith('Total ')) {
    const valores = linha.split(' ').slice(1).map(paraCentavos)
    return [{ categoria: 'total', valores }]
  }

  const valores = RE_VALORES.exec(linha)
  if (valores) {
    const [, docto = '', valor = '', saldo = ''] = valores
    return [{ categoria: 'valores', docto, valor: paraCentavos(valor), saldo: paraCentavos(saldo) }]
  }

  return [{ categoria: 'texto', texto: linha }]
}

function lerLinhaConta(linha: string): Linha {
  const periodo = RE_PERIODO.exec(linha)
  return {
    categoria: 'conta',
    periodo: periodo ? { inicio: paraDataISO(periodo[1] ?? ''), fim: paraDataISO(periodo[2] ?? '') } : null,
    ultimosLancamentos: RE_ULTIMOS.test(linha),
  }
}

function ultimaPalavra(linha: string): string {
  return linha.split(' ').at(-1) ?? ''
}
