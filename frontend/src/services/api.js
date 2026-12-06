// Endereço único da API do ARENA.
// Para usar outro endereço, crie frontend/.env.local com:
//   VITE_API_URL=http://localhost:5050/api
export const API_URL =
  import.meta.env.VITE_API_URL ?? "http://localhost:5050/api";

// Requisição padrão dos módulos novos: envia o cookie de sessão e, em
// escritas, o cabeçalho X-Arena-Request exigido pelo backend.
export async function requisitar(caminho, opcoes = {}) {
  const { metodo = "GET", corpo, signal } = opcoes;
  const escrita = metodo !== "GET";

  const resposta = await fetch(`${API_URL}${caminho}`, {
    method: metodo,
    credentials: "include",
    cache: "no-store",
    signal,
    headers: escrita
      ? {
          "Content-Type": "application/json",
          "X-Arena-Request": "1",
        }
      : undefined,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });

  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const validacao = dados?.errors
      ? Object.values(dados.errors).flat().join(" ")
      : "";

    const mensagens = {
      401: "Entre na sua conta para continuar.",
      403: "Você não tem permissão para esta ação.",
      404: "Registro não encontrado.",
      429: "Muitas tentativas. Aguarde um minuto e tente novamente.",
      503: "Serviço temporariamente indisponível.",
    };

    const erro = new Error(
      validacao ||
        dados?.mensagem ||
        mensagens[resposta.status] ||
        `Não foi possível concluir a solicitação (HTTP ${resposta.status}).`
    );

    erro.status = resposta.status;
    throw erro;
  }

  return dados;
}

// Mensagem amigável para erros de rede (backend desligado, sem conexão).
export function mensagemErro(error) {
  if (error instanceof TypeError) {
    return "Não foi possível conectar à API. Confira se o backend está rodando.";
  }

  return error instanceof Error
    ? error.message
    : "Não foi possível concluir a operação.";
}
