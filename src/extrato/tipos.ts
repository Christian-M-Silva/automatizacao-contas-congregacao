/**
 * Valor em centavos, sempre inteiro. Ex.: R$ 1.110,79 → 111079.
 *
 * Por quê: em JavaScript, 0.1 + 0.2 === 0.30000000000000004.
 * Somando dezenas de valores com vírgula, a conferência do saldo erraria por
 * centavos. Com inteiros, a soma é exata. Só vira "R$ 1.110,79" na hora de mostrar.
 */
export type Centavos = number

/**
 * Data no formato ISO `aaaa-mm-dd`. Ex.: '2026-07-03'.
 *
 * Por quê: nesse formato, ordenar e comparar como texto já funciona
 * ('2026-07-31' < '2026-08-01'), o que ajuda na regra "fora do mês" (C-01).
 */
export type DataISO = string

/** Cada transação é crédito OU débito, nunca os dois (E-05). */
export type Natureza = 'credito' | 'debito'

export interface Transacao {
  /** Data da coluna Data, herdada da linha anterior quando não aparece (E-01, E-09). */
  data: DataISO
  /** 1ª linha do histórico. Ex.: 'PIX RECEBIDO'. */
  tipo: string
  /** 2ª linha do histórico. Ex.: '7LINK PROVEDORES LTDA'. `null` quando não existe (E-03). */
  detalhe: string | null
  /** Número do documento. Ex.: '0000049'. */
  docto: string
  natureza: Natureza
  /** Sempre positivo. Quem diz se entra ou sai é a `natureza`. */
  valor: Centavos
  /** Saldo depois desta transação (coluna Saldo). */
  saldo: Centavos
}

/** Valores lidos da linha `Total` da seção (E-07). Se o crédito não aparecer, é 0. */
export interface TotalSecao {
  credito: Centavos
  debito: Centavos
  saldo: Centavos
}

/** 'principal' = folhas normais; 'ultimos-lancamentos' = seção final (E-13). */
export type NomeSecao = 'principal' | 'ultimos-lancamentos'

export interface Secao {
  nome: NomeSecao
  /** Saldo da linha `COD. LANC. 0`, que não é transação (E-12). */
  saldoAbertura: Centavos
  transacoes: Transacao[]
  total: TotalSecao
}

/** Período do cabeçalho: "Movimentação entre: 02/07/2026 e 31/07/2026" (E-11). */
export interface Periodo {
  inicio: DataISO
  fim: DataISO
}

export interface Extrato {
  /** `null` quando o cabeçalho não traz o período (caso de outubro). */
  periodo: Periodo | null
  secoes: Secao[]
  /** Saldo de abertura da 1ª seção (E-10, E-12). Bate com "Saldo inicial" no site. */
  saldoInicial: Centavos
  /** Saldo da última linha `Total` do PDF (E-14). Bate com "Saldo" no site. */
  saldoFinal: Centavos
}
