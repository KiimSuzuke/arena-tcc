// Ícones do Lobby em SVG (traço de 2px, cor do texto). Desenhados para o ARENA:
// simples, legíveis em 16–24px e sem depender de fonte de emoji.

const P = {
  hash: <path d="M9 3 7 21M17 3l-2 18M4 9h17M3 15h17" />,
  voz: (
    <>
      <path d="M4 9v6h4l5 4V5L8 9H4Z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
    </>
  ),
  vozMuda: (
    <>
      <path d="M4 9v6h4l5 4V5L8 9H4Z" />
      <path d="m17 9 5 6M22 9l-5 6" />
    </>
  ),
  pin: (
    <>
      <path d="M9 3h6l-1 5 3 3v2H7v-2l3-3-1-5Z" />
      <path d="M12 13v8" />
    </>
  ),
  sino: (
    <>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2Z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </>
  ),
  sinoMudo: (
    <>
      <path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l2 2H8" />
      <path d="M10 20a2 2 0 0 0 4 0M3 3l18 18" />
    </>
  ),
  busca: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  membros: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6" />
    </>
  ),
  amigos: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  adicionarPessoa: (
    <>
      <circle cx="10" cy="8" r="4" />
      <path d="M2 21a8 8 0 0 1 13.5-5.8M19 14v6M16 17h6" />
    </>
  ),
  telefone: (
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
  ),
  desligar: (
    <path d="M3 14.5c5-5 13-5 18 0l-2.5 2.5-3.5-1.5v-2.5a9 9 0 0 0-6 0v2.5L5.5 17 3 14.5Z" />
  ),
  video: (
    <>
      <rect x="2.5" y="6" width="13" height="12" rx="2.5" />
      <path d="m15.5 10.5 6-3.5v10l-6-3.5" />
    </>
  ),
  videoDesligado: (
    <>
      <path d="M15.5 13.5V8.5a2.5 2.5 0 0 0-2.5-2.5H8M4 6.3A2.5 2.5 0 0 0 2.5 8.5v7A2.5 2.5 0 0 0 5 18h8a2.5 2.5 0 0 0 2.2-1.3" />
      <path d="m15.5 10.5 6-3.5v10l-3-1.8M3 3l18 18" />
    </>
  ),
  tela: (
    <>
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8 21h8M12 17v4M9 11l3-3 3 3M12 8v6" />
    </>
  ),
  microfone: (
    <>
      <rect x="9" y="2.5" width="6" height="11.5" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </>
  ),
  microfoneMudo: (
    <>
      <path d="M15 9.5V5.5a3 3 0 0 0-5.8-1M9 9v2a3 3 0 0 0 4.6 2.5" />
      <path d="M5.5 11a6.5 6.5 0 0 0 10.6 5M18.5 11a6.4 6.4 0 0 1-.6 2.7M12 17.5V21M8.5 21h7M3 3l18 18" />
    </>
  ),
  fone: (
    <>
      <path d="M3.5 16v-4a8.5 8.5 0 0 1 17 0v4" />
      <rect x="3" y="14" width="5" height="7" rx="2" />
      <rect x="16" y="14" width="5" height="7" rx="2" />
    </>
  ),
  foneMudo: (
    <>
      <path d="M3.5 16v-4a8.5 8.5 0 0 1 2.8-6.3M9.2 4a8.5 8.5 0 0 1 11.3 8v4" />
      <rect x="3" y="14" width="5" height="7" rx="2" />
      <path d="M18.4 21H18a2 2 0 0 1-2-2v-3M3 3l18 18" />
    </>
  ),
  engrenagem: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.5 7.5 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 2.6-1.5l2.4 1 2-3.4-2-1.6Z" />
    </>
  ),
  mais: <path d="M12 5v14M5 12h14" />,
  maisCirculo: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  emoji: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8 14.5a4.5 4.5 0 0 0 8 0M9 9.5h.01M15 9.5h.01" />
    </>
  ),
  reagir: (
    <>
      <path d="M20.6 10.3A9 9 0 1 1 13.7 3.2" />
      <path d="M8 14.5a4.5 4.5 0 0 0 8 0M9 9.5h.01M15 9.5h.01M19 2v6M16 5h6" />
    </>
  ),
  presente: (
    <>
      <rect x="3" y="8" width="18" height="5" rx="1" />
      <path d="M5 13v8h14v-8M12 8v13M12 8C10.5 4 6.5 4 7 6.5S12 8 12 8ZM12 8c1.5-4 5.5-4 5-1.5S12 8 12 8Z" />
    </>
  ),
  enquete: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  enviar: <path d="m3 11 18-8-7 18-3-7-8-3ZM11 14l4-4" />,
  responder: <path d="M10 7 4 12l6 5M4 12h10a6 6 0 0 1 6 6v1" />,
  editar: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />,
  lixeira: <path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13h11l1-13M9 7V4h6v3" />,
  pontos: (
    <>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </>
  ),
  fechar: <path d="M6 6l12 12M18 6 6 18" />,
  chevronBaixo: <path d="m6 9 6 6 6-6" />,
  chevronDireita: <path d="m9 6 6 6-6 6" />,
  voltar: <path d="M15 6l-6 6 6 6" />,
  download: <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />,
  coroa: <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8Z" />,
  escudo: <path d="M12 3 4.5 6v6c0 4.5 3.2 8 7.5 9 4.3-1 7.5-4.5 7.5-9V6L12 3Z" />,
  foguete: (
    <>
      <path d="M14 4c3-1.5 6-1 6-1s.5 3-1 6l-6.5 6.5-5-5L14 4Z" />
      <path d="M7.5 10.5 4 10l2.5-3.5h4M13.5 16.5 14 20l3.5-2.5v-4M6.5 17.5 4 20" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" />
    </>
  ),
  copiar: (
    <>
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
    </>
  ),
  sair: <path d="M15 4h4v16h-4M10 17l5-5-5-5M15 12H3" />,
  cadeado: (
    <>
      <rect x="4.5" y="10.5" width="15" height="10.5" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  alerta: <path d="M12 3 2 20h20L12 3ZM12 10v4M12 17h.01" />,
  bloquear: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m5.6 5.6 12.8 12.8" />
    </>
  ),
  ajuda: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01" />
    </>
  ),
  caixa: <path d="M3 13h5l1.5 3h5l1.5-3h5M5 5h14l2 8v6H3v-6l2-8Z" />,
  imagem: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="m21 16-5-5-9 9" />
    </>
  ),
  arquivo: <path d="M14 3H6v18h12V7l-4-4ZM14 3v4h4" />,
  tela_cheia: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  celular: (
    <>
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M11 18.5h2" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  inicio: <path d="M5 7.5A3.5 3.5 0 0 1 8.5 4h7A3.5 3.5 0 0 1 19 7.5v5a3.5 3.5 0 0 1-3.5 3.5H11l-4.5 4v-4A3.5 3.5 0 0 1 5 12.5v-5Z" />,
  bussola: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
    </>
  ),
  estrela: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z" />,
  diamante: <path d="M6 4h12l3.5 5L12 21 2.5 9 6 4ZM2.5 9h19M9 4l-2 5 5 12 5-12-2-5" />,
  lua: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />,
  olho: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  teclado: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
    </>
  ),
  pincel: <path d="M18 3l3 3-9.5 9.5-3-3L18 3ZM8.5 12.5c-2.5 0-4 1.5-4 4 0 1.5-1 2.5-2 3 3 1 7.5.5 8.5-2.5l-2.5-4.5Z" />,
  cartao: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="2" />
      <circle cx="8.5" cy="11" r="2.2" />
      <path d="M5 16a3.5 3.5 0 0 1 7 0M14.5 10h4M14.5 13.5h4" />
    </>
  ),
  acessibilidade: (
    <>
      <circle cx="12" cy="4.5" r="1.8" />
      <path d="M5 8.5 12 10l7-1.5M12 10v4.5l-3.5 6.5M12 14.5l3.5 6.5" />
    </>
  ),
  dados: <path d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3ZM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />,
  marcar: <path d="M4 12.5 9 17.5 20 6.5M4 6.5h6" />,
};

export default function Icone({ nome, tamanho = 20, className, titulo }) {
  return (
    <svg
      className={className ? `lb-svg ${className}` : "lb-svg"}
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={titulo ? undefined : "true"}
      role={titulo ? "img" : undefined}
      aria-label={titulo}
      focusable="false"
    >
      {P[nome] ?? P.ajuda}
    </svg>
  );
}
