import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import { consultarSessao, sair } from "../services/AuthService";

const ContaContext = createContext(null);

export function ContaProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erroSessao, setErroSessao] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function carregarSessao() {
      try {
        const dados = await consultarSessao(controller.signal);

        if (!controller.signal.aborted) {
          setUsuario(dados);
          setErroSessao("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setErroSessao("Não foi possível verificar a sessão.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregando(false);
        }
      }
    }

    carregarSessao();

    return () => controller.abort();
  }, []);

  async function encerrarSessao() {
    await sair();
    setUsuario(null);
    setErroSessao("");
  }

  return (
    <ContaContext.Provider
      value={{
        usuario,
        setUsuario,
        carregando,
        erroSessao,
        encerrarSessao,
      }}
    >
      {children}
    </ContaContext.Provider>
  );
}

// O hook fica junto do provedor por ser o único acesso ao contexto.
// eslint-disable-next-line react-refresh/only-export-components
export function useConta() {
  const contexto = useContext(ContaContext);

  if (contexto === null) {
    throw new Error(
      "useConta precisa ser utilizado dentro de ContaProvider."
    );
  }

  return contexto;
}