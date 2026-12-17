import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { esPantalla } from './lib/rutas'

// La vista de pared (/pantalla) se carga aparte para que el Echo Show no descargue el panel entero.
const Pantalla = lazy(() => import('./components/Pantalla.tsx'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {esPantalla(window.location.pathname) ? (
      <Suspense fallback={null}>
        <Pantalla />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
