// Ponte mínima entre o site e o app do computador: diz qual app está aberto
// (ARENA ou ARENA Lobby) e deixa o Lobby abrir páginas no ARENA.
const { contextBridge, ipcRenderer } = require("electron");

const variante = process.argv.includes("--arena-variante=lobby") ? "lobby" : "arena";

contextBridge.exposeInMainWorld("arenaApp", {
  plataforma: "desktop",
  variante,
  abrirArena: (caminho) => ipcRenderer.send("arena:abrir", String(caminho || "/")),
});
