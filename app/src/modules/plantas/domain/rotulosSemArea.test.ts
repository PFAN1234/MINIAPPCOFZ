// @vitest-environment node
/** Modo "nome" (plantas sem A=xx m²): espelha tests/test_rotulos_sem_area.py e testa o editor. */
import { describe, expect, it } from 'vitest'
import { extrair, REVISAO_DO_PDF, selecionarRotulosNome, validarObra } from './extrair.ts'
import {
  configParaSalvar,
  definirRotulosSemArea,
  descartarRotulo,
  edicaoInicial,
  extrairPavimento,
  problemaRevisao,
  renomearAmbiente,
  restaurarRotulo,
  revisaoDoNome,
} from './editor.ts'
import { ErroPlanta, type DadosEditorPlanta, type ObraConfig, type Prancha, type ResultadoExtracao, type Span } from './tipos.ts'

const W = 1000
const H = 1000
const TAM = 5.5
const CONFIG = { tamanho: TAM, ignorar: ['[\\d.,]+%?', 'GRELHAS'] }
const PRANCHA: Prancha = { recorte_edificio: [0.1, 0.1, 0.9, 0.9], mascaras: [{ retangulo: [0.4, 0.4, 0.6, 0.6] }] }

/** Span de 40 x 6 pt com canto (x, y). */
function span(texto: string, x: number, y: number, size = TAM, direcao: [number, number] = [1, 0]): Span {
  return { text: texto, bbox: [x, y, x + 40, y + 6], size, direction: direcao }
}

function obra(extra: Partial<ObraConfig> = {}): ObraConfig {
  return {
    slug: 'teste',
    nome: 'Teste',
    status: 'aguardando_revisao_humana',
    revisao: 'R08',
    pasta_pdf: 'pdf',
    prancha: JSON.parse(JSON.stringify(PRANCHA)) as Prancha,
    pavimentos: [{ codigo: 'terreo', nome: 'Térreo', pdf: 'A-R08.pdf', ordem: 1 }],
    rotulos_sem_area: JSON.parse(JSON.stringify(CONFIG)) as ObraConfig['rotulos_sem_area'],
    ...extra,
  }
}

const pag = (spans: Span[]) => ({ terreo: { largura: W, altura: H, spans } })

function rodar(spans: Span[], extra: Partial<ObraConfig> = {}): ResultadoExtracao {
  const o = obra(extra)
  validarObra(o)
  return extrair(o, pag(spans))
}

const nomes = (r: ResultadoExtracao) => r.ambientes.map((a) => a.nome_operacional)
const textos = (spans: Span[], config = CONFIG) =>
  selecionarRotulosNome(spans, W, H, PRANCHA, config).map((r) => r.span.text)

