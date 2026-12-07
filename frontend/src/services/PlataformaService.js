import { API_URL, requisitar } from "./api";

// ---------------------------------------------------------------------------
// Configuração pública (contato, empresa, logins disponíveis)
// ---------------------------------------------------------------------------
let configuracaoPromise = null;

export function consultarPlataforma() {
  if (!configuracaoPromise) {
    configuracaoPromise = requisitar("/plataforma").catch((erro) => {
      configuracaoPromise = null;
      throw erro;
    });
  }

  return configuracaoPromise;
}

// Login com Google / Riot: navegação completa até o backend, que redireciona
// para o provedor. Nenhum token passa pelo navegador.
export function urlLoginExterno(provedor, { vincular = false, voltar } = {}) {
  const parametros = new URLSearchParams();
  if (vincular) parametros.set("modo", "vincular");
  if (voltar) parametros.set("voltar", voltar);
  const consulta = parametros.toString();
  return `${API_URL}/auth/${provedor}${consulta ? `?${consulta}` : ""}`;
}

export const desvincularLogin = (provedor) =>
  requisitar(`/auth/${provedor}/desvincular`, { metodo: "POST", corpo: {} });

// ---------------------------------------------------------------------------
// Notificações e verificação de e-mail
// ---------------------------------------------------------------------------
export const listarNotificacoes = (signal) => requisitar("/notificacoes", { signal });
export const marcarNotificacaoLida = (id) =>
  requisitar(`/notificacoes/${id}/lida`, { metodo: "POST", corpo: {} });
export const marcarTodasLidas = () =>
  requisitar("/notificacoes/lidas", { metodo: "POST", corpo: {} });

export const enviarCodigoVerificacao = () =>
  requisitar("/conta/verificacao/enviar", { metodo: "POST", corpo: {} });
export const confirmarCodigoVerificacao = (codigo) =>
  requisitar("/conta/verificacao/confirmar", { metodo: "POST", corpo: { codigo } });

// ---------------------------------------------------------------------------
// Blog
// ---------------------------------------------------------------------------
export const listarPosts = (categoria, signal) =>
  requisitar(`/blog${categoria ? `?categoria=${encodeURIComponent(categoria)}` : ""}`, { signal });
export const lerPost = (slug, signal) => requisitar(`/blog/posts/${encodeURIComponent(slug)}`, { signal });
export const listarPostsAdmin = (signal) => requisitar("/blog/admin/posts", { signal });
export const lerPostAdmin = (id, signal) => requisitar(`/blog/admin/posts/${id}`, { signal });
export const salvarPost = (id, dados) =>
  requisitar(id ? `/blog/admin/posts/${id}` : "/blog/admin/posts", { metodo: "POST", corpo: dados });
export const removerPost = (id) => requisitar(`/blog/admin/posts/${id}/remover`, { metodo: "POST", corpo: {} });
export const anunciarPost = (id) => requisitar(`/blog/admin/posts/${id}/anunciar`, { metodo: "POST", corpo: {} });

// ---------------------------------------------------------------------------
// Transmissões
// ---------------------------------------------------------------------------
export const listarTransmissoes = (signal) => requisitar("/transmissoes", { signal });
export const salvarTransmissao = (id, dados) =>
  requisitar(id ? `/transmissoes/${id}` : "/transmissoes", { metodo: "POST", corpo: dados });
export const mudarStatusTransmissao = (id, status) =>
  requisitar(`/transmissoes/${id}/status`, { metodo: "POST", corpo: { status } });
export const removerTransmissao = (id) =>
  requisitar(`/transmissoes/${id}/remover`, { metodo: "POST", corpo: {} });

// ---------------------------------------------------------------------------
// Academia
// ---------------------------------------------------------------------------
export const listarCursos = (signal) => requisitar("/academia", { signal });
export const lerCurso = (slug, signal) => requisitar(`/academia/cursos/${encodeURIComponent(slug)}`, { signal });
export const concluirAula = (id, concluida) =>
  requisitar(`/academia/aulas/${id}/concluir`, { metodo: "POST", corpo: { concluida } });
