# Site de administração

Site web (`/admin/`) para cadastrar e editar as obras do Mini App no navegador do computador, sem terminal e sem chave secreta. Plano e fases em `tasks/plano-admin.md`; checklist em `tasks/todo.md` ("Site de administração"). Esta página descreve a **fase 1** (acesso, obras, pavimentos, configuração, admins e exportação), a **fase 2** (planta em PDF, seção "Planta (fase 2)") e a **fase 3** (modelo 3D, seção "Modelo 3D (fase 3)" no fim).

## Peças

| Peça | Onde |
| --- | --- |
| Migration | `supabase/migrations/20261111170000_admin.sql` |
| Edge Function | `supabase/functions/admin-sessao/` (README com as ações) |
| Botão no Mini App | `app/src/telas/Obras.tsx` (`souAdmin()`, `criarLinkAdmin()` no repositório) |
| Site | `app/admin.html` + `app/src/admin/` (entrada própria do Vite, servida em `/admin/`) |
| Dados iniciais | `supabase/seed/admin_config.sql` (gerado por `scripts/importar_config_obras.py`) e `supabase/seed/admins.sql` |
| Testes | `tests/db/test_admin.py`, `tests/test_importar_config_obras.py`, `supabase/functions/admin-sessao/*_test.ts`, `app/src/admin/AdminApp.test.tsx`, `app/src/telas/Obras.test.tsx`, `app/e2e/admin.spec.ts` |

## Quem é admin

Tabela `public.admin_app (usuario_id, criado_em, criado_por)`, independente das obras: admin cria e edita todas as obras e inclui ou remove outros admins (nunca o último). `privado.eh_admin()` confere o usuário da sessão; a RPC `sou_admin()` devolve o mesmo para o cliente. Os primeiros admins (Patrício Ferreira e Eduardo Lima) entram por `supabase/seed/admins.sql`, pelo `telegram_id`; a pessoa precisa ter aberto o Mini App ao menos uma vez (a linha em `usuario` nasce no primeiro login).

## Entrada no site

Duas formas, ambas terminando numa sessão Supabase normal do próprio admin (o mesmo `auth.uid()` do Mini App), guardada no navegador pelo supabase-js com a chave `miniappcofz-admin-auth` (separada da do Mini App).

### 1. Botão "Administração" no Mini App

```
Mini App (tela Obras; botão só aparece se sou_admin())
  │ POST admin-sessao {acao: "criar"}  + Authorization: Bearer <JWT do usuário>
  ▼
admin-sessao: auth.getUser(JWT) → token aleatório (32 bytes, base64url)
  │ RPC admin_entrada_criar(usuario, sha256(token))  ← recusa quem não é admin (42501 → 403)
  │ privado.admin_entrada guarda só o hash, expira em 2 min; apaga os expirados
  ▼
{url: "<ADMIN_URL>#entrar=<token>", expira_em}  → Telegram.WebApp.openLink(url) (fora do Telegram, window.open)
  ▼
Site /admin/: lê #entrar=, apaga o hash da URL (history.replaceState) e chama
  POST admin-sessao {acao: "trocar", token}
  │ RPC admin_entrada_consumir(sha256(token)): apaga a linha (uso único) e só devolve o usuário
  │ se o link não expirou e ele ainda é admin
  ▼
sessão (generateLink + verifyOtp, a mesma lógica do auth-telegram) → supabase.auth.setSession
```

O token em claro só existe na URL (no hash, que o navegador não envia ao servidor) e na resposta da função; o banco guarda o SHA-256 em hexadecimal. Link reutilizado, expirado ou desconhecido recebe a mesma resposta (`401`).

### 2. Telegram Login Widget

