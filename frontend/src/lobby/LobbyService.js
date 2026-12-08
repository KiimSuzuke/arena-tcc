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
  enviar: (chave, texto, respondeA, anexos, enquete) => post(`/conversas/${chave}/mensagens`, { texto, respondeA, anexos, enquete }),
  lida: (chave) => post(`/conversas/${chave}/lida`),
  digitando: (chave) => post(`/conversas/${chave}/digitando`).catch(() => null),
  editar: (id, texto) => post(`/mensagens/${id}/editar`, { texto }),
  excluir: (id) => post(`/mensagens/${id}/excluir`),
  reagir: (id, emoji) => post(`/mensagens/${id}/reacoes`, { emoji }),
  fixar: (id) => post(`/mensagens/${id}/fixar`),
  fixadas: (chave, signal) => get(`/conversas/${chave}/fixadas`, signal),
  buscar: ({ q, chave, servidor, autor }, signal) => {
    const params = new URLSearchParams({ q });
    if (chave) params.set("chave", chave);
    if (servidor) params.set("servidor", servidor);
    if (autor) params.set("autor", autor);
    return get(`/buscar?${params}`, signal);
  },
  votar: (id, opcoes) => post(`/mensagens/${id}/votar`, { opcoes }),
  encerrarEnquete: (id) => post(`/mensagens/${id}/encerrar`),

  // Moderação, bloqueio e notificações
  mudarPapel: (servidorId, usuarioId, papel) => post(`/servidores/${servidorId}/membros/${usuarioId}/papel`, { papel }),
  expulsar: (servidorId, usuarioId) => post(`/servidores/${servidorId}/membros/${usuarioId}/expulsar`),
  banir: (servidorId, usuarioId, motivo) => post(`/servidores/${servidorId}/membros/${usuarioId}/banir`, { motivo }),
  banidos: (servidorId, signal) => get(`/servidores/${servidorId}/banidos`, signal),
  desbanir: (servidorId, usuarioId) => post(`/servidores/${servidorId}/banidos/${usuarioId}/remover`),
  bloquear: (usuarioId) => post(`/bloqueios/${usuarioId}`),
  desbloquear: (usuarioId) => post(`/bloqueios/${usuarioId}/remover`),
  silenciar: (alvo, ligado) => post("/silenciar", { alvo, ligado }),
  salvarNota: (usuarioId, texto) => post(`/notas/${usuarioId}`, { texto }),
  privacidade: (signal) => get("/privacidade", signal),
  salvarPrivacidade: (dados) => post("/privacidade", dados),

  entrarVoz: (sala) => post(`/voz/${sala}/entrar`),
  sairVoz: (sala) => post(`/voz/${sala}/sair`),
  estadoVoz: (sala, estado) => post(`/voz/${sala}/estado`, estado),
  sinal: (para, sala, dados) => post("/voz/sinal", { para, sala, dados }),

  // Perfil do Lobby, emojis dos servidores, impulsos e imagens
  perfil: (id, signal) => get(`/perfis/${id}`, signal),
  salvarPerfil: (perfil) => post("/perfil", perfil),
  meusEmojis: (signal) => get("/emojis", signal),
  enviarEmoji: (servidorId, nome, arquivo) => enviarArquivo(`/lobby/servidores/${servidorId}/emojis?nome=${encodeURIComponent(nome)}`, arquivo),
  excluirEmoji: (id) => post(`/emojis/${id}/excluir`),
  impulsionar: (servidorId) => post(`/servidores/${servidorId}/impulsionar`),
  removerImpulso: (servidorId) => post(`/servidores/${servidorId}/impulsos/remover`),
  enviarAnexo: (arquivo, largura, altura) =>
    enviarArquivo(
      `/lobby/anexos?nome=${encodeURIComponent(arquivo.name || "imagem")}${largura ? `&largura=${largura}&altura=${altura}` : ""}`,
      arquivo
    ),

  eventos: (aoEvento, aoEstado, aoReconectar) =>
    ouvirEventos("/lobby/eventos", { aoEvento, aoEstado, aoReconectar }),
};

// ARENA Elite (premium do Lobby)
export const elite = {
  situacao: (signal) => requisitar("/elite", { signal }),
  resgatar: (codigo) => requisitar("/elite/resgatar", { metodo: "POST", corpo: { codigo } }),
  presentes: (signal) => requisitar("/elite/admin/presentes", { signal }),
  criarPresentes: (dias, quantidade, observacao) =>
    requisitar("/elite/admin/presentes", { metodo: "POST", corpo: { dias, quantidade, observacao } }),
  excluirPresente: (codigo) => requisitar(`/elite/admin/presentes/${encodeURIComponent(codigo)}/excluir`, { metodo: "POST", corpo: {} }),
  conceder: (usuarioId, dias, vitalicio = false) =>
    requisitar("/elite/admin/conceder", { metodo: "POST", corpo: { usuarioId, dias, vitalicio } }),
};

// Envia um arquivo (imagem) como corpo da requisição.
async function enviarArquivo(caminho, arquivo) {
  const resposta = await fetch(`${API_URL}${caminho}`, {
    method: "POST",
    credentials: "include",
    headers: { "X-Arena-Request": "1", "Content-Type": arquivo.type || "application/octet-stream" },
    body: arquivo,
  });
  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const erro = new Error(dados?.mensagem ?? dados?.erro ?? "Não foi possível enviar o arquivo.");
    erro.status = resposta.status;
    throw erro;
  }
  return dados;
}

export const imagemEmoji = (id) => `${API_URL}/lobby/emojis/${id}/imagem`;
export const imagemAnexo = (id) => `${API_URL}/lobby/anexos/${id}`;

// Muda quando a pessoa troca a própria foto (o navegador busca a imagem nova).
let versaoFoto = "";
export function novaVersaoFoto() {
  versaoFoto = `?v=${Date.now()}`;
}
export const avatarDe = (usuario) => (usuario?.temFoto ? `${API_URL}/lobby/avatar/${usuario.id}${versaoFoto}` : null);
