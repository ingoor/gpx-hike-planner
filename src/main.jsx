import './proto.js' // first: gives the prototype its own storage
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import TrailAnalyzer from './TrailAnalyzer.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <TrailAnalyzer />
  </StrictMode>,
)

// Offline app (#55): the service worker keeps the app and the map tiles you looked at
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => { /* the app still works online */ });
  });
}
