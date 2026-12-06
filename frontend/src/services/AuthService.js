import { API_URL } from "./api";

    export async function entrar(dados) {
    const resposta = await fetch(`${API_URL}/login`, {
        method: "POST",
        credentials: "include",
        headers: {
        "Content-Type": "application/json",
        },
        body: JSON.stringify(dados),
    });

    if (!resposta.ok) {
        const problema = await resposta.json().catch(() => null);

        throw new Error(
        problema?.mensagem ||
        (resposta.status === 429
            ? "Muitas tentativas. Aguarde um minuto e tente novamente."
            : "Não foi possível entrar.")
        );
    }

        return resposta.json();
    }

    export async function consultarSessao(signal) {
        const resposta = await fetch(`${API_URL}/me`, {
            credentials: "include",
            cache: "no-store",
            signal,
        });

        if (resposta.status === 401) {
            return null;
        }

        if (!resposta.ok) {
            throw new Error("Não foi possível consultar a sessão.");
        }

        return resposta.json();
    }


    export async function sair() {
        const resposta = await fetch(`${API_URL}/logout`, {
        method: "POST",
        credentials: "include",
        headers: {
        "X-Arena-Request": "1",
    },
  });

    if (!resposta.ok) {
        const problema = await resposta.json().catch(() => null);

        throw new Error(
        problema?.mensagem || "Não foi possível sair da conta."
    );
    }
}