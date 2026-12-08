// Prepara a variante do app Android antes do "cap add android":
//   ARENA_VARIANTE=arena (padrão)  → ARENA completo (gg.arena.app)
//   ARENA_VARIANTE=lobby           → ARENA Lobby, o bate-papo separado (gg.arena.lobby)
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const variante = process.env.ARENA_VARIANTE === "lobby" ? "lobby" : "arena";
const config = JSON.parse(readFileSync("capacitor.config.json", "utf8"));

if (variante === "lobby") {
  config.appId = "gg.arena.lobby";
  config.appName = "ARENA Lobby";
  config.backgroundColor = "#14121d";
  config.server = { ...config.server, appStartPath: "/lobby" };
  for (const arquivo of readdirSync("assets-lobby")) copyFileSync(`assets-lobby/${arquivo}`, `assets/${arquivo}`);
} else {
  config.appId = "gg.arena.app";
  config.appName = "ARENA";
  delete config.server.appStartPath;
}

writeFileSync("capacitor.config.json", `${JSON.stringify(config, null, 2)}\n`);
console.log(`Variante: ${config.appName} (${config.appId})${config.server.appStartPath ? `, abre em ${config.server.appStartPath}` : ""}`);
