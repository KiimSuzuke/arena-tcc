import { useEffect, useMemo, useState } from "react";
import { mensagemErro } from "../../services/api";
import { carregarConjuntoTft } from "../../services/TftService";

// Carrega o conjunto atual do TFT (com nova tentativa automática enquanto o
// servidor ainda baixa os dados) e monta índices por id.
export default function useConjuntoTft() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    let espera = 0;

    carregarConjuntoTft(controle.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => {
        if (controle.signal.aborted) return;
        setErro(mensagemErro(error));
        if (error.status === 503 && tentativa < 6) {
          espera = window.setTimeout(() => setTentativa((n) => n + 1), 8000);
        }
      });

    return () => {
      controle.abort();
      window.clearTimeout(espera);
    };
  }, [tentativa]);

  const indices = useMemo(() => {
    if (!dados) return null;
    const campeoes = new Map(dados.campeoes.map((c) => [c.id, c]));
    const tracos = new Map(dados.tracos.map((t) => [t.nome, t]));
    const itens = new Map(
      [...dados.itens.componentes, ...dados.itens.completos].map((i) => [i.id, i])
    );
    return { campeoes, tracos, itens };
  }, [dados]);

  return { dados, indices, erro, tentarDeNovo: () => setTentativa((n) => n + 1) };
}