describe('seleção dos rótulos', () => {
  it('por tamanho, recorte, máscara e ignorar', () => {
    const spans = [
      span('SALA', 200, 200),
      span('TAMANHO ERRADO', 300, 200, 8),
      span('TAMANHO NA TOLERANCIA', 300, 300, TAM + 0.04),
      span('TAMANHO FORA', 300, 350, TAM + 0.06),
      span('VERTICAL', 700, 200, TAM, [0, -1]),
      span('FORA DO RECORTE', 20, 200),
      span('DENTRO DA MASCARA', 450, 450),
      span('12,5%', 200, 300),
      span('GRELHAS', 200, 400),
      span('COPA', 700, 700),
    ]
    expect(textos(spans)).toEqual(['SALA', 'TAMANHO NA TOLERANCIA', 'COPA'])
  })

  it('ignorar usa o texto inteiro', () => {
    expect(textos([span('GRELHAS DO TETO', 200, 200), span('GRELHAS', 200, 300)])).toEqual(['GRELHAS DO TETO'])
  })

  it('limites do recorte inclusivos e da máscara inclusivos', () => {
    const noRecorte: Span = { text: 'A', bbox: [80, 200, 120, 206], size: TAM, direction: [1, 0] }
    const naMascara: Span = { text: 'B', bbox: [380, 497, 420, 503], size: TAM, direction: [1, 0] }
    expect(textos([noRecorte, naMascara])).toEqual(['A'])
  })

  it('duplicata exata conta uma vez', () => {
    const sel = selecionarRotulosNome(
      [span('SALA', 200, 200), span('SALA', 200.8, 200.5), span('SALA', 200, 203)],
      W,
      H,
      PRANCHA,
      CONFIG,
    )
    expect(sel).toHaveLength(2)
    expect(sel[0].span.bbox[0]).toBe(200)
    expect(sel[0].numero).toBe(1)
  })

  it('ordem por linhas com tolerância de 2 pt', () => {
    expect(textos([span('B', 300, 201), span('A', 200, 200), span('C', 250, 300)])).toEqual(['A', 'B', 'C'])
    expect(textos([span('B', 300, 203), span('A', 200, 200), span('Z', 100, 200)])).toEqual(['Z', 'A', 'B'])
    expect(textos([span('B', 100, 203), span('A', 300, 200)])).toEqual(['A', 'B'])
  })

  it('numeração pela posição', () => {
    const sel = selecionarRotulosNome(
      [span('RECEBIMENTO', 300, 300), span('RECEBIMENTO', 200, 200), span('COPA', 200, 700)],
      W,
      H,
      PRANCHA,
      CONFIG,
    )
    expect(sel.map((r) => [r.span.text, r.numero])).toEqual([
      ['RECEBIMENTO', 1],
      ['RECEBIMENTO', 2],
      ['COPA', null],
    ])
  })
})

