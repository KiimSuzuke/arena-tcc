import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { mensagemErro } from "../services/api";
import {
  formatarData,
  listarTransmissoes,
  mudarStatusTransmissao,
  removerTransmissao,
  salvarTransmissao,
} from "../services/PlataformaService";
import "../GestaoArena.css";
import "../PlataformaArena.css";

function urlPlayer(t) {
  if (t.plataforma === "youtube") {
    return `https://www.youtube-nocookie.com/embed/${t.canal}?rel=0`;
  }
  // A Twitch exige o domínio que incorpora o player no parâmetro "parent".
  return `https://player.twitch.tv/?channel=${t.canal}&parent=${window.location.hostname}&muted=true`;
}

function urlExterna(t) {
  return t.plataforma === "youtube"
    ? `https://www.youtube.com/watch?v=${t.canal}`
    : `https://www.twitch.tv/${t.canal}`;
}

function paraCampoData(valor) {
  if (!valor) return "";
  const data = new Date(valor);
  const local = new Date(data.getTime() - data.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

const vazio = {
  id: null,
  titulo: "",
  descricao: "",
  plataforma: "twitch",
  canal: "",
  campeonatoId: "",
  inicioPrevisto: "",
  destaqueCoach: false,
};

function Formulario({ dados, inicial, aoSalvar, aoCancelar }) {
  const [campos, setCampos] = useState(inicial);
  const [estado, setEstado] = useState({ ocupado: false, erro: "" });

  async function enviar(evento) {
    evento.preventDefault();
    setEstado({ ocupado: true, erro: "" });

    try {
      await salvarTransmissao(campos.id, {
        ...campos,
        campeonatoId: campos.campeonatoId ? Number(campos.campeonatoId) : null,
        inicioPrevisto: campos.inicioPrevisto ? new Date(campos.inicioPrevisto).toISOString() : null,
      });
      aoSalvar(campos.id ? "Transmissão atualizada." : "Transmissão cadastrada.");
    } catch (error) {
      setEstado({ ocupado: false, erro: mensagemErro(error) });
    }
  }

  return (
    <form className="gs-formulario" onSubmit={enviar}>
      <div className="gs-campo largo">
        <label htmlFor="tr-titulo">Título</label>
        <input id="tr-titulo" required maxLength={120} value={campos.titulo} onChange={(e) => setCampos({ ...campos, titulo: e.target.value })} />
      </div>
      <div className="gs-campo">
        <label htmlFor="tr-plataforma">Plataforma</label>
        <select id="tr-plataforma" value={campos.plataforma} onChange={(e) => setCampos({ ...campos, plataforma: e.target.value })}>
          <option value="twitch">Twitch</option>
          <option value="youtube">YouTube</option>
        </select>
      </div>
      <div className="gs-campo">
        <label htmlFor="tr-canal">{campos.plataforma === "twitch" ? "Canal ou link da Twitch" : "Link do vídeo ou da live"}</label>
        <input id="tr-canal" required value={campos.canal} placeholder={campos.plataforma === "twitch" ? "twitch.tv/seucanal" : "https://youtube.com/live/..."} onChange={(e) => setCampos({ ...campos, canal: e.target.value })} />
      </div>
      <div className="gs-campo">
        <label htmlFor="tr-campeonato">Campeonato (opcional)</label>
        <select id="tr-campeonato" value={campos.campeonatoId} onChange={(e) => setCampos({ ...campos, campeonatoId: e.target.value })}>
          <option value="">Nenhum</option>
          {dados.campeonatos.map((c) => (
            <option key={c.id} value={c.id}>{c.nome}</option>
          ))}
        </select>
      </div>
      <div className="gs-campo">
        <label htmlFor="tr-inicio">Início previsto</label>
        <input id="tr-inicio" type="datetime-local" value={campos.inicioPrevisto} onChange={(e) => setCampos({ ...campos, inicioPrevisto: e.target.value })} />
      </div>
      <div className="gs-campo largo">
        <label htmlFor="tr-descricao">Descrição</label>
        <textarea id="tr-descricao" rows={3} maxLength={500} value={campos.descricao} onChange={(e) => setCampos({ ...campos, descricao: e.target.value })} />
      </div>
      <label className="ch-alternar largo">
        <input type="checkbox" checked={campos.destaqueCoach} onChange={(e) => setCampos({ ...campos, destaqueCoach: e.target.checked })} />
        Canal do coach (usado no botão “Assistir a live” da página Coach — só administradores)
      </label>
      <div className="gs-acoes largo">
        <button type="submit" className="botao-primario" disabled={estado.ocupado}>Salvar</button>
        <button type="button" className="botao-secundario" onClick={aoCancelar}>Cancelar</button>
      </div>
      {estado.erro && <p className="gs-erro largo" role="alert">{estado.erro}</p>}
    </form>
  );
}

function Cartao({ t, aoAlterar, aoEditar }) {
  async function status(novo) {
    try {
      const resposta = await mudarStatusTransmissao(t.id, novo);
      aoAlterar(resposta.mensagem);
    } catch (error) {
      aoAlterar(mensagemErro(error), true);
    }
  }

  return (
    <article className="tr-cartao">
      <div className="tr-cartao-corpo">
        <p className="bl-meta">
          {t.status === "ao_vivo" && <span className="ch-ao-vivo">AO VIVO</span>}
          <span className="bl-categoria">{t.plataforma === "twitch" ? "Twitch" : "YouTube"}</span>
          {t.inicioPrevisto && <time dateTime={t.inicioPrevisto}>{formatarData(t.inicioPrevisto, true)}</time>}
        </p>
        <h3>{t.titulo}</h3>
        {t.partida && (
          <p className="tr-partida">
            {t.partida.equipeA} x {t.partida.equipeB} · rodada {t.partida.rodada}
          </p>
        )}
        {t.campeonato && (
          <p className="tr-partida">
            <Link to={`/campeonatos/${t.campeonato.id}`}>{t.campeonato.nome}</Link>
          </p>
        )}
        {t.descricao && <p>{t.descricao}</p>}
        <div className="gs-acoes">
          <a href={urlExterna(t)} target="_blank" rel="noopener noreferrer" className="botao-secundario">
            Abrir na {t.plataforma === "twitch" ? "Twitch" : "YouTube"} ↗
          </a>
          {t.podeGerenciar && (
            <>
              {t.status !== "ao_vivo" && <button type="button" className="botao-primario" onClick={() => status("ao_vivo")}>Marcar ao vivo</button>}
              {t.status === "ao_vivo" && <button type="button" className="botao-secundario" onClick={() => status("encerrada")}>Encerrar</button>}
              {t.status === "encerrada" && <button type="button" className="botao-secundario" onClick={() => status("agendada")}>Reagendar</button>}
              <button type="button" className="botao-secundario" onClick={() => aoEditar(t)}>Editar</button>
              <button
                type="button"
                className="botao-perigo"
                onClick={async () => {
                  if (!window.confirm("Remover esta transmissão?")) return;
                  await removerTransmissao(t.id).catch(() => null);
                  aoAlterar("Transmissão removida.");
                }}
              >
                Remover
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export default function Transmissoes() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [palco, setPalco] = useState(null);
  const [formulario, setFormulario] = useState(null);

  const carregar = useCallback(async (signal) => {
    try {
      const resposta = await listarTransmissoes(signal);
      setDados(resposta);
      setErro("");
    } catch (error) {
      if (!signal?.aborted) setErro(mensagemErro(error));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    listarTransmissoes(controller.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));

    const relogio = setInterval(() => {
      if (document.visibilityState === "visible") carregar();
    }, 60_000);

    return () => {
      controller.abort();
      clearInterval(relogio);
    };
  }, [carregar]);

  function aoAlterar(texto, falhou = false) {
    setMensagem(falhou ? "" : texto);
    setErro(falhou ? texto : "");
    carregar();
  }

  const destaque = palco ?? dados?.aoVivo[0] ?? null;

  return (
    <main className="conteudo tr-pagina">
      <div className="titulo-pagina">
        <p className="categoria">AO VIVO</p>
        <h1>Transmissões</h1>
        <p>Partidas dos campeonatos, lives do coach e a cobertura do ARENA.</p>
      </div>

      {mensagem && <p className="gs-mensagem" role="status">{mensagem}</p>}
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {!dados && !erro && <p role="status">Carregando transmissões...</p>}

      {dados?.podeCriar && !formulario && (
        <button type="button" className="botao-primario" onClick={() => setFormulario(vazio)}>
          Cadastrar transmissão
        </button>
      )}

      {dados && formulario && (
        <section className="gs-painel">
          <h2>{formulario.id ? "Editar transmissão" : "Nova transmissão"}</h2>
          <p>Cole o link do canal da Twitch ou do vídeo do YouTube. Marque “ao vivo” quando começar.</p>
          <Formulario
            dados={dados}
            inicial={formulario}
            aoCancelar={() => setFormulario(null)}
            aoSalvar={(texto) => {
              setFormulario(null);
              aoAlterar(texto);
            }}
          />
        </section>
      )}

      {destaque && (
        <section className="tr-palco" aria-label="Transmissão em destaque">
          <div className="tr-player">
            <iframe
              key={destaque.id}
              src={urlPlayer(destaque)}
              title={destaque.titulo}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
            />
          </div>
          <div className="tr-palco-info">
            {destaque.status === "ao_vivo" && <span className="ch-ao-vivo">AO VIVO</span>}
            <h2>{destaque.titulo}</h2>
            {destaque.descricao && <p>{destaque.descricao}</p>}
          </div>
        </section>
      )}

      {dados && (
        <>
          <section className="tr-secao">
            <h2>Ao vivo agora</h2>
            {dados.aoVivo.length === 0 ? (
              <p className="ch-intro">Nenhuma transmissão ao vivo neste momento.</p>
            ) : (
              <div className="tr-grade">
                {dados.aoVivo.map((t) => (
                  <div key={t.id} className="tr-item">
                    <button type="button" className="lol-chip" aria-pressed={destaque?.id === t.id} onClick={() => setPalco(t)}>
                      Assistir aqui
                    </button>
                    <Cartao t={t} aoAlterar={aoAlterar} aoEditar={(x) => setFormulario({ ...x, campeonatoId: x.campeonato?.id ?? "", inicioPrevisto: paraCampoData(x.inicioPrevisto) })} />
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="tr-secao">
            <h2>Agenda</h2>
            {dados.agendadas.length === 0 ? (
              <p className="ch-intro">Nenhuma transmissão agendada.</p>
            ) : (
              <div className="tr-grade">
                {dados.agendadas.map((t) => (
                  <Cartao key={t.id} t={t} aoAlterar={aoAlterar} aoEditar={(x) => setFormulario({ ...x, campeonatoId: x.campeonato?.id ?? "", inicioPrevisto: paraCampoData(x.inicioPrevisto) })} />
                ))}
              </div>
            )}
          </section>

          {dados.encerradas.length > 0 && (
            <section className="tr-secao">
              <h2>Melhores momentos e reprises</h2>
              <div className="tr-grade">
                {dados.encerradas.map((t) => (
                  <div key={t.id} className="tr-item">
                    <button type="button" className="lol-chip" aria-pressed={destaque?.id === t.id} onClick={() => setPalco(t)}>
                      Assistir aqui
                    </button>
                    <Cartao t={t} aoAlterar={aoAlterar} aoEditar={(x) => setFormulario({ ...x, campeonatoId: x.campeonato?.id ?? "", inicioPrevisto: paraCampoData(x.inicioPrevisto) })} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
