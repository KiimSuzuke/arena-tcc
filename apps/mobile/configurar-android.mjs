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

// Só as arquiteturas dos celulares de verdade: o WebRTC nativo (transmissão
// de tela) traz bibliotecas grandes e o emulador x86 não precisa ir no APK.
const gradle = "android/app/build.gradle";
let app = readFileSync(gradle, "utf8");
if (!app.includes("abiFilters")) {
  app = app.replace(/defaultConfig\s*\{/, (inicio) => `${inicio}\n        ndk { abiFilters "arm64-v8a", "armeabi-v7a" }`);
  writeFileSync(gradle, app);
  console.log("APK só com arm64-v8a e armeabi-v7a");
}
