import { API_URL } from "./api";

function caminho(campeonatoId, partidaId) {
  return (
    `${API_URL}/campeonatos/${encodeURIComponent(campeonatoId)}` +
    `/confrontos/${encodeURIComponent(partidaId)}/estatisticas`
  );
}

async function lerResposta(resposta) {
  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    throw new Error(
      dados?.mensagem ||
        (resposta.status === 401
          ? "Sua sessão expirou. Entre novamente."
          : "Não foi possível concluir a operação.")
    );
  }

  return dados;
}

export async function consultarEstatisticas(
  campeonatoId,
  partidaId,
  signal
) {
  const resposta = await fetch(caminho(campeonatoId, partidaId), {
    credentials: "include",
    cache: "no-store",
    signal,
  });

  return lerResposta(resposta);
}

export async function salvarEstatistica(
  campeonatoId,
  partidaId,
  dados
) {
  const resposta = await fetch(caminho(campeonatoId, partidaId), {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-Arena-Request": "1",
    },
    body: JSON.stringify(dados),
  });

  return lerResposta(resposta);
}