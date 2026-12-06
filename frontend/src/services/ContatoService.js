import { API_URL } from "./api";

export async function enviarContato(dados) {
  const resposta = await fetch(`${API_URL}/contato`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-Arena-Request": "1",
    },
    body: JSON.stringify(dados),
  });

  const resultado = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const validacoes = resultado?.errors
      ? Object.values(resultado.errors).flat().join(" ")
      : "";

    throw new Error(
      validacoes ||
        resultado?.mensagem ||
        (resposta.status === 429
          ? "Você enviou muitas mensagens. Aguarde alguns minutos."
          : "Não foi possível enviar sua mensagem. Tente novamente.")
    );
  }

  if (!resultado?.protocolo) {
    throw new Error(
      "O servidor não confirmou o protocolo. Confira antes de enviar novamente."
    );
  }

  return resultado;
}