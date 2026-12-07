import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useConta } from "../../context/ContaContext";
import { consultarSessao } from "../../services/AuthService";
import { mensagemErro } from "../../services/api";
import {
  consultarPlataforma,
  desvincularLogin,
  urlLoginExterno,
} from "../../services/PlataformaService";

const NOMES = { google: "Google", riot: "Riot Games (Riot Sign On)" };

// E-mail confirmado e logins externos (Google / Riot) em Minha conta.
export default function ContasVinculadas() {
  const { usuario, setUsuario } = useConta();
  const [parametros] = useSearchParams();
  const [plataforma, setPlataforma] = useState(null);
  const [mensagem, setMensagem] = useState(
    parametros.get("vinculado") ? `Conta ${NOMES[parametros.get("vinculado")] ?? ""} vinculada.` : ""
  );
  const [erro, setErro] = useState(parametros.get("erro") ?? "");

  useEffect(() => {
    consultarPlataforma().then(setPlataforma).catch(() => null);
  }, []);

  if (!usuario) return null;

  const logins = usuario.logins ?? [];
  const vinculo = (provedor) => logins.find((l) => l.provedor === provedor);

  async function desvincular(provedor) {
    setErro("");
    setMensagem("");
    try {
      const resposta = await desvincularLogin(provedor);
      setMensagem(resposta.mensagem);
      setUsuario(await consultarSessao());
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  const provedores = ["google", "riot"].filter(
    (p) => vinculo(p) || (p === "google" ? plataforma?.googleAtivo : plataforma?.riotAtivo)
  );

  return (
    <section className="mc-card">
      <h2>Acesso e segurança</h2>

      <p>
        E-mail: <strong>{usuario.email}</strong>{" "}
        {usuario.emailVerificado ? (
          <span className="lx-selo ok">confirmado ✓</span>
        ) : (
          <>
            <span className="lx-selo">não confirmado</span>{" "}
            <Link to="/verificar-email">Confirmar agora</Link>
          </>
        )}
      </p>

      {provedores.length > 0 && (
        <ul className="lx-vinculos">
          {provedores.map((p) => (
            <li key={p}>
              <div>
                <strong>{NOMES[p]}</strong>
                <small>{vinculo(p) ? `Vinculada: ${vinculo(p).rotulo}` : "Não vinculada"}</small>
              </div>
              {vinculo(p) ? (
                <button type="button" className="botao-secundario" onClick={() => desvincular(p)}>
                  Desvincular
                </button>
              ) : (
                <a className="botao-secundario" href={urlLoginExterno(p, { vincular: true, voltar: "/configuracoes" })}>
                  Vincular
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      {!usuario.senhaDefinida && (
        <p className="mc-ajuda">
          Sua conta entra pelo Google. Para ter também uma senha, use{" "}
          <Link to="/esqueci-senha">Esqueci minha senha</Link>.
        </p>
      )}

      {mensagem && <p className="mc-sucesso" role="status">{mensagem}</p>}
      {erro && <p className="mc-erro" role="alert">{erro}</p>}
    </section>
  );
}
