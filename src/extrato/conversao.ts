import type { Centavos, DataISO } from './tipos.js'

// Formato brasileiro com 2 casas: '0,36', '1.110,79', '-12,50'.
// Os pontos de milhar são opcionais porque nem todo extrato usa.
const VALOR_BR = /^-?\d{1,3}(\.?\d{3})*,\d{2}$/

const DATA_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/

/**
 * Converte um valor brasileiro em centavos (E-04).
 *
 *   paraCentavos('1.602,99') → 160299
 *   paraCentavos('0,36')     → 36
 *
 * O truque: como o valor SEMPRE tem 2 casas depois da vírgula, apagar o ponto
 * e a vírgula já dá os centavos ('1.602,99' → '160299'). Não passa por número
 * quebrado em nenhum momento, então não existe erro de arredondamento.
 */
export function paraCentavos(texto: string): Centavos {
  if (!VALOR_BR.test(texto)) {
    throw new Error(`Valor em formato inesperado: "${texto}"`)
  }
  return Number(texto.replace(/[.,]/g, ''))
}

/** '03/07/2026' → '2026-07-03'. */
export function paraDataISO(texto: string): DataISO {
  const partes = DATA_BR.exec(texto)
  if (!partes) {
    throw new Error(`Data em formato inesperado: "${texto}"`)
  }
  const [, dia, mes, ano] = partes
  return `${ano}-${mes}-${dia}`
}

const FORMATO_REAIS = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * Centavos de volta para texto, só para mostrar em mensagens: 160299 → '1.602,99'.
 * Aqui dividir por 100 não é problema, porque o resultado não entra em nenhuma conta.
 */
export function formatarReais(valor: Centavos): string {
  return FORMATO_REAIS.format(valor / 100)
}
