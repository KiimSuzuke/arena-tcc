import { requisitar } from "./api";

export const consultarJogador = (id, signal) =>
  requisitar(`/jogadores/${encodeURIComponent(id)}`, { signal });

export const consultarRankings = (signal) => requisitar("/rankings", { signal });

// Administração
export const consultarStatusAdmin = (signal) => requisitar("/admin/status", { signal });

export const consultarAdmin = (signal) => requisitar("/admin/resumo", { signal });

export const definirAdministrador = (usuarioId, administrador) =>
  requisitar(`/admin/usuarios/${usuarioId}/administrador`, {
    metodo: "POST",
    corpo: { administrador },
  });

export const gerarChaveCapitao = (equipeId, email) =>
  requisitar("/admin/chaves-capitao", {
    metodo: "POST",
    corpo: { equipeId: Number(equipeId), email },
  });

// Recuperação de senha
export const pedirRecuperacao = (email) =>
  requisitar("/senha/esqueci", { metodo: "POST", corpo: { email } });

export const redefinirSenha = (token, novaSenha) =>
  requisitar("/senha/redefinir", { metodo: "POST", corpo: { token, novaSenha } });