export const salvarCurso = (dados) => requisitar("/academia/admin/cursos", { metodo: "POST", corpo: dados });
export const removerCurso = (id) => requisitar(`/academia/admin/cursos/${id}/remover`, { metodo: "POST", corpo: {} });
export const salvarAula = (dados) => requisitar("/academia/admin/aulas", { metodo: "POST", corpo: dados });
export const removerAula = (id) => requisitar(`/academia/admin/aulas/${id}/remover`, { metodo: "POST", corpo: {} });

// ---------------------------------------------------------------------------
// Análise de desempenho
// ---------------------------------------------------------------------------
export const consultarAnalise = (campeonatoId, signal) =>
  requisitar(`/analise${campeonatoId ? `?campeonatoId=${campeonatoId}` : ""}`, { signal });
export const consultarAnaliseJogador = (id, signal) => requisitar(`/analise/jogadores/${id}`, { signal });

// ---------------------------------------------------------------------------
// Coach
// ---------------------------------------------------------------------------
export const consultarCoach = (signal) => requisitar("/coach", { signal });
export const consultarCoachCampeao = (id, signal) =>
  requisitar(`/coach/campeoes/${encodeURIComponent(id)}`, { signal });
export const consultarGuia = (campeao, inimigo, signal) =>
  requisitar(`/coach/campeoes/${encodeURIComponent(campeao)}/guias/${encodeURIComponent(inimigo)}`, { signal });
export const consultarDetalhesCampeao = (id, signal) =>
  requisitar(`/campeoes/${encodeURIComponent(id)}/detalhes`, { signal });
export const salvarCoachCampeao = (id, dados) =>
  requisitar(`/coach/admin/campeoes/${encodeURIComponent(id)}`, { metodo: "POST", corpo: dados });
export const salvarGuia = (campeao, inimigo, dados) =>
  requisitar(`/coach/admin/campeoes/${encodeURIComponent(campeao)}/guias/${encodeURIComponent(inimigo)}`, {
    metodo: "POST",
    corpo: dados,
  });
export const removerGuia = (campeao, inimigo) =>
  requisitar(`/coach/admin/campeoes/${encodeURIComponent(campeao)}/guias/${encodeURIComponent(inimigo)}/remover`, {
    metodo: "POST",
    corpo: {},
  });
export const pedirCoaching = (dados) => requisitar("/coach/agendamentos", { metodo: "POST", corpo: dados });
export const meusPedidosCoaching = (signal) => requisitar("/coach/agendamentos/meus", { signal });
export const cancelarPedidoCoaching = (id) =>
  requisitar(`/coach/agendamentos/${id}/cancelar`, { metodo: "POST", corpo: {} });
export const listarPedidosCoaching = (status, signal) =>
  requisitar(`/coach/admin/agendamentos${status ? `?status=${status}` : ""}`, { signal });
export const responderPedidoCoaching = (id, dados) =>
  requisitar(`/coach/admin/agendamentos/${id}`, { metodo: "POST", corpo: dados });
export const salvarServicoCoach = (dados) => requisitar("/coach/admin/servicos", { metodo: "POST", corpo: dados });
export const removerServicoCoach = (id) =>
  requisitar(`/coach/admin/servicos/${id}/remover`, { metodo: "POST", corpo: {} });

// ---------------------------------------------------------------------------
// Atendimento (administração)
// ---------------------------------------------------------------------------
export const listarAtendimento = (status, signal) =>
  requisitar(`/admin/atendimento${status ? `?status=${status}` : ""}`, { signal });
export const mudarStatusAtendimento = (protocolo, dados) =>
  requisitar(`/admin/atendimento/${protocolo}/status`, { metodo: "POST", corpo: dados });
