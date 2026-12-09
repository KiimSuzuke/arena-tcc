import { useEffect, useRef, useState } from "react";
import { mensagemErro } from "../services/api";
import { lobby } from "./LobbyService";
import Icone from "./Icones";

const DURACOES = [
  { horas: 1, nome: "1 hora" },
  { horas: 4, nome: "4 horas" },
  { horas: 8, nome: "8 horas" },
  { horas: 24, nome: "1 dia" },
  { horas: 72, nome: "3 dias" },
  { horas: 168, nome: "1 semana" },
];

function tempoRestante(fim, agora) {
  const ms = new Date(fim).getTime() - agora;
  if (ms <= 0) return null;
  const min = Math.ceil(ms / 60000);
  if (min < 60) return `${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 48) return `${horas} h`;
  return `${Math.round(horas / 24)} dias`;
}

// Enquete dentro de uma mensagem: votar, trocar o voto e ver o resultado.
export default function Enquete({ mensagem, eu, onAviso }) {
  const e = mensagem.enquete;
  const [agora, setAgora] = useState(() => Date.now());
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const relogio = window.setInterval(() => setAgora(Date.now()), 30000);
    return () => window.clearInterval(relogio);
  }, []);

  const restante = tempoRestante(e.terminaEm, agora);
  const encerrada = e.encerrada || !restante;
  const meus = e.opcoes.map((o, i) => (o.votos.includes(eu.id) ? i : -1)).filter((i) => i >= 0);
  const pessoas = new Set(e.opcoes.flatMap((o) => o.votos)).size;
  const maior = Math.max(...e.opcoes.map((o) => o.votos.length));
  const minha = mensagem.autor.id === eu.id;

  async function votar(opcoes) {
    setEnviando(true);
    try {
      await lobby.votar(mensagem.id, opcoes);
    } catch (error) {
      onAviso(mensagemErro(error));
    } finally {
      setEnviando(false);
    }
  }

  function escolher(i) {
    if (e.multipla) votar(meus.includes(i) ? meus.filter((x) => x !== i) : [...meus, i]);
    else votar(meus.includes(i) ? [] : [i]);
  }

  async function encerrar() {
    try {
      await lobby.encerrarEnquete(mensagem.id);
    } catch (error) {
      onAviso(mensagemErro(error));
    }
  }

  return (
    <div className="lb-enquete" role="group" aria-label={`Enquete: ${e.pergunta}`}>
      <p className="lb-enquete-pergunta">{e.pergunta}</p>
      <p className="lb-enquete-dica">
        {encerrada ? "Enquete encerrada" : e.multipla ? "Escolha uma ou mais opções" : "Escolha uma opção"}
      </p>
      <ul>
        {e.opcoes.map((o, i) => {
          const total = o.votos.length;
          const pct = pessoas ? Math.round((total / pessoas) * 100) : 0;
          const vencedora = encerrada && total > 0 && total === maior;
          const marcada = meus.includes(i);
          return (
            <li key={i}>
              <button
                type="button"
                className="lb-enquete-opcao"
                style={{ "--lb-pct": `${pct}%` }}
                aria-pressed={marcada}
                data-vencedora={vencedora || undefined}
                disabled={encerrada || enviando}
                onClick={() => escolher(i)}
              >
                <span className="lb-enquete-marca" data-multipla={e.multipla || undefined} data-marcada={marcada || undefined} aria-hidden="true">
                  {marcada && <Icone nome="check" tamanho={14} />}
                </span>
                <span className="lb-enquete-texto">{o.texto}</span>
                <span className="lb-enquete-votos" aria-hidden="true">
                  {total} · {pct}%
                </span>
                <span className="sr-only">
                  , {total} voto(s), {pct}%{vencedora ? ", mais votada" : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="lb-enquete-rodape">
        <span>
          {pessoas} {pessoas === 1 ? "pessoa votou" : "pessoas votaram"}
          {!encerrada && ` · termina em ${restante}`}
        </span>
        {!encerrada && meus.length > 0 && (
          <button type="button" className="lb-link" onClick={() => votar([])} disabled={enviando}>
            Tirar meu voto
          </button>
        )}
        {!encerrada && minha && (
          <button type="button" className="lb-link" onClick={encerrar}>
            Encerrar agora
          </button>
        )}
      </p>
    </div>
  );
}

// Formulário para criar uma enquete (abre acima da caixa de mensagem).
export function CriarEnquete({ onCriar, onFechar }) {
  const [pergunta, setPergunta] = useState("");
  const [opcoes, setOpcoes] = useState(["", ""]);
  const [horas, setHoras] = useState(24);
  const [multipla, setMultipla] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const validas = opcoes.map((o) => o.trim()).filter(Boolean);
  const repetidas = new Set(validas.map((o) => o.toLowerCase())).size !== validas.length;
  const pronta = pergunta.trim() && validas.length >= 2 && !repetidas;

  async function enviar(evento) {
    evento.preventDefault();
    if (!pronta || enviando) return;
    setEnviando(true);
    const ok = await onCriar({ pergunta: pergunta.trim(), opcoes: validas, horas, multipla });
    setEnviando(false);
    if (ok) onFechar();
  }

  return (
    <form
      className="lb-criar-enquete"
      onSubmit={enviar}
      aria-label="Criar enquete"
      onKeyDown={(e) => e.key === "Escape" && onFechar()}
    >
      <div className="lb-criar-enquete-topo">
        <h3>
          <Icone nome="enquete" tamanho={18} /> Nova enquete
        </h3>
        <button type="button" className="lb-icone" onClick={onFechar} aria-label="Fechar enquete">
          <Icone nome="fechar" tamanho={18} />
        </button>
      </div>
      <label>
        Pergunta
        <input ref={ref} value={pergunta} onChange={(e) => setPergunta(e.target.value)} maxLength={300} placeholder="Qual mapa hoje?" />
      </label>
      <fieldset>
        <legend>Opções</legend>
        {opcoes.map((o, i) => (
          <div key={i} className="lb-criar-enquete-opcao">
            <label className="sr-only" htmlFor={`lb-opcao-${i}`}>Opção {i + 1}</label>
            <input
              id={`lb-opcao-${i}`}
              value={o}
              maxLength={80}
              placeholder={`Opção ${i + 1}`}
              onChange={(e) => setOpcoes((lista) => lista.map((x, j) => (j === i ? e.target.value : x)))}
            />
            {opcoes.length > 2 && (
              <button type="button" className="lb-icone" onClick={() => setOpcoes((lista) => lista.filter((_, j) => j !== i))} aria-label={`Tirar a opção ${i + 1}`}>
                <Icone nome="fechar" tamanho={16} />
              </button>
            )}
          </div>
        ))}
        {opcoes.length < 10 && (
          <button type="button" className="lb-link" onClick={() => setOpcoes((lista) => [...lista, ""])}>
            + Adicionar opção
          </button>
        )}
        {repetidas && <p className="lb-aviso-inline" role="alert">As opções não podem se repetir.</p>}
      </fieldset>
      <div className="lb-criar-enquete-linha">
        <label>
          Duração
          <select value={horas} onChange={(e) => setHoras(Number(e.target.value))}>
            {DURACOES.map((d) => (
              <option key={d.horas} value={d.horas}>{d.nome}</option>
            ))}
          </select>
        </label>
        <label className="lb-checagem">
          <input type="checkbox" checked={multipla} onChange={(e) => setMultipla(e.target.checked)} /> Permitir várias respostas
        </label>
      </div>
      <button type="submit" className="lb-botao" disabled={!pronta || enviando}>
        {enviando ? "Publicando…" : "Publicar enquete"}
      </button>
    </form>
  );
}
