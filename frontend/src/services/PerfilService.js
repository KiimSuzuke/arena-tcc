import { API_URL } from "./api";

export async function atualizarFoto(fotoBase64) {
  const resposta = await fetch(`${API_URL}/perfil/foto`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-Arena-Request": "1",
    },
    body: JSON.stringify({ fotoBase64 }),
  });

  if (!resposta.ok) {
    const problema = await resposta.json().catch(() => null);

    const erro = new Error(
      problema?.mensagem ||
      (resposta.status === 401
        ? "Sua sessão expirou. Entre novamente."
        : "Não foi possível atualizar a foto.")
    );

    erro.status = resposta.status;
    throw erro;
  }
}