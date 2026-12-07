import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import App from './App.jsx'
import { aplicarPreferencias, carregarPreferencias } from './services/Preferencias'
import { iniciarRelatorErros } from './services/RelatorErros'

// Aplica tamanho do texto, contraste etc. antes do primeiro desenho da tela.
aplicarPreferencias(carregarPreferencias())

// Erros no navegador vão para o painel de administração.
if (import.meta.env.PROD) iniciarRelatorErros()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
