/**
 * Contas do painel "Rótulos sem área" (etapa Ambientes): quais tamanhos de fonte existem no
 * recorte, quais textos há em cada um e quais já estão ignorados. A regra de dentro/fora do
 * recorte é a mesma de `selecionarRotulosNome`.
 */
import { TOLERANCIA_DUPLICATA, TOLERANCIA_TAMANHO, regexDoPadrao, spanHorizontalNoRecorte } from './extrair.ts'
import type { PaginaLida, Prancha, Span } from './tipos.ts'

/** Códigos de mobiliário/equipamento, números e porcentagens, e letra solta. */
export const IGNORAR_SUGERIDO: readonly string[] = ['(?:[A-Z]{1,3}\\d[\\w-]*\\s*)+', '[\\d.,]+%?', '.']

export interface TamanhoNoRecorte {
  tamanho: number
  /** Quantidade de spans com esse tamanho. */
  total: number
}

export interface TextoNoRecorte {
  texto: string
  total: number
  ignorado: boolean
  /** Padrão de `ignorar` que o ignora (o literal, se houver); `null` se não é ignorado. */
  padrao: string | null
}

/** Escapa um texto para virar expressão regular literal (válida em Python e em TS com a flag `u`). */
export function escaparLiteral(texto: string): string {
  return texto.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
}

/** O padrão compila? (mesma forma da extração: texto inteiro, flag `u`). */
export function padraoValido(p: string): boolean {
  try {
    regexDoPadrao(p)
    return true
  } catch {
    return false
  }
}

function spansDoRecorte(pagina: PaginaLida, prancha: Prancha): Span[] {
  return pagina.spans.filter((s) => spanHorizontalNoRecorte(s, pagina.largura, pagina.altura, prancha))
}

/** Tamanhos (arredondados a 0,01 pt) dos spans horizontais do recorte, do mais frequente ao menos. */
export function tamanhosNoRecorte(pagina: PaginaLida, prancha: Prancha): TamanhoNoRecorte[] {
  const m = new Map<number, number>()
  for (const s of spansDoRecorte(pagina, prancha)) {
    const t = Math.round(s.size * 100) / 100
    m.set(t, (m.get(t) ?? 0) + 1)
  }
  return [...m.entries()].map(([tamanho, total]) => ({ tamanho, total })).sort((a, b) => b.total - a.total || a.tamanho - b.tamanho)
}

/** Textos distintos do tamanho (±0,05 pt); cópias exatas do mesmo span contam uma vez. */
export function textosNoRecorte(pagina: PaginaLida, prancha: Prancha, tamanho: number, ignorar: readonly string[]): TextoNoRecorte[] {
  const vistos: Span[] = []
  const totais = new Map<string, number>()
  for (const s of spansDoRecorte(pagina, prancha)) {
    if (Math.abs(s.size - tamanho) > TOLERANCIA_TAMANHO) continue
    if (vistos.some((v) => v.text === s.text && v.bbox.every((x, i) => Math.abs(x - s.bbox[i]) <= TOLERANCIA_DUPLICATA))) continue
    vistos.push(s)
    totais.set(s.text, (totais.get(s.text) ?? 0) + 1)
  }
  const regexes = ignorar.map((p) => ({ p, r: padraoValido(p) ? regexDoPadrao(p) : null }))
  return [...totais.entries()]
    .map(([texto, total]) => {
      const literal = escaparLiteral(texto)
      const achado = regexes.find((x) => x.p === literal) ?? regexes.find((x) => x.r?.test(texto))
      return { texto, total, ignorado: !!achado, padrao: achado?.p ?? null }
    })
    .sort((a, b) => a.texto.localeCompare(b.texto, 'pt-BR'))
}

/** O tamanho com mais textos distintos que não casam com `IGNORAR_SUGERIDO` (`null` se não há texto). */
export function sugerirTamanho(pagina: PaginaLida, prancha: Prancha): number | null {
  let melhor: { tamanho: number; textos: number; total: number } | null = null
  for (const { tamanho, total } of tamanhosNoRecorte(pagina, prancha)) {
    const textos = textosNoRecorte(pagina, prancha, tamanho, IGNORAR_SUGERIDO).filter((t) => !t.ignorado).length
    if (!melhor || textos > melhor.textos || (textos === melhor.textos && total > melhor.total)) melhor = { tamanho, textos, total }
  }
  return melhor && melhor.textos > 0 ? melhor.tamanho : null
}

/** Nenhum span do recorte começa com `A=` (a planta não traz a área sob os nomes). */
export function semRotulosDeArea(pagina: PaginaLida, prancha: Prancha): boolean {
  return !spansDoRecorte(pagina, prancha).some((s) => s.text.trimStart().startsWith('A='))
}
