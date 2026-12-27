import { useEffect, useState } from 'react';
import type { Estado, ListaCompra, MenuSemana, MetaEstrellas, Miembro, Tarea } from '../types/family';
import { idsMetas } from '../lib/familystars';
import HappyRush from './HappyRush';
import { DialogoMeta, DialogoRush } from './DialogoMeta';
import { diasDeSemana, DIAS_CORTOS, formatoCorto, formatoLargo, sumarDias } from '../lib/fechas';
import { disponibilidad, textoLimite } from '../lib/recompensas';
import { ETIQUETA_FOCO, focoComida, modoDesayuno } from '../lib/comidas';
import { ETIQUETA_TIPO_DIA, ICONO_TIPO_DIA, franjaRutinaActual, tareasDeHoy } from '../lib/dia';
import { construirParalelo } from '../lib/tareasParalelo';
import { etiquetaCortaDesayuno } from '../lib/desayunoEtiqueta';
import { api } from '../api';
import Agenda from './Agenda';
import TareasParalelo from './TareasParalelo';
import { TarjetaAlertasBrain } from './AlertasBrain';
import { useAlertasBrain } from '../lib/useAlertasBrain';

export type DestinoNav = 'menu' | 'compra' | 'historial' | 'config';

interface Props {
  estado: Estado;
  seleccionado: string;
  onSeleccionar: (id: string) => void;
  onMarcar: (tarea: Tarea) => void;
  onReiniciar: () => void;
  onDesayuno: (miembroId: string, opcionId: string, fecha?: string) => void;
  onCanjear: (recompensaId: string, miembro: Miembro) => void;
  onSemana: (lunes: string | null) => void;
  onNavegar: (destino: DestinoNav) => void;
  onPinAdulto: () => void;
  onAjusteManual: () => void;
  /** Momento en que se recibió el estado (para el temporizador del Happy Rush). */
  recibidoEn?: number;
  onEditarMeta?: (meta: MetaEstrellas, plan: string, coste: number) => void;
  onCanjearMeta?: (meta: MetaEstrellas) => void;
  onRush?: (accion: 'empezar' | 'completar' | 'reiniciar') => void;
  onEditarRush?: (tareas: Record<string, string>) => void;
  onPedirEditarRush?: () => Promise<boolean>;
}