describe('extração no modo nome', () => {
  it('ambientes do modo nome', () => {
    const r = rodar([span('COPA', 200, 700), span('RECEBIMENTO', 200, 200), span('RECEBIMENTO', 300, 300)])
    expect(nomes(r)).toEqual(['Copa', 'Recebimento 1', 'Recebimento 2'])
    const copa = r.ambientes[0]
    expect(copa.area_m2).toBeNull()
    expect(copa.numero_rotulo).toBeNull()
    expect(copa.categoria).toBe('servico')
    expect(copa.marcadores).toEqual([{ x: 0.22, y: 0.7, rotulo_bbox: [0.2, 0.7, 0.24, 0.706] }])
    expect(r.ambientes.slice(1).map((a) => a.numero_rotulo)).toEqual([1, 2])
    expect(r.ambientes.map((a) => a.id)).toEqual(['terreo-copa', 'terreo-recebimento-1', 'terreo-recebimento-2'])
    expect(r.revisar.some((i) => i.motivo.includes('Não incluso'))).toBe(false)
    expect(r.revisar).toEqual([
      {
        pavimento: 'terreo',
        motivo: 'mesmo nome em vários rótulos (planta sem área); numerados pela posição',
        nomes: ['Recebimento 1', 'Recebimento 2'],
      },
    ])
    // numero_rotulo logo depois de area_m2
    expect(Object.keys(copa)).toEqual([
      'id', 'pavimento', 'nome_operacional', 'nome_planta', 'categoria', 'area_m2', 'numero_rotulo',
      'pdf', 'pagina', 'revisao', 'marcadores',
    ])
  })

  it('modo área não ganha numero_rotulo', () => {
    const spans: Span[] = [
      span('COPA', 200, 700),
      { text: 'A= 10,00 m²', bbox: [200, 706, 240, 712], size: 5.0, direction: [1, 0] },
    ]
    const o = obra()
    delete o.rotulos_sem_area
    const r = extrair(o, pag(spans))
    expect(r.ambientes[0].area_m2).toBe(10)
    expect('numero_rotulo' in r.ambientes[0]).toBe(false)
  })

  it('descarte mantém o número original no sufixo', () => {
    const r = rodar([span('RECEBIMENTO', 200, 200), span('RECEBIMENTO', 300, 300), span('RECEBIMENTO', 400, 700)], {
      rotulos_descartados: [{ pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2 }],
    })
    expect(nomes(r)).toEqual(['Recebimento 1', 'Recebimento 3'])
    expect(r.ambientes.map((a) => a.numero_rotulo)).toEqual([1, 3])
  })

  it('descarte que deixa um só fica sem sufixo', () => {
    const r = rodar([span('RECEBIMENTO', 200, 200), span('RECEBIMENTO', 300, 300)], {
      rotulos_descartados: [{ pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2 }],
    })
    expect(nomes(r)).toEqual(['Recebimento'])
    expect(r.revisar).toEqual([])
  })

  it('descarte sem correspondência falha', () => {
    const spans = [span('RECEBIMENTO', 200, 200), span('RECEBIMENTO', 300, 300), span('COPA', 200, 700)]
    for (const [nome, numero] of [
      ['RECEBIMENTO', 3],
      ['COPA', 1],
      ['RECEBIMENTO', null],
      ['NADA', null],
    ] as [string, number | null][]) {
      expect(() => rodar(spans, { rotulos_descartados: [{ pavimento: 'terreo', nome_planta: nome, numero }] })).toThrow(
        /rotulos_descartados/,
      )
    }
  })

  it('renomear com número', () => {
    const r = rodar([span('RECEBIMENTO', 200, 200), span('RECEBIMENTO', 300, 300), span('COPA', 200, 700)], {
      renomear: [
        { pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2, nome_operacional: 'Recebimento norte' },
        { pavimento: 'terreo', nome_planta: 'COPA', nome_operacional: 'Copa dos fiscais', area_m2: 3.0 },
      ],
    })
    expect(nomes(r)).toEqual(['Copa dos fiscais', 'Recebimento', 'Recebimento norte'])
  })

  it('renomear de todos registra nomes definidos na configuração', () => {
    const r = rodar([span('RECEBIMENTO', 200, 200), span('RECEBIMENTO', 300, 300)], {
      renomear: [
        { pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 1, nome_operacional: 'Recebimento A' },
        { pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2, nome_operacional: 'Recebimento B' },
      ],
    })
    expect(nomes(r)).toEqual(['Recebimento A', 'Recebimento B'])
    expect(r.revisar[0].motivo.endsWith('nomes definidos na configuração')).toBe(true)
  })

  it('renomear sem correspondência falha', () => {
    expect(() =>
      rodar([span('COPA', 200, 700)], {
        renomear: [{ pavimento: 'terreo', nome_planta: 'COPA', numero: 2, nome_operacional: 'Copa 2' }],
      }),
    ).toThrow(/renomear/)
  })

  it('pavimento sem rótulos vai para revisar', () => {
    const r = rodar([span('GRELHAS', 200, 200)])
    expect(r.ambientes).toEqual([])
    expect(r.revisar).toEqual([
      { pavimento: 'terreo', motivo: 'nenhum rótulo de ambiente com o tamanho e o filtro configurados' },
    ])
  })

  it('a prancha do pavimento tem prioridade', () => {
    const o = obra()
    o.pavimentos[0].prancha = { recorte_edificio: [0, 0, 0.3, 0.3], mascaras: [] }
    const r = extrair(o, pag([span('PERTO', 100, 100), span('LONGE', 500, 700)]))
    expect(nomes(r)).toEqual(['Perto'])
  })

  it('nome provisório que coincide com outro rótulo ganha letra', () => {
    const r = rodar([span('BHO. PCD', 200, 200), span('BHO. PCD', 400, 300), span('BHO. PCD 2', 600, 400)])
    const ids = r.ambientes.map((a) => a.id)
    expect(new Set(ids).size).toBe(3)
    expect(nomes(r).sort()).toEqual(['Bho. pcd 1', 'Bho. pcd 2', 'Bho. pcd 2b'])
    expect(r.revisar.filter((i) => i.motivo.startsWith('nome provisório coincide'))).toEqual([
      {
        pavimento: 'terreo',
        motivo: 'nome provisório coincide com o de outro rótulo; letra acrescentada',
        nome: 'Bho. pcd 2b',
      },
    ])
  })
})

