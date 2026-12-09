// Utilitários do ARENA Lobby.
// Tons escuros o bastante para as iniciais em branco (contraste ≥ 4,5:1).
const CORES = ["#6b4ef0", "#2a6fc9", "#13805c", "#a35f10", "#c53030", "#9440c0", "#0b7675", "#c0306f"];

export const corDe = (id) => CORES[Math.abs(Number(id) || 0) % CORES.length];

export const iniciais = (nome = "") =>
  nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "?";

export const NOME_STATUS = {
  online: "Disponível",
  ausente: "Ausente",
  ocupado: "Não perturbe",
  invisivel: "Invisível",
  offline: "Offline",
};


// "Hoje", "Ontem" ou a data, para separar as mensagens por dia.
export function rotuloDia(data) {
  const d = new Date(data);
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return "Hoje";
  if (d.toDateString() === ontem.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

export const hora = (data) => new Date(data).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

// Como o Discord: "Hoje às 21:30", "Ontem às 19:00" ou "07/12/2026 21:30".
export function dataHora(data) {
  const d = new Date(data);
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return `Hoje às ${hora(d)}`;
  if (d.toDateString() === ontem.toDateString()) return `Ontem às ${hora(d)}`;
  return `${d.toLocaleDateString("pt-BR")} ${hora(d)}`;
}

// Data por extenso, para a dica sobre o horário da mensagem.
export const dataCompleta = (data) =>
  new Date(data).toLocaleString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const EMOJIS_RAPIDOS = ["👍", "❤️", "😂", "🔥", "😮", "😢", "🎉", "👀"];

export const EMOJIS = [
  "😀", "😁", "😂", "🤣", "😊", "😍", "😎", "🤔", "😴", "😭", "😡", "🥳", "🤯", "😱", "🙏", "👏",
  "👍", "👎", "💪", "🔥", "✨", "🎉", "💜", "❤️", "💀", "👀", "🏆", "🎮", "⚔️", "🛡️", "🎯", "🚀",
];

// ARENA Elite: decorações do avatar e temas do app.
export const DECORACOES = [
  { id: "nenhuma", nome: "Nenhuma" },
  { id: "neon", nome: "Neon" },
  { id: "fogo", nome: "Fogo" },
  { id: "galaxia", nome: "Galáxia" },
  { id: "cristal", nome: "Cristal" },
  { id: "aurora", nome: "Aurora" },
];

export const TEMAS = [
  { id: "padrao", nome: "Padrão", cores: ["#1b1926", "#6b4ef0"] },
  { id: "meia-noite", nome: "Meia-noite", cores: ["#05060a", "#3b82f6"] },
  { id: "aurora", nome: "Aurora", cores: ["#0b1d1b", "#22c55e"] },
  { id: "sakura", nome: "Sakura", cores: ["#25141d", "#ec4899"] },
  { id: "oceano", nome: "Oceano", cores: ["#0a1a2b", "#06b6d4"] },
  { id: "brasa", nome: "Brasa", cores: ["#211208", "#f97316"] },
];

// Texto sem a formatação (para prévias e notificações): esconde os spoilers.
export function textoSimples(texto = "") {
  return texto
    .replace(/\|\|[\s\S]+?\|\|/g, "▒▒▒")
    .replace(/\|\|[\s\S]*$/, "▒▒▒") // spoiler cortado no fim da prévia
    .replace(/```(?:[a-zA-Z0-9+#-]{1,20}\n)?([\s\S]*?)```/g, "$1")
    .replace(/<:([a-z0-9_]{2,32}):\d{1,9}>/g, ":$1:")
    .replace(/\*\*([\s\S]+?)\*\*/g, "$1")
    .replace(/__([\s\S]+?)__/g, "$1")
    .replace(/~~([\s\S]+?)~~/g, "$1")
    .replace(/\*([^*\n]+?)\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^> ?/gm, "")
    .replace(/^(-#|#{1,3}) /gm, "")
    .replace(/^\s*[-*] /gm, "• ")
    .replace(/\s+/g, " ")
    .trim();
}

// Estilos do nome exibido e efeitos do perfil (ARENA Elite).
export const ESTILOS_NOME = [
  { id: "padrao", nome: "Padrão" },
  { id: "neon", nome: "Neon" },
  { id: "gradiente", nome: "Gradiente" },
  { id: "fogo", nome: "Fogo" },
  { id: "gelo", nome: "Gelo" },
  { id: "ouro", nome: "Ouro" },
  { id: "pixel", nome: "Pixel" },
];

export const EFEITOS = [
  { id: "nenhum", nome: "Nenhum" },
  { id: "estrelas", nome: "Estrelas" },
  { id: "neve", nome: "Neve" },
  { id: "confete", nome: "Confete" },
  { id: "chamas", nome: "Chamas" },
  { id: "coracoes", nome: "Corações" },
];

// Fundo do banner do perfil (gradiente do Elite ou a cor de destaque).
export function fundoBanner(perfil) {
  if (perfil?.bannerDe || perfil?.bannerAte) {
    return `linear-gradient(135deg, ${perfil.bannerDe ?? perfil.bannerAte}, ${perfil.bannerAte ?? perfil.bannerDe})`;
  }
  return perfil?.corDestaque ?? "#3a3550";
}
