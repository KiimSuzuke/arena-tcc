// Seletor de tela do ARENA (janela própria do app, estilo Discord).
// Conversa com o processo principal só pela ponte "seletor" (preload).
const grade = document.getElementById("grade");
const botaoTransmitir = document.getElementById("transmitir");
const som = document.getElementById("som");
let fontes = [];
let tipo = "screen";
let escolhida = null;

function desenhar() {
  grade.textContent = "";
  const lista = fontes.filter((f) => f.tipo === tipo);
  if (lista.length === 0) {
    const vazio = document.createElement("p");
    vazio.className = "vazio";
    vazio.textContent = tipo === "screen" ? "Nenhuma tela encontrada." : "Nenhuma janela aberta para transmitir.";
    grade.append(vazio);
    return;
  }
  for (const fonte of lista) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "fonte";
    botao.setAttribute("role", "option");
    botao.setAttribute("aria-pressed", String(fonte.id === escolhida));
    botao.dataset.id = fonte.id;
    const img = document.createElement("img");
    img.alt = "";
    if (fonte.miniatura) img.src = fonte.miniatura;
    const nome = document.createElement("span");
    nome.textContent = fonte.nome;
    botao.append(img, nome);
    botao.addEventListener("click", () => {
      escolhida = fonte.id;
      botaoTransmitir.disabled = false;
      desenhar();
      grade.querySelector(`[data-id="${CSS.escape(fonte.id)}"]`)?.focus();
    });
    botao.addEventListener("dblclick", transmitir);
    grade.append(botao);
  }
}

function transmitir() {
  if (!escolhida) return;
  window.seletor.escolher({ id: escolhida, som: som.checked });
}

document.querySelectorAll(".abas button").forEach((aba) => {
  aba.addEventListener("click", () => {
    tipo = aba.dataset.tipo;
    document.querySelectorAll(".abas button").forEach((b) => b.setAttribute("aria-selected", String(b === aba)));
    desenhar();
  });
});

botaoTransmitir.addEventListener("click", transmitir);
document.getElementById("cancelar").addEventListener("click", () => window.seletor.cancelar());
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.seletor.cancelar();
  if (e.key === "Enter" && escolhida) transmitir();
});

window.seletor.fontes().then((dados) => {
  fontes = dados.fontes;
  document.getElementById("opcao-som").hidden = !dados.somDisponivel;
  // Já deixa a tela principal escolhida: um clique em "Transmitir" basta.
  escolhida = fontes.find((f) => f.tipo === "screen")?.id ?? null;
  botaoTransmitir.disabled = !escolhida;
  desenhar();
});
