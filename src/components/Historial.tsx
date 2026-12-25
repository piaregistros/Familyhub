import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Canje, Estado, Movimiento, TipoMovimiento } from '../types/family';
import { formatoCorto } from '../lib/fechas';

interface Props {
  estado: Estado;
  /** Ejecuta una acción que necesita PIN de adulto (lo pide si hace falta) y refresca. */
  conAdulto: (accion: () => Promise<unknown>, mensaje: string) => Promise<boolean>;
  /** Abre la sesión de adulto pidiendo el PIN si hace falta. */
  desbloquearAdulto: () => Promise<boolean>;
}

const TIPO: Record<TipoMovimiento, string> = {
  tarea: 'Tarea hecha',
  deshacer: 'Tarea desmarcada',
  canje: 'Canje',
  anulacion_canje: 'Canje anulado',
  ajuste: 'Ajuste',
  importacion: 'Saldo inicial',
};

export default function Historial({ estado, conAdulto, desbloquearAdulto }: Props) {
  const [miembro, setMiembro] = useState('');
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [canjes, setCanjes] = useState<Canje[]>([]);
  const [error, setError] = useState('');
  const [ajuste, setAjuste] = useState({ miembro: estado.miembros[0]?.id ?? '', puntos: '', nota: '' });

  const cargar = useCallback(() => {
    Promise.all([api.movimientos(miembro || undefined), api.canjes()])
      .then(([m, c]) => { setMovimientos(m); setCanjes(c); setError(''); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'No se pudo cargar el historial'));
  }, [miembro]);

  useEffect(() => { cargar(); }, [cargar, estado.revision]);

  const anotarAjuste = async (evento: FormEvent) => {
    evento.preventDefault();
    const puntos = Number.parseInt(ajuste.puntos, 10);
    if (!ajuste.miembro || !Number.isFinite(puntos) || puntos === 0 || !ajuste.nota.trim()) return;
    const nombre = estado.miembros.find((m) => m.id === ajuste.miembro)?.nombre ?? '';
    const ok = await conAdulto(() => api.ajustarPuntos(ajuste.miembro, puntos, ajuste.nota.trim()),
      `Ajuste de ${puntos > 0 ? '+' : ''}${puntos} puntos para ${nombre} anotado.`);
    if (ok) setAjuste((a) => ({ ...a, puntos: '', nota: '' }));
  };

  const anular = (c: Canje) => {
    if (!window.confirm(`¿Anular el canje «${c.titulo}» de ${c.miembro_nombre}? Se le devolverán ${c.coste} puntos.`)) return;
    void conAdulto(() => api.anularCanje(c.id), `Canje anulado: ${c.coste} puntos devueltos a ${c.miembro_nombre}.`);
  };

  const canjesVisibles = canjes.filter((c) => !miembro || c.miembro_id === miembro);

  return (
    <div className="page-content config-page">
      <section className="control-center" aria-labelledby="hist-title">
        <div className="config-intro">
          <p className="eyebrow">LIBRO DE PUNTOS</p>
          <h1 id="hist-title">Historial</h1>
          <p>Cada punto queda apuntado: tareas, canjes y ajustes. El saldo de cada persona es la suma de sus movimientos; nada se borra, las correcciones se hacen con un ajuste.</p>
        </div>

        <div className="balance-row">
          {estado.miembros.map((m) => (
            <div className="balance-card" key={m.id}><span aria-hidden="true">{m.avatar}</span><strong>{m.nombre}</strong><em>{m.puntos} pts</em></div>
          ))}
        </div>

        <section className="config-card">
          <div className="config-card-heading">
            <div><h3>Movimientos</h3><p>Los últimos 200.</p></div>
            <label className="config-field"><span>Persona</span>
              <select value={miembro} onChange={(e) => setMiembro(e.target.value)}>
                <option value="">Todas</option>
                {estado.miembros.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </select>
            </label>
          </div>
          {error && <p className="calendar-sync-error" role="alert">{error}</p>}
          <table className="ledger">
            <thead><tr><th scope="col">Fecha</th><th scope="col">Persona</th><th scope="col">Qué</th><th scope="col" className="num">Puntos</th></tr></thead>
            <tbody>
              {movimientos.map((m) => (
                <tr key={m.id}>
                  <td>{formatoCorto(m.fecha)}</td>
                  <td>{m.miembro_nombre}</td>
                  <td><span className={`ledger-type t-${m.tipo}`}>{TIPO[m.tipo]}</span> {m.nota}</td>
                  <td className={`num ${m.puntos < 0 ? 'neg' : 'pos'}`}>{m.puntos > 0 ? '+' : ''}{m.puntos}</td>
                </tr>
              ))}
              {movimientos.length === 0 && <tr><td colSpan={4} className="config-empty">Todavía no hay movimientos.</td></tr>}
            </tbody>
          </table>
        </section>

        <section className="config-card">
          <div className="config-card-heading"><div><h3>Ajuste manual</h3><p>Para corregir o regalar puntos. Pide PIN de adulto y queda apuntado con su motivo.</p></div></div>
          {!estado.adulto ? (
            <div className="ajuste-bloqueado">
              <p>El formulario de ajuste solo se muestra con la sesión de adulto abierta.</p>
              <button type="button" className="config-add" onClick={() => void desbloquearAdulto()}>🔒 Ajuste manual (PIN de adulto)</button>
            </div>
          ) : (
          <form className="config-add-form" onSubmit={anotarAjuste}>
            <label className="config-field"><span>Persona</span>
              <select value={ajuste.miembro} onChange={(e) => setAjuste({ ...ajuste, miembro: e.target.value })}>
                {estado.miembros.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </select>
            </label>
            <label className="config-field number-field"><span>Puntos (+/−)</span>
              <input type="number" step={1} value={ajuste.puntos} onChange={(e) => setAjuste({ ...ajuste, puntos: e.target.value })} placeholder="-10" required />
            </label>
            <label className="config-field grow-field"><span>Motivo</span>
              <input value={ajuste.nota} maxLength={200} onChange={(e) => setAjuste({ ...ajuste, nota: e.target.value })} placeholder="Ej.: se marcó una tarea sin hacer" required />
            </label>
            <button className="config-add" type="submit">Anotar ajuste</button>
          </form>
          )}
        </section>

        <section className="config-card">
          <div className="config-card-heading"><div><h3>Canjes</h3><p>Recompensas canjeadas. Anular devuelve los puntos y libera el límite del periodo.</p></div></div>
          <div className="config-items">
            {canjesVisibles.map((c) => (
              <div className={`config-item ${c.anulado ? 'is-cancelled' : ''}`} key={c.id}>
                <span className="config-points">{formatoCorto(c.fecha)}</span>
                <span className="grow-text"><strong>{c.titulo}</strong> · {c.miembro_nombre} · {c.coste} pts{c.anulado ? ' · anulado' : ''}</span>
                {!c.anulado && <button type="button" className="config-delete" onClick={() => anular(c)}>Anular</button>}
              </div>
            ))}
            {canjesVisibles.length === 0 && <p className="config-empty">Sin canjes todavía.</p>}
          </div>
        </section>
      </section>
    </div>
  );
}