export default function Resumen(props: Props) {
  const alertasBrain = useAlertasBrain();
  const { estado, seleccionado, onSeleccionar } = props;
  const { disposicion } = estado;
  const miembroSel = estado.miembros.find((m) => m.id === seleccionado);
  const adultoSel = miembroSel?.rol === 'adulto' ? miembroSel : undefined;
  const nombresNinos = estado.miembros.filter((m) => m.rol === 'nino').map((m) => m.nombre);
  const listaNinos = nombresNinos.length > 1
    ? `${nombresNinos.slice(0, -1).join(', ')} o ${nombresNinos[nombresNinos.length - 1]}`
    : nombresNinos[0] ?? '';
  const tareasHoy = tareasDeHoy(estado.tareas, estado.tipo_dia_hoy);
  const paralelo = construirParalelo(estado.miembros, tareasHoy);
  const foco = focoComida(estado.ahora.slice(11, 16));
  const hora = estado.ahora.slice(11, 16);
  const franjaActual = franjaRutinaActual(hora);
  const hechas = paralelo.columnas.reduce((s, c) => s + c.hechas, 0);
  const total = paralelo.columnas.reduce((s, c) => s + c.total, 0);

  const ordenColumnas = paralelo.columnas.map((c) => c.miembro.id);
  const conDesayuno = estado.miembros
    .filter((m) => m.desayuno)
    .sort((a, b) => {
      const ia = ordenColumnas.indexOf(a.id);
      const ib = ordenColumnas.indexOf(b.id);
      return (ia < 0 ? ordenColumnas.length : ia) - (ib < 0 ? ordenColumnas.length : ib);
    });
  const desayunoPorDefecto = estado.opciones_desayuno.find((o) => o.por_defecto)?.id ?? estado.opciones_desayuno[0]?.id;
  // Tarde-noche (15:00–23:59): se elige el desayuno de mañana. Resto del día: resumen del de hoy, ampliable con «Cambiar».
  const modoDes = modoDesayuno(hora);
  const [editarDesayuno, setEditarDesayuno] = useState(false);
  const fechaManana = estado.manana ?? sumarDias(estado.hoy, 1);
  const selectorDesayunoAbierto = modoDes === 'manana' || editarDesayuno;
  const desayunosMostrados = modoDes === 'manana' ? (estado.desayunos_manana ?? {}) : estado.desayunos;
  const fechaDesayuno = modoDes === 'manana' ? fechaManana : estado.hoy;

  const [metaEditando, setMetaEditando] = useState<MetaEstrellas | null>(null);
  const [rushEditando, setRushEditando] = useState(false);
  const metasNinos = idsMetas(estado.estrellas);
  const editarMeta = (meta: MetaEstrellas) => {
    void (async () => {
      if (!props.onPedirEditarRush || (await props.onPedirEditarRush())) setMetaEditando(meta);
    })();
  };
  const editarRush = () => {
    void (async () => {
      if (!props.onPedirEditarRush || (await props.onPedirEditarRush())) setRushEditando(true);
    })();
  };

  const [diaCena, setDiaCena] = useState<string | null>(null);
  const [verSemana, setVerSemana] = useState(false);
  const diasSemana = diasDeSemana(estado.semana.desde);
  const diaCenaActivo = diaCena && diasSemana.includes(diaCena) ? diaCena : (diasSemana.includes(estado.hoy) ? estado.hoy : diasSemana[0]);

  // Compra y menú (almuerzo de cole) se leen aparte; si fallan, el resto del resumen sigue funcionando.
  const [compra, setCompra] = useState<ListaCompra | null>(null);
  const [menu, setMenu] = useState<MenuSemana | null>(null);
  useEffect(() => {
    let vivo = true;
    api.compra().then((c) => { if (vivo) setCompra(c); }).catch(() => undefined);
    api.menu().then((m) => { if (vivo) setMenu(m); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [estado.revision, estado.hoy]);

  const diaMenuHoy = menu?.dias.find((d) => d.fecha === estado.hoy);
  const nombrePlato = (id: string | null | undefined) => (id ? menu?.platos.find((p) => p.id === id) : undefined);
  const almuerzo = estado.tipo_dia_hoy === 'cole' ? nombrePlato(diaMenuHoy?.almuerzo?.plato_id) : undefined;

  const eventosHoy = estado.eventos
    .filter((e) => e.fecha === estado.hoy)
    .sort((a, b) => (a.hora_inicio ?? '').localeCompare(b.hora_inicio ?? ''));
  const siguienteEvento = eventosHoy.find((e) => !e.hora_inicio || e.hora_inicio >= hora) ?? null;

  const platoFoco = foco === 'desayuno'
    ? null
    : estado.opciones_cena.find((o) => o.id === (foco === 'comida' ? estado.comidas?.[estado.hoy] : estado.cenas[estado.hoy]));

  const pendientesCompra = compra ? compra.articulos.filter((a) => !a.comprado && !a.quitado) : [];

  return (
    <div className="page-content frontpage" id="inicio">
      <section className="fp-cabecera" aria-label="Hoy">
        <div className="fp-reloj">
          <strong>{hora}</strong>
          <span>{formatoLargo(estado.hoy)}</span>
        </div>
        <div className="fp-insignias">
          <span className={`day-type-pill day-type-` + estado.tipo_dia_hoy} title={estado.modo_dia === 'auto' ? 'Según el día de la semana' : 'Fijado en Config'}>
            <span aria-hidden="true">{ICONO_TIPO_DIA[estado.tipo_dia_hoy]}</span> {ETIQUETA_TIPO_DIA[estado.tipo_dia_hoy]}
          </span>
          {estado.turno_trabajo?.configurado && (
            <span className="work-shift-pill" title={estado.turno_trabajo.hoy?.detalle || undefined}>
              <span aria-hidden="true">🩺</span> Pablo: {estado.turno_trabajo.hoy ? estado.turno_trabajo.hoy.titulo : 'Libre'}
            </span>
          )}
          <span className="fp-siguiente">
            {siguienteEvento
              ? <>📅 {siguienteEvento.hora_inicio ? `${siguienteEvento.hora_inicio} · ` : ''}{siguienteEvento.titulo}</>
              : <>🍽️ {ETIQUETA_FOCO[foco]}{platoFoco ? `: ${platoFoco.icono} ${platoFoco.etiqueta}` : ''}</>}
          </span>
          <span className="fp-total" title="Tareas hechas hoy">{hechas}/{total} ✓</span>
        </div>
      </section>

      <div className="fp-cuerpo">
        <div className="fp-izquierda">
        <section className="panel fp-central" id="rutinas" aria-labelledby="chores-title" hidden={!disposicion.visibles.tareas}>
          <div className="section-heading fp-central-heading">
            <div>
              <p className="eyebrow">PEQUEÑOS LOGROS · EN PARALELO</p>
              <h2 id="chores-title">Rutinas de hoy</h2>
            </div>
            <button className="daily-reset-button" type="button" onClick={props.onReiniciar} title="Pide PIN de adulto">↻ Reiniciar hoy</button>
          </div>
          <TareasParalelo paralelo={paralelo} onMarcar={props.onMarcar} franjaActual={franjaActual} variante="resumen"
            estrellas={estado.estrellas} onEditarMeta={props.onEditarMeta ? editarMeta : undefined} onCanjearMeta={props.onCanjearMeta} />
        </section>

        <section className={`panel breakfast-panel fp-desayuno` + (selectorDesayunoAbierto ? '' : ' breakfast-compact')} aria-labelledby="breakfast-title" hidden={!disposicion.visibles.desayuno}>
          <div className="section-heading compact-heading fp-desayuno-heading">
            <h2 id="breakfast-title">🍽️ {modoDes === 'manana' ? 'Desayuno de mañana' : 'Desayuno de hoy'}</h2>
            {modoDes === 'hoy' && conDesayuno.length > 0 && (
              <button type="button" className="breakfast-cambiar" onClick={() => setEditarDesayuno((v) => !v)} aria-expanded={editarDesayuno}>
                {editarDesayuno ? 'Cerrar' : 'Cambiar'}
              </button>
            )}
          </div>
          {conDesayuno.length === 0 && <p className="empty-note">Nadie elige desayuno. Se activa en Config → Familia.</p>}
          {conDesayuno.length > 0 && (
            <div className="fp-desayuno-grid" style={{ gridTemplateColumns: `repeat(${conDesayuno.length}, minmax(0, 1fr))` }}>
              {conDesayuno.map((m) => {
                const elegido = desayunosMostrados[m.id] ?? desayunoPorDefecto;
                const o = estado.opciones_desayuno.find((x) => x.id === elegido);
                const titulo = `${modoDes === 'manana' ? 'Desayuno de mañana' : 'Desayuno de hoy'} de ${m.nombre}`;
                return (
                  <div className="fp-desayuno-col" key={m.id} data-desayuno-col={m.id} role="group" aria-label={titulo}>
                    {!selectorDesayunoAbierto ? (
                      <p className="fp-desayuno-resumen">
                        <span aria-hidden="true">{m.avatar}</span> <strong>{m.nombre}:</strong>{' '}
                        <span className="fp-desayuno-elegido">{o ? `${o.icono} ${o.etiqueta}` : 'sin elegir'}</span>
                      </p>
                    ) : (
                      <>
                        <h3 className="fp-desayuno-nombre"><span aria-hidden="true">{m.avatar}</span> {m.nombre}</h3>
                        <div className="fp-desayuno-chips">
                          {estado.opciones_desayuno.map((op) => (
                            <button key={op.id} type="button" className={`fp-desayuno-chip ${elegido === op.id ? 'chosen' : ''}`}
                              onClick={() => props.onDesayuno(m.id, op.id, fechaDesayuno)} aria-pressed={elegido === op.id} aria-label={op.etiqueta} title={op.etiqueta}>
                              <span aria-hidden="true">{op.icono}</span><span className="fp-desayuno-chip-texto">{etiquetaCortaDesayuno(op.etiqueta)}</span>
                              {elegido === op.id && <span className="fp-desayuno-check" aria-hidden="true">✓</span>}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
        </div>

        <aside className="fp-rail" aria-label="Agenda, comidas y compra">
          <section className="panel agenda-panel fp-rail-bloque" id="agenda" aria-labelledby="agenda-title" hidden={!disposicion.visibles.agenda}>
            <div className="section-heading compact-heading">
              <h2 id="agenda-title">📅 Agenda de hoy</h2>
              <button type="button" className="daily-reset-button" onClick={() => setVerSemana((v) => !v)} aria-expanded={verSemana}>
                {verSemana ? 'Solo hoy' : 'Semana'}
              </button>
            </div>
            {verSemana ? (
              <Agenda estado={estado} seleccionado="todos" onSemana={props.onSemana} />
            ) : eventosHoy.length === 0 ? (
              <p className="empty-note">Nada en la agenda de hoy.</p>
            ) : (
              <ul className="fp-agenda-hoy">
                {eventosHoy.map((e) => (
                  <li key={e.id}>
                    <span className="event-time">{e.hora_inicio || 'Todo el día'}</span>
                    <span><strong>{e.titulo}</strong>{e.miembro_id && <small> · {estado.miembros.find((m) => m.id === e.miembro_id)?.nombre ?? ''}</small>}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel dinner-panel fp-rail-bloque" aria-labelledby="dinner-title" hidden={!disposicion.visibles.cena}>
            <div className="section-heading compact-heading">
              <h2 id="dinner-title">{foco === 'desayuno' ? 'Comida y cena' : foco === 'comida' ? 'Comida de hoy' : 'Cena de hoy'}</h2>
              <a className="config-add secundario" href="/menu">Menú</a>
            </div>
            {almuerzo && (
              <p className="fp-almuerzo">🎒 Almuerzo cole: <strong>{almuerzo.icono} {almuerzo.etiqueta}</strong></p>
            )}
            <div className={`today-meals ` + (foco === 'desayuno' ? 'today-meals-suave' : 'today-meals-destacado')} aria-label="Comidas de hoy">
              {(foco === 'cena' ? ['cena', 'comida'] as const : ['comida', 'cena'] as const).map((momento) => {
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
            <details className="fp-semana-cenas">
              <summary>Cenas de la semana del {formatoCorto(estado.semana.desde)}</summary>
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
            </details>
          </section>

          <section className="panel fp-rail-bloque fp-compra" aria-labelledby="compra-rail-title">
            <div className="section-heading compact-heading">
              <h2 id="compra-rail-title">🛒 Compra {compra && <small>{compra.pendientes} pendientes</small>}</h2>
              <a className="config-add secundario" href="/compra">Ver lista</a>
            </div>
            {!compra || pendientesCompra.length === 0
              ? <p className="empty-note">{compra ? 'Nada pendiente' : 'Lista de la compra no disponible ahora.'}</p>
              : <ul className="fp-compra-lista">{pendientesCompra.slice(0, 8).map((a) => <li key={a.clave}>{a.nombre}</li>)}</ul>}
          </section>

          <div className="fp-brain"><TarjetaAlertasBrain datos={alertasBrain} variante="resumen" /></div>
        </aside>
      </div>

      {estado.happy_rush && (
        <HappyRush rush={estado.happy_rush} recibidoEn={props.recibidoEn ?? 0} variante="resumen"
          onEmpezar={() => props.onRush?.('empezar')} onCompletar={() => props.onRush?.('completar')}
          onReiniciar={() => props.onRush?.('reiniciar')} onEditar={props.onEditarRush ? editarRush : undefined} />
      )}

      <section className="fp-inferior" aria-label="Recompensas y accesos de adultos">
        <div className="fp-recompensas" id="recompensas" hidden={!disposicion.visibles.recompensas}>
          <div className="fp-recompensas-cabecera">
            <strong>🏆 Recompensas</strong>
            <div className="fp-elegir" role="group" aria-label="Quién canjea">
              {estado.miembros.map((m) => (
                <button type="button" key={m.id} className={`fp-chip ${seleccionado === m.id ? 'selected' : ''}`}
                  onClick={() => onSeleccionar(seleccionado === m.id ? 'todos' : m.id)} aria-pressed={seleccionado === m.id}>
                  <span aria-hidden="true">{m.avatar}</span> {m.nombre} <small>⭐ {m.puntos}</small>
                </button>
              ))}
            </div>
            {adultoSel
              ? <span className="points-total muted">Las recompensas por puntos son para los niños</span>
              : !miembroSel && <span className="points-total muted">Elige a un niño para canjear</span>}
          </div>
          {adultoSel && (
            <p className="empty-note rewards-adult-note">
              {adultoSel.nombre} no canjea recompensas por puntos.{listaNinos ? ` Elige a ${listaNinos} para ver sus puntos y canjear.` : ''}
            </p>
          )}
          <div className="fp-reward-lista">
            {estado.recompensas.filter((r) => !metasNinos.has(r.id)).map((r) => {
              const disp = adultoSel
                ? { puede: false, motivo: 'Para los niños' }
                : miembroSel ? disponibilidad(r, miembroSel) : { puede: false, motivo: 'Elige quién canjea' };
              return (
                <article className="fp-reward" key={r.id} title={textoLimite(r)}>
                  <span aria-hidden="true">{r.icono}</span>
                  <span className="fp-reward-texto"><strong>{r.titulo}</strong><small>⭐ {r.coste} · {textoLimite(r)}</small></span>
                  <button type="button" className="redeem-button" disabled={!disp.puede}
                    onClick={() => miembroSel && props.onCanjear(r.id, miembroSel)}>
                    {disp.motivo}
                  </button>
                </article>
              );
            })}
            {estado.recompensas.length === 0 && <p className="empty-note">No hay recompensas. Añádelas en Config.</p>}
          </div>
        </div>
        <nav className="fp-adultos" aria-label="Accesos de adultos">
          <button type="button" className="reset-button" onClick={props.onPinAdulto}>
            {estado.adulto ? '🔓 Modo adulto activo' : '🔒 PIN adulto'}
          </button>
          <button type="button" className="reset-button" onClick={props.onAjusteManual} title="Pide PIN de adulto">± Ajuste manual de puntos</button>
          <button type="button" className="nav-link" onClick={() => props.onNavegar('menu')}>Menú</button>
          <button type="button" className="nav-link" onClick={() => props.onNavegar('compra')}>Compra</button>
          <button type="button" className="nav-link" onClick={() => props.onNavegar('historial')}>Historial</button>
          <button type="button" className="nav-link" onClick={() => props.onNavegar('config')}>{estado.adulto ? '🔓' : '🔒'} Config</button>
        </nav>
      </section>

      {metaEditando && (
        <DialogoMeta meta={metaEditando} onCerrar={() => setMetaEditando(null)}
          onGuardar={(plan, meta) => { props.onEditarMeta?.(metaEditando, plan, meta); setMetaEditando(null); }} />
      )}
      {rushEditando && estado.happy_rush && (
        <DialogoRush personas={estado.happy_rush.personas} onCerrar={() => setRushEditando(false)}
          onGuardar={(tareas) => { props.onEditarRush?.(tareas); setRushEditando(false); }} />
      )}
      <footer className="app-footer">Hecho con cariño para la familia <span aria-hidden="true">💛</span></footer>
    </div>
  );
}
