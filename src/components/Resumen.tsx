import { useState, type CSSProperties } from 'react';
import type { Estado, Miembro, Seccion, Tarea } from '../types/family';
import { bloqueActivo, diasDeSemana, DIAS_CORTOS, formatoCorto, formatoLargo } from '../lib/fechas';
import { disponibilidad, textoLimite } from '../lib/recompensas';
import { focoComida } from '../lib/comidas';
import { ETIQUETA_TIPO_DIA, ICONO_TIPO_DIA, tareasDeHoy } from '../lib/dia';
import Agenda from './Agenda';
import { TarjetaAlertasBrain } from './AlertasBrain';
import { useAlertasBrain } from '../lib/useAlertasBrain';

interface Props {
  estado: Estado;
  seleccionado: string;
  onSeleccionar: (id: string) => void;
  onMarcar: (tarea: Tarea) => void;
  onReiniciar: () => void;
  onDesayuno: (miembroId: string, opcionId: string) => void;
  onCanjear: (recompensaId: string, miembro: Miembro) => void;
  onSemana: (lunes: string | null) => void;
}

const ETIQUETA_FRANJA = { manana: 'Mañana', tarde: 'Tarde', noche: 'Noche' } as const;

export default function Resumen(props: Props) {
  const alertasBrain = useAlertasBrain();
  const { estado, seleccionado, onSeleccionar } = props;
  const { disposicion } = estado;
  const visibles = estado.miembros.filter((m) => seleccionado === 'todos' || m.id === seleccionado);
  const miembroSel = estado.miembros.find((m) => m.id === seleccionado);
  const adultoSel = miembroSel?.rol === 'adulto' ? miembroSel : undefined;
  const nombresNinos = estado.miembros.filter((m) => m.rol === 'nino').map((m) => m.nombre);
  const listaNinos = nombresNinos.length > 1
    ? `${nombresNinos.slice(0, -1).join(', ')} o ${nombresNinos[nombresNinos.length - 1]}`
    : nombresNinos[0] ?? '';
  const tareasVisibles = tareasDeHoy(estado.tareas, estado.tipo_dia_hoy).filter((t) => visibles.some((m) => m.id === t.miembro_id));
  const tareasHoy = tareasDeHoy(estado.tareas, estado.tipo_dia_hoy);
  const foco = focoComida(estado.ahora.slice(11, 16));
  const hechas = tareasVisibles.filter((t) => t.hecha).length;
  const totalPuntos = estado.miembros.reduce((s, m) => s + m.puntos, 0);
  const hora = estado.ahora.slice(11, 16);
  const bloque = bloqueActivo(hora);
  const [verTodas, setVerTodas] = useState(false);

  const estilo = (s: Seccion): CSSProperties => ({ order: disposicion.orden.indexOf(s) });
  const enBloque = (t: Tarea) => verTodas || (bloque === 'manana' ? t.franja === 'manana' : t.franja !== 'manana');

  const conRutinas = visibles.filter((m) => m.rutinas);
  const conDesayuno = visibles.filter((m) => m.desayuno);
  const desayunoPorDefecto = estado.opciones_desayuno.find((o) => o.por_defecto)?.id ?? estado.opciones_desayuno[0]?.id;

  const [diaCena, setDiaCena] = useState<string | null>(null);
  const diasSemana = diasDeSemana(estado.semana.desde);
  const diaCenaActivo = diaCena && diasSemana.includes(diaCena) ? diaCena : (diasSemana.includes(estado.hoy) ? estado.hoy : diasSemana[0]);

  return (
    <div className="page-content" id="inicio">
      <section className="welcome-row">
        <div>
          <p className="eyebrow">{formatoLargo(estado.hoy)}{' '}
            <span className={`day-type-pill day-type-` + estado.tipo_dia_hoy} title={estado.modo_dia === 'auto' ? 'Según el día de la semana' : 'Fijado en Config'}>
              <span aria-hidden="true">{ICONO_TIPO_DIA[estado.tipo_dia_hoy]}</span> {ETIQUETA_TIPO_DIA[estado.tipo_dia_hoy]}
            </span>
            {estado.turno_trabajo?.configurado && estado.turno_trabajo.hoy && (
              <span className="work-shift-pill" title={estado.turno_trabajo.hoy.detalle || undefined}>
                <span aria-hidden="true">🩺</span> Pablo: {estado.turno_trabajo.hoy.titulo}
              </span>
            )}
          </p>
          <h1>¡Hola, familia! <span aria-hidden="true">👋</span></h1>
          <p className="welcome-copy">Un día estupendo para ayudarnos y sumar puntos.</p>
        </div>
        <div className="progress-card">
          <span className="progress-icon" aria-hidden="true">✨</span>
          <div>
            <strong>{hechas} <span>/ {tareasVisibles.length}</span></strong>
            <small>tareas hechas hoy</small>
          </div>
        </div>
      </section>

      <section className="family-section" aria-labelledby="family-title">
        <div className="section-heading compact-heading">
          <div>
            <p className="eyebrow">VISTA FAMILIAR</p>
            <h2 id="family-title">¿Quién está en casa?</h2>
          </div>
          <span className="points-total">🏆 {totalPuntos} puntos en familia</span>
        </div>
        <div className="member-list">
          <button type="button" className={`member-card all-members ${seleccionado === 'todos' ? 'selected' : ''}`}
            onClick={() => onSeleccionar('todos')} aria-pressed={seleccionado === 'todos'}>
            <span className="all-avatar" aria-hidden="true">👨‍👩‍👧‍👦</span>
            <span className="member-details"><strong>Todos</strong><small>La familia</small></span>
          </button>
          {estado.miembros.map((m) => (
            <button type="button" key={m.id} className={`member-card ${seleccionado === m.id ? 'selected' : ''}`}
              onClick={() => onSeleccionar(m.id)} aria-pressed={seleccionado === m.id}>
              <span className={`member-avatar ${m.color}`} aria-hidden="true">{m.avatar}</span>
              <span className="member-details"><strong>{m.nombre}</strong><small>⭐ {m.puntos} puntos</small></span>
            </button>
          ))}
        </div>
      </section>

      <div className={`dashboard-layout columns-${disposicion.columnas}`}>
        <section className="panel chores-panel" id="rutinas" aria-labelledby="chores-title" hidden={!disposicion.visibles.tareas} style={estilo('tareas')}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">PEQUEÑOS LOGROS · {verTodas ? 'TODO EL DÍA' : bloque === 'manana' ? '05:00–09:00' : 'DESDE LAS 09:00'}</p>
              <h2 id="chores-title">{verTodas ? 'Todas las rutinas de hoy' : bloque === 'manana' ? 'Rutinas de la mañana' : 'Rutinas de la tarde y noche'}</h2>
            </div>
            <div className="routine-actions">
              <button className="daily-reset-button" type="button" onClick={() => setVerTodas((v) => !v)} aria-pressed={verTodas}>
                {verTodas ? 'Ver franja actual' : 'Ver todas'}
              </button>
              <button className="daily-reset-button" type="button" onClick={props.onReiniciar} title="Pide PIN de adulto">↻ Reiniciar hoy</button>
            </div>
          </div>
          <div className="chore-groups">
            {conRutinas.length === 0 && <p className="empty-note">Nadie de esta selección tiene rutinas. Actívalas en Config → Familia.</p>}
            {conRutinas.map((m) => {
              const lista = tareasHoy.filter((t) => t.miembro_id === m.id && enBloque(t));
              const n = lista.filter((t) => t.hecha).length;
              const pct = lista.length ? Math.round((n / lista.length) * 100) : 0;
              return (
                <div className="child-routine-block" key={m.id}>
                  <div className="routine-heading">
                    <h3><span aria-hidden="true">{m.avatar}</span>{m.nombre}</h3>
                    <span className="routine-label">{bloque === 'manana' && !verTodas ? 'Listo para salir' : 'Después del cole / antes de dormir'}</span>
                    <span className="routine-progress-text">{n}/{lista.length}</span>
                  </div>
                  <div className="routine-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Progreso de ${m.nombre}`}>
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  {lista.length === 0 ? <p className="empty-note">No hay tareas en este bloque.</p> : (
                    <ul className="chore-list">
                      {lista.map((t) => (
                        <li className={`chore-item ${t.hecha ? 'is-complete' : ''}`} key={t.id}>
                          <button type="button" className="chore-toggle" onClick={() => props.onMarcar(t)}
                            aria-label={`${t.hecha ? 'Marcar pendiente' : 'Completar'}: ${t.titulo}`} aria-pressed={t.hecha}>
                            {t.hecha ? '✓' : ''}
                          </button>
                          <span className="chore-text">
                            <strong>{t.titulo}</strong>
                            <small>{ETIQUETA_FRANJA[t.franja]}{t.recurrente ? ' · cada día' : ' · una vez'}</small>
                          </span>
                          <span className="chore-points">+{t.puntos} pts</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel agenda-panel" id="agenda" aria-labelledby="agenda-title" hidden={!disposicion.visibles.agenda} style={estilo('agenda')}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">NO LO OLVIDÉIS</p>
              <h2 id="agenda-title">Agenda familiar</h2>
            </div>
            <span className="heading-emoji" aria-hidden="true">📅</span>
          </div>
          <Agenda estado={estado} seleccionado={seleccionado} onSemana={props.onSemana} />
        </section>

        <section className={`panel breakfast-panel` + (foco === 'desayuno' ? '' : ' breakfast-compact')} aria-labelledby="breakfast-title" hidden={!disposicion.visibles.desayuno} style={estilo('desayuno')}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">{foco === 'desayuno' ? 'EMPEZAR CON ENERGÍA' : 'DESAYUNO · YA HA PASADO LA MAÑANA'}</p>
              <h2 id="breakfast-title">Desayuno de hoy</h2>
            </div>
            <span className="heading-emoji" aria-hidden="true">🍽️</span>
          </div>
          {conDesayuno.length === 0 && <p className="empty-note">Nadie de esta selección elige desayuno. Se activa en Config → Familia.</p>}
          {foco !== 'desayuno' && conDesayuno.length > 0 && (
            <ul className="breakfast-compact-list">
              {conDesayuno.map((m) => {
                const elegido = estado.desayunos[m.id] ?? desayunoPorDefecto;
                const o = estado.opciones_desayuno.find((x) => x.id === elegido);
                return <li key={m.id}><span aria-hidden="true">{m.avatar}</span> {m.nombre}: <strong>{o ? `${o.icono} ${o.etiqueta}` : 'sin elegir'}</strong></li>;
              })}
            </ul>
          )}
          {(foco === 'desayuno' ? conDesayuno : []).map((m) => {
            const elegido = estado.desayunos[m.id] ?? desayunoPorDefecto;
            return (
              <div className="child-breakfast" key={m.id} role="group" aria-label={`Desayuno de ${m.nombre}`}>
                <h3 className="child-breakfast-title"><span aria-hidden="true">{m.avatar}</span><span>{m.nombre}</span></h3>
                <div className="breakfast-options">
                  {estado.opciones_desayuno.map((o) => (
                    <button key={o.id} type="button" className={`breakfast-option ${elegido === o.id ? 'chosen' : ''}`}
                      onClick={() => props.onDesayuno(m.id, o.id)} aria-pressed={elegido === o.id}>
                      <span aria-hidden="true">{o.icono}</span><strong>{o.etiqueta}</strong>
                      {elegido === o.id && <span className="chosen-check" aria-hidden="true">✓ Elegido</span>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </section>

        <section className="panel dinner-panel" aria-labelledby="dinner-title" hidden={!disposicion.visibles.cena} style={estilo('cena')}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">{foco === 'desayuno' ? 'COMIDA Y CENA' : foco === 'comida' ? 'AHORA TOCA COMER' : 'ESTA TARDE-NOCHE'} · SEMANA DEL {formatoCorto(estado.semana.desde).toUpperCase()}</p>
              <h2 id="dinner-title">{foco === 'desayuno' ? 'Menú de la semana' : foco === 'comida' ? 'Comida de hoy' : 'Cena de hoy'}</h2>
            </div>
            <a className="config-add secundario" href="/menu">🍽️ Ver y editar el menú</a>
          </div>
          <div className={`today-meals ` + (foco === 'desayuno' ? 'today-meals-suave' : 'today-meals-destacado')} aria-label="Comidas de hoy">
            {(['comida', 'cena'] as const).map((momento) => {
              const id = momento === 'comida' ? estado.comidas?.[estado.hoy] : estado.cenas[estado.hoy];
              const plato = estado.opciones_cena.find((o) => o.id === id);
              const principal = foco === momento;
              return (
                <p key={momento} className={`today-meal` + (principal ? ' is-focus' : '')}>
                  <span>{momento === 'comida' ? '☀️ Comida de hoy' : '🌙 Cena de hoy'}</span>
                  <strong>{plato ? `${plato.icono} ${plato.etiqueta}` : 'Sin planificar'}</strong>
                </p>
              );
            })}
          </div>
          <div className="week-days" role="group" aria-label="Día de la semana">
            {diasSemana.map((dia, i) => {
              const plan = estado.opciones_cena.find((o) => o.id === estado.cenas[dia]);
              return (
                <button type="button" key={dia} aria-pressed={diaCenaActivo === dia}
                  className={`week-day ${diaCenaActivo === dia ? 'selected' : ''} ${dia === estado.hoy ? 'is-today' : ''}`}
                  onClick={() => setDiaCena(dia)} aria-label={`${DIAS_CORTOS[i]} ${formatoCorto(dia)}: cena ${plan?.etiqueta ?? 'sin planificar'}`}>
                  <span>{DIAS_CORTOS[i]}</span>
                  <strong aria-hidden="true">{plan?.icono ?? '+'}</strong>
                </button>
              );
            })}
          </div>
          <p className="cena-resumen">
            Cena del {formatoLargo(diaCenaActivo)}:{' '}
            <strong>{estado.opciones_cena.find((o) => o.id === estado.cenas[diaCenaActivo])?.etiqueta ?? 'sin planificar'}</strong>
          </p>
          <p className="welcome-copy">
            Las cenas se planifican ahora en el <a href="/menu">menú semanal</a>, junto con las comidas, los ingredientes y la{' '}
            <a href="/compra">lista de la compra</a>. Para la pantalla de casa: <a href="/pantalla">/pantalla</a>.
          </p>
        </section>

        <section className="panel rewards-panel" id="recompensas" aria-labelledby="rewards-title" hidden={!disposicion.visibles.recompensas} style={estilo('recompensas')}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">¡OS LO HABÉIS GANADO!</p>
              <h2 id="rewards-title">Tienda de recompensas</h2>
            </div>
            {adultoSel
              ? <span className="points-total muted">Las recompensas por puntos son para los niños</span>
              : miembroSel
                ? <span className="points-total">⭐ {miembroSel.puntos} puntos de {miembroSel.nombre}</span>
                : <span className="points-total muted">Elige a un niño arriba para canjear</span>}
          </div>
          {adultoSel && (
            <p className="empty-note rewards-adult-note">
              {adultoSel.nombre} no canjea recompensas por puntos.{listaNinos ? ` Elige a ${listaNinos} arriba para ver sus puntos y canjear.` : ''}
            </p>
          )}
          <div className="reward-grid">
            {estado.recompensas.map((r) => {
              const disp = adultoSel
                ? { puede: false, motivo: 'Para los niños' }
                : miembroSel ? disponibilidad(r, miembroSel) : { puede: false, motivo: 'Elige quién canjea' };
              return (
                <article className="reward-card" key={r.id}>
                  <span className="reward-icon" aria-hidden="true">{r.icono}</span>
                  <h3>{r.titulo}</h3>
                  <p>⭐ {r.coste} puntos · {textoLimite(r)}</p>
                  <button type="button" className="redeem-button" disabled={!disp.puede}
                    onClick={() => miembroSel && props.onCanjear(r.id, miembroSel)}>
                    {disp.motivo}
                  </button>
                </article>
              );
            })}
            {estado.recompensas.length === 0 && <p className="empty-note">No hay recompensas. Añádelas en Config.</p>}
          </div>
        </section>
      </div>

      <TarjetaAlertasBrain datos={alertasBrain} variante="resumen" />

      <footer className="app-footer">Hecho con cariño para la familia <span aria-hidden="true">💛</span></footer>
    </div>
  );
}
