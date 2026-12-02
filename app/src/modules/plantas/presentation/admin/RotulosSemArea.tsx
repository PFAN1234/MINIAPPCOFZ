/**
 * Painel "Rótulos sem área" (etapa Ambientes): plantas que não trazem `A=xx m²` sob os nomes usam
 * os próprios nomes como rótulos. O admin escolhe o tamanho da fonte dos nomes e marca o que não
 * é ambiente (códigos de mobiliário, cotas, legendas). Vale para a obra inteira; só é gravado em
 * "Publicar", como o resto.
 */
import { useMemo, useState } from 'react'
import {
  IGNORAR_SUGERIDO,
  escaparLiteral,
  padraoValido,
  semRotulosDeArea,
  sugerirTamanho,
  tamanhosNoRecorte,
  textosNoRecorte,
} from '@modules/plantas/domain/painelRotulos.ts'
import type { PaginaLida, Prancha, RotulosSemArea } from '@modules/plantas/domain/tipos.ts'

export default function RotulosSemAreaPainel({
  pagina,
  prancha,
  config,
  onMudar,
}: {
  pagina: PaginaLida
  prancha: Prancha
  config: RotulosSemArea | null
  onMudar: (c: RotulosSemArea | null) => void
}) {
  const [novoPadrao, setNovoPadrao] = useState('')
  const [erroPadrao, setErroPadrao] = useState<string | null>(null)
  const tamanhos = useMemo(() => tamanhosNoRecorte(pagina, prancha), [pagina, prancha])
  const ignorar = useMemo(() => config?.ignorar ?? [], [config])
  const textos = useMemo(
    () => (config ? textosNoRecorte(pagina, prancha, config.tamanho, ignorar) : []),
    [pagina, prancha, config, ignorar],
  )

  if (!config) {
    if (!semRotulosDeArea(pagina, prancha)) return null
    const sugerido = sugerirTamanho(pagina, prancha)
    return (
      <div className="adm-alerta adm-alerta-aviso" role="status">
        <p>
          <strong>Rótulos sem área.</strong> Esta planta não tem a área (A=xx m²) sob os nomes. Use os nomes dos ambientes
          como rótulos.
        </p>
        <button
          type="button"
          className="adm-botao adm-botao-principal"
          disabled={sugerido === null}
          onClick={() => sugerido !== null && onMudar({ tamanho: sugerido, ignorar: [...IGNORAR_SUGERIDO] })}
        >
          Usar os nomes como rótulos
        </button>
        {sugerido === null && <p className="adm-dica">Nenhum texto encontrado no recorte; confira o recorte da etapa 2.</p>}
      </div>
    )
  }

  const opcoesTamanho = tamanhos.some((t) => Math.abs(t.tamanho - config.tamanho) <= 0.005)
    ? tamanhos
    : [...tamanhos, { tamanho: config.tamanho, total: 0 }]

  function alternar(texto: string, ehAmbiente: boolean) {
    const literal = escaparLiteral(texto)
    onMudar({
      ...config!,
      ignorar: ehAmbiente ? ignorar.filter((p) => p !== literal) : [...ignorar.filter((p) => p !== literal), literal],
    })
  }

  function acrescentar() {
    const p = novoPadrao
    if (!p) return
    if (!padraoValido(p)) {
      setErroPadrao(`Expressão regular inválida: ${p}`)
      return
    }
    setErroPadrao(null)
    setNovoPadrao('')
    if (!ignorar.includes(p)) onMudar({ ...config!, ignorar: [...ignorar, p] })
  }

  return (
    <section className="adm-alerta adm-alerta-info" aria-labelledby="titulo-rotulos-sem-area">
      <h3 id="titulo-rotulos-sem-area">Rótulos sem área</h3>
      <p className="adm-dica">
        Os nomes dos ambientes são os textos do tamanho escolhido. Desmarque “É ambiente” no que não é nome de ambiente. Vale
        para todos os pavimentos da obra.
      </p>
      <label className="adm-opcao">
        Tamanho da fonte dos nomes
        <select
          aria-label="Tamanho da fonte dos nomes"
          value={String(opcoesTamanho.find((t) => Math.abs(t.tamanho - config.tamanho) <= 0.005)?.tamanho ?? config.tamanho)}
          onChange={(e) => onMudar({ ...config, tamanho: Number(e.target.value) })}
        >
          {opcoesTamanho.map((t) => (
            <option key={t.tamanho} value={String(t.tamanho)}>
              {t.tamanho.toLocaleString('pt-BR')} pt ({t.total} texto(s))
            </option>
          ))}
        </select>
      </label>

      <h4>Textos neste tamanho</h4>
      {textos.length === 0 ? (
        <p className="adm-dica">Nenhum texto com este tamanho no recorte.</p>
      ) : (
        <ul style={{ maxHeight: '16rem', overflowY: 'auto', listStyle: 'none', paddingLeft: 0 }}>
          {textos.map((t) => {
            const literal = t.padrao === escaparLiteral(t.texto)
            const travado = t.ignorado && !literal
            return (
              <li key={t.texto}>
                <label className="adm-opcao" title={travado ? `ignorado pelo padrão ${t.padrao}` : undefined}>
                  <input
                    type="checkbox"
                    aria-label={`É ambiente: ${t.texto}`}
                    checked={!t.ignorado}
                    disabled={travado}
                    onChange={(e) => alternar(t.texto, e.target.checked)}
                  />{' '}
                  {t.texto} <span className="adm-dica">({t.total}×)</span>
                  {travado && <span className="adm-dica"> ignorado pelo padrão {t.padrao}</span>}
                </label>
              </li>
            )
          })}
        </ul>
      )}

      <h4>Padrões ignorados</h4>
      <p className="adm-dica">Expressões regulares aplicadas ao texto inteiro.</p>
      {ignorar.length === 0 ? (
        <p className="adm-dica">Nenhum padrão.</p>
      ) : (
        <ul>
          {ignorar.map((p) => (
            <li key={p}>
              <code>{p}</code>
              {!padraoValido(p) && <span className="adm-selo adm-selo-revisar"> inválido</span>}{' '}
              <button
                type="button"
                className="adm-botao adm-botao-discreto adm-botao-mini"
                aria-label={`Remover padrão ${p}`}
                onClick={() => onMudar({ ...config, ignorar: ignorar.filter((x) => x !== p) })}
              >
                Remover
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="adm-acoes"
        onSubmit={(e) => {
          e.preventDefault()
          acrescentar()
        }}
      >
        <label className="adm-opcao">
          Acrescentar padrão
          <input aria-label="Acrescentar padrão" value={novoPadrao} onChange={(e) => setNovoPadrao(e.target.value)} />
        </label>
        <button type="submit" className="adm-botao adm-botao-mini">
          Acrescentar
        </button>
      </form>
      {erroPadrao && (
        <p className="adm-alerta adm-alerta-erro" role="alert">
          {erroPadrao}
        </p>
      )}

      <button type="button" className="adm-botao" onClick={() => onMudar(null)}>
        Voltar ao modo com área
      </button>
    </section>
  )
}
