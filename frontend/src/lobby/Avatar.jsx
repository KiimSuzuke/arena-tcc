import { avatarDe } from "./LobbyService";
import { corDe, iniciais } from "./utils";

// Avatar redondo com a bolinha de presença (como no Discord) e, no ARENA
// Elite, uma decoração animada em volta.
export default function Avatar({ usuario, tamanho = 40, presenca, falando = false, decoracao }) {
  const foto = avatarDe(usuario);
  const enfeite = decoracao && decoracao !== "nenhuma" ? decoracao : undefined;
  return (
    <span
      className="lb-avatar"
      data-falando={falando || undefined}
      data-decoracao={enfeite}
      style={{ "--lb-tamanho": `${tamanho}px`, "--lb-cor": corDe(usuario?.id) }}
      aria-hidden="true"
    >
      {foto ? <img src={foto} alt="" loading="lazy" /> : <span className="lb-avatar-iniciais">{iniciais(usuario?.nome)}</span>}
      {presenca && <span className="lb-presenca" data-status={presenca} />}
    </span>
  );
}
