"""Teste completo do ARENA no navegador (Playwright + Chromium).

Abre todas as páginas do site servido pelo backend real (com banco e dados
de demonstração), como visitante no computador, visitante no celular e
administrador, e falha se encontrar:
  * erro de JavaScript na página;
  * resposta 5xx da API;
  * a tela "Algo deu errado nesta página" ou "Página não encontrada" numa
    rota que existe;
  * rolagem lateral no celular;
  * violação séria ou crítica de acessibilidade (axe-core).
Também testa fluxos: chat de suporte, busca (Ctrl+K), painel de
acessibilidade, abas do ranking e login.

Uso: python3 testes/navegador.py http://localhost:5050 caminho/axe.min.js
"""
import asyncio
import json
import os
import re
import time
import sys
from collections import defaultdict

from playwright.async_api import async_playwright

BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://localhost:5050"
AXE = open(sys.argv[2], encoding="utf-8").read() if len(sys.argv) > 2 else None
ADMIN_EMAIL = os.environ.get("ARENA_ADMIN_EMAIL", "admin.ci@arena.test")
ADMIN_SENHA = os.environ.get("ARENA_ADMIN_SENHA", "")

ROTAS_FIXAS = [
    "/", "/campeonatos", "/equipes", "/torneios", "/rankings", "/blog", "/coach",
    "/coach/katarina-vs-zed-mid", "/transmissoes", "/academia", "/analise", "/draft",
    "/drafts", "/campeoes", "/servicos", "/contato", "/termos", "/privacidade",
    "/login", "/cadastro", "/esqueci-senha", "/time", "/perfil", "/admin",
    "/admin?aba=suporte", "/admin?aba=seguranca", "/admin?aba=banco",
    "/tft", "/tft?aba=tracos", "/tft?aba=itens", "/tft/montador",
    "/torneios/tft/classificacao", "/torneios/tft/inscricao", "/campeonatos/novo?jogo=tft",
    "/lobby", "/aplicativo",
]
ROTAS_LOGADO = {"/time", "/perfil", "/admin", "/campeonatos/novo", "/equipes/nova"}
IGNORAR_CONSOLE = re.compile(
    r"Failed to load resource: the server responded with a status of (401|403|404|409|429)"
    # Aviso dos players incorporados (YouTube/Twitch), fora do nosso controle.
    r"|Permissions policy violation: unload"
)
LIMITE_PAGINAS = 110

falhas = []
avisos = []


def falhar(contexto, rota, motivo):
    falhas.append(f"[{contexto}] {rota}: {motivo}")


async def descobrir_rotas(request):
    """Rotas com IDs reais vindos da API (campeonatos, equipes, jogadores...)."""
    rotas = []
    try:
        campeonatos = await (await request.get(f"{BASE}/api/campeonatos")).json()
        for c in campeonatos[:3]:
            rotas.append(f"/campeonatos/{c['id']}")
        equipes = await (await request.get(f"{BASE}/api/equipes")).json()
        for e in equipes[:3]:
            rotas.append(f"/equipes/{e['id']}")
        score = await (await request.get(f"{BASE}/api/rankings/score")).json()
        for j in score["jogadores"][:3]:
            rotas += [f"/jogadores/{j['id']}", f"/analise/{j['id']}"]
    except Exception as erro:  # noqa: BLE001
        avisos.append(f"não foi possível descobrir rotas pela API: {erro}")
    return rotas


