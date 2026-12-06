import { API_URL } from "./api";

export async function listarCampeonatos(signal) {
    const resposta = await fetch(`${API_URL}/campeonatos`, {
         signal,
    });

    if (!resposta.ok) {
        throw new Error(
            `Erro ao consultar campeonatos: HTTP ${resposta.status}`
        );
    }

    return resposta.json();
}

export async function criarCampeonato(dados) {
  const resposta = await fetch(`${API_URL}/campeonatos`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-Arena-Request": "1",
    },
    body: JSON.stringify(dados),
  });

  if (!resposta.ok) {
    const problema = await resposta.json().catch(() => null);

    const mensagens = problema?.errors
      ? Object.values(problema.errors).flat().join(" ")
      : "";

    throw new Error(
      mensagens ||
        problema?.mensagem ||
        (resposta.status === 401
          ? "Entre na sua conta para criar um campeonato."
          : "Não foi possível cadastrar o campeonato.")
    );
  }

  return resposta.json();
}

export async function buscarCampeonato(id, signal) {
  const resposta = await fetch(
    `${API_URL}/campeonatos/${encodeURIComponent(id)}`,
    { signal }
  );

  if (resposta.status === 404) {
    throw new Error("Campeonato não encontrado.");
  }

  if (!resposta.ok) {
    throw new Error("Não foi possível carregar o campeonato.");
  }

  return resposta.json();
}