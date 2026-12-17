import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import TrailAnalyzer from './TrailAnalyzer.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <TrailAnalyzer />
  </StrictMode>,
)
