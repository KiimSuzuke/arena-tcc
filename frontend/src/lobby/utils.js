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

export const dataHora = (data) =>
  new Date(data).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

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
