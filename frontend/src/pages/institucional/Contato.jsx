import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import IconeServico from "../../components/ui/IconeServico";
import { enviarContato } from "../../services/ContatoService";
import { consultarPlataforma } from "../../services/PlataformaService";
import { useConta } from "../../context/ContaContext";

const perguntas = [
  {
    titulo: "Como encontro os campeonatos?",
    resposta:
      "Acesse Torneios no menu e escolha uma competição para consultar suas informações, situação das inscrições e limite de equipes.",
  },
  {
    titulo: "Como faço para entrar em um time?",
    resposta:
      "Entre na sua conta, acesse a lista de equipes e clique em Ver time. Quando disponível, use a opção de candidatura. O capitão poderá analisar sua solicitação.",
  },
  {
    titulo: "Como funciona a análise de desempenho?",
    resposta:
      "Acesse Análise de Desempenho em Serviços. Ela calcula KDA, vitórias, campeões e posições a partir das partidas registradas nos campeonatos do ARENA, além do meta de picks e bans dos Drafts.",
  },
  {
    titulo: "Como crio minha própria equipe?",
    resposta:
      "Com sua conta conectada, acesse a página de equipes e escolha Criar time. Preencha o nome e a sigla. Sua conta será adicionada como capitão.",
  },
  {
    titulo: "Como sei que minha mensagem foi recebida?",
    resposta:
      "Após o envio aparece a confirmação com o número do protocolo e enviamos uma cópia para o seu e-mail. A resposta chega no mesmo e-mail, em horário de atendimento.",
  },
  {
    titulo: "Como agendo uma sessão de coaching?",
    resposta:
      "Abra Coach no menu, role até Agendar coach e preencha o pedido. O coach confirma a data pelo ARENA e por e-mail.",
  },
];

const camposIniciais = {
  nome: "",
  email: "",
  assunto: "",
  mensagem: "",
};

