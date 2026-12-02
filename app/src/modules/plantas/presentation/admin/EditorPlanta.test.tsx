import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import ambientesCofz from '../../../../../../data/cofz/ambientes.json'
import AdminApp from '@apps/admin/AdminApp.tsx'
import { RepositorioAdminProvider } from '../../../../admin/dados/contexto.tsx'
import { criarRepositorioAdminFixture } from '../../../../admin/dados/fixture.ts'
import { criarEntrada } from '../../../../admin/entrada.ts'
import { criarServicoFalso, spansDosAmbientes } from '@modules/plantas/infra/pdf/servicoFalso.ts'
import type { Span } from '@modules/plantas/domain/tipos.ts'
import { ServicoPdfProvider } from './servicoPdf.tsx'

const W = 2908.320068359375
const H = 1683.719970703125

function renderizar(rota: string, spans: Span[] = spansDosAmbientes(ambientesCofz.ambientes, W, H)) {
  const repo = criarRepositorioAdminFixture()
  const servico = criarServicoFalso(spans, W, H)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RepositorioAdminProvider repositorio={repo}>
        <ServicoPdfProvider servico={servico}>
          <MemoryRouter initialEntries={[rota]}>
            <AdminApp entrada={criarEntrada(null)} />
          </MemoryRouter>
        </ServicoPdfProvider>
      </RepositorioAdminProvider>
    </QueryClientProvider>,
  )
  return repo
}

function pdf(nome = 'CE01-01PE02-ARQ-DE009-R06.pdf') {
  return new File([new TextEncoder().encode('%PDF-1.6\n%falso\n')], nome, { type: 'application/pdf' })
}

