import { formatarReais } from './conversao.js'
import type { Centavos, Secao } from './tipos.js'

/**
 * Validação obrigatória depois do parsing (spec 4.2). Para no primeiro problema,
 * com uma mensagem dizendo onde ele está.
 *
 * A conferência "saldo de cada linha = saldo anterior ± valor" não está aqui:
 * ela já acontece durante a leitura, em `descobrirNatureza` (leitor.ts).
 */
export function validarSecoes(secoes: Secao[]): void {
  secoes.forEach((secao, indice) => {
    validarSecao(secao)

    // A seção seguinte abre com o saldo em que a anterior fechou (julho: 1.593,57).
    const anterior = secoes[indice - 1]
    if (anterior) {
      conferir(
        `Seção ${secao.nome}: saldo de abertura`,
        secao.saldoAbertura,
        anterior.total.saldo,
        `o saldo final da seção ${anterior.nome}`,
      )
    }
  })
}

function validarSecao(secao: Secao): void {
  const somaCreditos = somar(secao.transacoes.filter((t) => t.natureza === 'credito').map((t) => t.valor))
  const somaDebitos = somar(secao.transacoes.filter((t) => t.natureza === 'debito').map((t) => t.valor))
  const onde = `Seção ${secao.nome}`

  conferir(`${onde}: soma dos créditos`, somaCreditos, secao.total.credito, 'o Total do extrato')
  conferir(`${onde}: soma dos débitos`, somaDebitos, secao.total.debito, 'o Total do extrato')
  conferir(
    `${onde}: abertura + créditos − débitos`,
    secao.saldoAbertura + somaCreditos - somaDebitos,
    secao.total.saldo,
    'o saldo do Total do extrato',
  )
}

function conferir(oQue: string, calculado: Centavos, esperado: Centavos, comQue: string): void {
  if (calculado === esperado) return
  throw new Error(
    `${oQue} (${formatarReais(calculado)}) não bate com ${comQue} (${formatarReais(esperado)}). ` +
      `Diferença: ${formatarReais(calculado - esperado)}.`,
  )
}

function somar(valores: Centavos[]): Centavos {
  return valores.reduce((total, valor) => total + valor, 0)
}
