import { API_URL } from "./api";

async function requisitar(caminho, opcoes = {}) {
  const resposta = await fetch(`${API_URL}${caminho}`, {
    credentials: "include",
    cache: "no-store",
    ...opcoes,
  });

  const resultado = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const validacoes = resultado?.errors
      ? Object.values(resultado.errors).flat().join(" ")
      : "";

    const erro = new Error(
      validacoes ||
        resultado?.mensagem ||
        (resposta.status === 401
          ? "Entre na sua conta para realizar a inscrição."
          : "Não foi possível concluir a solicitação.")
    );

    erro.status = resposta.status;
    throw erro;
  }

  return resultado;
}

export function carregarDadosInscricao(signal) {
  return Promise.all([
    requisitar("/me", { signal }),
    requisitar("/campeonatos", { signal }),
    requisitar("/equipes", { signal }),
  ]);
}

export async function inscreverEquipe(campeonatoId, equipeId) {
  const resultado = await requisitar(
    `/campeonatos/${encodeURIComponent(campeonatoId)}/inscricoes`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Arena-Request": "1",
      },
      body: JSON.stringify({ equipeId }),
    }
  );

  if (!resultado?.protocolo) {
    throw new Error(
      "O servidor não confirmou a inscrição. Tente novamente para consultar a confirmação."
    );
  }

  return resultado;
}

export function buscarInformacoesTorneio(id, signal) {
  return requisitar(
    `/campeonatos/${encodeURIComponent(id)}/informacoes`,
    { signal }
  );
}