import { API_URL as API_BASE } from "./api";

const API_URL = `${API_BASE}/conta`;

async function requisitar(caminho, dados, signal) {
  const resposta = await fetch(`${API_URL}${caminho}`, {
    method: dados === undefined ? "GET" : "POST",
    credentials: "include",
    cache: "no-store",
    signal,
    headers:
      dados === undefined
        ? undefined
        : {
            "Content-Type": "application/json",
            "X-Arena-Request": "1",
          },
    body: dados === undefined ? undefined : JSON.stringify(dados),
  });

  const resultado = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const erro = new Error(
      resultado?.mensagem ||
        (resposta.status === 401
          ? "Sua sessão expirou. Entre novamente."
          : resposta.status === 429
            ? "Muitas tentativas. Aguarde um minuto."
            : "Não foi possível concluir a operação.")
    );

    erro.status = resposta.status;
    throw erro;
  }

  return resultado;
}

export function consultarConta(signal) {
  return requisitar("/", undefined, signal);
}

export function salvarPerfil(dados) {
  return requisitar("/perfil", dados);
}

export function alterarSenha(dados) {
  return requisitar("/senha", dados);
}

export function ativarChave(codigo) {
  return requisitar("/capitao", { codigo });
}

export function excluirConta(dados) {
  return requisitar("/excluir", dados);
}