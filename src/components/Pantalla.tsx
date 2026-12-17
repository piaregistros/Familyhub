import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { DIAS_CORTOS, formatoLargo } from '../lib/fechas';
import { describirComida, textoComensales } from '../lib/menu';
import type { DiaMenu, Momento, Pantalla as Datos } from '../types/family';
import '../pantalla.css';

const SONDEO_MS = 30_000;
const RECARGA_MS = 6 * 60 * 60 * 1000;

/** Vista de pared de solo lectura para el Echo Show 15 (/pantalla). No pide PIN ni permite cambiar nada. */
export default function Pantalla() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [sinConexion, setSinConexion] = useState(false);
  const [reloj, setReloj] = useState(() => new Date());

  const cargar = useCallback(async () => {
    try {
      setDatos(await api.pantalla());
      setSinConexion(false);
    } catch {
      setSinConexion(true);
    }
  }, []);

  useEffect(() => {
    // En diferido: evita renders en cascada al montar (regla react-hooks/set-state-in-effect).
    const inicial = window.setTimeout(() => void cargar(), 0);
    const sondeo = window.setInterval(() => void cargar(), SONDEO_MS);
    const tic = window.setInterval(() => setReloj(new Date()), 15_000);
    const recarga = window.setTimeout(() => window.location.reload(), RECARGA_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') void cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.clearInterval(sondeo);
      window.clearInterval(tic);
      window.clearTimeout(recarga);
      window.clearTimeout(inicial);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [cargar]);

  useEffect(() => {
    document.title = 'Family Hub · Pantalla';
  }, []);

  if (!datos) {
    return <main className="pantalla pantalla-carga"><p role="status">{sinConexion ? 'Sin conexión con Family Hub. Reintentando…' : 'Cargando…'}</p></main>;
  }

  const nombre = (id: string | null) => (id ? datos.platos[id]?.etiqueta : undefined);
  const icono = (id: string | null) => (id ? datos.platos[id]?.icono ?? '🍽️' : '·');
  const hora = reloj.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

  const bloque = (titulo: string, dia: DiaMenu | null, clase: string) => (
    <section className={`pantalla-dia ${clase}`} aria-label={titulo}>
      <header>
        <h2>{titulo}</h2>
        {dia && <span>{formatoLargo(dia.fecha)}</span>}
      </header>
      {(['comida', 'cena'] as Momento[]).map((m) => {
        const c = dia?.[m];
        const comensales = c ? textoComensales(c, datos.personas) : '';
        return (
          <div className="pantalla-momento" key={m}>
            <span className="pantalla-momento-nombre">{m === 'comida' ? '☀️ Comida' : '🌙 Cena'}</span>
            <span className="pantalla-plato">
              <span aria-hidden="true">{icono(c?.plato_id ?? null)}</span>{' '}
              {c ? describirComida(c, nombre, datos.personas) : 'Sin planificar'}
            </span>
            {comensales && <small>{comensales}</small>}
          </div>
        );
      })}
    </section>
  );

  return (
    <main className="pantalla">
      <header className="pantalla-cabecera">
        <div>
          <span className="pantalla-marca" aria-hidden="true">🏡</span>
          <h1>Menú de casa</h1>
        </div>
        <div className="pantalla-reloj">
          <strong>{hora}</strong>
          <span>{formatoLargo(datos.hoy)}</span>
        </div>
      </header>

      <div className="pantalla-principal">
        {bloque('Hoy', datos.dia_hoy, 'hoy')}
        {bloque('Mañana', datos.dia_manana, 'manana')}
      </div>

      <div className="pantalla-inferior">
        <section className="pantalla-semana" aria-label="Menú de la semana">
          <h2>La semana</h2>
          <div className="pantalla-semana-grid">
            {datos.semana.dias.map((d, i) => (
              <div key={d.fecha} className={`pantalla-semana-dia ${d.fecha === datos.hoy ? 'es-hoy' : ''}`}>
                <strong>{DIAS_CORTOS[i]}</strong>
                <span><em>☀️</em> {d.comida.plato_id ? nombre(d.comida.plato_id) ?? '—' : '—'}</span>
                <span><em>🌙</em> {d.cena.plato_id ? nombre(d.cena.plato_id) ?? '—' : '—'}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="pantalla-compra" aria-label="Lista de la compra">
          <h2>🛒 Compra <small>{datos.compra.pendientes} pendientes</small></h2>
          {datos.compra.articulos.length === 0
            ? <p>Nada pendiente</p>
            : <ul>{datos.compra.articulos.map((a) => <li key={a}>{a}</li>)}</ul>}
        </section>
      </div>

      {sinConexion && <p className="pantalla-aviso" role="status">Sin conexión · se muestra lo último recibido</p>}
    </main>
  );
}
