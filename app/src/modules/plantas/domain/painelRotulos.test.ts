// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  IGNORAR_SUGERIDO,
  escaparLiteral,
  padraoValido,
  semRotulosDeArea,
  sugerirTamanho,
  tamanhosNoRecorte,
  textosNoRecorte,
} from './painelRotulos.ts'
import { selecionarRotulosNome } from './extrair.ts'
import type { PaginaLida, Prancha, Span } from './tipos.ts'

const PRANCHA: Prancha = { recorte_edificio: [0.1, 0.1, 0.9, 0.9], mascaras: [{ retangulo: [0.4, 0.4, 0.6, 0.6] }] }

function span(texto: string, x: number, y: number, size = 6, direcao: [number, number] = [1, 0]): Span {
  return { text: texto, bbox: [x, y, x + 40, y + 6], size, direction: direcao }
}

const PAGINA: PaginaLida = {
  largura: 1000,
  altura: 1000,
  spans: [
    span('SALA', 200, 200),
    span('COZINHA', 300, 200),
    span('BHO', 200, 300),
    span('BHO', 300, 300),
    span('MB1', 200, 700),
    span('12', 700, 700),
    span('Nota', 200, 800, 4),
    span('MASCARADO', 480, 480), // dentro da máscara
    span('FORA', 20, 20), // fora do recorte
    span('VERTICAL', 300, 300, 6, [0, 1]),
  ],
}

describe('painelRotulos', () => {
  it('tamanhosNoRecorte conta só spans horizontais dentro do recorte e fora das máscaras', () => {
    expect(tamanhosNoRecorte(PAGINA, PRANCHA)).toEqual([
      { tamanho: 6, total: 6 },
      { tamanho: 4, total: 1 },
    ])
  })

  it('textosNoRecorte agrupa textos, marca ignorados e o padrão que ignora', () => {
    const t = textosNoRecorte(PAGINA, PRANCHA, 6, [...IGNORAR_SUGERIDO, escaparLiteral('SALA')])
    expect(t.map((x) => x.texto)).toEqual(['12', 'BHO', 'COZINHA', 'MB1', 'SALA'])
    expect(t.find((x) => x.texto === 'BHO')).toMatchObject({ total: 2, ignorado: false, padrao: null })
    expect(t.find((x) => x.texto === 'MB1')).toMatchObject({ ignorado: true, padrao: IGNORAR_SUGERIDO[0] })
    expect(t.find((x) => x.texto === '12')).toMatchObject({ ignorado: true, padrao: IGNORAR_SUGERIDO[1] })
    expect(t.find((x) => x.texto === 'SALA')).toMatchObject({ ignorado: true, padrao: 'SALA' })
  })

  it('o que a lista mostra como ambiente é o que a extração seleciona', () => {
    const ignorar = [...IGNORAR_SUGERIDO]
    const doPainel = textosNoRecorte(PAGINA, PRANCHA, 6, ignorar)
      .filter((t) => !t.ignorado)
      .map((t) => t.texto)
      .sort()
    const selecionados = selecionarRotulosNome(PAGINA.spans, 1000, 1000, PRANCHA, { tamanho: 6, ignorar })
    expect([...new Set(selecionados.map((r) => r.span.text))].sort()).toEqual(doPainel)
  })

  it('escaparLiteral gera padrão que casa só o texto e vale com a flag u', () => {
    for (const texto of ['BHO. PCD', 'A+B (2)', 'X/Y', 'C-1', 'a|b', '[x]', 'ç*']) {
      const p = escaparLiteral(texto)
      expect(padraoValido(p)).toBe(true)
      expect(new RegExp(`^(?:${p})$`, 'u').test(texto)).toBe(true)
    }
    expect(new RegExp(`^(?:${escaparLiteral('A.B')})$`, 'u').test('AxB')).toBe(false)
  })

  it('padraoValido', () => {
    expect(padraoValido('[\\d.,]+%?')).toBe(true)
    expect(padraoValido('(')).toBe(false)
    expect(padraoValido('[a-')).toBe(false)
  })

  it('sugerirTamanho escolhe o tamanho com mais textos que não são ignorados pelo sugerido', () => {
    const muitoCodigo: PaginaLida = {
      ...PAGINA,
      spans: [...PAGINA.spans, ...['MB2', 'MB3', 'MB4', 'MB5', 'MB6', 'MB7'].map((t, i) => span(t, 200 + i * 5, 650, 3))],
    }
    // O tamanho 3 tem tantos spans quanto o 6, mas todos são códigos de mobiliário.
    expect(sugerirTamanho(muitoCodigo, PRANCHA)).toBe(6)
    expect(sugerirTamanho({ ...PAGINA, spans: [] }, PRANCHA)).toBeNull()
  })

  it('semRotulosDeArea', () => {
    expect(semRotulosDeArea(PAGINA, PRANCHA)).toBe(true)
    const com: PaginaLida = { ...PAGINA, spans: [...PAGINA.spans, span('A=10,00 m²', 200, 400)] }
    expect(semRotulosDeArea(com, PRANCHA)).toBe(false)
    // Um A= fora do recorte não conta.
    const fora: PaginaLida = { ...PAGINA, spans: [...PAGINA.spans, span('A=10,00 m²', 20, 20)] }
    expect(semRotulosDeArea(fora, PRANCHA)).toBe(true)
  })
})
