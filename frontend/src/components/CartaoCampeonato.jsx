import { Link } from "react-router";

export default function CartaoCampeonato({ campeonato }) {
    return (
        <article className="cartao">
            <span className="jogo">{campeonato.jogo}</span>

            <h2>{campeonato.nome}</h2>

            <p className="status">{campeonato.status}</p>

            <div className="vagas">
                <span>Equipes inscritas</span>

                <strong>
                    {campeonato.equipesInscritas}/{campeonato.limiteEquipes}
                </strong>
            </div>
        <Link
            to={`/campeonatos/${campeonato.id}`}
            className="botao-secundario link-detalhes"
            aria-label={`Ver detalhes de ${campeonato.nome}`}
        >
            Ver detalhes
        </Link>
        </article>
    );
}