export const responderAtendimento = (protocolo, dados) =>
  requisitar(`/admin/atendimento/${protocolo}/responder`, { metodo: "POST", corpo: dados });
export const diagnosticoEmail = (signal) => requisitar("/admin/email", { signal });
export const testarEmail = () => requisitar("/admin/email/teste", { metodo: "POST", corpo: {} });

// Utilidades de exibição.
export function formatarData(valor, comHora = false) {
  if (!valor) return "";
  return new Date(valor).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(comHora ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function formatarPreco(centavos) {
  if (centavos === null || centavos === undefined) return "Valor a combinar";
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// ---------------------------------------------------------------------------
// Dados do League of Legends (Data Dragon via backend) e build do coach
// ---------------------------------------------------------------------------
const cacheLol = {};

function dadosLol(tipo) {
  if (!cacheLol[tipo]) {
    cacheLol[tipo] = requisitar(`/lol/${tipo}`).catch((erro) => {
      delete cacheLol[tipo];
      throw erro;
    });
  }
  return cacheLol[tipo];
}

export const consultarRunas = () => dadosLol("runas");
export const consultarItens = () => dadosLol("itens");
export const consultarFeiticos = () => dadosLol("feiticos");

export const salvarBuildCoach = (campeaoId, dados) =>
  requisitar(`/coach/admin/campeoes/${encodeURIComponent(campeaoId)}/build`, { metodo: "POST", corpo: dados });

export const salvarSkinCoach = (campeaoId, num) =>
  requisitar(`/coach/admin/campeoes/${encodeURIComponent(campeaoId)}/skin`, { metodo: "POST", corpo: { num } });

// ---------------------------------------------------------------------------
// Draft rápido (salas com link por time)
// ---------------------------------------------------------------------------
export const criarSala = (dados) => requisitar("/salas", { metodo: "POST", corpo: dados });
export const consultarSala = (id, codigo, signal) =>
  requisitar(`/salas/${id}${codigo ? `?t=${encodeURIComponent(codigo)}` : ""}`, { signal });
export const acaoSala = (id, acao, corpo) =>
  requisitar(`/salas/${id}/${acao}`, { metodo: "POST", corpo });
export const fixarTransmissao = (id, fixada) =>
  requisitar(`/transmissoes/${id}/fixar`, { metodo: "POST", corpo: { fixada } });

// Ranking por Score (0–100) e painel de segurança.
export const consultarScore = (split, rota, signal) => {
  const p = new URLSearchParams();
  if (split) p.set("split", split);
  if (rota) p.set("rota", rota);
  const q = p.toString();
  return requisitar(`/rankings/score${q ? `?${q}` : ""}`, { signal });
};
export const consultarSeguranca = (signal) => requisitar("/admin/seguranca", { signal });

// ---------------------------------------------------------------------------
// Busca global, exportação de dados e saúde do banco
// ---------------------------------------------------------------------------
export const buscarGlobal = (termo, signal) =>
  requisitar(`/busca?q=${encodeURIComponent(termo)}`, { signal });
export const urlMeusDados = () => `${API_URL}/conta/meus-dados`;
export const consultarBanco = (signal) => requisitar("/admin/banco", { signal });
export const executarManutencao = () =>
  requisitar("/admin/banco/manutencao", { metodo: "POST", corpo: {} });
export const definirDivisaoEquipe = (id, divisao) =>
  requisitar(`/admin/equipes/${id}/divisao`, { metodo: "PUT", corpo: { divisao: divisao || null } });
export const consultarErros = (signal) => requisitar("/admin/erros", { signal });
export const limparErros = () => requisitar("/admin/erros/limpar", { metodo: "POST", corpo: {} });

// Score atual, posição e evolução diária (tipo: "jogadores" ou "times").
export const consultarScoreDe = (tipo, id, signal) =>
  requisitar(`/rankings/${tipo}/${id}`, { signal });
