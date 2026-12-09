import { useEffect, useState } from "react";
import { useConta } from "../context/ContaContext";
import { mensagemErro } from "../services/api";
import { elite as apiElite } from "./LobbyService";
import { SeloElite } from "./Perfil";
import Icone from "./Icones";

const VANTAGENS = [
  { icone: "tela", titulo: "Transmissão em Full HD", texto: "1920×1080 a 60 fps (grátis: 1280×720 a 30 fps).", gratis: "720p 30 fps", elite: "1080p 60 fps" },
  { icone: "emoji", titulo: "Emojis em qualquer lugar", texto: "Use os emojis dos seus servidores em todas as conversas.", gratis: "Só no próprio servidor", elite: "Em qualquer conversa" },
  { icone: "imagem", titulo: "Imagens maiores", texto: "Envie imagens de até 10 MB.", gratis: "2 MB", elite: "10 MB" },
  { icone: "editar", titulo: "Mensagens maiores", texto: "Escreva até 4000 caracteres por mensagem.", gratis: "2000", elite: "4000" },
  { icone: "pincel", titulo: "Perfil do seu jeito", texto: "Banner em degradê, cor de destaque e decoração animada no avatar.", gratis: "Bio e status", elite: "Banner, cor e decoração" },
  { icone: "estrela", titulo: "Temas do app", texto: "Meia-noite, Aurora, Sakura, Oceano e Brasa.", gratis: "Padrão", elite: "6 temas" },
  { icone: "foguete", titulo: "2 impulsos de servidor", texto: "Suba o nível dos seus servidores e libere mais vagas de emoji.", gratis: "—", elite: "2 impulsos" },
  { icone: "diamante", titulo: "Selo Elite", texto: "O selo aparece no seu nome, nas mensagens e no perfil.", gratis: "—", elite: "Selo no perfil" },
];

