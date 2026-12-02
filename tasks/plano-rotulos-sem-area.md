# Plantas sem área nos rótulos (modo "nome")

Motivo: a prancha CE01-11PE02-ARQ-DE008-R08 (Rancho, planta de leiaute) não tem `A=xx m²`; o extrator
pareia nome + área e, sem área, não acha nenhum ambiente. Decisões do usuário (02/12/2026):

- Adaptar o extrator (Python e port do site, com paridade).
- Nome repetido: **sempre separar** (cada rótulo vira um ambiente, numerado pela posição).
- Filtro dos textos: configuração `rotulos_sem_area` no `obra.json`/`obra_config`, com painel no site.
- A obra do Rancho será cadastrada pelo usuário no site; o PDF não entra no Git (testes sintéticos).

## Contrato

### Configuração (nível da obra, opcional)

```json
"rotulos_sem_area": {
  "tamanho": 5.5,
  "ignorar": ["(?:[A-Z]{1,3}\\d[\\w-]*\\s*)+", "[\\d.,]+%?", ".", "GRELHAS"]
},
"rotulos_descartados": [{"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": 2}]
```

- `rotulos_sem_area` ausente ou `null`: comportamento atual (modo área), sem nenhuma mudança de saída.
- Presente: modo nome em **todos** os pavimentos da obra.
- `tamanho`: número > 0 (pt). Tolerância: |size − tamanho| ≤ 0,05.
- `ignorar`: lista de expressões regulares aplicadas ao texto inteiro (Python `re.fullmatch`;
  TS `new RegExp('^(?:' + p + ')$', 'u')`). Padrão inválido → erro de validação da obra.
  Usar só sintaxe comum aos dois (classes, grupos `(?:)`, quantificadores, `\d \w \s`).
- `rotulos_descartados`: rótulos que não são ambiente (ex.: o segundo rótulo do mesmo cômodo).
  `numero` é `null` quando o nome aparece uma vez só. Entrada sem rótulo correspondente → erro
  (como `renomear`). Só vale no modo nome.
- `renomear` no modo nome: a chave é `(pavimento, nome_planta, numero)`; o campo `numero` é
  opcional (`null` = nome único). `area_m2` da entrada é ignorado no modo nome.

### Seleção dos rótulos (modo nome), por pavimento

1. Prancha do pavimento: `pavimento.prancha` se houver, senão `obra.prancha`.
2. Candidatos: spans com `direction == [1, 0]`, |size − tamanho| ≤ 0,05, centro do bbox dentro de
   `recorte_edificio` e fora de toda máscara (coordenadas normalizadas: x/largura, y/altura;
   limites inclusivos no recorte, exclusivos na máscara: dentro de máscara se x0 ≤ cx ≤ x1 e
   y0 ≤ cy ≤ y1), texto não casando nenhum padrão de `ignorar`.
3. Duplicatas exatas (mesmo texto e os 4 valores do bbox a ≤ 1 pt) contam uma vez (fica a primeira).
4. Ordem de posição: ordenar por y do topo (bbox[1]); formar linhas: um rótulo entra na linha
   corrente se bbox[1] − (bbox[1] do primeiro da linha) ≤ 2 pt; dentro da linha, por bbox[0].
5. Para cada `nome_planta` com n > 1 rótulos: `numero` = 1..n nessa ordem; com n = 1, `numero = null`.
6. Aplicar `rotulos_descartados` (pela chave pavimento + nome_planta + numero).
7. Ambiente de cada rótulo restante: `nome_planta` = texto, `area_m2 = null`,
   `numero_rotulo` = numero (campo novo, só no modo nome), categoria e `nome_operacional` pelas
   regras atuais (`nomes_fixos`, `categorias`); `renomear` pela chave do modo nome.
   Marcador igual ao modo área, usando só o bbox do nome: x = centro_x/largura, y = topo/altura,
   `rotulo_bbox` = bbox do nome normalizado (6 casas).
8. Nome repetido entre os restantes não renomeados (2 ou mais): `nome_operacional` recebe
   " <numero>" (o número original, para o código não mudar quando outro rótulo for descartado).
   Se sobrar um só, sem sufixo. Se o slug do nome provisório já estiver ocupado (por um rótulo não
   provisório do pavimento ou por um provisório anterior na ordem de posição — ex.: "BHO. PCD" nº 2
   e o rótulo "BHO. PCD 2"), acrescentar letra: "2b", "2c"..., com o item de `revisar`
   `{"pavimento", "motivo": "nome provisório coincide com o de outro rótulo; letra acrescentada",
   "nome"}` (antes dos itens de nomes repetidos). A extração nunca falha por isso. A mesma regra vale no modo área (numeração pela área), corrigindo
   a prancha DE014 do Rancho, que parava com `ids duplicados: ['terreo-bho-pcd-2']`.
9. `revisar`, por nome com 2+ rótulos restantes: `{"pavimento", "motivo": "mesmo nome em vários
   rótulos (planta sem área); numerados pela posição", "nomes": [...]}`; nomes definidos na
   configuração: motivo "... ; nomes definidos na configuração". No modo nome **não** sai
   "área marcada como 'Não incluso'". Pavimento sem nenhum rótulo selecionado:
   `{"pavimento", "motivo": "nenhum rótulo de ambiente com o tamanho e o filtro configurados"}`.
10. Manuais, ids, `manter_codigo`, ordenação, base e diferenças: como hoje.

### Revisão no nome do arquivo

`-(R\d+)` antes de `.pdf`, aceitando sufixo de cópia: `-R08_1.pdf`, `-R08 (1).pdf`, `-R08-1.pdf`
→ R08. Regex: `-(R\d+)(?:[_ -]\(?\d+\)?)?\.pdf$` (i). Python e TS.

## Partes

1. Python: `scripts/extrair_ambientes.py` (validação + extração), `tests/test_ambientes.py`,
   `scripts/README.md`.
2. TS: `extrair.ts`, `tipos.ts`, `editor.ts` (renomear e descartar pela chave do modo nome),
   testes de domínio espelhando os casos do Python.
3. Site: painel "Rótulos sem área" na etapa Ambientes, botão "Descartar rótulo", `docs/admin.md`.
