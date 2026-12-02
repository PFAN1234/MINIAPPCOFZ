"""Modo "nome" do extrator (plantas sem ``A=xx m²``), com spans sintéticos."""
import copy
import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("extrair_ambientes", ROOT / "scripts/extrair_ambientes.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

W, H = 1000.0, 1000.0
TAM = 5.5
CONFIG = {"tamanho": TAM, "ignorar": [r"[\d.,]+%?", "GRELHAS"]}
PRANCHA = {"recorte_edificio": [0.1, 0.1, 0.9, 0.9], "mascaras": [{"retangulo": [0.4, 0.4, 0.6, 0.6]}]}


def span(texto, x, y, size=TAM, direcao=(1.0, 0.0)):
    """Span de 40 x 6 pt com canto (x, y)."""
    return {"text": texto, "bbox": [x, y, x + 40, y + 6], "size": size, "direction": list(direcao)}


def obra(spans_por_pav=None, **extra):
    o = {
        "slug": "teste", "nome": "Teste", "status": "aguardando_revisao_humana", "revisao": "R08",
        "pasta_pdf": "pdf", "prancha": copy.deepcopy(PRANCHA),
        "pavimentos": [{"codigo": "terreo", "nome": "Térreo", "pdf": "A-R08.pdf", "ordem": 1}],
        "rotulos_sem_area": copy.deepcopy(CONFIG),
    }
    o.update(extra)
    return o


def rodar(spans, **extra):
    o = obra(**extra)
    mod.validar_obra(o)
    return mod.extrair(o, {"terreo": {"largura": W, "altura": H, "spans": spans}})


def nomes(res):
    return [a["nome_operacional"] for a in res["ambientes"]]


# --- seleção ---------------------------------------------------------------

def test_selecao_por_tamanho_recorte_mascara_e_ignorar():
    spans = [
        span("SALA", 200, 200),
        span("TAMANHO ERRADO", 300, 200, size=8),
        span("TAMANHO NA TOLERANCIA", 300, 300, size=TAM + 0.04),
        span("TAMANHO FORA", 300, 350, size=TAM + 0.06),
        span("VERTICAL", 700, 200, direcao=(0.0, -1.0)),
        span("FORA DO RECORTE", 20, 200),
        span("DENTRO DA MASCARA", 450, 450),
        span("12,5%", 200, 300),
        span("GRELHAS", 200, 400),
        span("COPA", 700, 700),
    ]
    sel = mod.selecionar_rotulos_nome(spans, W, H, PRANCHA, CONFIG)
    assert [r["span"]["text"] for r in sel] == ["SALA", "TAMANHO NA TOLERANCIA", "COPA"]


def test_ignorar_usa_texto_inteiro():
    spans = [span("GRELHAS DO TETO", 200, 200), span("GRELHAS", 200, 300)]
    sel = mod.selecionar_rotulos_nome(spans, W, H, PRANCHA, CONFIG)
    assert [r["span"]["text"] for r in sel] == ["GRELHAS DO TETO"]


def test_limites_do_recorte_inclusivos_e_mascara_inclusiva():
    # centro exatamente em x = 0.1 (recorte) e na borda da máscara (0.4, 0.5)
    na_borda_recorte = {"text": "A", "bbox": [80, 200, 120, 206], "size": TAM, "direction": [1, 0]}
    na_borda_mascara = {"text": "B", "bbox": [380, 497, 420, 503], "size": TAM, "direction": [1, 0]}
    sel = mod.selecionar_rotulos_nome([na_borda_recorte, na_borda_mascara], W, H, PRANCHA, CONFIG)
    assert [r["span"]["text"] for r in sel] == ["A"]


def test_duplicata_exata_conta_uma_vez():
    spans = [span("SALA", 200, 200), span("SALA", 200.8, 200.5), span("SALA", 200, 203)]
    sel = mod.selecionar_rotulos_nome(spans, W, H, PRANCHA, CONFIG)
    # a terceira está a 3 pt: é outro rótulo
    assert len(sel) == 2
    assert sel[0]["span"]["bbox"][0] == 200 and sel[0]["numero"] == 1


def test_ordem_por_linhas_com_tolerancia_de_2pt():
    # topos a 1 pt de diferença e x invertido: mesma linha, vale o x
    spans = [span("B", 300, 201), span("A", 200, 200), span("C", 250, 300)]
    sel = mod.selecionar_rotulos_nome(spans, W, H, PRANCHA, CONFIG)
    assert [r["span"]["text"] for r in sel] == ["A", "B", "C"]
    # 3 pt de diferença: linhas distintas, vale o topo
    spans = [span("B", 300, 203), span("A", 200, 200.0 + 0), span("Z", 100, 200)]
    sel = mod.selecionar_rotulos_nome(spans, W, H, PRANCHA, CONFIG)
    assert [r["span"]["text"] for r in sel] == ["Z", "A", "B"]
    spans = [span("B", 100, 203), span("A", 300, 200)]
    sel = mod.selecionar_rotulos_nome(spans, W, H, PRANCHA, CONFIG)
    assert [r["span"]["text"] for r in sel] == ["A", "B"]


def test_numeracao_pela_posicao():
    spans = [span("RECEBIMENTO", 300, 300), span("RECEBIMENTO", 200, 200), span("COPA", 200, 700)]
    sel = mod.selecionar_rotulos_nome(spans, W, H, PRANCHA, CONFIG)
    assert [(r["span"]["text"], r["numero"]) for r in sel] == [
        ("RECEBIMENTO", 1), ("RECEBIMENTO", 2), ("COPA", None)]


# --- extração --------------------------------------------------------------

def test_ambientes_do_modo_nome():
    spans = [span("COPA", 200, 700), span("RECEBIMENTO", 200, 200), span("RECEBIMENTO", 300, 300)]
    res = rodar(spans)
    assert nomes(res) == ["Copa", "Recebimento 1", "Recebimento 2"]
    copa = res["ambientes"][0]
    assert copa["area_m2"] is None and copa["numero_rotulo"] is None
    assert copa["categoria"] == "servico"
    assert copa["marcadores"] == [{"x": 0.22, "y": 0.7,
                                   "rotulo_bbox": [0.2, 0.7, 0.24, 0.706]}]
    assert [a["numero_rotulo"] for a in res["ambientes"][1:]] == [1, 2]
    assert [a["id"] for a in res["ambientes"]] == ["terreo-copa", "terreo-recebimento-1", "terreo-recebimento-2"]
    assert not any("Não incluso" in r["motivo"] for r in res["revisar"])
    assert res["revisar"] == [{"pavimento": "terreo", "nomes": ["Recebimento 1", "Recebimento 2"],
                               "motivo": "mesmo nome em vários rótulos (planta sem área); numerados pela posição"}]


def test_modo_area_nao_ganha_numero_rotulo():
    spans = [span("COPA", 200, 700), {"text": "A= 10,00 m²", "bbox": [200, 706, 240, 712], "size": 5.0,
                                       "direction": [1.0, 0.0]}]
    o = obra()
    del o["rotulos_sem_area"]
    res = mod.extrair(o, {"terreo": {"largura": W, "altura": H, "spans": spans}})
    assert res["ambientes"][0]["area_m2"] == 10.0
    assert "numero_rotulo" not in res["ambientes"][0]


def test_descarte_mantem_numero_original_no_sufixo():
    spans = [span("RECEBIMENTO", 200, 200), span("RECEBIMENTO", 300, 300), span("RECEBIMENTO", 400, 700)]
    res = rodar(spans, rotulos_descartados=[{"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": 2}])
    assert nomes(res) == ["Recebimento 1", "Recebimento 3"]
    assert [a["numero_rotulo"] for a in res["ambientes"]] == [1, 3]


def test_descarte_deixando_um_so_fica_sem_sufixo():
    spans = [span("RECEBIMENTO", 200, 200), span("RECEBIMENTO", 300, 300)]
    res = rodar(spans, rotulos_descartados=[{"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": 2}])
    assert nomes(res) == ["Recebimento"]
    assert res["revisar"] == []


def test_descarte_sem_correspondencia_falha():
    spans = [span("RECEBIMENTO", 200, 200), span("RECEBIMENTO", 300, 300), span("COPA", 200, 700)]
    for d in ({"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": 3},
              {"pavimento": "terreo", "nome_planta": "COPA", "numero": 1},
              {"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": None},
              {"pavimento": "terreo", "nome_planta": "NADA", "numero": None}):
        with pytest.raises(SystemExit, match="rotulos_descartados"):
            rodar(spans, rotulos_descartados=[d])


def test_renomear_com_numero():
    spans = [span("RECEBIMENTO", 200, 200), span("RECEBIMENTO", 300, 300), span("COPA", 200, 700)]
    res = rodar(spans, renomear=[
        {"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": 2, "nome_operacional": "Recebimento norte"},
        {"pavimento": "terreo", "nome_planta": "COPA", "nome_operacional": "Copa dos fiscais", "area_m2": 3.0},
    ])
    # só um rótulo ficou sem nome definido: sem sufixo
    assert nomes(res) == ["Copa dos fiscais", "Recebimento", "Recebimento norte"]


def test_renomear_de_todos_registra_nomes_definidos_na_configuracao():
    spans = [span("RECEBIMENTO", 200, 200), span("RECEBIMENTO", 300, 300)]
    res = rodar(spans, renomear=[
        {"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": 1, "nome_operacional": "Recebimento A"},
        {"pavimento": "terreo", "nome_planta": "RECEBIMENTO", "numero": 2, "nome_operacional": "Recebimento B"},
    ])
    assert nomes(res) == ["Recebimento A", "Recebimento B"]
    assert res["revisar"][0]["motivo"].endswith("nomes definidos na configuração")


def test_renomear_sem_correspondencia_falha():
    spans = [span("COPA", 200, 700)]
    with pytest.raises(SystemExit, match="renomear"):
        rodar(spans, renomear=[{"pavimento": "terreo", "nome_planta": "COPA", "numero": 2,
                                "nome_operacional": "Copa 2"}])


def test_pavimento_sem_rotulos_vai_para_revisar():
    res = rodar([span("GRELHAS", 200, 200)])
    assert res["ambientes"] == []
    assert res["revisar"] == [{"pavimento": "terreo",
                               "motivo": "nenhum rótulo de ambiente com o tamanho e o filtro configurados"}]


def test_prancha_do_pavimento_tem_prioridade():
    o = obra()
    o["pavimentos"][0]["prancha"] = {"recorte_edificio": [0.0, 0.0, 0.3, 0.3], "mascaras": []}
    spans = [span("PERTO", 100, 100), span("LONGE", 500, 700)]
    res = mod.extrair(o, {"terreo": {"largura": W, "altura": H, "spans": spans}})
    assert nomes(res) == ["Perto"]


# --- validação e revisão ---------------------------------------------------

@pytest.mark.parametrize("config", [
    {"tamanho": 0, "ignorar": []},
    {"tamanho": -1, "ignorar": []},
    {"tamanho": "5.5", "ignorar": []},
    {"tamanho": True, "ignorar": []},
    {"tamanho": 5.5, "ignorar": "GRELHAS"},
    {"tamanho": 5.5, "ignorar": [1]},
    {"tamanho": 5.5, "ignorar": ["(abc"]},
    [],
])
def test_validacao_rotulos_sem_area(config):
    with pytest.raises(SystemExit, match="rotulos_sem_area"):
        mod.validar_obra(obra(rotulos_sem_area=config))


@pytest.mark.parametrize("d", [
    {"pavimento": "terreo", "nome_planta": "X"},
    {"pavimento": "outro", "nome_planta": "X", "numero": 1},
    {"pavimento": "terreo", "nome_planta": "X", "numero": 0},
    {"pavimento": "terreo", "nome_planta": "X", "numero": "1"},
    {"pavimento": "terreo", "nome_planta": "X", "numero": 1.5},
    "texto",
])
def test_validacao_rotulos_descartados(d):
    with pytest.raises(SystemExit, match="rotulos_descartados"):
        mod.validar_obra(obra(rotulos_descartados=[d]))


def test_validacao_aceita_configuracao_valida_ou_ausente():
    mod.validar_obra(obra(rotulos_descartados=[{"pavimento": "terreo", "nome_planta": "X", "numero": None},
                                               {"pavimento": "terreo", "nome_planta": "X", "numero": 2}]))
    mod.validar_obra(obra(rotulos_sem_area=None))


@pytest.mark.parametrize("arquivo,revisao", [
    ("CE01-ARQ-DE008-R08.pdf", "R08"),
    ("CE01-ARQ-DE008-R08_1.pdf", "R08"),
    ("CE01-ARQ-DE008-R08 (1).pdf", "R08"),
    ("CE01-ARQ-DE008-R08-1.pdf", "R08"),
    ("CE01-ARQ-DE008-r08.PDF", "r08"),
])
def test_regex_de_revisao_no_nome_do_arquivo(arquivo, revisao):
    m = mod.REVISAO_RE.search(arquivo)
    assert m and m.group(1) == revisao


def test_regex_de_revisao_nao_casa_outros_nomes():
    assert mod.REVISAO_RE.search("planta.pdf") is None
    assert mod.REVISAO_RE.search("CE01-R08.pdf.bak") is None


def test_nome_provisorio_que_coincide_com_outro_rotulo_ganha_letra():
    # "BHO. PCD" aparece duas vezes (nº 1 e 2) e há um rótulo próprio "BHO. PCD 2".
    res = rodar([span("BHO. PCD", 200, 200), span("BHO. PCD", 400, 300), span("BHO. PCD 2", 600, 400)])
    ids = [a["id"] for a in res["ambientes"]]
    assert len(ids) == len(set(ids)) == 3
    assert sorted(nomes(res)) == ["Bho. pcd 1", "Bho. pcd 2", "Bho. pcd 2b"]
    avisos = [r for r in res["revisar"] if r["motivo"].startswith("nome provisório coincide")]
    assert avisos == [{"pavimento": "terreo",
                       "motivo": "nome provisório coincide com o de outro rótulo; letra acrescentada",
                       "nome": "Bho. pcd 2b"}]
