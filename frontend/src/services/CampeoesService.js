import { requisitar } from "./api";

let catalogoPromise = null;

async function consultarJson(url) {
  const resposta = await fetch(url);

  if (!resposta.ok) {
    throw new Error("Não foi possível consultar os campeões.");
  }

  return resposta.json();
}

export function carregarCampeoes() {
  if (!catalogoPromise) {
    catalogoPromise = (async () => {
      const versoes = await consultarJson(
        "https://ddragon.leagueoflegends.com/api/versions.json"
      );

      const versao = versoes[0];

      if (!versao) {
        throw new Error("Versão dos campeões indisponível.");
      }

      const catalogo = await consultarJson(
        `https://ddragon.leagueoflegends.com/cdn/${versao}/data/pt_BR/champion.json`
      );

      return Object.fromEntries(
        Object.values(catalogo.data).map((campeao) => [
          campeao.id,
          {
            id: campeao.id,
            nome: campeao.name,
            imagem:
              `https://ddragon.leagueoflegends.com/cdn/${versao}/img/champion/` +
              campeao.image.full,
          },
        ])
      );
    })().catch((erro) => {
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
