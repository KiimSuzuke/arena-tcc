// Configuração do app separado "ARENA Lobby" (o mesmo código do ARENA,
// abrindo direto no bate-papo, com nome, ícone e atualização próprios).
const base = require("./package.json").build;

module.exports = {
  ...base,
  appId: "gg.arena.lobby",
  productName: "ARENA Lobby",
  extraMetadata: { name: "arena-lobby", arenaVariante: "lobby" },
  directories: { ...base.directories, output: "dist-lobby" },
  win: { ...base.win, icon: "build/icon-lobby.png", artifactName: "ARENA-Lobby-Setup.${ext}" },
  nsis: { ...base.nsis, shortcutName: "ARENA Lobby" },
  linux: { ...base.linux, icon: "build/icon-lobby.png", category: "Network", artifactName: "ARENA-Lobby.${ext}" },
  // Canal próprio: o Lobby procura "lobby.yml" e o ARENA, "latest.yml".
  publish: base.publish.map((p) => ({ ...p, channel: "lobby" })),
};
