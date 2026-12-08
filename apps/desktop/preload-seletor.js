// Ponte mínima entre o seletor de tela e o processo principal.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("seletor", {
  fontes: () => ipcRenderer.invoke("seletor:fontes"),
  escolher: (escolha) => ipcRenderer.send("seletor:escolher", escolha),
  cancelar: () => ipcRenderer.send("seletor:cancelar"),
});
