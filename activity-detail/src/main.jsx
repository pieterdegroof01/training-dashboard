import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../public/css/tokens.css'
import '../../public/css/components.css'
import 'leaflet/dist/leaflet.css'
import './theme.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
