import { avatarDe } from "./LobbyService";
import { corDe, iniciais } from "./utils";


// Avatar redondo com a bolinha de presença (como no Discord).
export default function Avatar({ usuario, tamanho = 40, presenca, falando = false }) {
  const foto = avatarDe(usuario);
  return (
    <span
      className="lb-avatar"
      data-falando={falando || undefined}
      style={{ "--lb-tamanho": `${tamanho}px`, "--lb-cor": corDe(usuario?.id) }}
      aria-hidden="true"
    >
      {foto ? <img src={foto} alt="" loading="lazy" /> : <span className="lb-avatar-iniciais">{iniciais(usuario?.nome)}</span>}
      {presenca && <span className="lb-presenca" data-status={presenca} />}
    </span>
  );
}