export default function Contato() {
  const { usuario } = useConta();
  const [plataforma, setPlataforma] = useState(null);
  const [campos, setCampos] = useState(() =>
    usuario ? { ...camposIniciais, nome: usuario.nome, email: usuario.email } : camposIniciais
  );

  useEffect(() => {
    consultarPlataforma().then(setPlataforma).catch(() => null);
  }, []);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [protocolo, setProtocolo] = useState("");
  const [perguntaAberta, setPerguntaAberta] = useState(null);

  const envioEmAndamento = useRef(false);
  const prefixo = useId();

  function atualizar(evento) {
    const { name, value } = evento.target;

    setCampos((atuais) => ({
      ...atuais,
      [name]: value,
    }));
  }

  function enviarOutraMensagem() {
    setProtocolo("");
    setErro("");
    setCampos(camposIniciais);
  }

  async function enviar(evento) {
    evento.preventDefault();

    if (envioEmAndamento.current) return;

    setErro("");

    const dados = Object.fromEntries(
      Object.entries(campos).map(([nome, valor]) => [
        nome,
        valor.trim(),
      ])
    );

    if (
      dados.nome.length < 3 ||
      dados.assunto.length < 3 ||
      dados.mensagem.length < 10
    ) {
      setErro(
        "Informe um nome e assunto com pelo menos 3 caracteres e uma mensagem com pelo menos 10."
      );
      return;
    }

    envioEmAndamento.current = true;
    setEnviando(true);

    try {
      const resultado = await enviarContato(dados);

      if (!resultado?.protocolo) {
        throw new Error(
          "O servidor não confirmou o recebimento da mensagem."
        );
      }

      setProtocolo(resultado.protocolo);
      setCampos(camposIniciais);
    } catch (error) {
      setErro(
        error instanceof TypeError
          ? "Não foi possível conectar ao servidor. Confira se o backend está rodando."
          : error.message
      );
    } finally {
      envioEmAndamento.current = false;
      setEnviando(false);
    }
  }

  return (
    <main className="sc-pagina">
      <header className="sc-introducao">
        <h1>Contato</h1>
        <p>Tem alguma dúvida ou sugestão? Fale com o ARENA.</p>
      </header>

      <div className="sc-contato-grade">
        <section
          className="sc-form-painel"
          aria-labelledby="contato-titulo"
        >
          <h2 id="contato-titulo">Envie sua mensagem</h2>

          {protocolo ? (
            <div className="sc-confirmacao" role="status">
              <span
                className="sc-confirmacao-icone"
                aria-hidden="true"
              >
                <IconeServico
                  nome="check"
                  width="36"
                  height="36"
                />
              </span>

              <h3>Mensagem enviada!</h3>

              <p>
                Recebemos sua mensagem. Protocolo{" "}
                <strong>#{protocolo.slice(0, 8).toUpperCase()}</strong>. A resposta
                chega no seu e-mail.
              </p>

              <button
                type="button"
                className="botao-secundario"
                onClick={enviarOutraMensagem}
              >
                Enviar outra mensagem
              </button>
            </div>
          ) : (
            <form onSubmit={enviar} aria-busy={enviando}>
              <div className="sc-campo">
                <label htmlFor="contato-nome">Nome</label>
                <input
                  id="contato-nome"
                  name="nome"
                  autoComplete="name"
                  placeholder="Seu nome"
                  value={campos.nome}
                  onChange={atualizar}
                  minLength={3}
                  maxLength={80}
                  disabled={enviando}
                  required
                />
              </div>

              <div className="sc-campo">
                <label htmlFor="contato-email">E-mail</label>
                <input
                  id="contato-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="seu@email.com"
                  value={campos.email}
                  onChange={atualizar}
                  maxLength={254}
                  disabled={enviando}
                  required
                />
              </div>

              <div className="sc-campo">
                <label htmlFor="contato-assunto">Assunto</label>
                <input
                  id="contato-assunto"
                  name="assunto"
                  placeholder="Assunto da mensagem"
                  value={campos.assunto}
                  onChange={atualizar}
                  minLength={3}
                  maxLength={120}
                  disabled={enviando}
                  required
                />
              </div>

              <div className="sc-campo">
                <label htmlFor="contato-mensagem">Mensagem</label>
                <textarea
                  id="contato-mensagem"
                  name="mensagem"
                  placeholder="Como podemos ajudar?"
                  value={campos.mensagem}
                  onChange={atualizar}
                  minLength={10}
                  maxLength={3000}
                  rows={6}
                  disabled={enviando}
                  required
                />
                <small>
                  {campos.mensagem.length}/3000 caracteres
                </small>
              </div>

              {erro && (
                <p className="mensagem-erro" role="alert">
                  {erro}
                </p>
              )}

              <button
                type="submit"
                className="botao-primario sc-botao sc-enviar"
                disabled={enviando}
              >
                {enviando ? (
                  <>
                    <span
                      className="sc-carregando"
                      aria-hidden="true"
                    />
                    Enviando...
                  </>
                ) : (
                  <>
                    <IconeServico nome="enviar" />
                    Enviar mensagem
                  </>
                )}
              </button>
            </form>
          )}
        </section>

        <aside
          className="sc-informacoes"
          aria-label="Canais de atendimento"
        >
          {plataforma?.contato?.discord && (
            <a
              className="sc-discord-cartao"
              href="https://discord.com/app"
              target="_blank"
              rel="noopener noreferrer"
              title="Abrir o Discord e adicionar este usuário"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.099.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.055c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03ZM8.02 15.331c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.419 0 1.333-.956 2.419-2.157 2.419Zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.419 0 1.333-.946 2.419-2.157 2.419Z" />
              </svg>
              <strong>{plataforma.contato.discord}</strong>
            </a>
          )}

          {plataforma?.contato?.horario && (
            <div className="sc-info-item">
              <IconeServico nome="check" />

              <div>
                <h2>Horário de atendimento</h2>
                <p>{plataforma.contato.horario}.</p>
              </div>
            </div>
          )}

          <div className="sc-info-item">
            <IconeServico nome="email" />

            <div>
              <h2>Seu contato</h2>
              <p>
                Informe um e-mail válido para que seja possível
                entrar em contato sobre sua solicitação.
              </p>
            </div>
          </div>

          <div className="sc-info-item">
            <IconeServico nome="escudo" />

            <div>
              <h2>Precisa de ajuda com seu time?</h2>
              <p>
                Inclua o nome da equipe e descreva o que aconteceu.
                Não envie sua senha.
              </p>

              <Link to="/equipes" className="sc-link">
                Acessar equipes ↗
              </Link>
            </div>
          </div>
        </aside>
      </div>

      <section className="sc-faq" aria-labelledby="faq-titulo">
        <header className="sc-introducao">
          <h2 id="faq-titulo">Perguntas Frequentes</h2>
        </header>

        <div className="sc-faq-lista">
          {perguntas.map((pergunta, indice) => {
            const aberta = perguntaAberta === indice;
            const botaoId = `${prefixo}-pergunta-${indice}`;
            const respostaId = `${prefixo}-resposta-${indice}`;

            return (
              <article
                className="sc-faq-item"
                data-aberta={aberta}
                key={pergunta.titulo}
              >
                <h3>
                  <button
                    id={botaoId}
                    type="button"
                    aria-expanded={aberta}
                    aria-controls={respostaId}
                    onClick={() =>
                      setPerguntaAberta((atual) =>
                        atual === indice ? null : indice
                      )
                    }
                  >
                    {pergunta.titulo}
                    <IconeServico nome="seta" />
                  </button>
                </h3>

                <div
                  id={respostaId}
                  className="sc-faq-resposta"
                  role="region"
                  aria-labelledby={botaoId}
                  aria-hidden={!aberta}
                  inert={!aberta}
                >
                  <div>
                    <p>{pergunta.resposta}</p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}