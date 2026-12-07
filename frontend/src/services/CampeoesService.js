import { requisitar } from "./api";

let catalogoPromise = null;

// Campeões { id: { id, nome, imagem } } vindos do catálogo do ARENA (o
// backend sincroniza com o Riot Data Dragon). O navegador não chama a Riot
// direto: a política de segurança do site só permite a própria API.
export function carregarCampeoes() {
  if (!catalogoPromise) {
    catalogoPromise = requisitar("/campeoes")
      .then((dados) =>
        Object.fromEntries(
          (dados?.campeoes ?? []).map((c) => [c.id, { id: c.id, nome: c.nome, imagem: c.imagem }])
        )
      )
      .catch((erro) => {
        catalogoPromise = null;
        throw erro;
      });
  }

  return catalogoPromise;
}

// ---------------------------------------------------------------------------
// Catálogo do ARENA (backend): campeões, posições e favoritos salvos no banco.
// ---------------------------------------------------------------------------
export function listarCampeoesArena(signal) {
  return requisitar("/campeoes", { signal });
}

export function favoritarCampeao(campeaoId, favorito) {
  return requisitar(`/campeoes/${encodeURIComponent(campeaoId)}/favorito`, {
    metodo: "POST",
    corpo: { favorito },
  });
}

export function salvarPosicoesCampeao(campeaoId, posicoes) {
  return requisitar(`/campeoes/${encodeURIComponent(campeaoId)}/posicoes`, {
    metodo: "POST",
    corpo: { posicoes },
  });
}

export function sincronizarCampeoes() {
  return requisitar("/campeoes/sincronizar", { metodo: "POST", corpo: {} });
}

// Detalhes oficiais (habilidades e história) direto do Data Dragon.
export async function detalharCampeao(versao, campeaoId, signal) {
  const resposta = await fetch(
    `https://ddragon.leagueoflegends.com/cdn/${versao}/data/pt_BR/champion/${encodeURIComponent(campeaoId)}.json`,
    { signal }
  );

  if (!resposta.ok) {
    throw new Error("Não foi possível carregar os detalhes do campeão.");
  }

  const dados = await resposta.json();
  return dados.data[campeaoId];
}

export const POSICOES = [
  { codigo: "TOP", nome: "Top" },
  { codigo: "JGL", nome: "Jungle" },
  { codigo: "MID", nome: "Mid" },
  { codigo: "AD", nome: "ADC" },
  { codigo: "SUP", nome: "Support" },
];

export const CLASSES = {
  Assassin: "Assassino",
  Fighter: "Lutador",
  Mage: "Mago",
  Marksman: "Atirador",
  Support: "Suporte",
  Tank: "Tanque",
};
