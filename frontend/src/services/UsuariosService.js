import { API_URL } from "./api";

export async function cadastrarUsuario(dados) {
  const resposta = await fetch(`${API_URL}/usuarios`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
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
      "Não foi possível criar a conta."
    );
  }

  return resposta.json();
}