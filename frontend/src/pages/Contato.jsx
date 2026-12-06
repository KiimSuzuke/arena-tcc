import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import IconeServico from "../components/IconeServico";
import { enviarContato } from "../services/ContatoService";
import { consultarPlataforma } from "../services/PlataformaService";
import { useConta } from "../context/ContaContext";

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
          <div className="sc-info-item">
            <IconeServico nome="mensagem" />

            <div>
              <h2>Fale com o ARENA</h2>
              <p>
                Use o formulário para dúvidas, parcerias, sugestões
                ou para relatar um problema.
              </p>
              {plataforma?.contato?.email && (
                <p>
                  E-mail:{" "}
                  <a href={`mailto:${plataforma.contato.email}`}>{plataforma.contato.email}</a>
                </p>
              )}
            </div>
          </div>

          {plataforma?.contato?.discord && (
            <div className="sc-info-item">
              <IconeServico nome="controle" />

              <div>
                <h2>Discord</h2>
                <p>
                  Adicione <strong className="sc-discord">{plataforma.contato.discord}</strong>{" "}
                  no Discord para falar direto com a equipe.
                </p>
              </div>
            </div>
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