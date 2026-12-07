import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { aplicarPreferencias, carregarPreferencias } from './services/Preferencias'

// Aplica tamanho do texto, contraste etc. antes do primeiro desenho da tela.
aplicarPreferencias(carregarPreferencias())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