async function abrirAmbientes(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(await screen.findByLabelText(/PDF da planta de arquitetura/), pdf())
  expect(await screen.findByText(/1 página\(s\)/)).toBeInTheDocument()
  expect(screen.getByLabelText(/^Revisão/)).toHaveValue('R06')
  await user.click(screen.getByRole('button', { name: 'Ler a página' }))
  expect(await screen.findByRole('heading', { name: 'Recorte e máscaras' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Continuar' }))
  expect(await screen.findByRole('heading', { name: 'Ambientes' })).toBeInTheDocument()
}

describe('editor de planta (fixture)', () => {
  it('página da obra leva aos pavimentos e mostra o histórico vazio', async () => {
    const user = userEvent.setup()
    renderizar('/obras/cofz')
    expect(await screen.findByRole('heading', { name: 'Planta (PDF)' })).toBeInTheDocument()
    expect(await screen.findByText(/Nenhuma publicação pelo site ainda/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Planta de Térreo' }))
    expect(await screen.findByRole('heading', { name: /Planta · COFZ · Térreo/ })).toBeInTheDocument()
  })

  it('revisão do arquivo diferente da informada bloqueia a leitura', async () => {
    const user = userEvent.setup()
    renderizar('/obras/cofz/planta/terreo')
    await user.upload(await screen.findByLabelText(/PDF da planta de arquitetura/), pdf())
    const revisao = await screen.findByLabelText(/^Revisão/)
    await user.clear(revisao)
    await user.type(revisao, 'R07')
    expect(screen.getByRole('alert')).toHaveTextContent('é da revisão R06, mas você informou R07')
    expect(screen.getByRole('button', { name: 'Ler a página' })).toBeDisabled()
  })

  it('arquivo que não é PDF dá erro claro', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderizar('/obras/cofz/planta/terreo')
    await user.upload(await screen.findByLabelText(/PDF da planta de arquitetura/), new File(['oi'], 'x.pdf'))
    expect(await screen.findByRole('alert')).toHaveTextContent('não é um PDF')
  })

  it('ambientes da COFZ, recorte inválido, renomear sem trocar o código, publicar e marcar revisado', async () => {
    const user = userEvent.setup()
    const repo = renderizar('/obras/cofz/planta/terreo')
    await user.upload(await screen.findByLabelText(/PDF da planta de arquitetura/), pdf())
    await user.click(await screen.findByRole('button', { name: 'Ler a página' }))

    // Recorte invertido bloqueia; voltar ao valor libera.
    const x1 = await screen.findByLabelText('Recorte do edifício x1')
    expect(x1).toHaveValue(0.89)
    await user.clear(x1)
    await user.type(x1, '0.01')
    expect(await screen.findByText(/retângulo normalizado inválido/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled()
    await user.clear(x1)
    await user.type(x1, '0.89')
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    // 19 ambientes (17 rotulados + 2 manuais), com os casos para revisar.
    expect(await screen.findByRole('heading', { name: 'Ambientes' })).toBeInTheDocument()
    expect(screen.getAllByRole('row', { name: /terreo-/ })).toHaveLength(19)
    expect(screen.getByText('3 caso(s) para conferir')).toBeInTheDocument()
    expect(within(screen.getByTestId('linha-terreo-circulacao-1')).getByText('revisar')).toBeInTheDocument()

    const nome = screen.getByLabelText('Nome operacional de Copa')
    await user.clear(nome)
    await user.type(nome, 'Copa dos funcionários{Enter}')
    // O código publicado continua (manter_codigo).
    expect(await screen.findByLabelText('Nome operacional de Copa dos funcionários')).toBeInTheDocument()
    expect(within(screen.getByTestId('linha-terreo-copa')).getByText('terreo-copa')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Categoria de Sala DA'), 'servico')

    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByRole('heading', { name: 'Nova revisão' })).toBeInTheDocument()
    expect(screen.getByText('Copa → Copa dos funcionários')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Removidos/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByRole('img', { name: /Prova/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Publicar' }))
    expect(await screen.findByText(/Publicado: Térreo, revisão R06, 19 ambiente\(s\)/)).toBeInTheDocument()

    const pubs = await repo.listarPublicacoes('cofz')
    expect(pubs).toHaveLength(1)
    expect(pubs[0]).toMatchObject({ pavimento: 'terreo', revisao: 'R06', pdf_nome: 'CE01-01PE02-ARQ-DE009-R06.pdf' })
    const ed = await repo.obterEditorPlanta('cofz')
    const copa = ed.ambientes.find((a) => a.codigo === 'terreo-copa')!
    expect(copa).toMatchObject({ nome_operacional: 'Copa dos funcionários', ativo: true })
    expect(ed.ambientes.find((a) => a.codigo === 'terreo-sala-da')?.categoria).toBe('servico')
    expect(ed.config?.manter_codigo).toEqual({ 'terreo-copa-dos-funcionarios': 'terreo-copa' })
    expect(ed.config?.categorias?.DA).toBe('servico')
    expect(ed.config?.status).toBe('aguardando_revisao_humana')
    expect(ed.pavimentos[0].ultimo_pdf?.revisao).toBe('R06')

    await user.click(screen.getByRole('button', { name: 'Marcar como revisado' }))
    expect(await screen.findByText('Marcada como revisada.')).toBeInTheDocument()
    await waitFor(async () => expect((await repo.obterObra('cofz')).config?.status).toBe('revisado'))
  })

  it('incluir ambiente sem rótulo e confirmar sucessor de um removido', async () => {
    const user = userEvent.setup()
    renderizar('/obras/cofz/planta/terreo')
    await abrirAmbientes(user)
    // Renomeia um ambiente manual (não existe no banco com outro código) e inclui um novo.
    await user.click(screen.getByRole('button', { name: 'Incluir ambiente sem rótulo' }))
    // No jsdom o SVG não tem tamanho: o clique cai no canto da planta, o que basta aqui.
    const svg = screen.getByLabelText('Pinos dos ambientes')
    svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 1, clientY: 1 }))
    await user.type(await screen.findByLabelText('Nome do ambiente'), 'Depósito novo')
    await user.click(screen.getByRole('button', { name: 'Incluir' }))
    expect(await screen.findByLabelText('Nome operacional de Depósito novo')).toBeInTheDocument()

    // Remover o manual "Sala de apoio" e incluir de novo com outro nome: vira removido + novo.
    const linha = screen.getByTestId('linha-terreo-sala-de-apoio')
    await user.click(within(linha).getByRole('button', { name: 'Remover ambiente' }))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByRole('heading', { name: 'Removidos (1)' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Ambiente novo que substitui Sala de apoio'), 'terreo-deposito-novo')
    await user.click(screen.getByRole('button', { name: 'Confirmar: é o mesmo ambiente' }))
    expect(await screen.findByRole('heading', { name: /Mesmo ambiente, código mantido \(1\)/ })).toBeInTheDocument()
    expect(screen.getByText(/Sala de apoio → Depósito novo/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(await screen.findByRole('heading', { name: 'Removidos (1)' })).toBeInTheDocument()
  })
  it('adicionar pino a um ambiente e, depois de publicar, reabrir direto nos ambientes', async () => {
    const user = userEvent.setup()
    renderizar('/obras/cofz/planta/terreo')
    await abrirAmbientes(user)
    const pinos = () => screen.getAllByTestId(/^pino-terreo-copa-/)
    expect(pinos()).toHaveLength(1)
    await user.click(within(screen.getByTestId('linha-terreo-copa')).getByRole('button', { name: 'Adicionar pino' }))
    expect(screen.getByRole('status')).toHaveTextContent('novo pino de Copa')
    const svg = screen.getByLabelText('Pinos dos ambientes')
    svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 1, clientY: 1 }))
    await waitFor(() => expect(pinos()).toHaveLength(2))
    const linha = screen.getByTestId('linha-terreo-copa')
    expect(within(linha).getByRole('button', { name: 'Voltar pinos ao rótulo' })).toBeInTheDocument()
    expect(within(linha).getByRole('button', { name: 'Remover pino 2' })).toBeInTheDocument()

    // Sem pino novo no modo desligado: clicar de novo na planta não muda nada.
    svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 1, clientY: 1 }))
    expect(pinos()).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(await screen.findByRole('button', { name: 'Continuar' }))
    await user.click(await screen.findByRole('button', { name: 'Publicar' }))
    expect(await screen.findByText(/Publicado: Térreo, revisão R06/)).toBeInTheDocument()

    // Atalho na lista de pavimentos: reabre o PDF guardado e vai para os ambientes, com o pino a mais.
    await user.click(screen.getByRole('link', { name: 'Pavimentos' }))
    await user.click(await screen.findByRole('link', { name: 'Ajustar ambientes e pinos de Térreo' }))
    expect(await screen.findByRole('heading', { name: 'Ambientes' })).toBeInTheDocument()
    expect(screen.getAllByTestId(/^pino-terreo-copa-/)).toHaveLength(2)
    expect(screen.getByText(/Arquivo: CE01-01PE02-ARQ-DE009-R06.pdf · revisão R06/)).toBeInTheDocument()
  })

  describe('planta sem área nos rótulos', () => {
    // Recorte da COFZ: x 102..2588, y 50..1143. Sem nenhum "A=xx m²".
    const sp = (texto: string, x: number, y: number, size = 6): Span => ({
      text: texto,
      bbox: [x, y, x + 40, y + 6],
      size,
      direction: [1, 0],
    })
    // A COFZ já traz 2 ambientes manuais (sem rótulo), que aparecem em qualquer modo.
    const MANUAIS = 2
    const SPANS = [sp('SALA', 300, 300), sp('COPA', 600, 300), sp('BHO', 300, 600), sp('BHO', 700, 600), sp('MB1', 900, 300), sp('12', 900, 400)]

    async function abrirSemArea(user: ReturnType<typeof userEvent.setup>) {
      renderizar('/obras/cofz/planta/terreo', SPANS)
      await abrirAmbientes(user)
    }

    it('avisa que não há área, liga o modo nome e mostra os ambientes', async () => {
      const user = userEvent.setup()
      await abrirSemArea(user)
      expect(screen.getByText(/Esta planta não tem a área \(A=xx m²\) sob os nomes/)).toBeInTheDocument()
      expect(screen.queryAllByRole('row', { name: /terreo-/ })).toHaveLength(MANUAIS)

      await user.click(screen.getByRole('button', { name: 'Usar os nomes como rótulos' }))
      expect(await screen.findByRole('heading', { name: 'Rótulos sem área' })).toBeInTheDocument()
      // SALA, COPA, BHO nº 1 e BHO nº 2 (MB1 e 12 caem nos padrões sugeridos).
      expect(screen.getAllByRole('row', { name: /terreo-/ })).toHaveLength(MANUAIS + 4)
      expect(screen.getByLabelText('Tamanho da fonte dos nomes')).toHaveValue('6')
      expect(screen.getByLabelText('É ambiente: MB1')).toBeDisabled()

      await user.click(screen.getByRole('button', { name: 'Voltar ao modo com área' }))
      expect(await screen.findByText(/Esta planta não tem a área/)).toBeInTheDocument()
    })

    it('desmarcar "É ambiente" tira o ambiente; padrão inválido não é aplicado', async () => {
      const user = userEvent.setup()
      await abrirSemArea(user)
      await user.click(screen.getByRole('button', { name: 'Usar os nomes como rótulos' }))
      await user.click(await screen.findByLabelText('É ambiente: COPA'))
      expect(screen.getAllByRole('row', { name: /terreo-/ })).toHaveLength(MANUAIS + 3)
      expect(screen.getByText('COPA', { selector: 'code' })).toBeInTheDocument()
      await user.click(screen.getByLabelText('É ambiente: COPA'))
      expect(screen.getAllByRole('row', { name: /terreo-/ })).toHaveLength(MANUAIS + 4)

      await user.type(screen.getByLabelText('Acrescentar padrão'), '({Enter}')
      expect(await screen.findByText(/Expressão regular inválida: \(/)).toBeInTheDocument()
      expect(screen.getAllByRole('row', { name: /terreo-/ })).toHaveLength(MANUAIS + 4)
    })

    it('descarta e restaura um rótulo repetido', async () => {
      const user = userEvent.setup()
      await abrirSemArea(user)
      await user.click(screen.getByRole('button', { name: 'Usar os nomes como rótulos' }))
      const linha = await screen.findByTestId('linha-terreo-bho-2')
      expect(within(linha).getByText(/nº 2/)).toBeInTheDocument()
      await user.click(within(linha).getByRole('button', { name: 'Descartar rótulo' }))

      const lista = await screen.findByRole('heading', { name: 'Rótulos descartados' })
      expect(screen.getAllByRole('row', { name: /terreo-/ })).toHaveLength(MANUAIS + 3)
      await user.click(within(lista.parentElement!).getByRole('button', { name: 'Restaurar' }))
      expect(await screen.findAllByRole('row', { name: /terreo-/ })).toHaveLength(MANUAIS + 4)
      expect(screen.queryByRole('heading', { name: 'Rótulos descartados' })).not.toBeInTheDocument()
    })
  })
})
