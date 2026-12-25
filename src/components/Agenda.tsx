import { useEffect, useState } from 'react';
import type { Estado } from '../types/family';
import { diasDeSemana, DIAS_CORTOS, etiquetaSemana, formatoCorto, lunesDe, sumarDias } from '../lib/fechas';
import {
  fetchGoogleCalendarEvents,
  requestGoogleCalendarAccessToken,
  type GoogleCalendarEvent,
} from '../services/googleCalendar';

interface Props {
  estado: Estado;
  seleccionado: string;
  onSemana: (lunes: string | null) => void;
}

type EstadoGoogle = 'desconectado' | 'cargando' | 'conectado' | 'error';

export default function Agenda({ estado, seleccionado, onSemana }: Props) {
  const clientId = estado.google_client_id;
  const lunes = estado.semana.desde;
  const [token, setToken] = useState<string | null>(null);
  const [google, setGoogle] = useState<GoogleCalendarEvent[]>([]);
  const [estadoGoogle, setEstadoGoogle] = useState<EstadoGoogle>('desconectado');
  const [errorGoogle, setErrorGoogle] = useState('');
  const [refresco, setRefresco] = useState(0);

  useEffect(() => {
    if (!token) return;
    let activo = true;
    fetchGoogleCalendarEvents(token, lunes, sumarDias(lunes, 6))
      .then((eventos) => {
        if (!activo) return;
        setGoogle(eventos);
        setEstadoGoogle('conectado');
        setErrorGoogle('');
      })
      .catch((error: unknown) => {
        if (!activo) return;
        setGoogle([]);
        setEstadoGoogle('error');
        setErrorGoogle(error instanceof Error ? error.message : 'No se pudo leer Google Calendar.');
      });
    return () => { activo = false; };
  }, [token, lunes, refresco]);

  const conectar = async () => {
    setEstadoGoogle('cargando');
    setErrorGoogle('');
    try {
      setToken(await requestGoogleCalendarAccessToken(clientId));
      setRefresco((n) => n + 1);
    } catch (error) {
      setEstadoGoogle('error');
      setErrorGoogle(error instanceof Error ? error.message : 'No se pudo conectar Google Calendar.');
    }
  };

  const desconectar = () => {
    setToken(null);
    setGoogle([]);
    setEstadoGoogle('desconectado');
    setErrorGoogle('');
  };

  const nombre = (id: string | null) => estado.miembros.find((m) => m.id === id)?.nombre ?? 'Familia';
  const dias = diasDeSemana(lunes);
  const esSemanaActual = lunes === lunesDe(estado.hoy);

  return (
    <>
      <div className="week-nav" role="group" aria-label="Cambiar de semana">
        <button type="button" onClick={() => onSemana(sumarDias(lunes, -7))} aria-label="Semana anterior">‹</button>
        <strong aria-live="polite">{etiquetaSemana(lunes, estado.hoy)}</strong>
        <button type="button" onClick={() => onSemana(sumarDias(lunes, 7))} aria-label="Semana siguiente">›</button>
        {!esSemanaActual && <button type="button" className="week-today" onClick={() => onSemana(null)}>Hoy</button>}
      </div>

      <ol className="agenda-week">
        {dias.map((dia, i) => {
          const propios = estado.eventos
            .filter((e) => e.fecha === dia && (seleccionado === 'todos' || e.miembro_id === seleccionado || e.miembro_id === null))
            .map((e) => ({ id: e.id, titulo: e.titulo, inicio: e.hora_inicio ?? '', fin: e.hora_fin ?? '', quien: e.origen === 'ics' ? 'Calendario familiar' : nombre(e.miembro_id), google: e.origen === 'ics', nota: e.nota }));
          const deGoogle = google
            .filter((e) => e.date === dia)
            .map((e) => ({ id: e.id, titulo: e.title, inicio: e.startTime, fin: e.endTime, quien: 'Google Calendar', google: true, nota: null }));
          const eventos = [...propios, ...deGoogle].sort((a, b) => (a.inicio || '00:00').localeCompare(b.inicio || '00:00'));
          const esHoy = dia === estado.hoy;
          return (
            <li key={dia} className={`agenda-day ${esHoy ? 'is-today' : ''} ${dia < estado.hoy ? 'is-past' : ''}`}>
              <div className="agenda-day-label">
                <span>{DIAS_CORTOS[i]}</span>
                <strong>{formatoCorto(dia)}</strong>
                {esHoy && <em>Hoy</em>}
              </div>
              {eventos.length === 0 ? (
                <p className="agenda-empty">—</p>
              ) : (
                <ul className="event-list">
                  {eventos.map((e) => (
                    <li className="event-item" key={e.id}>
                      <span className="event-time">{e.inicio || 'Todo el día'}</span>
                      <span className={`event-marker ${e.google ? 'google-event-marker' : ''}`} aria-hidden="true" />
                      <span className="event-info">
                        <strong>{e.titulo}</strong>
                        <small>{e.quien}{e.fin ? ` · ${e.inicio}–${e.fin}` : ''}{e.nota ? ` · ${e.nota}` : ''}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      {/* Sin Google Calendar configurado no se muestra nada: la agenda familiar funciona igual y no hay avisos técnicos. */}
      {clientId && <div className="calendar-sync">
        <div className={`calendar-sync-status ${estadoGoogle}`} role="status">
          <span className="calendar-status-dot" aria-hidden="true" />
          <span>
            {estadoGoogle === 'conectado' ? 'Google Calendar conectado (solo lectura)'
              : estadoGoogle === 'cargando' ? 'Cargando Google Calendar…'
                : estadoGoogle === 'error' ? 'No se pudo conectar Google Calendar'
                  : 'Google Calendar desconectado'}
          </span>
        </div>
        <div className="calendar-sync-actions">
          <button className="calendar-action" type="button" onClick={conectar} disabled={estadoGoogle === 'cargando'}>
            {estadoGoogle === 'conectado' ? 'Actualizar' : 'Conectar Google'}
          </button>
          {token && <button className="calendar-disconnect" type="button" onClick={desconectar}>Desconectar</button>}
        </div>
        {errorGoogle && <p className="calendar-sync-error" role="alert">{errorGoogle}</p>}
      </div>}
    </>
  );
}