Sem link, o site mostra o botão oficial do Telegram (`https://telegram.org/js/telegram-widget.js?22`, `data-telegram-login` = `VITE_TELEGRAM_BOT`, `data-onauth`) e o texto "ou use o botão Administração no Mini App". O retorno do widget (`id`, `first_name`, `last_name`, `username`, `photo_url`, `auth_date`, `hash`) vai para `admin-sessao {acao: "widget", dados}`, que valida conforme a [documentação oficial](https://core.telegram.org/widgets/login#checking-authorization): data_check_string com os campos (menos `hash`) em ordem alfabética, chave = SHA-256 do token do bot, HMAC-SHA-256, comparação em tempo constante e `auth_date` de no máximo 24 h. Depois, `admin_por_telegram(id)`: o usuário precisa existir em `usuario` e ser admin; a função não cria usuário. Quem não é admin (ou não existe) recebe `403` genérico.

Sessão de quem não é admin (por exemplo, removido depois de entrar) mostra "Acesso negado" com o botão Sair; as RPCs recusam com 42501 de qualquer forma.

## RPCs

Todas `security definer`, `search_path = ''`, `execute` só para `authenticated` (as da função, só para `service_role`). As de admin chamam `privado.exigir_admin()`: 28000 sem sessão, 42501 para quem não é admin.

| RPC | O que faz |
| --- | --- |
| `sou_admin()` | `boolean` |
| `admin_listar_obras()` | obras com pavimentos (`jsonb`), ambientes ativos, `status` da configuração e data da última gravação |
| `admin_obter_obra(slug)` | `jsonb` com obra (inclui `telegram_vinculado`), pavimentos (com contagem de ambientes e plantas), configuração e quem gravou por último |
| `admin_salvar_obra(p)` | sem `id`: cria (slug `^[a-z0-9-]+$`, até 40; nome até 120; ordem); com `id`: edita nome e ordem. Slug diferente na edição: 22023. Slug repetido: 23505 |
| `admin_salvar_pavimentos(slug, p)` | `p` é a lista completa `[{codigo, nome, ordem}]`: inclui, atualiza nome e ordem pelo código e apaga os que ficaram fora, desde que não tenham ambientes nem plantas (senão 23503 com os códigos). Código `^[a-z0-9][a-z0-9-]*$`, até 30 |
| `admin_salvar_config(slug, config)` | grava `obra_config` (objeto; `status` em `aguardando_revisao_humana`/`revisado`; `nomes_fixos` e `categorias` texto → texto), com `atualizado_por = auth.uid()` |
| `admin_exportar_obra(slug)` | `jsonb` com `formato`, `versao`, obra, pavimentos, configuração, ambientes e plantas (com detalhes) |
| `admin_listar_admins()`, `admin_incluir_admin(usuario)`, `admin_remover_admin(usuario)` | incluir exige usuário em `usuario` (P0002); remover nunca tira o último (22023) |
| `admin_listar_usuarios()` | quem já entrou no Mini App, com `eh_admin`, para escolher um novo admin |
| `admin_entrada_criar(usuario, hash)` | **service_role**. Link de 2 min; 42501 se não for admin |
| `admin_entrada_consumir(hash)` | **service_role**. Uso único; devolve `usuario_id`, `email`, `nome`, `username` ou nada |
| `admin_por_telegram(telegram_id)` | **service_role**. Admin pelo id do Telegram (Login Widget) |

As tabelas `admin_app`, `obra_config` e `privado.admin_entrada` têm RLS ligada e nenhum grant para `anon`/`authenticated`: o cliente só chega a elas pelas RPCs. Como nas fases anteriores, o `service_role` não tem grant nas tabelas; só executa as três funções acima.

## Configuração da obra (`obra_config`)

`config` é o equivalente do `data/<slug>/obra.json` sem `slug` e `nome` (que ficam em `obra`) e com os pavimentos reduzidos a `codigo`, `pdf` e `pagina` (nome e ordem ficam na tabela `pavimento`, editada pelo site). Na fase 1 o site edita `status`, `nomes_fixos` (abreviações) e `categorias`; os demais campos (`revisao`, `prancha`, `renomear`, `ambientes_manuais`, `manter_codigo`, `revisao_humana`...) são mantidos como estão. HTO e COFZ entram por `supabase/seed/admin_config.sql`, gerado por:

```bash
python3 scripts/importar_config_obras.py              # todas as obras de data/
python3 scripts/importar_config_obras.py --verificar  # falha se o SQL estiver desatualizado
```

Os scripts Python continuam lendo o `obra.json`; o banco passa a ser a fonte quando a fase 2 levar o extrator para o navegador. Até lá, uma mudança feita no site não volta sozinha para o `obra.json` (use "Exportar JSON" para conferir).

## Site `/admin/`

- Telas: Obras (lista com nome, slug, pavimentos, ambientes ativos e status; "Nova obra"), Obra (nome e ordem, slug só leitura; pavimentos com código só na criação; configuração; "Exportar JSON"; aviso de que PDF e IFC chegam nas próximas fases) e Admins (incluir entre usuários existentes, remover com confirmação).
- Vercel: `app/vercel.json` reescreve `/admin` e `/admin/(.*)` para `/admin.html` antes da regra geral do Mini App. Em dev e preview, o plugin `siteAdmin` do `vite.config.ts`.
- Service worker do Mini App: não intercepta `/admin` nem os pedidos feitos por páginas de `/admin`; o precache (`precache-manifest.json`) fica sem `admin.html` e sem os arquivos que só a entrada `admin` usa.
- Desenvolvimento: `VITE_DADOS=fixture npm run dev` e abrir `/admin/` (HTO e COFZ em memória; `localStorage['fixture-admin'] = 'nao'` simula quem não é admin).

## Variáveis e configuração

| Onde | Variável | Valor |
| --- | --- | --- |
| Edge Function `admin-sessao` | `TELEGRAM_BOT_TOKEN` | token do bot (segredo; o mesmo do `auth-telegram`) |
| | `SUPABASE_SECRET_KEY` | chave secreta (segredo; alternativa `SUPABASE_SERVICE_ROLE_KEY`) |
| | `ALLOWED_ORIGINS` | origens CORS separadas por vírgula; precisa incluir o domínio do site (`https://miniappcofz.vercel.app`, que é o mesmo do Mini App, e o domínio de preview se for testar nele) |
| | `ADMIN_URL` | endereço do site, padrão `https://miniappcofz.vercel.app/admin/` |
| Vercel (app) | `VITE_TELEGRAM_BOT` | nome do bot, sem `@` (Login Widget); `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` já existentes |
| Edge Functions `armazenamento`, `publish-outbox` e `admin-excluir-obra` | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Cloudflare R2 (assinatura de URLs, publicação no Telegram, exclusão de obra); os três primeiros são segredos; `R2_BUCKET=miniappcofz-arquivos` |
| Vercel (servidor, sem `VITE_`), produção | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | arquivos do gerador de boletim e do relatório de pendências; `R2_BUCKET=miniappcofz-arquivos` (os três primeiros são segredos) |
| Vercel (servidor), prévia | as mesmas quatro | `R2_BUCKET=miniappcofz-arquivos-dev`, para as prévias não gravarem no bucket de produção |
| GitHub Actions (backup semanal) | `R2_BACKUP_ACCOUNT_ID`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY`, `RCLONE_DRIVE_CONF` | token do R2 só de leitura e configuração do Drive; ver `scripts/README.md`, "Backup do R2" |
| BotFather | `/setdomain` | escolher o bot e informar o domínio do site (`miniappcofz.vercel.app`); sem isso o widget mostra "Bot domain invalid" |
| `supabase/config.toml` | `[functions.admin-sessao] verify_jwt = false` | a função confere o JWT, o token e o widget por conta própria |

Segredos entram com `supabase secrets set` ou pelo painel, nunca em arquivo.

## Aplicar num projeto

1. Migration `20261111170000_admin.sql`.
2. Deploy da função: `supabase functions deploy admin-sessao` (com `verify_jwt = false`, já no `config.toml`), segredos acima e `ALLOWED_ORIGINS`/`ADMIN_URL`.
3. Seeds de dados: `supabase/seed/admin_config.sql` (depois de `hto.sql` e `cofz.sql`) e `supabase/seed/admins.sql` (depois de os admins terem entrado no Mini App). Ambos idempotentes.
4. Vercel: `VITE_TELEGRAM_BOT` e novo deploy do app (o `vercel.json` novo publica `/admin/`).
5. BotFather: `/setdomain` com o domínio do site.
6. Conferir: no Mini App, o botão "Administração" aparece só para os admins e abre o site já logado; no site, o Login Widget entra com um admin e recusa outra conta.

## Planta (fase 2)

O admin envia o PDF de arquitetura de um pavimento e publica a planta pelo navegador, com o mesmo resultado dos scripts `extrair_ambientes.py` + `gerar_plantas.py` + `gerar_seed.py` + `publicar_plantas.py` (que ficam como reserva; `scripts/README.md`). Nada de servidor novo: o PDF é lido com o pdf.js e as imagens são geradas num canvas, na aba do admin.

### Peças

| Peça | Onde |
| --- | --- |
| Migration | `supabase/migrations/20261112090000_admin_planta.sql` |
| Port do Python (módulos puros) | `app/src/modules/plantas/{domain,infra/pdf}/`: `pdf.ts` e `spans.ts` (texto como o PyMuPDF), `metricasFonte.ts` (Ascent/Descent do FontDescriptor), `extrair.ts` (`extrair_ambientes.py`), `plantas.ts` (contas do `gerar_plantas.py`), `render.ts` (imagens, prova, WebP), `editor.ts` (edições → configuração), `publicar.ts` (envio + RPC) |
| pdf.js no navegador | `planta/carregarPdfJs.ts` (worker, fontes padrão e WASM servidos pelo Vite) e `planta/servicoNavegador.ts`, carregados sob demanda só pelo editor |
| Telas | `app/src/modules/plantas/presentation/admin/` (`EditorPlanta.tsx`, `Recorte.tsx`, `Ambientes.tsx`, `NovaRevisao.tsx`, `PlantaObra.tsx`) |
| Testes | `app/src/modules/plantas/{domain,infra/pdf}/*.test.ts` (paridade em `paridade.node.test.ts`), `app/src/modules/plantas/presentation/admin/EditorPlanta.test.tsx`, `app/e2e/planta.spec.ts`, `tests/db/test_admin_planta.py` |

### Fluxo no site

Obra → "Planta de <pavimento>" (ou `/admin/obras/<slug>/planta`, que lista os pavimentos com a planta publicada e o último PDF). O editor, em `/admin/obras/<slug>/planta/<pavimento>`, tem cinco etapas; nada é gravado antes de "Publicar".

1. **Arquivo**: escolher o PDF (até 50 MB) ou "Reabrir o PDF guardado" (o da última publicação do pavimento, baixado da pasta `originais` do R2); escolher a página; informar a revisão (vem do nome `...-R07.pdf` quando houver, aceitando sufixo de cópia: `-R08_1.pdf`, `-R08 (1).pdf` e `-R08-1.pdf` valem R08; nome e revisão diferentes bloqueiam). "Ler a página" extrai o texto.
2. **Recorte e máscaras**: a página inteira com o recorte do edifício (azul) e as máscaras (tracejado vermelho). Arrastar no desenho cria o recorte ou uma máscara (conforme a ferramenta), arrastar um retângulo o move e as alças dos cantos redimensionam; a tabela mostra os valores normalizados (0–1, como no `obra.json`), editáveis, com descrição e "Apagar". "Usar em todos os pavimentos" grava em `config.prancha`; desmarcado, só no pavimento (`config.pavimentos[i].prancha`).
3. **Ambientes**: tabela e planta recortada lado a lado. Renomear (nome operacional), categoria (select com as categorias do extrator), arrastar pino, "Adicionar pino" (na linha, depois um clique na planta), "Remover pino N" (quando há mais de um), "Voltar pinos ao rótulo", "Incluir ambiente sem rótulo" (clicar na planta) e "Remover ambiente" (manuais). **Plantas sem área (modo nome):** se nenhum texto do recorte começa com `A=`, a etapa mostra o aviso "Esta planta não tem a área (A=xx m²) sob os nomes" e o botão "Usar os nomes como rótulos". Ligado, o painel "Rótulos sem área" (vale para a obra inteira) traz o seletor de tamanho da fonte dos nomes (com as contagens), a lista de textos distintos com a caixa "É ambiente" (desmarcar põe o texto, escapado, em `ignorar`; marcar tira; se um padrão que não é o literal já o ignora, a caixa fica desabilitada com "ignorado pelo padrão X"), a lista de padrões ignorados ("Remover" e "Acrescentar padrão", que mostra o erro e não aplica expressão inválida) e "Voltar ao modo com área". O sugerido é o tamanho com mais textos que não são códigos de mobiliário (`LL1`, `MB2`), números ou letra solta. Nas linhas rotuladas aparece "Descartar rótulo" (com "nº N" quando o nome se repete) e, abaixo da tabela, "Rótulos descartados" com "Restaurar". Cada mudança refaz a extração; se a configuração for inválida (ex.: padrão ruim vindo do banco), o erro aparece no lugar da tabela e o painel segue utilizável para corrigir. Os casos de `revisar` do extrator aparecem no topo e as linhas ficam marcadas; itens da configuração que não valem mais para a planta (renomear de outra área, `manter_codigo` antigo, pinos de um código que sumiu) são listados e ficam de fora ao publicar.
4. **Nova revisão**: diferenças contra o que está no banco (novos, removidos com sucessor sugerido, códigos mantidos, nome e área alterados, pino deslocado). "Confirmar: é o mesmo ambiente" grava `manter_codigo` (o novo herda o código e os registros); "Desfazer" tira.
5. **Prova e publicar**: a prova (visão geral com todos os pinos, para baixar em PNG) e "Publicar", com barra de progresso: envia o PDF para `originais`, gera e envia `planta.webp`, `planta-hd.webp` e um recorte por ambiente para `plantas` (upsert) e chama `admin_publicar_revisao`. Erro em qualquer passo para tudo antes da RPC (o banco não muda) e mostra a mensagem. Depois, "Marcar como revisado" grava `status: revisado` e `revisao_humana` na configuração.

**Ajustar depois de publicar:** na lista de pavimentos (`/admin/obras/<slug>/planta`), "Ajustar ambientes e pinos de <pavimento>" aparece quando o pavimento já foi publicado pelo site. Abre `.../planta/<pavimento>?ajustar=1`, que baixa o PDF guardado em `originais`, lê a página e vai direto para a etapa 3, com a mesma revisão. Ali, "Adicionar pino" (na linha do ambiente, depois um clique na planta) põe um pino a mais; "Incluir ambiente sem rótulo" cria um ambiente novo; depois é seguir as etapas e publicar de novo (mesma revisão: substitui as imagens). Pavimentos que ainda só vieram dos scripts precisam de um envio do PDF pela etapa 1 antes.

A página da obra ganhou as seções "Planta (PDF)" e "Publicações da planta" (histórico: quando, pavimento, revisão, quem, PDF, número de ambientes e contagem de diferenças).

### Como as edições viram configuração

Tudo continua no formato do `obra.json`, em `obra_config.config`:

| Edição | Campo |
| --- | --- |
| Renomear ambiente rotulado | `renomear` (pavimento + nome na planta + área). Se o ambiente já existe no banco, `manter_codigo[<id novo calculado>] = <código atual>`: o código não muda. |
| Renomear ambiente sem rótulo, ou arrastar, acrescentar ou remover pino dele | a entrada dele em `ambientes_manuais`: `marcador` (primeiro pino) e, com mais de um pino, `marcadores` (lista com todos). Vale para as próximas revisões também. O `extrair_ambientes.py` lê `marcadores` igual ao site. |
| Ligar/desligar o modo nome, tamanho e padrões do painel "Rótulos sem área" | `rotulos_sem_area` `{tamanho, ignorar}` (nível da obra, vale para todos os pavimentos); "Voltar ao modo com área" grava `null` |
| Descartar / restaurar rótulo | `rotulos_descartados` `[{pavimento, nome_planta, numero}]` (`numero` nulo quando o nome aparece uma vez só); no modo nome, `renomear` usa a mesma chave com `numero` no lugar da área |
| Categoria de ambiente rotulado | `categorias[<nome na planta>]` (vale para todos os rótulos com esse nome) |
| Arrastar, acrescentar ("Adicionar pino") ou remover pino de ambiente rotulado | `marcadores_ajustados[<código>] = {revisao, marcadores}` (campo novo, só do site): vale só na revisão em que foi feito; numa revisão nova os pinos voltam a sair dos rótulos. A caixa do rótulo anda junto com o pino, para o recorte de detalhe acompanhar. |
| Incluir ambiente sem rótulo | `ambientes_manuais` |
| É o mesmo ambiente | `manter_codigo` |
| Publicação | `revisao`, `pavimentos[i]` (`pdf`, `pagina`, `revisao` e, se for o caso, `prancha`), `status: aguardando_revisao_humana` |

### Banco e arquivos (`20261112090000_admin_planta.sql`)

| Peça | Regra |
| --- | --- |
| Pasta `originais` (R2) | PDF de até 50 MB. Caminho `<obra_id>/<revisao>/<pavimento>/<sha256>.pdf`. O envio e a leitura passam por URLs assinadas pela Edge Function `armazenamento`, que confere se quem pede é admin; o registro fica na tabela `arquivo`. As políticas antigas de `storage.objects` foram removidas pela migration `20261128090000_remover_storage.sql`. |
| Pasta `plantas` (R2) | Participantes leem e o admin grava em `<obra_id>/...` de obra existente, sempre por URL assinada da `armazenamento` (matriz de permissões por pasta no banco, `arquivo`). Sem delete pelo site. |
| `publicacao_planta` | `id, obra_id, pavimento_id, revisao, publicado_por, publicado_em, pdf_path, pdf_sha256, pdf_nome, pagina, resumo` (diferenças e contagens). RLS ligada, sem grant: só pelas RPCs. |
| `admin_publicar_revisao(slug, p)` | Uma transação com o mesmo efeito do seed nos pavimentos enviados: upsert dos ambientes com `ativo = true` (na ordem da lista), `ativo = false` nos `ambientes_removidos` e em todo ambiente **dos pavimentos publicados** fora da lista (os outros pavimentos não mudam), ordem global renumerada (pavimento, depois a ordem dentro dele), planta de outra revisão do pavimento desativada, upsert de `planta` e `planta_detalhe` com os caminhos do contrato, uma linha em `publicacao_planta` por pavimento. Confere que o PDF e todas as imagens já estão no Storage (P0002), valida o payload (22023: pavimento desconhecido, revisão inválida, caminho do PDF diferente de `<obra_id>/<revisao>/<pavimento>/<sha256>.pdf`, ambiente sem detalhe ou sem pino, pino fora de 0–1, código repetido, código ao mesmo tempo na lista e nos removidos, pavimento sem ambientes, tamanhos não positivos) e, com `config`, grava `obra_config` (status volta para `aguardando_revisao_humana`) com trava otimista: `config_atualizada_em` tem de ser o carimbo atual, senão 40001 ("alterada por outra pessoa"). |
| `admin_editor_planta(slug)` | Obra, configuração (com o carimbo), pavimentos com a planta ativa e o último PDF guardado, e todos os ambientes (inclusive inativos). |
| `admin_listar_publicacoes(slug)` | Histórico, mais recente primeiro, com o nome de quem publicou. |

### Paridade com o Python

`app/src/modules/plantas/infra/pdf/paridade.node.test.ts` (Vitest em Node, pdf.js `legacy` e `@napi-rs/canvas`) lê os três PDFs com a configuração de `data/<slug>/obra.json` e confere contra os JSON gerados pelo PyMuPDF:

| | HTO (2 PDFs) | COFZ (1 PDF) | Tolerância |
| --- | --- | --- | --- |
| Ambientes (ids, nomes, categorias, áreas, pdf, revisão, nº de pinos, `revisar`) | 87 de 87 iguais | 19 de 19 iguais | exata |
| Pinos e caixas de rótulo (normalizado) | maior desvio 1·10⁻⁶ | 1·10⁻⁶ | 0,002 |
| Tamanho da página | igual (float32) | igual | exata |
| `recorte_pt` da planta e dos detalhes | maior desvio 0,001 pt | 0,002 pt | 0,5 pt |
| Largura/altura das imagens e escala | iguais | iguais | 1 px |
| `diferencas` e `ambientes_removidos` com a base = `ambientes.json` | iguais | iguais | exata |

Os desvios restantes são do arredondamento em 3 e 6 casas. Para chegar nisso:

- **Altura do texto.** O PyMuPDF usa o Ascent/Descent do `FontDescriptor` (ArialMT 1040/−325, Calibri 1026/−312); o pdf.js informa os da tabela `hhea` da fonte (0,905/−0,212). `metricasFonte.ts` lê os descritores direto dos bytes do PDF (inclusive em object streams compactados) e liga cada fonte do pdf.js pelo nome (`fontExtraProperties`). Sem descritor, vale a métrica do pdf.js, como no MuPDF.
- **Agrupamento em spans.** `spans.ts` refaz as regras do `stext-device` do MuPDF sobre os itens do pdf.js: mesma linha se a direção é a mesma, a linha de base está a menos de 0,8 × tamanho e o avanço fica abaixo de 0,8 × tamanho (espaço acima de 0,15); span novo quando muda fonte ou tamanho; caractere repetido no mesmo lugar ("negrito falso") ignorado; texto fora da página descartado.
- **Tamanho das imagens.** Mesmo arredondamento do pixmap do MuPDF (retângulo para fora), e o pixel 0 de cada imagem no mesmo lugar.

Diferença conhecida, sem efeito nos rótulos: o pdf.js troca os espaços reais por espaços sintéticos e descarta os das pontas de cada trecho. Nos spans que não são rótulo, isso muda o fim da caixa (espaço no fim) ou junta "CAU       A48586-1" de outro jeito. Nas três pranchas, 367 de 400, 413 de 453 e 407 de 445 spans saem com texto e caixa iguais (a 0,01 pt); todos os 106 pares nome/área usados pelo extrator saem iguais, na mesma ordem. As imagens não são comparadas pixel a pixel (renderizadores diferentes); o teste de renderização confere tamanho, desenho e máscara branca.

### WebP e pacote

As imagens saem do canvas em WebP (`toBlob('image/webp', 0,8)`; qualidade 80 como no Python). Quando o navegador não gera WebP (Safari devolve PNG), o encoder WASM `@jsquash/webp` entra no lugar; os bytes são conferidos (`RIFF....WEBP`) antes do envio. pdf.js, worker, fontes padrão, WASM, encoder e editor ficam só no pacote do admin: o manifesto de precache do Mini App não os inclui (teste em `e2e/admin.spec.ts`).

### Limitações

- Página com rotação e `UserUnit` seguem o viewport do pdf.js (as pranchas atuais não usam nenhum dos dois); PDFs com fontes CJK sem embutir não são suportados (o site não serve os CMaps do pdf.js).
- O processamento roda na aba: o HD (~4096 px) e um recorte por ambiente levam alguns segundos por pavimento no computador.
- `marcadores_ajustados` e `prancha`/`revisao` por pavimento são só do site; os scripts Python os ignoram.

### Aplicar num projeto

1. Migration `20261112090000_admin_planta.sql` (depois da `20261111170000_admin.sql`). Criava o bucket `originais` e as políticas (hoje no R2); não mexe em dados.
2. Deploy do app (o editor está no pacote do `/admin/`). Nenhuma variável nova.
3. Conferir com um admin: enviar o PDF atual de um pavimento já publicado, ver "Nenhuma diferença" na etapa 4, publicar e conferir no Mini App e em "Publicações da planta".

## Modelo 3D (fase 3)

O admin publica o modelo 3D de cada disciplina (sigla: ARQ, EST, HID…) pelo site, sem chave secreta: em Obra → "Modelos 3D" (`/admin/obras/<slug>/modelos`). Há duas formas de enviar:

- **IFC:** o arquivo é convertido em `.frag` neste navegador, num Web Worker (`IfcImporter` da That Open com o `web-ifc`, os mesmos do script `npm run modelos`). O IFC é lido em blocos de 1 MB direto do arquivo e não é enviado: só o `.frag` sobe. Há barra de progresso, botão de cancelar e "Baixar o .frag" para guardar o resultado.
- **`.frag` pronto:** um arquivo gerado no computador por `npm run modelos -- --obra <slug> --ifc <arquivo.ifc>` (ver `app/scripts/ifc_para_frag.mjs`). Serve para o IFC grande demais para a aba.

Sigla e revisão saem do nome no padrão `<obra>-<projeto>-<SIGLA>-<REV>` (ex.: `CE01-14PE01-ARQ-R06.ifc`) e podem ser corrigidas. Publicar uma sigla que já existe substitui o modelo no visualizador. "Retirar" tira a disciplina do visualizador: o arquivo fica no Storage e pode ser publicado de novo. Tudo vai para o histórico da página.

### Peças

| Peça | Onde |
| --- | --- |
| Migration | `supabase/migrations/20261112120000_admin_modelo.sql` |
| Regras e publicação | `app/src/modules/modelos/domain/modelos.ts` (sigla/revisão do nome, limite, conferência do `.frag`, hash, caminho, envio + RPC) |
| Conversão | `app/src/modules/modelos/infra/conversor.ts` e `conversor.worker.ts`; o `web-ifc.wasm` é servido em `/web-ifc/<versão>/` (plugin `wasmWebIfc` no `vite.config.ts`) |
| Tela | `app/src/modules/modelos/presentation/admin/ModelosObra.tsx` |
| Testes | `app/src/modules/modelos/infra/modelos.node.test.ts`, `app/src/modules/modelos/presentation/admin/ModelosObra.test.tsx`, `app/e2e/admin-modelo.spec.ts` (converte de verdade `e2e/fixtures/TESTE-01-EST-R01.ifc`, gerado por `e2e/fixtures/gerar_ifc_teste.py`, e envia o `ARQ.frag` da HTO), `tests/db/test_admin_modelo.py` |

### Banco e arquivos (`20261112120000_admin_modelo.sql`)

| Peça | Regra |
| --- | --- |
| Caminho na pasta `modelos` (R2) | `<obra_id>/<SIGLA>/<hash>.frag`, com o hash do conteúdo (16 primeiros hex do SHA-256, como o script). Um arquivo novo nunca sobrescreve o que os aparelhos já baixaram; o `hash` da tabela continua sendo a chave do cache no aparelho. O caminho antigo do script `publicar:modelos` (`<obra_id>/<SIGLA>.frag`) continua válido. |
| Políticas `modelos_admin_select/insert/update` | Só `privado.eh_admin()`, gravação só no padrão do caminho e em obra existente. Sem delete. A leitura dos participantes (`modelos_select`) não muda. |
| `publicacao_modelo` | Histórico: `acao` (`publicado` ou `retirado`), sigla, revisão, caminho, bytes, hash, `origem` (`ifc` ou `frag`), nome do arquivo, tamanho do IFC, quem e quando. RLS ligada, sem grant: só pelas RPCs. |
| `admin_registrar_modelo(p_slug, p)` | Confere sigla, revisão, hash, caminho, que o arquivo está confirmado em `arquivo` e que o tamanho bate com o registrado; faz upsert em `modelo` por (obra, sigla) e grava o histórico. |
| `admin_listar_modelos(p_slug)` | `{modelos, historico}` (histórico: os 100 mais recentes). |
| `admin_retirar_modelo(p_slug, p_sigla)` | Apaga a linha de `modelo` e grava `retirado` no histórico. |

### Limites

- **50 MB por arquivo:** limite de upload do Supabase no plano grátis. O site recusa um `.frag` maior antes de enviar. O ARQ da HTO tem 11,9 MB (IFC de 206 MB).
- **Memória da aba:** a conversão de um IFC muito grande pode ficar sem memória (o WASM tem teto de ~4 GB). Acima de 400 MB o site avisa; se falhar, a mensagem orienta a converter no computador e enviar o `.frag`.
- O conversor (worker de ~3,9 MB, quase todo o `web-ifc`) e o `web-ifc.wasm` (1,7 MB) só são baixados quando o admin converte, e ficam fora do precache do Mini App.

### Aplicar num projeto

1. Migration `20261112120000_admin_modelo.sql` (depois da `20261111150000_fase9_modelos.sql` e da `20261112090000_admin_planta.sql`). Só cria políticas, tabela e funções; não mexe em dados.
2. Deploy do app. Nenhuma variável nova.
3. Conferir com um admin: em HTO → "Modelos 3D", enviar `app/public/modelos/hto/ARQ.frag` com sigla ARQ e revisão R06, publicar e abrir o modelo no Mini App.

## Arquivar e excluir obra

Migration `supabase/migrations/20261112150000_admin_arquivar_excluir.sql`; Edge Function `supabase/functions/admin-excluir-obra/` (detalhes no `README.md` dela); testes `tests/db/test_admin_arquivar_excluir.py` e `admin-excluir-obra/handler_test.ts`.

| Ação | Faz | Não faz |
| --- | --- | --- |
| **Arquivar** (obra concluída) | Grava `obra.arquivada_em`/`arquivada_por`. `privado.eh_participante` e `eh_gestor` passam a dar false para a obra: ela some do Mini App (RLS de obra, registros, fotos, plantas, modelos e Storage) e ninguém registra, encerra, sobe foto, decide pedido nem gerencia participantes. Some de `obras_disponiveis`; `solicitar_acesso` recusa (22023); `sincronizar_acesso` a ignora; `vincular_obra` recusa (22023, o bot mostra a mensagem no tópico); `reivindicar_publicacoes` não pega itens dela; o `publish-outbox` não manda aviso de pedido de acesso dela. | Não apaga nada e é reversível. Não tira participantes. Não mexe no site de administração (a obra continua listada e editável). Admin que participa da obra também deixa de vê-la no Mini App. |
| **Desarquivar** | Limpa as duas colunas e põe as publicações pendentes da obra na fila na hora (o cron publica no minuto seguinte). Tudo volta como antes. | — |
| **Excluir** (irreversível) | Exige o nome exato da obra. Grava a auditoria em `obra_excluida` (quem, quando, contagens), apaga a obra e todas as linhas dela (registros, encerramentos, fotos, pendências, publicações no Telegram, pavimentos, ambientes, plantas e detalhes, publicações de planta e de modelo, modelos, configuração, participantes, pedidos de acesso, membros do grupo) numa transação; depois a Edge Function remove os arquivos `<obra_id>/...` dos buckets `fotos`, `plantas`, `originais` e `modelos`. | Não apaga usuários nem admins. Não apaga mensagens do Telegram. |

**Telegram:** as mensagens já postadas no tópico continuam no grupo nos dois casos (nada é apagado lá). Ao arquivar, os itens `pendente` da fila ficam parados (não são reivindicados) e saem quando a obra é desarquivada; os que já estavam `enviando` terminam normalmente. Ao excluir, os itens da fila são apagados com a obra e nunca saem.

**Exclusão em duas etapas:** a RPC apaga só o banco e a Edge Function remove os arquivos do R2 (pelo prefixo da obra) e chama `admin_registrar_limpeza`. Se a remoção falhar, a obra já está apagada, a resposta vem com `pendente: true` e a exclusão fica com `arquivos_erro` em `admin_listar_exclusoes`; basta repetir com a ação `limpar`.

**FKs sem cascata:** `registro → ambiente` e `planta_detalhe → ambiente` não apagam em cascata (de propósito: o ambiente não pode ser apagado com histórico). `admin_excluir_obra` apaga `registro` (que leva encerramentos, fotos e publicações) e `planta_detalhe` antes de `obra`; o resto sai pela cascata de `obra`. O teste `test_fks_dentro_da_obra_sem_cascata_sao_as_tratadas` falha se surgir outra FK sem cascata dentro da obra.

### RPCs

| RPC | Quem | Retorno |
| --- | --- | --- |
| `admin_arquivar_obra(p_slug text, p_arquivada boolean)` | admin | `{slug, arquivada_em}` (`null` ao desarquivar). Idempotente: arquivar de novo mantém data e autor. |
| `admin_listar_obras()` / `admin_obter_obra(p_slug)` | admin | Como antes, mais `arquivada_em` (por obra; em `admin_obter_obra`, dentro de `obra`). |
| `admin_resumo_obra(p_slug text)` | admin | `{registros, fotos, ambientes, pavimentos, plantas, modelos, participantes, publicacoes_telegram, arquivos: {fotos, plantas, originais, modelos}}` (arquivos: objetos em `storage.objects` com o prefixo `<obra_id>/`). |
| `admin_excluir_obra(p_slug text, p_confirmacao text)` | admin | `{exclusao_id, obra_id, resumo}`. Confirmação diferente do nome (comparação com `btrim`, maiúsculas contam): 22023 "Para excluir, digite exatamente o nome da obra: …". |
| `admin_listar_exclusoes()` | admin | Até 50, da mais recente: `[{id, obra_id, slug, nome, excluida_em, excluida_por_nome, resumo, arquivos_removidos_em, arquivos_removidos, arquivos_erro}]`. |
| `admin_exclusao_para_limpar(p_id uuid)` | service_role | `obra_id` da exclusão (P0002 se não existir). |
| `admin_registrar_limpeza(p_id uuid, p_removidos jsonb, p_erro text)` | service_role | Soma `p_removidos` ao que já foi removido; sem erro marca `arquivos_removidos_em` e limpa `arquivos_erro`, com erro grava `arquivos_erro`. |

Erros como nas outras RPCs: 28000 sem sessão, 42501 não admin, P0002 obra não encontrada, 22023 dado inválido.

### Edge Function `admin-excluir-obra`

`POST` com `Authorization: Bearer <access token do admin>`:

- `{"acao": "excluir", "slug": "...", "confirmacao": "<nome da obra>"}` → `200 {"ok": true, "exclusao_id", "obra_id", "resumo", "arquivos_removidos": {"fotos", "plantas", "originais", "modelos"}, "pendente": false}`.
- `{"acao": "limpar", "exclusao_id": "<uuid>"}` → a mesma resposta, sem `resumo`.
- Falha no R2 depois da exclusão: `200` com `"pendente": true, "erro": "<mensagem>"`.
- `400` corpo inválido ou confirmação que não confere (mensagem da RPC), `401` sem JWT ou JWT inválido, `403` não admin, `404` obra/exclusão não encontrada, `405` método, `500` erro interno.

Segredos: `SUPABASE_SECRET_KEY` (ou `SUPABASE_SERVICE_ROLE_KEY`), `SUPABASE_PUBLISHABLE_KEY` (ou `SUPABASE_ANON_KEY`, já injetada) e `ALLOWED_ORIGINS`.

### Aplicar num projeto

1. Migration `20261112150000_admin_arquivar_excluir.sql` (depois da `20261112120000_admin_modelo.sql`). Acrescenta duas colunas em `obra` (nulas: nenhuma obra fica arquivada), a tabela `obra_excluida` e as funções; não mexe em dados.
2. `supabase functions deploy admin-excluir-obra` (o `verify_jwt = false` vem do `supabase/config.toml`).
3. Segredos: `supabase secrets set SUPABASE_SECRET_KEY=...` (se ainda não existir) e, se o projeto usa as chaves novas, `SUPABASE_PUBLISHABLE_KEY=...`; `ALLOWED_ORIGINS` precisa incluir o domínio do site (o mesmo da `admin-sessao`).
4. Redeploy de `bot-webhook` (mostra no tópico a mensagem de obra arquivada) e `publish-outbox` (sem aviso de pedido de obra arquivada), **depois** da migration: o `publish-outbox` novo filtra pela coluna `arquivada_em`.

## Etapas e organização

Contrato: `docs/contrato-etapas.md`. O campus é implantado em etapas; cada etapa agrupa obras e tem um grupo do Telegram, com um tópico por obra. O app passou a se chamar **Fiscal Bot**.

### Banco e arquivos (`20261112180000_etapas.sql`)

- `etapa` (slug, nome, ordem, grupo do Telegram, arquivada) e `obra.etapa_id` obrigatório. A migration cria a "2ª ETAPA" (`2a-etapa`) e põe nela todas as obras existentes; se as obras vinculadas usavam um grupo só, a etapa herda esse grupo.
- Obra "ativa" passou a ser obra não arquivada **e** etapa não arquivada: arquivar a etapa tira todas as obras dela do Mini App e para as publicações, sem mexer no arquivamento de cada obra. Desarquivar recoloca na fila o que ficou pendente.
- `organizacao` (linha única: nome e logo) e pasta `organizacao` do R2 (1 MB, PNG/JPEG/WebP; só admin grava, por URL assinada). Leitura pela RPC `organizacao()`, aberta também para `anon`.
- RPCs do site: `admin_listar_etapas`, `admin_salvar_etapa`, `admin_arquivar_etapa`, `admin_desvincular_etapa`, `admin_resumo_etapa`, `admin_excluir_etapa` (confirmação = nome da etapa; uma linha em `obra_excluida` por obra, com `etapa_nome`) e `admin_salvar_organizacao`. `admin_salvar_obra` recebe `etapa_id` (obrigatório ao criar; ao mover para etapa de outro grupo, o tópico da obra é desvinculado).
- RPC do bot: `vincular_etapa(slug, chat, título)`; `vincular_obra` agora exige que a etapa da obra esteja vinculada ao mesmo grupo.

### Telegram

1. No grupo da etapa, um admin do grupo envia `/vincular_etapa <slug da etapa>` (ex.: `/vincular_etapa 2a-etapa`).
2. Em cada tópico, `/vincular_obra <slug da obra>`, como antes. Obra de outra etapa ou etapa sem grupo: o bot recusa e explica.
3. Para trocar o grupo de uma etapa: "Desvincular grupo" na página da etapa e `/vincular_etapa` no grupo novo (as obras precisam ser vinculadas de novo nos tópicos).

### Site

`/` lista as etapas com as obras de cada uma; `/etapas/<slug>` edita nome e ordem, mostra o grupo, arquiva e exclui (alerta com as obras e contagens, confirmação digitando o nome); `/organizacao` troca o nome da OM e o logo. A exclusão da etapa passa pela Edge Function `admin-excluir-obra` (ação `excluir_etapa`), que limpa o Storage de cada obra; o que sobrar aparece em "Obras excluídas" com "Tentar de novo".

### Aplicar num projeto

1. Aplicar a migration `20261112180000_etapas.sql` (criava o bucket `organizacao`, hoje a pasta no R2).
2. Publicar `bot-webhook`, `publish-outbox` e `admin-excluir-obra`.
3. Reconfigurar os comandos do bot (a ação de configuração do `bot-webhook`, como na fase 6), para `/vincular_etapa` aparecer no menu dos admins de grupo.
4. No BotFather, trocar o nome do bot e do Mini App para Fiscal Bot (opcional, só exibição).
5. No site, `/admin/organizacao`: enviar o logo; no grupo da 2ª etapa, `/vincular_etapa 2a-etapa` (se a etapa não herdou o grupo).

## Boletim: cadastro da etapa e pessoas

Contrato: `docs/contrato-boletim.md` (parte 1, banco e site). Os dados abaixo alimentam o Boletim de Acompanhamento Diário (geração e emissão na seção seguinte). As RPCs são as `admin_*` do contrato (`admin_obter_etapa`, `admin_salvar_etapa`, `admin_salvar_aditivo`, `admin_remover_aditivo`, `admin_definir_responsaveis`, `admin_listar_pessoas`, `admin_definir_nome_exibicao`); no site, o `RepositorioAdmin` ganhou os métodos de mesmo nome (`obterEtapa`, `salvarAditivo`, ...), com a fixture reproduzindo as validações, o `prazo` e o `faltando`.

- **Pessoas** (`/pessoas`, entre "Etapas" e "Organização"): tabela com o nome de exibição (campo + Salvar na própria linha; aparece em maiúsculas enquanto se digita), o nome do Telegram, o @username, as obras com o papel e o selo "admin". A busca acha por qualquer um dos nomes. Sem nome de exibição, vale o do Telegram ("usa o nome do Telegram"); o campo vazio tira o nome.
- **Etapa** (`/nova-etapa` e `/etapas/<slug>`): o mesmo formulário, em três seções.
  - *Identificação*: nome, slug, ordem e **sigla**, com a prévia "Número do boletim: BA2/261111/COFZ" (data de hoje e nome da OM).
  - *Localização*: endereço; latitude e longitude (colar "−3.7610, −38.5297" em qualquer dos dois campos preenche os dois), com mapa de prévia (`iframe` do OpenStreetMap, sem chave de API) e o link "abrir no mapa"; fuso horário (rótulos como "Fortaleza (UTC−3)"); estação meteorológica e reserva (seletores com a lista fixa das 11 estações do Observatório de Riscos Climáticos de Fortaleza, campos `estacao`/`estacao_reserva`; na criação, Montese `8836` e Benfica `9281`; desde a parte 3 do contrato, no lugar das estações do INMET); horário de emissão.
  - *Dados do contrato*: obra/serviço, local, contratante, contrato, contratada, CNPJ (com máscara), OS (número e data), vigência, valor original (R$ com máscara) e área construída.
  - Na criação, sigla, latitude, longitude e fuso são obrigatórios. Na edição, só os campos alterados são enviados (campo esvaziado apaga; a sigla não pode ser apagada).
- Na página da etapa, além do formulário: o aviso **"Faltam para o boletim: …"** (a partir de `faltando`), **Responsáveis** (escolher pessoas, função, subir/descer, remover; mostra o nome de exibição) e **Aditivos** (tabela, adicionar, editar, remover; mostra término original, prazo dos aditivos, término atual e valor atual). Aditivo com prazo ou valor negativo é supressão.
- **Etapas** (`/`): cada etapa mostra a sigla e, se `faltando > 0`, o selo "cadastro incompleto".
- **Organização** (`/organizacao`): "Linhas do cabeçalho do boletim" (até 4 linhas, adicionar/remover/reordenar), com prévia do cabeçalho (logo, linhas e nome da OM).

Formatos de exibição: datas `dd/mm/aaaa`, valores `R$ 79.499.000,00`, área `86.102,17 m²`, coordenadas com 4 casas e vírgula decimal (`app/src/admin/formato.ts`).

Mapa: o site não define Content-Security-Policy (`vercel.json`, `index.html` e `admin.html` não têm), então o `iframe` de `https://www.openstreetmap.org` funciona sem ajuste. Se uma CSP for adicionada, incluir `frame-src https://www.openstreetmap.org`.

## Boletim: geração, emissão e envio

Contrato: `docs/contrato-boletim.md` (parte 3). O banco agenda e guarda (`boletim_emissao`, `boletim`, migration `20261114120000_boletim_emissao.sql`); o PDF sai de duas funções da Vercel no mesmo projeto do app; o `publish-outbox` envia o PDF ao grupo da etapa.

- **Gerador** (`app/api/gerar-boletim.ts`, POST com `x-segredo-interno`): chamado por `privado.disparar_gerador()` (pg_cron a cada 5 min e pedidos do site). Responde 202 e, em segundo plano, reivindica até 2 pedidos (`reivindicar_emissoes`) e, para cada um: `boletim_snapshot`, cópia do clima, fotos (bucket `fotos`, reduzidas a 1000 px, JPEG 75%), logo, HTML (`app/servidor/boletim/template.ts`, layout da prévia v2), PDF no Chromium, envio de `<etapa_id>/<número sem barras>.pdf` e `...-clima.png` ao bucket `boletins` e `concluir_emissao`. Erro → `falhar_emissao` (nova tentativa em 5, 10, 20… min; depois de 8, "falhou").
- **Clima**: imagem da linha da estação (principal; reserva se a leitura tiver mais de 3 h ou a linha não existir) na tabela "Últimas 24 horas" de `https://observatorio.fortaleza.ce.gov.br/riscos-climaticos/estacoes-meteorologicas`, com a legenda da fonte, da hora da leitura e da cópia. Sem nenhuma, "Dados meteorológicos indisponíveis (Observatório de Fortaleza)". Como a tabela cobre só as 24 h até a cópia, o clima entra no boletim do dia (ou do dia anterior até as 6 h); retificação de dia antigo sai sem clima.
- **Prévia** (`app/api/previa-boletim.ts`, GET `?etapa=<slug>&data=AAAA-MM-DD` com o JWT do admin): confere `sou_admin`, lê `admin_boletim_snapshot` e devolve o PDF com a marca "PRÉVIA — sem número", sem gravar nada.
- **Site** (página da etapa, seção **Boletins**): boletins emitidos (número, data, emitido em, por — "automático" quando foi o agendamento —, situação no Telegram e "Abrir PDF" por URL assinada de 5 min do bucket `boletins`), pedidos não emitidos (na fila, gerando, falhou, com tentativas e erro; a lista se atualiza a cada 10 s enquanto houver pedido em andamento), "Pré-visualizar" e "Emitir agora" / "Emitir retificação" para uma data até hoje (no fuso da etapa), com confirmação que mostra o número (`-R<n>` na retificação) e se o PDF vai ao grupo do Telegram. `RepositorioAdmin`: `listarBoletins`, `pedirEmissao`, `urlPdfBoletim`, `previaBoletim` (Supabase e fixture; na fixture a 2ª etapa tem três boletins e um pedido que falhou, e a prévia é um PDF mínimo).
- **Configuração**: na Vercel, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` e `R2_BUCKET` (sem `VITE_`; o servidor lê e grava as fotos, o logo e os PDFs no R2 e registra cada arquivo gravado em `arquivo`); `app/vercel.json` dá 2 GB e 300 s ao gerador (90 s à prévia), leva o Chromium do `@sparticuz/chromium` e tira `/api/*` das reescritas do SPA. No Vault, `url_gerador_boletim` = `https://<domínio do app>/api/gerar-boletim`. Como configurar e testar: `app/README.md` ("Gerador do boletim").

## Realidade aumentada (QR)

Página `/admin/obras/<slug>/ra` (link "Realidade aumentada" na página da obra, ao lado de "Modelos 3D"). Cadastra a posição do QR de cada ambiente e imprime a folha A4 que o Mini App lê para alinhar o modelo 3D com a obra. Contrato de dados em `docs/contrato-ra.md`; código em `app/src/modules/ra/presentation/admin/` e `app/src/modules/ra/domain/` (`qr.ts`, `geometria.ts`).

**Pré-requisito:** a obra precisa ter a geometria dos ambientes (`scripts/gerar_geometria.py --obra <slug>` e aplicar o seed). Sem ela a página mostra "Esta obra ainda não tem a geometria dos ambientes…".

**Configuração:** o link do QR usa `VITE_TELEGRAM_BOT` (o mesmo do Login Widget) e `VITE_TELEGRAM_APP` (nome curto do Mini App no BotFather; padrão `fiscalcofz`). O conteúdo é `https://t.me/<bot>/<app>?startapp=amb_<slug>_<codigo>`. Ver `app/.env.example`.

### Passo a passo

1. Abra a página da obra e clique em "Realidade aumentada". Os ambientes aparecem por pavimento, com a marca "Com QR" ou "Sem QR".
2. Clique em "Abrir" no ambiente. O desenho mostra o contorno visto de cima (x para a direita, z para baixo), com os cantos numerados a partir de 1 e o comprimento de cada parede (a parede *n* vai do canto *n* ao canto *n+1*).
3. Escolha a **parede** onde o QR será fixado e informe a **distância** em metros a partir do canto inicial da parede (entre 0 e o comprimento dela), a **altura** do centro do QR acima do piso (padrão 1,50 m; entre 0 e 5 m) e o **lado** do QR em centímetros (padrão 15 cm; entre 5 e 100 cm). A marca vermelha no desenho acompanha o formulário. O lado é gravado em metros e se refere ao quadrado do QR, sem a margem branca.
4. Clique em "Salvar". "Remover QR" (com confirmação) apaga o cadastro.
5. Com o QR salvo, clique em "Imprimir" (o botão só fica ativo quando o formulário bate com o que está salvo).

### Impressão

- A folha é A4 (`@page { size: A4; margin: 0 }`); o resto da página some na impressão. Na janela de impressão do navegador, escolha **escala 100% / tamanho real** e desligue "ajustar à página" e cabeçalhos e rodapés.
- Confira a **régua de 10 cm** impressa ao lado do QR: se não medir 10 cm, a escala está errada e o alinhamento da RA fica errado.
- Lados acima de 15 cm não cabem numa folha A4 com a margem branca (a tela avisa).
- Fixe a folha na parede indicada, na distância e na altura da instrução impressa ("Fixar na parede *n*, a *d* m do canto *n*, com o centro a *h* m do piso. Bordas no prumo."), virada para dentro do ambiente.

### Peças

| Peça | Onde |
| --- | --- |
| RPCs | `admin_listar_ra(p_obra)`, `admin_definir_qr(p_ambiente, p_parede, p_distancia_m, p_altura_m, p_lado_m)`, `admin_remover_qr(p_ambiente)` |
| Repositório | `listarRA`, `definirQr`, `removerQr` (`dados/`; a fixture traz dois ambientes da HTO com geometria, um deles com QR) |
| Testes | `app/src/modules/ra/domain/*.test.ts`, `app/src/modules/ra/presentation/admin/RaObra.test.tsx` |

## Central de modelos

Admin › Modelos (contrato: `docs/contrato-central-modelos.md`). Só no site, só para administradores.

| Peça | Onde |
| --- | --- |
| Rota | `/modelos` lista as obras (`admin_central_obras`); `/modelos/:slug` abre a central da obra (carregada sob demanda); `/obras/:slug/modelos` redireciona para o painel Gestão |
| Motor | That Open (three + `@thatopen/fragments`), no chunk `motor-3d`, carregado sob demanda e fora do precache |
| Painéis | Itens e Filtro (por atributo e por pset), Propriedades, Cortes (com preenchimento), Medições, Gestão de modelos e documentos, Issues |
| Vistas | Planta, elevações (pelo norte do projeto), 3D, caminhar e minimapa; vistas salvas guardam câmera, cortes, visibilidade e modo de cor |
| Captura | Botão "Captura" da barra superior baixa a vista atual em PNG |
| Documentos | Pasta `documentos` do R2 (`<obra_id>/<serie>/<sha256>.<ext>`); RPCs `admin_listar_documentos`, `admin_registrar_documento`, `admin_vincular_documento`, `admin_retirar_documento`, `admin_historico_documento`; vínculos por GlobalId (pavimento ou elemento); vínculos órfãos (GlobalId ausente na revisão nova do modelo) aparecem na Gestão |
| Testes | vitest em `app/src/modules/modelos`, `documentos` e `issues`; e2e `app/e2e/central-modelos.spec.ts` e `central-issues.spec.ts`; pytest `tests/db/test_documentos.py`, `test_issues.py`, `test_admin_modelo.py`, `test_arquivo.py` |

## Issues da Central de modelos

Admin › Modelos › obra › aba Issues (contrato: `docs/contrato-central-modelos.md` §5.2). Só no site, só para administradores; o responsável é um administrador.

| Peça | Onde |
| --- | --- |
| Banco | Migration `20261129090000_issues.sql`: tabelas `issue`, `issue_vista`, `issue_comentario` (RLS sem acesso direto); RPCs `admin_listar_issues`, `admin_salvar_issue`, `admin_comentar_issue`, `admin_salvar_vista_issue`, `admin_importar_bcf`; `admin_central_obras` conta as abertas e em andamento |
| Arquivos | Pasta `issues` do R2 (PNG, até 5 MB): `<obra_id>/<issue_id>/<vista_id>.png`; entra na exclusão de obra e na varredura de órfãos |
| App | `app/src/modules/issues/` (domínio, BCF, porta, adaptadores, painel); motor 3D: `vistaAtual`, `aplicarVista`, `capturar`, `marcadores`, `origemCena` |
| Fluxo | "Nova issue" captura a vista atual; abrir a issue restaura a vista; marcadores laranja no 3D para abertas e em andamento (botão de bandeira na barra liga e desliga); BCF 2.1/3.0 para importar e exportar (reimportar o mesmo arquivo atualiza, não duplica) |
| Testes | `tests/db/test_issues.py`, `app/src/modules/issues/**/*.test.ts(x)`, `CentralIssues.test.tsx`, e2e `app/e2e/central-issues.spec.ts` |

## Erros do cliente

Erros do Mini App e do site admin ficam na tabela `public.erro_cliente` (migration `20261125090000_erro_cliente.sql`; contrato em `docs/contrato-erros-orfaos.md`, Parte A), sem serviço externo. A lista está em `/admin/erros` (link "Manutenção" no menu, aba "Erros"): quando, app, versão, rota, usuário e mensagem; clicar na mensagem mostra a pilha, o contexto e o navegador.

## Arquivos órfãos no R2 (simulação)

Migration `20261125100000_orfaos_storage.sql` (contrato: `docs/contrato-erros-orfaos.md`, Parte B). Todo dia às 03:17 UTC o `pg_cron` roda `privado.varrer_orfaos_storage()`, que grava em `public.orfao_storage` os arquivos confirmados na tabela `arquivo` (pastas `fotos`, `plantas`, `originais`, `modelos`, `boletins`, `organizacao`, `relatorios`, `documentos` e `issues`) que não aparecem em nenhuma coluna de caminho e foram criados há mais de 7 dias (`origem = 'sem_referencia'`). A coluna `origem` também admite `sem_registro`: objeto que está no R2 mas não tem linha em `arquivo`, gravado só pela rotina `manutencao` da Edge Function `armazenamento` (o banco não enxerga o R2). **A varredura não apaga nada**; a remoção é feita pela `manutencao`.

- **Como conferir no site:** `/admin/erros` (menu "Manutenção"), aba "Arquivos órfãos": resumo por pasta (quantidade e tamanho) e os 100 maiores.
- **Como conferir no SQL:** `select public.admin_resumo_orfaos();` (como admin) ou, como superusuário, `select * from public.orfao_storage order by tamanho desc nulls last;`. Para forçar a varredura agora: `select privado.varrer_orfaos_storage();`.
- **Mapeamento:** `fotos` = `foto.storage_path`; `plantas` = `planta.imagem_path`, `planta.imagem_hd_path`, `planta_detalhe.imagem_path`; `originais` = `publicacao_planta.pdf_path`; `modelos` = `modelo.caminho` e `publicacao_modelo.caminho`; `boletins` = `boletim.pdf_path` e a imagem `<etapa_id>/<numero sem barras>-clima.png`; `organizacao` = `organizacao.logo_path`. Em `relatorios` (sem coluna) só é órfão o objeto cuja primeira pasta é um uuid de obra/etapa que não existe mais; o resto conta como referenciado.
- Um arquivo que ganha referência (ou some do R2) sai da lista na varredura seguinte. Os 7 dias de carência cobrem o intervalo entre o envio e o registro no banco.

- **Captura:** `app/src/util/erros.ts` (`registrarErro`, `instalarCapturaGlobal`) pega `error` e `unhandledrejection` da janela; o `ErrorBoundary` (`app/src/components/`) mostra "Algo deu errado" com "Recarregar" e registra o erro com o `componentStack`. Os dois estão ligados em `app/src/main.tsx` e `app/src/admin/main.tsx`.
- **Envio:** RPC `registrar_erro_cliente` (só `authenticated`; sem sessão ignora em silêncio; 20 registros por usuário por minuto; textos cortados em mensagem 1.000, pilha 8.000, rota 300, versão 50 e agente 300 caracteres; contexto acima de 4 KB vira `null`). No cliente, a mesma mensagem não é reenviada em 60 s e há no máximo 10 envios por carregamento. Com `VITE_DADOS=fixture` ou sem sessão só sai `console.error`.
- **Leitura:** RPC `admin_listar_erros_cliente(p_limite)` e RLS só para admin; a tabela não aceita insert, update nem delete direto.
- **Retenção:** `cron.schedule` diário (`limpar-erro-cliente`, 03:30 UTC) apaga registros com mais de 90 dias.
- **Testes:** `tests/db/test_erro_cliente.py`, `app/src/util/erros.test.ts`, `app/src/components/ErrorBoundary.test.tsx`, `app/src/admin/AdminApp.test.tsx`.
