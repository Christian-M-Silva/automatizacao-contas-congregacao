import { formatarReais } from './conversao.js'
import { classificarLinha, type Linha } from './linhas.js'
import type { Centavos, DataISO, Extrato, Natureza, NomeSecao, Periodo, Secao, TotalSecao, Transacao } from './tipos.js'
import { validarSecoes } from './validacao.js'

type LinhaDeValores = Extract<Linha, { categoria: 'valores' }>

/** Seção que ainda está sendo lida: igual à `Secao`, mas sem o Total e com o saldo corrente. */
interface SecaoEmAndamento {
  nome: NomeSecao
  saldoAbertura: Centavos
  transacoes: Transacao[]
  /** Saldo depois da última transação lida. Serve para descobrir crédito/débito da próxima. */
  saldoAtual: Centavos
}

/**
 * Lê o texto gerado por `pdftotext -raw -enc UTF-8 extrato.pdf saida.txt`
 * e devolve o extrato estruturado.
 *
 * Como funciona: cada linha é classificada (ver `linhas.ts`) e depois percorrida
 * em ordem, como uma fita. O leitor guarda um pouco de "memória" enquanto anda
 * (a data atual, as linhas de histórico acumuladas, a seção aberta) e, quando
 * chega uma linha de valores, fecha uma transação com o que juntou.
 *
 * Se alguma coisa não fizer sentido, lança um erro dizendo onde. Nunca devolve
 * um extrato lido errado.
 */
export function lerExtrato(texto: string): Extrato {
  const linhas = texto.split(/\r?\n/).flatMap(classificarLinha)

  // A "memória" do leitor enquanto ele anda pelas linhas.
  let periodo: Periodo | null = null
  let nomeDaProximaSecao: NomeSecao = 'principal'
  let dataAtual: DataISO | null = null
  let historico: string[] = []
  let secaoAtual: SecaoEmAndamento | null = null
  const secoes: Secao[] = []

  for (const linha of linhas) {
    switch (linha.categoria) {
      case 'conta':
        // O cabeçalho se repete em toda folha. O período só é lido da primeira.
        periodo ??= linha.periodo
        if (linha.ultimosLancamentos) nomeDaProximaSecao = 'ultimos-lancamentos'
        break

      case 'data':
        dataAtual = linha.data // E-01: vale até aparecer outra data
        break

      case 'abertura':
        if (secaoAtual) {
          throw new Error('Saldo de abertura (COD. LANC. 0) no meio de uma seção: faltou a linha Total da seção anterior.')
        }
        secaoAtual = { nome: nomeDaProximaSecao, saldoAbertura: linha.saldo, transacoes: [], saldoAtual: linha.saldo }
        break

      case 'texto':
        historico.push(linha.texto)
        break

      case 'valores':
        if (!secaoAtual) {
          throw new Error(
            `Transação ${linha.docto} apareceu antes do saldo de abertura (COD. LANC. 0). ` +
              'Extrato sem essa linha ainda não é suportado (E-10).',
          )
        }
        secaoAtual.transacoes.push(montarTransacao(linha, dataAtual, historico, secaoAtual.saldoAtual))
        secaoAtual.saldoAtual = linha.saldo
        historico = [] // a próxima transação começa com o histórico vazio
        break

      case 'total':
        if (!secaoAtual) throw new Error('Linha Total sem uma seção aberta antes dela.')
        if (historico.length > 0) {
          throw new Error(`Histórico sem valores antes da linha Total: "${historico.join(' / ')}"`)
        }
        secoes.push({
          nome: secaoAtual.nome,
          saldoAbertura: secaoAtual.saldoAbertura,
          transacoes: secaoAtual.transacoes,
          total: lerTotal(linha.valores, secaoAtual.saldoAbertura),
        })
        secaoAtual = null
        break
    }
  }

  if (secaoAtual) throw new Error('O extrato terminou sem a linha Total da última seção.')

  validarSecoes(secoes)

  const primeira = secoes[0]
  const ultima = secoes.at(-1)
  if (!primeira || !ultima) throw new Error('Nenhuma seção encontrada no extrato.')

  return {
    periodo,
    secoes,
    saldoInicial: primeira.saldoAbertura, // E-12
    saldoFinal: ultima.total.saldo, // E-14
  }
}

function montarTransacao(
  linha: LinhaDeValores,
  data: DataISO | null,
  historico: string[],
  saldoAnterior: Centavos,
): Transacao {
  const { docto, valor, saldo } = linha

  if (!data) throw new Error(`Transação ${docto} sem data: nenhuma data apareceu antes dela.`)

  // E-02 / E-03: 1ª linha é o tipo, 2ª (se existir) é o detalhe.
  const [tipo, detalhe = null, ...sobra] = historico
  if (!tipo) throw new Error(`Transação ${docto} sem histórico.`)
  if (sobra.length > 0) {
    throw new Error(`Transação ${docto} com histórico de mais de 2 linhas: "${historico.join(' / ')}"`)
  }

  return {
    data,
    tipo,
    detalhe,
    docto,
    natureza: descobrirNatureza(docto, valor, saldoAnterior, saldo),
    valor,
    saldo,
  }
}

/**
 * E-05: no texto do `pdftotext -raw` não dá para saber em qual coluna (Crédito
 * ou Débito) o valor estava. Quem conta é o saldo: se subiu, foi crédito; se
 * desceu, foi débito.
 *
 * De quebra, isso já é a validação "o saldo de cada linha bate com o anterior
 * ± o valor": se não subiu nem desceu exatamente o valor, o erro aparece aqui.
 */
function descobrirNatureza(docto: string, valor: Centavos, saldoAnterior: Centavos, saldo: Centavos): Natureza {
  if (saldoAnterior + valor === saldo) return 'credito'
  if (saldoAnterior - valor === saldo) return 'debito'
  throw new Error(
    `Saldo não fecha na transação ${docto}: ` +
      `${formatarReais(saldoAnterior)} ± ${formatarReais(valor)} não dá ${formatarReais(saldo)}.`,
  )
}

/**
 * A linha Total pode vir com 3 valores (crédito, débito, saldo) ou com 2, quando
 * a seção só tem créditos ou só tem débitos. Com 2, o saldo diz qual dos dois é.
 */
function lerTotal(valores: Centavos[], saldoAbertura: Centavos): TotalSecao {
  const [primeiro, segundo, terceiro] = valores

  if (valores.length === 3 && primeiro !== undefined && segundo !== undefined && terceiro !== undefined) {
    return { credito: primeiro, debito: segundo, saldo: terceiro }
  }

  if (valores.length === 2 && primeiro !== undefined && segundo !== undefined) {
    if (saldoAbertura + primeiro === segundo) return { credito: primeiro, debito: 0, saldo: segundo }
    if (saldoAbertura - primeiro === segundo) return { credito: 0, debito: primeiro, saldo: segundo }
    throw new Error(
      `Linha Total com 2 valores (${formatarReais(primeiro)} e ${formatarReais(segundo)}): ` +
        'não dá para saber se o primeiro é crédito ou débito.',
    )
  }

  throw new Error(`Linha Total com ${valores.length} valores, esperava 2 ou 3.`)
}