describe('validação e revisão no nome do arquivo', () => {
  it.each([
    { tamanho: 0, ignorar: [] },
    { tamanho: -1, ignorar: [] },
    { tamanho: '5.5', ignorar: [] },
    { tamanho: true, ignorar: [] },
    { tamanho: 5.5, ignorar: 'GRELHAS' },
    { tamanho: 5.5, ignorar: [1] },
    { tamanho: 5.5, ignorar: ['(abc'] },
    [],
  ])('recusa rotulos_sem_area inválido %#', (config) => {
    expect(() => validarObra(obra({ rotulos_sem_area: config as never }))).toThrow(/rotulos_sem_area/)
  })

  it.each([
    { pavimento: 'terreo', nome_planta: 'X' },
    { pavimento: 'outro', nome_planta: 'X', numero: 1 },
    { pavimento: 'terreo', nome_planta: 'X', numero: 0 },
    { pavimento: 'terreo', nome_planta: 'X', numero: '1' },
    { pavimento: 'terreo', nome_planta: 'X', numero: 1.5 },
    'texto',
  ])('recusa rotulos_descartados inválido %#', (d) => {
    expect(() => validarObra(obra({ rotulos_descartados: [d as never] }))).toThrow(/rotulos_descartados/)
  })

  it('aceita configuração válida ou ausente', () => {
    validarObra(
      obra({
        rotulos_descartados: [
          { pavimento: 'terreo', nome_planta: 'X', numero: null },
          { pavimento: 'terreo', nome_planta: 'X', numero: 2 },
        ],
      }),
    )
    validarObra(obra({ rotulos_sem_area: null }))
  })

  it.each([
    ['CE01-ARQ-DE008-R08.pdf', 'R08'],
    ['CE01-ARQ-DE008-R08_1.pdf', 'R08'],
    ['CE01-ARQ-DE008-R08 (1).pdf', 'R08'],
    ['CE01-ARQ-DE008-R08-1.pdf', 'R08'],
    ['CE01-ARQ-DE008-r08.PDF', 'r08'],
  ])('revisão em %s', (arquivo, revisao) => {
    expect(REVISAO_DO_PDF.exec(arquivo)?.[1]).toBe(revisao)
    expect(revisaoDoNome(arquivo)).toBe(revisao.toUpperCase())
    expect(problemaRevisao('R08', arquivo)).toBeNull()
  })

  it('a regex não casa outros nomes', () => {
    expect(REVISAO_DO_PDF.exec('planta.pdf')).toBeNull()
    expect(REVISAO_DO_PDF.exec('CE01-R08.pdf.bak')).toBeNull()
  })
})

