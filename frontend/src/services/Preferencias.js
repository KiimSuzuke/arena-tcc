// Preferências de acessibilidade escolhidas pela pessoa (guardadas só neste
// navegador). Aplicadas como atributos no <html>; o CSS faz o resto.
const CHAVE = "arena:acessibilidade";

export const PADRAO = {
  texto: "padrao", // menor | padrao | grande | maior
  contraste: false,
  movimento: false, // true = reduzir animações
  links: false, // true = sublinhar links
  leitura: false, // true = espaçamento de leitura
};

export const ESCALAS = {
  menor: 0.9,
  padrao: 1,
  grande: 1.15,
  maior: 1.3,
};

export function carregarPreferencias() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE) ?? "null");
    return salvo && typeof salvo === "object" ? { ...PADRAO, ...salvo } : { ...PADRAO };
  } catch {
    return { ...PADRAO };
  }
}

export function aplicarPreferencias(preferencias) {
  const raiz = document.documentElement;
  const escala = ESCALAS[preferencias.texto] ?? 1;

  raiz.style.setProperty("--arena-texto", String(escala));
  raiz.toggleAttribute("data-texto-grande", escala > 1);
  raiz.toggleAttribute("data-contraste", Boolean(preferencias.contraste));
  raiz.toggleAttribute("data-sem-movimento", Boolean(preferencias.movimento));
  raiz.toggleAttribute("data-sublinhar", Boolean(preferencias.links));
  raiz.toggleAttribute("data-leitura", Boolean(preferencias.leitura));
}

export function salvarPreferencias(preferencias) {
  aplicarPreferencias(preferencias);

  try {
    localStorage.setItem(CHAVE, JSON.stringify(preferencias));
  } catch {
    // Navegação privada ou armazenamento cheio: vale só nesta visita.
  }
}
