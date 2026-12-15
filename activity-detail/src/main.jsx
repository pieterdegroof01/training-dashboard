import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../public/css/tokens.css'
import '../../public/css/components.css'
import '../../public/js/glossary.js'
import '../../public/js/pf-tooltip.js'
import '../../public/js/pf-quote.js'
import '../../public/js/pf-charttip.js'
import 'leaflet/dist/leaflet.css'
import './theme.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
