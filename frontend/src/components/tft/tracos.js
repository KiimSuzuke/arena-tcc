// Traços ativos de um tabuleiro do TFT.
// Cada campeão conta uma vez por traço (cópias repetidas não somam) e cada
// emblema soma +1 no traço dele, se o portador ainda não tiver esse traço.
const ORDEM_ESTILO = { prisma: 0, ouro: 1, unico: 2, prata: 3, bronze: 4 };

export function calcularTracos(unidades, indices) {
  if (!indices) return [];
  const membros = new Map();

  const somar = (traco, chave) => {
    if (!membros.has(traco)) membros.set(traco, new Set());
    membros.get(traco).add(chave);
  };

  for (const unidade of unidades) {
    const campeao = indices.campeoes.get(unidade.id);
    if (!campeao) continue;
    for (const traco of campeao.tracos) somar(traco, campeao.id);
    for (const itemId of unidade.itens ?? []) {
      const item = indices.itens.get(itemId);
      if (item?.traco && !campeao.tracos.includes(item.traco)) {
        somar(item.traco, `${campeao.id}:${itemId}:${unidade.linha}:${unidade.coluna}`);
      }
    }
  }

  const lista = [];
  for (const [nome, conjunto] of membros) {
    const traco = indices.tracos.get(nome);
    if (!traco) continue;
    const quantidade = conjunto.size;
    const niveis = traco.niveis ?? [];
    let ativo = null;
    for (const nivel of niveis) if (quantidade >= nivel.minimo) ativo = nivel;
    const proximo = niveis.find((nivel) => nivel.minimo > quantidade) ?? null;
    lista.push({ traco, quantidade, ativo, proximo });
  }

  return lista.sort((a, b) => {
    if (!!a.ativo !== !!b.ativo) return a.ativo ? -1 : 1;
    if (a.ativo && b.ativo) {
      const diferenca = ORDEM_ESTILO[a.ativo.estilo] - ORDEM_ESTILO[b.ativo.estilo];
      if (diferenca) return diferenca;
    }
    return b.quantidade - a.quantidade || a.traco.nome.localeCompare(b.traco.nome, "pt-BR");
  });
}

export const NOME_ESTILO = {
  bronze: "Bronze",
  prata: "Prata",
  ouro: "Ouro",
  prisma: "Prismático",
  unico: "Único",
};
