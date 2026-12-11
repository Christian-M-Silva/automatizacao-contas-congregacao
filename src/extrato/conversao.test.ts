import { describe, expect, it } from 'vitest'
import { formatarReais, paraCentavos, paraDataISO } from './conversao.js'

describe('paraCentavos (E-04)', () => {
  it.each([
    ['0,36', 36],
    ['1,43', 143],
    ['149,90', 14990],
    ['1.110,79', 111079],
    ['1.602,99', 160299],
    ['1234,56', 123456],
    ['-12,50', -1250],
  ])('%s → %i', (texto, esperado) => {
    expect(paraCentavos(texto)).toBe(esperado)
  })

  it.each(['1,4', '12', 'abc', '', '1.60,99'])('recusa "%s"', (texto) => {
    expect(() => paraCentavos(texto)).toThrow(/formato inesperado/)
  })
})

describe('paraDataISO', () => {
  it('03/07/2026 → 2026-07-03', () => {
    expect(paraDataISO('03/07/2026')).toBe('2026-07-03')
  })

  it('recusa data fora do formato', () => {
    expect(() => paraDataISO('3/7/26')).toThrow(/formato inesperado/)
  })
})

describe('formatarReais', () => {
  it('160299 → 1.602,99', () => {
    expect(formatarReais(160299)).toBe('1.602,99')
  })

  it('36 → 0,36', () => {
    expect(formatarReais(36)).toBe('0,36')
  })
})
