import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { mensagemErro } from "../../services/api";
import { conversaAtual, enviarMensagem, guardarToken, lerToken, ouvirEventos } from "../../services/SuporteService";
import "../../styles/ServicosContato.css";
import "./ChamadoSuporte.css";

const NOMES = {
  usuario: "Você",
  bot: "Assistente ARENA (IA)",
  sistema: "ARENA",
};

const STATUS = {
  bot: "Com a assistente virtual",
  oferta: "Com a assistente virtual",
  email: "Aguardando o seu e-mail",
  aguardando: "Aguardando um atendente",
  humano: "Em atendimento",
  encerrada: "Resolvido",
};

const dataHora = (valor) =>
  new Date(valor).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "short" });

// Página do chamado (link enviado por e-mail): mostra a conversa com o
// suporte e permite continuar sem login. A chave do e-mail também passa a
// valer no chat do canto da tela.
export default function ChamadoSuporte() {
  const { numero } = useParams();
  const [parametros, setParametros] = useSearchParams();
  const [token] = useState(() => parametros.get("chave") || lerToken());
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [versao, setVersao] = useState(0);
  const fimRef = useRef(null);

  // Guarda a chave e tira ela da barra de endereço.
  useEffect(() => {
    if (!parametros.get("chave") || !token) return;
    guardarToken(token);
    window.dispatchEvent(new CustomEvent("arena:suporte-token", { detail: { token } }));
    setParametros({}, { replace: true });
  }, [parametros, setParametros, token]);

  useEffect(() => {
    if (!token) return undefined;
    const controle = new AbortController();
    conversaAtual(token, controle.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => {
        if (!controle.signal.aborted) {
          setErro(error.status === 404 ? "Este link expirou ou não é válido." : mensagemErro(error));
        }
      });
    return () => controle.abort();
  }, [token, versao]);

  // Tempo real: recarrega quando chega mensagem nova.
  const ativo = Boolean(dados && dados.status !== "encerrada");
  useEffect(() => {
    if (!ativo || !token) return undefined;
    const parar = ouvirEventos("/suporte/eventos", {
      cabecalhos: { "X-Suporte-Token": token },
      aoEvento: (evento) => {
        if (evento.tipo === "mensagem" || evento.tipo === "status") setVersao((v) => v + 1);
      },
      aoReconectar: () => setVersao((v) => v + 1),
    });
    return parar;
  }, [ativo, token]);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: "nearest" });
  }, [dados]);

  async function enviar(evento) {
    evento.preventDefault();
    const valor = texto.trim();
    if (!valor) return;
    setEnviando(true);
    setAviso("");
    try {
      await enviarMensagem(token, valor);
      setTexto("");
      setVersao((v) => v + 1);
    } catch (error) {
      setAviso(mensagemErro(error));
    } finally {
      setEnviando(false);
    }
  }

  const numeroExibido = dados?.numero ?? numero;

  return (
    <main className="sc-pagina chamado-pagina">
      <div className="titulo-pagina">
        <p className="categoria">ARENA PLAYER SUPPORT</p>
        <h1>Solicitação #{numeroExibido}</h1>
        {dados && <p>{STATUS[dados.status] ?? dados.status}</p>}
      </div>

      {!token && (
        <p className="lol-erro" role="alert">
          Abra esta página pelo link do e-mail do suporte. <Link to="/contato">Falar com o ARENA</Link>
        </p>
      )}
      {erro && (
        <p role="alert">
          {erro} Se precisar, abra um novo atendimento pelo chat do canto da tela.
        </p>
      )}
      {token && !dados && !erro && <p role="status">Carregando a solicitação…</p>}

      {dados && (
        <section className="chamado" aria-label={`Conversa da solicitação ${numeroExibido}`}>
          <ol className="chamado-lista">
            {dados.mensagens.map((m) => (
              <li key={m.id} className="chamado-mensagem" data-autor={m.autor}>
                <img
                  src={m.autor === "usuario" ? "/email/usuario.png" : "/email/suporte.png"}
                  alt=""
                  width="44"
                  height="44"
                />
                <div>
                  <p className="chamado-autor">
                    <strong>
                      {m.autor === "atendente" ? m.autorNome || "Suporte ARENA" : NOMES[m.autor] ?? m.autor}
                    </strong>
                    {m.autor === "atendente" && <span> (Suporte ARENA)</span>}
                  </p>
                  <p className="chamado-data">{dataHora(m.criadoEm)}</p>
                  <p className="chamado-texto">{m.texto}</p>
                </div>
              </li>
            ))}
          </ol>
          <div ref={fimRef} />

          {dados.status === "encerrada" ? (
            <p className="chamado-fim">
              Esta solicitação foi resolvida. Se ainda precisar de ajuda, abra um novo atendimento pelo chat do
              canto da tela.
            </p>
          ) : (
            <form className="chamado-resposta" onSubmit={enviar}>
              <label htmlFor="chamado-texto">Adicionar um comentário</label>
              <textarea
                id="chamado-texto"
                rows={4}
                maxLength={2000}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                placeholder="Escreva aqui…"
              />
              <button type="submit" className="botao-primario" disabled={enviando || !texto.trim()}>
                {enviando ? "Enviando…" : "Enviar"}
              </button>
              {aviso && <p role="status">{aviso}</p>}
            </form>
          )}
        </section>
      )}
    </main>
  );
}
