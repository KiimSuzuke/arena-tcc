import { API_URL } from "./api";

export async function criarEquipe(dados) {
  const resposta = await fetch(API_URL + "/equipes", {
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

    const erro = new Error(
      mensagens ||
      problema?.mensagem ||
      (resposta.status === 401
        ? "Sua sessão expirou. Entre novamente."
        : "Não foi possível criar o time.")
    );

    erro.status = resposta.status;
    throw erro;
  }

  return resposta.json();
}

export async function listarEquipes(signal) {
  const resposta = await fetch(API_URL + "/equipes", {
    signal,
    cache: "no-store",
  });

  if (!resposta.ok) {
    throw new Error(
      "Não foi possível carregar os times. Código: " + resposta.status
    );
  }

  return resposta.json();
}

export async function buscarEquipe(id, signal) {
  const resposta = await fetch(
    API_URL + "/equipes/" + encodeURIComponent(id),
    {
      signal,
      cache: "no-store",
    }
  );

  if (resposta.status === 404) {
    throw new Error("Time não encontrado.");
  }

  if (!resposta.ok) {
    throw new Error(
      "Não foi possível carregar o time. Código: " + resposta.status
    );
  }

  return resposta.json();
}