const data = (v) => (v ? new Date(v).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" }) : "");
// Elite sem prazo (equipe do ARENA ou concessão vitalícia) vem com data no ano 9999.
const vitalicio = (v) => Boolean(v) && new Date(v).getUTCFullYear() >= 9000;

// Página do ARENA Elite (o plano premium do Lobby, como o Nitro do Discord).
export default function Elite({ app }) {
  const { usuario } = useConta();
  const info = app.eliteInfo;
  const [codigo, setCodigo] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function resgatar(e) {
    e.preventDefault();
    setErro("");
    setMensagem("");
    setOcupado(true);
    try {
      const r = await apiElite.resgatar(codigo.trim());
      setMensagem(r.mensagem);
      setCodigo("");
      await app.recarregarElite();
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="lb-elite">
      <section className="lb-elite-heroi">
        <span className="lb-elite-gema" aria-hidden="true">
          <Icone nome="diamante" tamanho={44} />
        </span>
        <h1>ARENA Elite</h1>
        <p>Mais qualidade nas transmissões, emojis em qualquer conversa, perfil personalizado e impulsos para os seus servidores.</p>
        {info?.elite ? (
          <p className="lb-elite-ativo" role="status">
            <SeloElite />{" "}
            {vitalicio(info.ate) ? (
              <>
                Seu ARENA Elite é <strong>vitalício</strong>: todas as vantagens, sem prazo.
              </>
            ) : (
              <>
                Você é Elite até <strong>{data(info.ate)}</strong>.
              </>
            )}
          </p>
        ) : (
          <div className="lb-elite-planos">
            {(info?.planos ?? []).map((plano) => (
              <div key={plano.id} className="lb-elite-plano">
                <strong>{plano.nome}</strong>
                <span>{plano.preco}</span>
                {info?.pagamento?.disponivel ? (
                  <a className="lb-botao lb-botao-elite" href={info.pagamento.link} target="_blank" rel="noopener noreferrer">
                    Assinar
                  </a>
                ) : (
                  <span className="lb-dica">Pagamento online em breve</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="lb-elite-resgatar" aria-labelledby="lb-resgatar-titulo">
        <h2 id="lb-resgatar-titulo">
          <Icone nome="presente" tamanho={22} /> Tem um código de presente?
        </h2>
        <form onSubmit={resgatar}>
          <label className="sr-only" htmlFor="lb-codigo-elite">
            Código de presente
          </label>
          <input
            id="lb-codigo-elite"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            maxLength={19}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="lb-botao lb-botao-elite" disabled={ocupado || codigo.trim().length < 19}>
            Resgatar
          </button>
        </form>
        {mensagem && <p className="lb-elite-ok" role="status">{mensagem}</p>}
        {erro && <p className="lb-aviso-inline" role="alert">{erro}</p>}
        {info?.elite && (
          <p className="lb-dica">
            Impulsos: {info.impulsos.usados} de {info.impulsos.total} usados
            {info.impulsos.servidores.length > 0 && ` (${info.impulsos.servidores.map((s) => s.nome).join(", ")})`}. Use o menu de
            cada servidor para impulsionar.
          </p>
        )}
      </section>

      <section aria-labelledby="lb-vantagens-titulo">
        <h2 id="lb-vantagens-titulo" className="lb-elite-subtitulo">
          O que vem no Elite
        </h2>
        <ul className="lb-elite-vantagens">
          {VANTAGENS.map((v) => (
            <li key={v.titulo}>
              <span className="lb-elite-icone" aria-hidden="true">
                <Icone nome={v.icone} tamanho={26} />
              </span>
              <strong>{v.titulo}</strong>
              <p>{v.texto}</p>
            </li>
          ))}
        </ul>

        <div className="lb-tabela-rolagem" tabIndex={0} role="region" aria-label="Comparação entre os planos">
          <table className="lb-elite-tabela">
            <caption className="sr-only">Comparação entre o plano grátis e o ARENA Elite</caption>
            <thead>
              <tr>
                <th scope="col">Recurso</th>
                <th scope="col">Grátis</th>
                <th scope="col">
                  <SeloElite /> Elite
                </th>
              </tr>
            </thead>
            <tbody>
              {VANTAGENS.map((v) => (
                <tr key={v.titulo}>
                  <th scope="row">{v.titulo}</th>
                  <td>{v.gratis}</td>
                  <td>{v.elite}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {usuario?.administrador && <PainelAdmin />}
    </div>
  );
}

// Administração: gerar códigos de presente e conceder/retirar dias.
function PainelAdmin() {
  const [presentes, setPresentes] = useState(null);
  const [dias, setDias] = useState(30);
  const [quantidade, setQuantidade] = useState(1);
  const [observacao, setObservacao] = useState("");
  const [novos, setNovos] = useState([]);
  const [usuarioId, setUsuarioId] = useState("");
  const [diasUsuario, setDiasUsuario] = useState(30);
  const [semPrazo, setSemPrazo] = useState(false);
  const [aviso, setAviso] = useState("");
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    apiElite
      .presentes(controle.signal)
      .then(setPresentes)
      .catch((error) => !controle.signal.aborted && setAviso(mensagemErro(error)));
    return () => controle.abort();
  }, [versao]);

  async function gerar(e) {
    e.preventDefault();
    setAviso("");
    try {
      const r = await apiElite.criarPresentes(Number(dias), Number(quantidade), observacao);
      setNovos(r.codigos);
      setVersao((v) => v + 1);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  async function conceder(e) {
    e.preventDefault();
    setAviso("");
    try {
      const r = await apiElite.conceder(Number(usuarioId), Number(diasUsuario), semPrazo);
      setAviso(r.ate && !vitalicio(r.ate) ? `${r.mensagem} Válido até ${data(r.ate)}.` : r.mensagem);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  return (
    <section className="lb-elite-admin" aria-labelledby="lb-elite-admin-titulo">
      <h2 id="lb-elite-admin-titulo">Administração do Elite</h2>
      <div className="lb-elite-admin-grade">
        <form onSubmit={gerar}>
          <h3>Gerar códigos de presente</h3>
          <label htmlFor="lb-dias">Dias de Elite</label>
          <input id="lb-dias" type="number" min={1} max={3650} value={dias} onChange={(e) => setDias(e.target.value)} />
          <label htmlFor="lb-qtd">Quantidade</label>
          <input id="lb-qtd" type="number" min={1} max={50} value={quantidade} onChange={(e) => setQuantidade(e.target.value)} />
          <label htmlFor="lb-obs">Observação (para quem é)</label>
          <input id="lb-obs" value={observacao} maxLength={120} onChange={(e) => setObservacao(e.target.value)} />
          <button type="submit" className="lb-botao lb-botao-elite">
            Gerar
          </button>
          {novos.length > 0 && (
            <ul className="lb-codigos" aria-label="Códigos gerados">
              {novos.map((c) => (
                <li key={c}>
                  <code>{c}</code>
                </li>
              ))}
            </ul>
          )}
        </form>
        <form onSubmit={conceder}>
          <h3>Conceder ou retirar dias</h3>
          <label htmlFor="lb-usuario-elite">ID da pessoa (o número depois do # no Lobby)</label>
          <input id="lb-usuario-elite" type="number" min={1} value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} required />
          <label htmlFor="lb-dias-usuario">Dias (negativo para retirar)</label>
          <input
            id="lb-dias-usuario"
            type="number"
            min={-3650}
            max={3650}
            value={diasUsuario}
            disabled={semPrazo}
            onChange={(e) => setDiasUsuario(e.target.value)}
          />
          <label className="lb-checagem">
            <input type="checkbox" checked={semPrazo} onChange={(e) => setSemPrazo(e.target.checked)} /> Vitalício (sem prazo)
          </label>
          <button type="submit" className="lb-botao lb-botao-elite">
            Aplicar
          </button>
        </form>
      </div>
      {aviso && <p className="lb-aviso-inline" role="status">{aviso}</p>}
      {presentes && presentes.length > 0 && (
        <div className="lb-tabela-rolagem" tabIndex={0} role="region" aria-label="Últimos códigos de presente">
          <table className="lb-elite-tabela">
            <caption>Últimos códigos</caption>
            <thead>
              <tr>
                <th scope="col">Código</th>
                <th scope="col">Dias</th>
                <th scope="col">Observação</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {presentes.slice(0, 50).map((p) => (
                <tr key={p.codigo}>
                  <td>
                    <code>{p.codigo}</code>
                  </td>
                  <td>{p.dias}</td>
                  <td>{p.observacao || "—"}</td>
                  <td>{p.resgatadoEm ? `Usado por ${p.resgatadoPor ?? "conta removida"} em ${data(p.resgatadoEm)}` : "Disponível"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
