export default function IconeServico({ nome, ...props }) {
  const desenhos = {
    trofeu: (
      <>
        <path d="M7 3h10v7a5 5 0 0 1-10 0V3Z" />
        <path d="M7 5H3v3a5 5 0 0 0 5 5m9-8h4v3a5 5 0 0 1-5 5M12 15v6m-5 0h10" />
      </>
    ),

    grafico: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="M7 16v-3m5 3V8m5 8v-6" />
      </>
    ),

    controle: (
      <>
        <path d="M7 7h10c2 0 3 2 4 8s-2 7-5 2H8c-3 5-6 4-5-2S5 7 7 7Z" />
        <path d="M7 10v4m-2-2h4m7-1h.01M18 13h.01" />
      </>
    ),

    tv: (
      <>
        <rect x="3" y="7" width="18" height="14" rx="2" />
        <path d="m8 2 4 5 4-5m-6 9 5 3-5 3v-6Z" />
      </>
    ),

    escudo: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),

    academia: (
      <path d="m2 9 10-6 10 6-10 6L2 9Zm4 3v6c4 3 8 3 12 0v-6m4-3v9" />
    ),

    mensagem: (
      <>
        <path d="M21 15a3 3 0 0 1-3 3H8l-5 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v9Z" />
        <path d="M7 8h10M7 12h7" />
      </>
    ),

    enviar: (
      <path d="m22 2-7 20-4-9-9-4L22 2ZM11 13 22 2" />
    ),

    email: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 6 9 7 9-7" />
      </>
    ),

    check: <path d="m5 12 4 4L19 6" />,

    seta: <path d="m6 9 6 6 6-6" />,
  };

  return (
    <svg
      width="24"
      height="24"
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