describe('editor no modo nome', () => {
  const spans = () => [span('RECEBIMENTO', 200, 200), span('RECEBIMENTO', 300, 300), span('COPA', 200, 700)]
  const dados = (config: Record<string, unknown>): DadosEditorPlanta => ({
    obra: { id: 'o1', slug: 'teste', nome: 'Teste' },
    config: { ...obra(), ...config } as never,
    config_atualizada_em: null,
    pavimentos: [{ codigo: 'terreo', nome: 'Térreo', ordem: 1, planta: null, ultimo_pdf: null }],
    ambientes: [],
  })
  const pagina = () => pag(spans()).terreo

  it('edicaoInicial copia rotulos_sem_area e rotulos_descartados', () => {
    const d = dados({ rotulos_descartados: [{ pavimento: 'terreo', nome_planta: 'COPA', numero: null }] })
    const e = edicaoInicial(d, 'terreo')
    expect(e.rotulos_sem_area).toEqual(CONFIG)
    expect(e.rotulos_descartados).toHaveLength(1)
    expect(edicaoInicial(dados({ rotulos_sem_area: null }), 'terreo').rotulos_sem_area).toBeNull()
  })

  it('descartar e restaurar um rótulo', () => {
    const d = dados({})
    const e0 = edicaoInicial(d, 'terreo')
    const a = extrairPavimento(d, 'terreo', e0, pagina()).resultado.ambientes.find((x) => x.numero_rotulo === 2)!
    const e1 = descartarRotulo(e0, a)
    expect(e1.rotulos_descartados).toEqual([{ pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2 }])
    expect(descartarRotulo(e1, a).rotulos_descartados).toHaveLength(1)
    expect(e0.rotulos_descartados).toEqual([])
    const r = extrairPavimento(d, 'terreo', e1, pagina())
    expect(nomes(r.resultado)).toEqual(['Copa', 'Recebimento'])
    expect(r.config.rotulos_descartados).toHaveLength(1)
    expect(restaurarRotulo(e1, 'terreo', 'RECEBIMENTO', 2).rotulos_descartados).toEqual([])
  })

  it('definirRotulosSemArea liga e desliga o modo nome', () => {
    const e0 = edicaoInicial(dados({}), 'terreo')
    expect(definirRotulosSemArea(e0, null).rotulos_sem_area).toBeNull()
    expect(definirRotulosSemArea(e0, { tamanho: 7 }).rotulos_sem_area).toEqual({ tamanho: 7 })
    expect(e0.rotulos_sem_area).toEqual(CONFIG)
  })

  it('renomear grava o número e vale só para aquele rótulo', () => {
    const d = dados({})
    const e0 = edicaoInicial(d, 'terreo')
    const r0 = extrairPavimento(d, 'terreo', e0, pagina()).resultado
    const a2 = r0.ambientes.find((x) => x.numero_rotulo === 2)!
    const e1 = renomearAmbiente(d, e0, a2, 'Recebimento norte')
    expect(e1.renomear).toEqual([
      { pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2, nome_operacional: 'Recebimento norte' },
    ])
    const a1 = r0.ambientes.find((x) => x.numero_rotulo === 1)!
    const e2 = renomearAmbiente(d, e1, a1, 'Recebimento sul')
    expect(e2.renomear).toHaveLength(2)
    const e3 = renomearAmbiente(d, e2, a2, 'Recebimento leste')
    expect(e3.renomear).toHaveLength(2)
    expect(e3.renomear.find((r) => r.numero === 2)?.nome_operacional).toBe('Recebimento leste')
    const copa = r0.ambientes.find((x) => x.nome_planta === 'COPA')!
    expect(renomearAmbiente(d, e0, copa, 'Copa dos fiscais').renomear[0].numero).toBeNull()
    expect(nomes(extrairPavimento(d, 'terreo', e2, pagina()).resultado)).toEqual([
      'Copa', 'Recebimento norte', 'Recebimento sul',
    ])
  })

  it('renomear e descarte que não casam vão para ignorados', () => {
    const d = dados({})
    const e = {
      ...edicaoInicial(d, 'terreo'),
      renomear: [
        { pavimento: 'terreo', nome_planta: 'COPA', numero: 2, nome_operacional: 'Copa 2' },
        { pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2, nome_operacional: 'Recebimento norte' },
      ],
      rotulos_descartados: [
        { pavimento: 'terreo', nome_planta: 'NADA', numero: null },
        { pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2 },
      ],
    }
    const r = extrairPavimento(d, 'terreo', e, pagina())
    expect(r.ignorados).toHaveLength(3)
    expect(r.ignorados.some((m) => m.startsWith('Descartar "NADA"'))).toBe(true)
    expect(r.config.rotulos_descartados).toEqual([{ pavimento: 'terreo', nome_planta: 'RECEBIMENTO', numero: 2 }])
    expect(r.config.renomear).toEqual([])
    expect(nomes(r.resultado)).toEqual(['Copa', 'Recebimento'])
  })

  it('configParaSalvar leva descartados e rotulos_sem_area', () => {
    const d = dados({})
    const e = descartarRotulo(
      edicaoInicial(d, 'terreo'),
      extrairPavimento(d, 'terreo', edicaoInicial(d, 'terreo'), pagina()).resultado.ambientes[2],
    )
    const efetiva = extrairPavimento(d, 'terreo', e, pagina()).config
    const c = configParaSalvar(d, 'terreo', e, efetiva)
    expect(c.rotulos_sem_area).toEqual(CONFIG)
    expect(c.rotulos_descartados).toHaveLength(1)
    const sem = configParaSalvar(d, 'terreo', definirRotulosSemArea(e, null), efetiva)
    expect('rotulos_sem_area' in sem).toBe(false)
  })

  it('não trava com erro de planta', () => {
    expect(() => renomearAmbiente(dados({}), edicaoInicial(dados({}), 'terreo'), { nome_operacional: 'A' } as never, ' ')).toThrow(
      ErroPlanta,
    )
  })
})
