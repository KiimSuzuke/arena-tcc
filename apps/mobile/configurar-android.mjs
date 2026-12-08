// Ajustes do projeto Android gerado pelo Capacitor (rodado no GitHub Actions):
// permissões de microfone e câmera para as chamadas do ARENA Lobby.
import { readFileSync, writeFileSync } from "node:fs";

const arquivo = "android/app/src/main/AndroidManifest.xml";
let manifesto = readFileSync(arquivo, "utf8");

const permissoes = [
  "android.permission.INTERNET",
  "android.permission.CAMERA",
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
];
const faltando = permissoes.filter((p) => !manifesto.includes(`"${p}"`));
const linhas = faltando.map((p) => `    <uses-permission android:name="${p}" />`).join("\n");
if (linhas) manifesto = manifesto.replace("</manifest>", `${linhas}\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n</manifest>`);

writeFileSync(arquivo, manifesto);
console.log("Permissões adicionadas:", faltando.join(", ") || "nenhuma (já existiam)");
