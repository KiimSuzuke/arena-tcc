// Lista compartilhada pelo cabeçalho e pelo rodapé.
// eslint-disable-next-line react-refresh/only-export-components
export const linksArena = [
  { texto: "Início", destino: "/" },
  { texto: "Dashboard", destino: "/dashboard" },
  { texto: "Time", destino: "/time" },
  { texto: "Blog", destino: "/blog" },
  { texto: "Serviços", destino: "/servicos" },
  { texto: "Torneios", destino: "/torneios" },
  { texto: "Draft", destino: "/draft" },
  { texto: "Ao Vivo", destino: "/transmissoes" },
  { texto: "Coach", destino: "/coach" },
  { texto: "Academia", destino: "/academia" },
  { texto: "Campeões", destino: "/campeoes" },
  { texto: "Rankings", destino: "/rankings" },
  { texto: "Contato", destino: "/contato" },
];

export function MarcaArena() {
  return (
    <span className="ar-marca-textos">
      <strong>ARENA<span className="ar-marca-ponto">.</span></strong>
      <small>e-Sports Platform</small>
    </span>
  );
}

export function IconeArena({ nome, ...props }) {
  const desenhos = {
    sino: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),

    conversa: (
      <>
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
        <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />
      </>
    ),

    painel: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="M7 15v2m5-7v7m5-11v11" />
      </>
    ),

    pessoa: (
      <>
        <circle cx="12" cy="7" r="4" />
        <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
      </>
    ),

    ajustes: (
      <>
        <path d="M4 7h16M4 17h16" />
        <circle cx="9" cy="7" r="3" />
        <circle cx="15" cy="17" r="3" />
      </>
    ),

    sair: (
      <path d="M10 3H4v18h6M10 12h11m-4-4 4 4-4 4" />
    ),

    trofeu: (
      <>
        <path d="M7 3h10v7a5 5 0 0 1-10 0V3Z" />
        <path d="M7 5H3v3a5 5 0 0 0 5 5m9-8h4v3a5 5 0 0 1-5 5M12 15v6m-5 0h10" />
      </>
    ),

    tv: (
      <>
        <rect x="3" y="7" width="18" height="14" rx="2" />
        <path d="m8 2 4 5 4-5m-6 9 5 3-5 3v-6Z" />
      </>
    ),

    grupo: (
      <>
        <circle cx="12" cy="7" r="3" />
        <path d="M6 21v-2a6 6 0 0 1 12 0v2M4 5a3 3 0 0 0 0 6m16-6a3 3 0 0 1 0 6M2 20v-3a4 4 0 0 1 3-4m17 7v-3a4 4 0 0 0-3-4" />
      </>
    ),

    seta: <path d="m8 10 4 4 4-4" />,

    menu: <path d="M4 6h16M4 12h16M4 18h16" />,

    fechar: <path d="m6 6 12 12M18 6 6 18" />,

    lupa: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </>
    ),

    acessibilidade: (
      <>
        <circle cx="12" cy="4.5" r="1.8" />
        <path d="M5 8.5c2.3.7 4.6 1 7 1s4.7-.3 7-1" />
        <path d="M12 9.5v4.5m0 0-3 6.5m3-6.5 3 6.5" />
      </>
    ),
  };

  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {desenhos[nome]}
    </svg>
  );
}