import { API_URL } from "./api";

async function requisitar(caminho, { method = "GET", signal } = {}) {
  const resposta = await fetch(API_URL + caminho, {
    method,
    credentials: "include",
    cache: "no-store",
    signal,
    headers:
      method === "POST"
        ? { "X-Arena-Request": "1" }
        : {},
  });

  if (!resposta.ok) {
    const problema = await resposta.json().catch(() => null);

    const erro = new Error(
      problema?.mensagem ||
        (resposta.status === 401
          ? "Sua sessão expirou. Entre novamente."
          : "Não foi possível concluir a solicitação.")
    );

    erro.status = resposta.status;
    throw erro;
  }

  return resposta.json();
}

export function consultarCandidaturas(equipeId, signal) {
  return requisitar(
    "/equipes/" + encodeURIComponent(equipeId) + "/candidaturas",
    { signal }
  );
}

export function candidatar(equipeId) {
  return requisitar(
    "/equipes/" + encodeURIComponent(equipeId) + "/candidaturas",
    { method: "POST" }
  );
}

export function responderCandidatura(equipeId, usuarioId, decisao) {
  return requisitar(
    "/equipes/" +
      encodeURIComponent(equipeId) +
      "/candidaturas/" +
      encodeURIComponent(usuarioId) +
      "/" +
      encodeURIComponent(decisao),
    { method: "POST" }
  );
}