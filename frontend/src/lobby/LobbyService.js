import { API_URL, requisitar } from "../services/api";
import { ouvirEventos } from "../services/SuporteService";

// API do ARENA Lobby (bate-papo). Tudo exige login.
const post = (caminho, corpo) => requisitar(`/lobby${caminho}`, { metodo: "POST", corpo: corpo ?? {} });
const get = (caminho, signal) => requisitar(`/lobby${caminho}`, { signal });

export const lobby = {
  estado: (signal) => get("/estado", signal),
  status: (status) => post("/status", { status }),
  buscarUsuarios: (q, signal) => get(`/usuarios?q=${encodeURIComponent(q)}`, signal),

  pedirAmizade: (id) => post(`/amigos/${id}`),
  aceitarAmizade: (id) => post(`/amigos/${id}/aceitar`),
  removerAmizade: (id) => post(`/amigos/${id}/remover`),

  abrirDireta: (usuarioId) => post(`/diretas/${usuarioId}`),

  criarServidor: (nome, cor) => post("/servidores", { nome, cor }),
  servidor: (id, signal) => get(`/servidores/${id}`, signal),
  editarServidor: (id, nome, cor) => post(`/servidores/${id}/editar`, { nome, cor }),
  sairServidor: (id) => post(`/servidores/${id}/sair`),
  excluirServidor: (id) => post(`/servidores/${id}/excluir`),
  novoConvite: (id) => post(`/servidores/${id}/convite/novo`),
  criarCanal: (id, nome, tipo, topico) => post(`/servidores/${id}/canais`, { nome, tipo, topico }),
  excluirCanal: (id) => post(`/canais/${id}/excluir`),
  verConvite: (codigo, signal) => get(`/convites/${encodeURIComponent(codigo)}`, signal),
  entrarConvite: (codigo) => post(`/convites/${encodeURIComponent(codigo)}`),

  mensagens: (chave, antes, signal) => get(`/conversas/${chave}/mensagens${antes ? `?antes=${antes}` : ""}`, signal),
  enviar: (chave, texto, respondeA) => post(`/conversas/${chave}/mensagens`, { texto, respondeA }),
  lida: (chave) => post(`/conversas/${chave}/lida`),
  digitando: (chave) => post(`/conversas/${chave}/digitando`).catch(() => null),
  editar: (id, texto) => post(`/mensagens/${id}/editar`, { texto }),
  excluir: (id) => post(`/mensagens/${id}/excluir`),
  reagir: (id, emoji) => post(`/mensagens/${id}/reacoes`, { emoji }),

  entrarVoz: (sala) => post(`/voz/${sala}/entrar`),
  sairVoz: (sala) => post(`/voz/${sala}/sair`),
  estadoVoz: (sala, estado) => post(`/voz/${sala}/estado`, estado),
  sinal: (para, sala, dados) => post("/voz/sinal", { para, sala, dados }),

  eventos: (aoEvento, aoEstado, aoReconectar) =>
    ouvirEventos("/lobby/eventos", { aoEvento, aoEstado, aoReconectar }),
};

export const avatarDe = (usuario) => (usuario?.temFoto ? `${API_URL}/lobby/avatar/${usuario.id}` : null);
