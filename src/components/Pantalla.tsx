import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { focoComida } from '../lib/comidas';
import { ETIQUETA_TIPO_DIA, ICONO_TIPO_DIA, franjaRutinaActual, priorizarPorFranja } from '../lib/dia';
import { formatoCorto, formatoLargo } from '../lib/fechas';
import { describirComida, textoComensales } from '../lib/menu';
import type { ComidaDia, Momento, Pantalla as Datos } from '../types/family';
import { TarjetaAlertasBrain } from './AlertasBrain';
import { useAlertasBrain } from '../lib/useAlertasBrain';
import '../pantalla.css';

const SONDEO_MS = 30_000;
const RECARGA_MS = 6 * 60 * 60 * 1000;
const ETIQUETA_FRANJA = { manana: 'Mañana', tarde: 'Tarde', noche: 'Noche' } as const;

/** Vista de pared de solo lectura para el panel táctil del pasillo (/pantalla). No pide PIN ni permite cambiar nada. */
export default function Pantalla() {
  const alertasBrain = useAlertasBrain();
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
  const hora = reloj.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
  const horaCasa = datos.ahora.slice(11, 16);
  const foco = focoComida(horaCasa);
  const franjaActual = franjaRutinaActual(horaCasa);
  const tipoDia = datos.tipo_dia_hoy ?? 'cole';
  const turno = datos.turno_trabajo;
  const eventos = datos.eventos ?? [];
  const hayAgenda = eventos.length > 0;
  const rutinas = datos.rutinas ?? [];
  const desayunos = datos.desayunos ?? [];

  const comida = (m: Momento, c: ComidaDia | undefined, destacada: boolean) => {
    const comensales = c ? textoComensales(c, datos.personas) : '';
    return (
      <div className={`pantalla-momento ${destacada ? 'destacada' : ''}`} key={m}>
        <span className="pantalla-momento-nombre">{m === 'comida' ? '☀️ Comida' : '🌙 Cena'}{destacada ? ' · ahora' : ''}</span>
        <span className="pantalla-plato">
          <span aria-hidden="true">{icono(c?.plato_id ?? null)}</span>{' '}
          {c ? describirComida(c, nombre, datos.personas) : 'Sin planificar'}
        </span>
        {comensales && <small>{comensales}</small>}
      </div>
    );
  };

  const hoy = datos.dia_hoy;
  const manana = datos.dia_manana;
  const ordenMomentos: Momento[] = foco === 'cena' ? ['cena', 'comida'] : ['comida', 'cena'];

  return (
    <main className="pantalla">
      <header className="pantalla-cabecera">
        <div className="pantalla-reloj">
          <strong>{hora}</strong>
          <span>{formatoLargo(datos.hoy)}</span>
        </div>
        <div className="pantalla-insignias">
          <span className={`pantalla-dia-tipo tipo-${tipoDia}`}>
            <span aria-hidden="true">{ICONO_TIPO_DIA[tipoDia]}</span> {ETIQUETA_TIPO_DIA[tipoDia]}
          </span>
          {turno?.configurado && (
            <span className="pantalla-turno">
              <strong><span aria-hidden="true">🩺</span> Pablo: {turno.hoy ? turno.hoy.titulo : 'Libre'}</strong>
              {turno.hoy?.detalle && <small>{turno.hoy.detalle}</small>}
              {turno.manana && <small>Mañana: {turno.manana.titulo}</small>}
            </span>
          )}
        </div>
        <a className="pantalla-volver" href="/" aria-label="Abrir Family Hub completo">☰ Family Hub</a>
      </header>

      <div className={`pantalla-cuerpo ${hayAgenda ? 'con-agenda' : 'sin-agenda'}`}>
        <section className="pantalla-bloque pantalla-rutinas" aria-label="Rutinas de hoy">
          <h2>Rutinas de hoy</h2>
          <div className="pantalla-rutinas-grid">
            {rutinas.map((r) => {
              const pct = r.total ? Math.round((r.hechas / r.total) * 100) : 0;
              const tareas = priorizarPorFranja(r.tareas, franjaActual);
              return (
                <article className="pantalla-nino" key={r.id}>
                  <header>
                    <h3><span aria-hidden="true">{r.avatar}</span> {r.nombre}</h3>
                    <span className="pantalla-puntos">⭐ {r.puntos}</span>
                  </header>
                  <div className="pantalla-progreso-fila">
                    <div className="pantalla-progreso" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Progreso de ${r.nombre}`}>
                      <span style={{ width: `${pct}%` }} />
                    </div>
                    <span>{r.hechas}/{r.total}</span>
                  </div>
                  {tareas.length === 0
                    ? <p className="pantalla-vacio">Sin rutinas hoy</p>
                    : (
                      <ul>
                        {tareas.map((t) => (
                          <li key={t.id} className={`${t.hecha ? 'hecha' : ''} ${t.franja === franjaActual ? 'ahora' : ''}`}>
                            <span className="pantalla-check" aria-hidden="true">{t.hecha ? '✓' : ''}</span>
                            <span className="pantalla-tarea">{t.titulo}</span>
                            <small>{ETIQUETA_FRANJA[t.franja]}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                </article>
              );
            })}
            {rutinas.length === 0 && <p className="pantalla-vacio">No hay rutinas activas.</p>}
          </div>
        </section>

        <section className={`pantalla-bloque pantalla-comidas foco-${foco}`} aria-label="Comidas de hoy">
          <h2>Comidas de hoy</h2>
          {foco === 'desayuno' ? (
            <div className="pantalla-momento destacada">
              <span className="pantalla-momento-nombre">🥐 Desayuno · ahora</span>
              {desayunos.length === 0
                ? <span className="pantalla-plato">Sin desayunos</span>
                : (
                  <ul className="pantalla-desayunos">
                    {desayunos.map((d) => (
                      <li key={d.miembro_id}><span aria-hidden="true">{d.avatar}</span> {d.nombre}: <strong>{d.icono} {d.opcion ?? '—'}</strong>{d.elegido ? ' ✓' : ''}</li>
                    ))}
                  </ul>
                )}
            </div>
          ) : null}
          {foco === 'desayuno' && tipoDia === 'cole' && hoy?.almuerzo?.plato_id && (
            <p className="pantalla-almuerzo-cole">
              🎒 Almuerzo cole: <strong>{icono(hoy.almuerzo.plato_id)} {nombre(hoy.almuerzo.plato_id) ?? '—'}</strong>
            </p>
          )}
          {foco !== 'desayuno' && desayunos.length > 0 && (
            <p className="pantalla-desayuno-compacto">
              🥐 Desayuno: {desayunos.map((d) => `${d.nombre}: ${d.icono ?? ''} ${d.opcion ?? '—'}`).join(' · ')}
            </p>
          )}
          {ordenMomentos.map((m) => comida(m, hoy?.[m], foco === m))}
          {manana && (
            <p className="pantalla-manana">
              Mañana: ☀️ {manana.comida.plato_id ? nombre(manana.comida.plato_id) ?? '—' : 'sin planificar'} · 🌙 {manana.cena.plato_id ? nombre(manana.cena.plato_id) ?? '—' : 'sin planificar'}
            </p>
          )}
        </section>

        {hayAgenda && (
          <section className="pantalla-bloque pantalla-agenda" aria-label="Agenda">
            <h2>📅 Agenda</h2>
            <ul>
              {eventos.slice(0, 6).map((e) => (
                <li key={e.id}>
                  <span className="pantalla-agenda-cuando">{e.fecha === datos.hoy ? 'Hoy' : formatoCorto(e.fecha)}{e.hora_inicio ? ` · ${e.hora_inicio}` : ''}</span>
                  <span className="pantalla-agenda-titulo">{e.titulo}</span>
                  {e.miembro_nombre && <small>{e.miembro_nombre}</small>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="pantalla-bloque pantalla-compra" aria-label="Lista de la compra">
          <h2>🛒 Compra <small>{datos.compra.pendientes} pendientes</small></h2>
          {datos.compra.articulos.length === 0
            ? <p className="pantalla-vacio">Nada pendiente</p>
            : <ul>{datos.compra.articulos.slice(0, hayAgenda ? 8 : 12).map((a) => <li key={a}>{a}</li>)}</ul>}
        </section>
      </div>

      <TarjetaAlertasBrain datos={alertasBrain} variante="pantalla" />
      {sinConexion && <p className="pantalla-aviso" role="status">Sin conexión · se muestra lo último recibido</p>}
    </main>
  );
}
