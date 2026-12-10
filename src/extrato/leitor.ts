import type { Extrato } from './tipos.js'

/**
 * Lê o texto gerado por `pdftotext -raw -enc UTF-8 extrato.pdf saida.txt`
 * e devolve o extrato estruturado.
 *
 * Antes de devolver, confere os totais de cada seção e o saldo linha a linha
 * (spec 4.2, "Validação obrigatória"). Se algo não bater, lança um erro dizendo
 * onde está a divergência. Nunca devolve um extrato lido errado.
 *
 * Passo 6: é você quem implementa. Rode `npm test` e faça os testes passarem.
 */
export function lerExtrato(texto: string): Extrato {
  throw new Error('lerExtrato ainda não foi implementado')
}
