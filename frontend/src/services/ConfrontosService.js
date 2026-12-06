import { API_URL } from "./api";

async function consultar(caminho, opcoes = {}) {
  const resposta = await fetch(`${API_URL}${caminho}`, {
    ...opcoes,
    credentials: "include",
    cache: "no-store",
  });

  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const mensagens = {
      400: "Confira os dados informados.",
      401: "Entre na sua conta para continuar.",
      403: "Você não tem permissão para gerenciar este campeonato.",
      404: "Campeonato não encontrado.",
      409: "Os dados mudaram. Atualize a página e tente novamente.",
      500: "O backend não conseguiu concluir a operação.",
    };

    throw new Error(
      dados?.mensagem ||
        mensagens[resposta.status] ||
        `Não foi possível concluir a solicitação (HTTP ${resposta.status}).`
    );
  }

  if (!dados) {
    throw new Error("O servidor retornou uma resposta inesperada.");
  }

  return dados;
}

export function listarConfrontos(campeonatoId, signal) {
  return consultar(
    `/campeonatos/${encodeURIComponent(campeonatoId)}/confrontos`,
    { signal }
  );
}

export function criarConfronto(campeonatoId, dados) {
  return consultar(
    `/campeonatos/${encodeURIComponent(campeonatoId)}/confrontos`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Arena-Request": "1",
      },
      body: JSON.stringify(dados),
    }
  );
}

export function registrarResultado(
  campeonatoId,
  partidaId,
  vencedoraId
) {
  return consultar(
    `/campeonatos/${encodeURIComponent(
      campeonatoId
    )}/confrontos/${encodeURIComponent(partidaId)}/resultado`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Arena-Request": "1",
      },
      body: JSON.stringify({
        vencedoraId: Number(vencedoraId),
      }),
    }
  );
}