async def visitar(pagina, contexto, rota, problemas, celular=False, axe=False, logado=False):
    problemas.clear()
    await pagina.goto(BASE + rota, wait_until="load")
    # Espera o conteúdo assentar (carregamento sob demanda e chamadas da API).
    try:
        await pagina.wait_for_selector("main h1, main [role=alert], main h2", timeout=8000)
    except Exception:  # noqa: BLE001
        pass
    await pagina.wait_for_timeout(700)

    texto = await pagina.locator("main").first.inner_text() if await pagina.locator("main").count() else ""
    if "Algo deu errado nesta página" in texto:
        falhar(contexto, rota, "tela de erro (LimiteDeErro)")
    if "Página não encontrada" in texto and not rota.startswith("/rota-inexistente"):
        falhar(contexto, rota, "caiu na página 404")
    if await pagina.locator("main").count() == 0:
        falhar(contexto, rota, "página sem <main>")

    # O cabeçalho ocupa a largura toda da tela (não pode ficar preso numa
    # largura fixa nem sobrepor os botões da direita).
    topo = await pagina.evaluate(
        """(() => { const t = document.querySelector('.ar-topo'); if (!t) return null;
            const r = t.getBoundingClientRect();
            const a = document.querySelector('.ar-avisos')?.getBoundingClientRect();
            const c = document.querySelector('.ar-conta')?.getBoundingClientRect();
            return {largura: Math.round(r.width), tela: document.documentElement.clientWidth,
                    sobreposto: !!(a && c && a.width && c.width && a.right > c.left + 1)}; })()""")
    if topo and (abs(topo["largura"] - topo["tela"]) > 2 or topo["sobreposto"]):
        falhar(contexto, rota, f"cabeçalho com problema: {topo}")

    if celular:
        largura = await pagina.evaluate(
            "[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
        if largura[0] > largura[1] + 1:
            falhar(contexto, rota, f"rolagem lateral no celular ({largura[0]}px > {largura[1]}px)")

    if axe and AXE:
        await pagina.add_script_tag(content=AXE)
        violacoes = await pagina.evaluate(
            """async () => (await axe.run(document, {runOnly: {type: 'tag',
                values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']}})).violations
                .map(v => ({id: v.id, impacto: v.impact, alvo: v.nodes[0]?.target.join(' ')}))""")
        for v in violacoes:
            mensagem = f"acessibilidade: {v['id']} ({v['impacto']}) em {v['alvo']}"
            if v["impacto"] in ("serious", "critical"):
                falhar(contexto, rota, mensagem)
            else:
                avisos.append(f"[{contexto}] {rota}: {mensagem}")

    for p in problemas:
        falhar(contexto, rota, p)

    links = await pagina.evaluate(
        """[...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute('href'))""")
    rotas = []
    for l in links:
        if not l or l.startswith("/api"):
            continue
        l = l.split("#")[0]
        if "?" in l and not l.startswith("/admin"):
            l = l.split("?")[0]
        rotas.append(l)
    return rotas


def observar(pagina, problemas):
    pagina.on("pageerror", lambda e: problemas.append(f"erro JS: {str(e)[:200]}"))
    pagina.on(
        "console",
        lambda m: problemas.append(f"console: {m.text[:200]}")
        if m.type == "error" and not IGNORAR_CONSOLE.search(m.text) else None,
    )
    pagina.on(
        "response",
        lambda r: problemas.append(f"HTTP {r.status} em {r.url.replace(BASE, '')}")
        if r.status >= 500 else None,
    )


async def percorrer(navegador, nome, extras, celular=False, logado=False, axe=False):
    opcoes = {"base_url": BASE, "bypass_csp": True, "locale": "pt-BR"}
    if celular:
        opcoes.update(viewport={"width": 375, "height": 800}, is_mobile=True, has_touch=True)
    else:
        opcoes.update(viewport={"width": 1366, "height": 860})
    contexto = await navegador.new_context(**opcoes)
    contexto.set_default_timeout(15000)

    if logado:
        resposta = await contexto.request.post(
            f"{BASE}/api/login",
            data=json.dumps({"email": ADMIN_EMAIL, "senha": ADMIN_SENHA}),
            headers={"Content-Type": "application/json", "X-Arena-Request": "1", "Origin": BASE},
        )
        if resposta.status != 200:
            falhar(nome, "/api/login", f"login do administrador falhou ({resposta.status})")

    pagina = await contexto.new_page()
    problemas = []
    observar(pagina, problemas)

    fila = list(dict.fromkeys(ROTAS_FIXAS + extras))
    vistas = set()
    while fila and len(vistas) < LIMITE_PAGINAS:
        rota = fila.pop(0)
        if rota in vistas:
            continue
        if not logado and rota.split("?")[0] in ROTAS_LOGADO:
            vistas.add(rota)
            continue
        vistas.add(rota)
        try:
            novos = await visitar(pagina, nome, rota, problemas, celular=celular, axe=axe, logado=logado)
        except Exception as erro:  # noqa: BLE001
            falhar(nome, rota, f"não abriu: {str(erro)[:200]}")
            continue
        for link in novos:
            if link not in vistas and link not in fila and not link.startswith("/logout"):
                fila.append(link)

    # A 404 deve aparecer numa rota inexistente.
    await pagina.goto(BASE + "/rota-inexistente-teste")
    await pagina.wait_for_timeout(800)
    if "Página não encontrada" not in await pagina.locator("main").first.inner_text():
        falhar(nome, "/rota-inexistente-teste", "a página 404 não apareceu")

    print(f"[{nome}] {len(vistas)} páginas visitadas")
    await contexto.close()
    return vistas


async def etapa(nome, corrotina):
    try:
        await corrotina
    except Exception as erro:  # noqa: BLE001
        falhar("fluxos", nome, f"falhou: {str(erro).splitlines()[0][:200]}")


LINHA_DO_TEMPO = """
(() => {
  const linha = (window.__linha = []);
  const marca = (t) => linha.push(new Date().toISOString().slice(11, 23) + " " + t);
  const original = window.fetch.bind(window);
  window.fetch = async (url, opcoes) => {
    const nome = String(url).replace(location.origin, "");
    if (!nome.includes("/suporte")) return original(url, opcoes);
    marca("→ " + ((opcoes && opcoes.method) || "GET") + " " + nome);
    const resposta = await original(url, opcoes);
    marca("← " + resposta.status + " " + nome);
    if (nome.includes("/eventos") && resposta.body) {
      const [a, b] = resposta.body.tee();
      (async () => {
        const leitor = b.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { value, done } = await leitor.read();
          if (done) { marca("SSE fim"); break; }
          marca("SSE " + dec.decode(value).replace(/\\s+/g, " ").slice(0, 90));
        }
      })().catch((e) => marca("SSE erro " + e));
      return new Response(a, { status: resposta.status, headers: resposta.headers });
    }
    return resposta;
  };
  const intervalo = window.setInterval;
  window.setInterval = (fn, ms, ...r) => { marca("setInterval " + ms); return intervalo(fn, ms, ...r); };
})();
"""


async def fluxos(navegador):
    """Interações principais como visitante."""
    contexto = await navegador.new_context(base_url=BASE, viewport={"width": 1366, "height": 860})
    contexto.set_default_timeout(10000)
    # Linha do tempo das chamadas do chat (para diagnosticar atrasos).
    await contexto.add_init_script(LINHA_DO_TEMPO)
    pagina = await contexto.new_page()
    problemas = []
    observar(pagina, problemas)

    await etapa("busca", fluxo_busca(pagina))
    await etapa("ranking", fluxo_ranking(pagina))
    await etapa("acessibilidade", fluxo_acessibilidade(pagina))
    await etapa("chat", fluxo_chat(pagina))
    await etapa("tft", fluxo_tft(pagina))
    await etapa("login", fluxo_login(pagina))

    for p in problemas:
        falhar("fluxos", "-", p)
    print("[fluxos] busca, ranking, acessibilidade, chat e login testados")
    await contexto.close()


async def fluxo_busca(pagina):
    await pagina.goto(BASE + "/")
    await pagina.wait_for_timeout(800)
    await pagina.keyboard.press("Control+k")
    await pagina.keyboard.type("rank")
    await pagina.wait_for_timeout(900)
    if await pagina.locator("#bg-lista [role=option]").count() == 0:
        falhar("fluxos", "busca", "a busca não mostrou resultados para 'rank'")
    await pagina.keyboard.press("Enter")
    await pagina.wait_for_timeout(1200)
    if not pagina.url.endswith("/rankings"):
        falhar("fluxos", "busca", f"Enter não abriu /rankings (foi para {pagina.url})")


async def fluxo_ranking(pagina):
    await pagina.goto(BASE + "/rankings")
    await pagina.wait_for_timeout(1000)
    for aba in ("Times", "Ligas", "Jogadores"):
        await pagina.get_by_role("tab", name=re.compile(aba)).first.click()
        await pagina.wait_for_timeout(400)
    if await pagina.locator(".rk2-tabela tbody tr").count() == 0:
        falhar("fluxos", "/rankings", "a tabela de jogadores ficou vazia")


async def fluxo_acessibilidade(pagina):
    await pagina.get_by_role("button", name="Acessibilidade").click()
    await pagina.get_by_text("A++").click()
    await pagina.get_by_text("Alto contraste").click()
    estado = await pagina.evaluate(
        "[getComputedStyle(document.documentElement).getPropertyValue('--arena-texto'),"
        " document.documentElement.hasAttribute('data-contraste')]")
    if estado[0].strip() != "1.3" or not estado[1]:
        falhar("fluxos", "acessibilidade", f"preferências não aplicadas: {estado}")
    await pagina.get_by_role("button", name="Restaurar padrão").click()
    await pagina.keyboard.press("Escape")


async def fluxo_chat(pagina):
    rede = []
    pagina.on("response", lambda r: rede.append(f"{r.request.method} {r.url.replace(BASE, '')} → {r.status}")
              if "/api/suporte" in r.url else None)
    pagina.on("requestfailed", lambda r: rede.append(f"FALHOU {r.url.replace(BASE, '')}: {r.failure}")
              if "/api/suporte" in r.url else None)
    await pagina.bring_to_front()
    await pagina.locator(".cs-botao").click()
    await pagina.wait_for_selector(".cs-msg.bot", timeout=10000)
    await pagina.locator("#cs-campo").fill("Quais times estão na Divisão S?")
    antes = len(rede)
    inicio = time.monotonic()
    await pagina.evaluate("window.__linha && window.__linha.push(new Date().toISOString().slice(11, 23) + ' teste: Enter')")
    await pagina.keyboard.press("Enter")
    try:
        # Espera pelo localizador (não usa eval, que a CSP do site bloqueia).
        await pagina.locator(".cs-msg.bot").nth(1).wait_for(timeout=20000)
        demora = time.monotonic() - inicio
        conferencias = sum(1 for r in rede[antes:] if r.startswith("GET /api/suporte/conversa"))
        print(f"  chat: resposta em {demora:.1f} s ({'pela conferência periódica' if conferencias else 'em tempo real'})")
        if conferencias:
            avisos.append(f"[fluxos] chat: o evento em tempo real não chegou; a resposta veio pela conferência ({demora:.1f} s)")
    except Exception as erro:  # noqa: BLE001
        rede.append("erro da espera: " + str(erro).splitlines()[0][:160])
        token = await pagina.evaluate("localStorage.getItem('arena:suporte')")
        servidor = await pagina.request.get(f"{BASE}/api/suporte/conversa", headers={"X-Suporte-Token": token or ""})
        no_servidor = [m["autor"] for m in (await servidor.json()).get("mensagens", [])] if servidor.ok else servidor.status
        rede.append(f"mensagens no servidor: {no_servidor}")
        print("  linha do tempo do chat (UTC):")
        for item in await pagina.evaluate("window.__linha || []"):
            print("    " + item)
        print("    " + time.strftime("%H:%M:%S", time.gmtime()) + " (teste desistiu)")
        conteudo = await pagina.locator(".cs-painel").inner_text()
        falhar("fluxos", "chat", "a assistente não respondeu. Painel: "
               + conteudo.replace("\n", " | ")[:600] + " || Rede: " + " ; ".join(rede[-12:]))
    if await pagina.locator(".cs-acoes button").count() == 0:
        falhar("fluxos", "chat", "a resposta veio sem os botões Resolveu/Não resolveu")
    await pagina.get_by_title("Encerrar conversa").click()
    await pagina.wait_for_timeout(800)
    if await pagina.get_by_text("Começar nova conversa").count() == 0:
        falhar("fluxos", "chat", "encerrar a conversa não funcionou")


async def fluxo_tft(pagina):
    await pagina.goto(BASE + "/tft/montador")
    await pagina.wait_for_selector(".tft-caixa .tft-cartao", timeout=30000)
    cartoes = pagina.locator(".tft-caixa .tft-cartao")
    for i in range(3):
        await cartoes.nth(i).click()
    colocadas = await pagina.locator(".tft-hex[data-custo]").count()
    if colocadas != 3:
        falhar("fluxos", "/tft/montador", f"esperava 3 unidades no tabuleiro, há {colocadas}")
    if await pagina.locator(".tft-ativo").count() == 0:
        falhar("fluxos", "/tft/montador", "os traços não apareceram")
    await pagina.locator(".tft-hex[data-custo]").first.click()
    if await pagina.locator("#tft-titulo-selecionada").count() == 0:
        falhar("fluxos", "/tft/montador", "a unidade selecionada não abriu o painel")
    await pagina.locator(".tft-escolha-itens button").first.click()
    if await pagina.locator(".tft-hex-itens img").count() == 0:
        falhar("fluxos", "/tft/montador", "o item não apareceu na unidade")
    await pagina.goto(BASE + "/tft?aba=itens")
    await pagina.wait_for_selector(".tft-tabela-receitas td button", timeout=15000)
    receitas = await pagina.locator(".tft-tabela-receitas td button").count()
    if receitas < 30:
        falhar("fluxos", "/tft?aba=itens", f"tabela de receitas com poucos itens ({receitas})")
    print(f"  tft: 3 unidades no tabuleiro, {receitas} receitas na tabela")


async def fluxo_login(pagina):
    await pagina.goto(BASE + "/login")
    await pagina.locator("#login-email").fill(ADMIN_EMAIL)
    await pagina.locator("#login-senha").fill(ADMIN_SENHA)
    await pagina.locator("main form button[type=submit]").first.click()
    try:
        await pagina.wait_for_url(BASE + "/", timeout=8000)
    except Exception:  # noqa: BLE001
        falhar("fluxos", "/login", f"depois do login a página foi {pagina.url}, não a inicial")


async def main():
    async with async_playwright() as p:
        navegador = await p.chromium.launch()
        contexto = await navegador.new_context()
        extras = await descobrir_rotas(contexto.request)
        await contexto.close()

        await percorrer(navegador, "visitante-computador", extras, axe=True)
        await percorrer(navegador, "visitante-celular", extras, celular=True)
        await percorrer(navegador, "admin-computador", extras, logado=True, axe=True)
        await percorrer(navegador, "admin-celular", extras, celular=True, logado=True)
        try:
            await fluxos(navegador)
        except Exception as erro:  # noqa: BLE001
            falhar("fluxos", "-", f"interrompido: {erro}")
        await navegador.close()

    agrupados = defaultdict(list)
    for a in avisos:
        agrupados[a.split(": ", 1)[-1]].append(a)
    print(f"\nAvisos (não reprovam): {len(avisos)}")
    for motivo, lista in list(agrupados.items())[:15]:
        print(f"  {motivo} — {len(lista)}x (ex.: {lista[0].split(':')[0]})")

    if falhas:
        print(f"\n{len(falhas)} problema(s):")
        for f in falhas:
            print("  ✘", f)
        sys.exit(1)
    print("\nTeste no navegador: nenhum problema encontrado.")


asyncio.run(main())
