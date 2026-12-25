import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { api } from './api';
import type { Disposicion, Estado, Evento, Franja, Miembro, ModoDia, Opcion, Periodo, Recompensa, Rol, Seccion, Tarea, TipoDiaHoy, TipoDiaTarea } from './types/family';
import { ETIQUETA_TIPO_DIA, MODOS_DIA, TIPOS_DIA_TAREA } from './lib/dia';
import { formatoCorto } from './lib/fechas';

type ConAdulto = (accion: () => Promise<unknown>, mensaje: string) => Promise<boolean>;

interface Props {
  estado: Estado;
  conAdulto: ConAdulto;
  onSalirAdulto: () => void;
  datosAntiguos: Record<string, unknown> | null;
  onImportarNavegador: () => void;
  onDescartarNavegador: () => void;
}

const SECCIONES: Record<Seccion, string> = {
  tareas: 'Rutinas',
  agenda: 'Agenda familiar',
  desayuno: 'Desayunos',
  cena: 'Menú de la semana',
  recompensas: 'Recompensas',
};
const FRANJAS: Record<Franja, string> = { manana: 'Mañana (05:00–09:00)', tarde: 'Tarde', noche: 'Noche' };
const COLORES = [
  ['bg-blue-500', 'Azul'], ['bg-emerald-500', 'Verde'], ['bg-purple-500', 'Morado'], ['bg-amber-500', 'Ámbar'],
  ['bg-rose-500', 'Rosa'], ['bg-sky-500', 'Celeste'],
] as const;
const PERIODOS: Record<Periodo, string> = { dia: 'al día', semana: 'a la semana', mes: 'al mes' };

/** Clave que solo cambia cuando cambian los campos editables (así no se pierde lo que se está escribiendo). */
const clave = (id: string, ...campos: unknown[]) => `${id}:${JSON.stringify(campos)}`;

function Tarjeta({ titulo, texto, cuenta, children }: { titulo: string; texto: string; cuenta?: number; children: React.ReactNode }) {
  return (
    <section className="config-card">
      <div className="config-card-heading">
        <div><h3>{titulo}</h3><p>{texto}</p></div>
        {cuenta !== undefined && <span className="config-count">{cuenta}</span>}
      </div>
      {children}
    </section>
  );
}

// --------------------------------------------------------------------------- familia

function FilaMiembro({ m, miembros, conAdulto }: { m: Miembro; miembros: Miembro[]; conAdulto: ConAdulto }) {
  const [d, setD] = useState({ nombre: m.nombre, avatar: m.avatar, color: m.color, rol: m.rol, rutinas: m.rutinas, desayuno: m.desayuno });
  const [borrando, setBorrando] = useState(false);
  const otros = miembros.filter((x) => x.id !== m.id);
  const [destino, setDestino] = useState(otros[0]?.id ?? '');
  const cambiado = d.nombre !== m.nombre || d.avatar !== m.avatar || d.color !== m.color || d.rol !== m.rol || d.rutinas !== m.rutinas || d.desayuno !== m.desayuno;

  const eliminar = () => {
    const a = otros.find((x) => x.id === destino);
    const texto = a
      ? `¿Retirar a ${m.nombre}? Sus tareas y eventos pasarán a ${a.nombre}. Su historial de puntos se conserva.`
      : `¿Retirar a ${m.nombre}? Sus tareas se desactivarán y sus eventos pasarán a «Familia». Su historial de puntos se conserva.`;
    if (!window.confirm(texto)) return;
    void conAdulto(() => api.borrarMiembro(m.id, destino || undefined), `${m.nombre} ya no aparece en el panel.`);
  };

  return (
    <div className="config-item chore-config-item">
      <label className="config-field icon-field"><span>Avatar</span>
        <input value={d.avatar} maxLength={8} onChange={(e) => setD({ ...d, avatar: e.target.value })} aria-label={`Avatar de ${m.nombre}`} />
      </label>
      <label className="config-field grow-field"><span>Nombre</span>
        <input value={d.nombre} maxLength={40} onChange={(e) => setD({ ...d, nombre: e.target.value })} required />
      </label>
      <label className="config-field"><span>Color</span>
        <select value={d.color} onChange={(e) => setD({ ...d, color: e.target.value })}>
          {COLORES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </label>
      <label className="config-field"><span>Rol</span>
        <select value={d.rol} onChange={(e) => setD({ ...d, rol: e.target.value as Rol })}>
          <option value="nino">Niño/a</option><option value="adulto">Adulto</option>
        </select>
      </label>
      <label className="config-check"><input type="checkbox" checked={d.rutinas} onChange={(e) => setD({ ...d, rutinas: e.target.checked })} /> Rutinas en el panel</label>
      <label className="config-check"><input type="checkbox" checked={d.desayuno} onChange={(e) => setD({ ...d, desayuno: e.target.checked })} /> Elige desayuno</label>
      <button type="button" className="config-add" disabled={!cambiado || !d.nombre.trim()}
        onClick={() => void conAdulto(() => api.editarMiembro(m.id, d), `${d.nombre} guardado.`)}>Guardar</button>
      <button type="button" className="config-delete" onClick={() => setBorrando((v) => !v)} aria-expanded={borrando} disabled={!otros.length}>Retirar…</button>
      {borrando && (
        <div className="delete-panel" role="group" aria-label={`Retirar a ${m.nombre}`}>
          <label className="config-field grow-field"><span>¿Qué hacemos con sus tareas y eventos?</span>
            <select value={destino} onChange={(e) => setDestino(e.target.value)}>
              {otros.map((x) => <option key={x.id} value={x.id}>Pasarlos a {x.nombre}</option>)}
              <option value="">Desactivar tareas · eventos para «Familia»</option>
            </select>
          </label>
          <button type="button" className="config-delete" onClick={eliminar}>Retirar a {m.nombre}</button>
        </div>
      )}
    </div>
  );
}

function Familia({ estado, conAdulto }: { estado: Estado; conAdulto: ConAdulto }) {
  const [nuevo, setNuevo] = useState({ nombre: '', avatar: '🙂', rol: 'nino' as Rol });
  const alta = async (e: FormEvent) => {
    e.preventDefault();
    if (!nuevo.nombre.trim()) return;
    const nino = nuevo.rol === 'nino';
    if (await conAdulto(() => api.crearMiembro({ ...nuevo, rutinas: nino, desayuno: nino }), `${nuevo.nombre} añadido a la familia.`)) {
      setNuevo({ nombre: '', avatar: '🙂', rol: 'nino' });
    }
  };
  return (
    <Tarjeta titulo="Familia" texto="Quién aparece en el panel, si tiene rutinas y si elige desayuno. Retirar a alguien no borra su historial." cuenta={estado.miembros.length}>
      <div className="config-items">
        {estado.miembros.map((m) => (
          <FilaMiembro key={clave(m.id, m.nombre, m.avatar, m.color, m.rol, m.rutinas, m.desayuno, estado.miembros.length)} m={m} miembros={estado.miembros} conAdulto={conAdulto} />
        ))}
      </div>
      <form className="config-add-form" onSubmit={alta}>
        <label className="config-field icon-field"><span>Avatar</span><input value={nuevo.avatar} maxLength={8} onChange={(e) => setNuevo({ ...nuevo, avatar: e.target.value })} /></label>
        <label className="config-field grow-field"><span>Nombre</span><input value={nuevo.nombre} maxLength={40} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder="Ej.: Estefi" required /></label>
        <label className="config-field"><span>Rol</span>
          <select value={nuevo.rol} onChange={(e) => setNuevo({ ...nuevo, rol: e.target.value as Rol })}><option value="nino">Niño/a</option><option value="adulto">Adulto</option></select>
        </label>
        <button className="config-add" type="submit">Añadir</button>
      </form>
    </Tarjeta>
  );
}

// --------------------------------------------------------------------------- tipo de día

function TipoDeDia({ estado, conAdulto }: { estado: Estado; conAdulto: ConAdulto }) {
  const modo: ModoDia = estado.modo_dia ?? 'auto';
  const hoy: TipoDiaHoy = estado.tipo_dia_hoy ?? 'cole';
  const elegir = (valor: ModoDia) => {
    if (valor === modo) return;
    void conAdulto(() => api.modoDia(valor), `Hoy cuenta como «${ETIQUETA_TIPO_DIA[valor === 'auto' ? hoy : valor]}».`);
  };
  return (
    <Tarjeta titulo="Tipo de día" texto="Decide qué rutinas tocan hoy. En automático: de lunes a viernes es día de cole y el fin de semana es finde. Festivo y vacaciones cuentan como descanso: se ocultan los deberes y la mochila.">
      <div className="day-mode-buttons" role="group" aria-label="Tipo de día">
        {MODOS_DIA.map((o) => (
          <button key={o.valor} type="button" className={`day-mode-button ${modo === o.valor ? 'selected' : ''}`}
            aria-pressed={modo === o.valor} onClick={() => elegir(o.valor)}>
            {o.etiqueta}
          </button>
        ))}
      </div>
      <p className="welcome-copy">Hoy se aplica: <strong>{ETIQUETA_TIPO_DIA[hoy]}</strong>{modo === 'auto' ? ' (automático)' : ''}.</p>
    </Tarjeta>
  );
}

// --------------------------------------------------------------------------- tareas

function FilaTarea({ t, miembros, conAdulto }: { t: Tarea; miembros: Miembro[]; conAdulto: ConAdulto }) {
  const [d, setD] = useState({ titulo: t.titulo, miembro_id: t.miembro_id, franja: t.franja, puntos: t.puntos, recurrente: t.recurrente, tipo_dia: t.tipo_dia ?? 'todos' });
  const cambiado = d.titulo !== t.titulo || d.miembro_id !== t.miembro_id || d.franja !== t.franja || d.puntos !== t.puntos || d.recurrente !== t.recurrente || d.tipo_dia !== (t.tipo_dia ?? 'todos');
  return (
    <div className="config-item chore-config-item">
      <label className="config-field grow-field"><span>Tarea</span><input value={d.titulo} maxLength={80} onChange={(e) => setD({ ...d, titulo: e.target.value })} /></label>
      <label className="config-field"><span>Para</span>
        <select value={d.miembro_id} onChange={(e) => setD({ ...d, miembro_id: e.target.value })}>{miembros.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select>
      </label>
      <label className="config-field"><span>Franja</span>
        <select value={d.franja} onChange={(e) => setD({ ...d, franja: e.target.value as Franja })}>{Object.entries(FRANJAS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      <label className="config-field number-field"><span>Puntos</span><input type="number" min={0} max={1000} value={d.puntos} onChange={(e) => setD({ ...d, puntos: Math.max(0, Number(e.target.value) || 0) })} /></label>
      <label className="config-field"><span>Qué días</span>
        <select value={d.tipo_dia} onChange={(e) => setD({ ...d, tipo_dia: e.target.value as TipoDiaTarea })} aria-label={`Qué días: ${t.titulo}`}>
          {TIPOS_DIA_TAREA.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
        </select>
      </label>
      <label className="config-check"><input type="checkbox" checked={d.recurrente} onChange={(e) => setD({ ...d, recurrente: e.target.checked })} /> Cada día</label>
      <button type="button" className="config-add" disabled={!cambiado || !d.titulo.trim()} onClick={() => void conAdulto(() => api.editarTarea(t.id, d), 'Tarea guardada.')}>Guardar</button>
      <button type="button" className="config-delete" onClick={() => {
        if (window.confirm(`¿Eliminar la tarea «${t.titulo}»? Los puntos ya ganados se conservan.`)) void conAdulto(() => api.borrarTarea(t.id), 'Tarea eliminada.');
      }}>Eliminar</button>
    </div>
  );
}

function Tareas({ estado, conAdulto }: { estado: Estado; conAdulto: ConAdulto }) {
  const primero = estado.miembros.find((m) => m.rutinas)?.id ?? estado.miembros[0]?.id ?? '';
  const [nueva, setNueva] = useState({ titulo: '', miembro_id: primero, franja: 'manana' as Franja, puntos: 10, recurrente: true, tipo_dia: 'todos' as TipoDiaTarea });
  const alta = async (e: FormEvent) => {
    e.preventDefault();
    if (!nueva.titulo.trim() || !nueva.miembro_id) return;
    if (await conAdulto(() => api.crearTarea(nueva), 'Tarea añadida.')) setNueva({ ...nueva, titulo: '' });
  };
  return (
    <Tarjeta titulo="Rutinas y tareas" texto="Las de «cada día» se reinician solas a medianoche (hora de Madrid). Las de «una vez» quedan hechas." cuenta={estado.tareas.length}>
      {estado.miembros.map((m) => {
        const suyas = estado.tareas.filter((t) => t.miembro_id === m.id);
        if (!suyas.length) return null;
        return (
          <div className="config-group" key={m.id}>
            <h4><span aria-hidden="true">{m.avatar}</span> {m.nombre}</h4>
            <div className="config-items">
              {suyas.map((t) => <FilaTarea key={clave(t.id, t.titulo, t.miembro_id, t.franja, t.puntos, t.recurrente, t.tipo_dia)} t={t} miembros={estado.miembros} conAdulto={conAdulto} />)}
            </div>
          </div>
        );
      })}
      <form className="config-add-form chore-add-form" onSubmit={alta}>
        <label className="config-field grow-field"><span>Nueva tarea</span><input value={nueva.titulo} maxLength={80} onChange={(e) => setNueva({ ...nueva, titulo: e.target.value })} placeholder="Ej.: Poner la mesa" required /></label>
        <label className="config-field"><span>Para</span>
          <select value={nueva.miembro_id} onChange={(e) => setNueva({ ...nueva, miembro_id: e.target.value })}>{estado.miembros.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select>
        </label>
        <label className="config-field"><span>Franja</span>
          <select value={nueva.franja} onChange={(e) => setNueva({ ...nueva, franja: e.target.value as Franja })}>{Object.entries(FRANJAS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="config-field number-field"><span>Puntos</span><input type="number" min={0} max={1000} value={nueva.puntos} onChange={(e) => setNueva({ ...nueva, puntos: Math.max(0, Number(e.target.value) || 0) })} /></label>
        <label className="config-field"><span>Qué días</span>
          <select value={nueva.tipo_dia} onChange={(e) => setNueva({ ...nueva, tipo_dia: e.target.value as TipoDiaTarea })}>
            {TIPOS_DIA_TAREA.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
          </select>
        </label>
        <label className="config-check"><input type="checkbox" checked={nueva.recurrente} onChange={(e) => setNueva({ ...nueva, recurrente: e.target.checked })} /> Cada día</label>
        <button className="config-add" type="submit">Añadir tarea</button>
      </form>
    </Tarjeta>
  );
}

// --------------------------------------------------------------------------- recompensas

type DatosRecompensa = { titulo: string; icono: string; coste: number; limite: number | null; periodo: Periodo | null };

function CamposRecompensa({ d, setD }: { d: DatosRecompensa; setD: (d: DatosRecompensa) => void }) {
  return (
    <>
      <label className="config-field icon-field"><span>Icono</span><input value={d.icono} maxLength={8} onChange={(e) => setD({ ...d, icono: e.target.value })} /></label>
      <label className="config-field grow-field"><span>Recompensa</span><input value={d.titulo} maxLength={80} onChange={(e) => setD({ ...d, titulo: e.target.value })} required /></label>
      <label className="config-field number-field"><span>Coste</span><input type="number" min={0} value={d.coste} onChange={(e) => setD({ ...d, coste: Math.max(0, Number(e.target.value) || 0) })} /></label>
      <label className="config-field"><span>Límite por persona</span>
        <select value={d.periodo ? `${d.limite}-${d.periodo}` : ''} onChange={(e) => {
          if (!e.target.value) return setD({ ...d, limite: null, periodo: null });
          const [l, p] = e.target.value.split('-');
          setD({ ...d, limite: Number(l), periodo: p as Periodo });
        }}>
          <option value="">Sin límite</option>
          {(['dia', 'semana', 'mes'] as Periodo[]).flatMap((p) => [1, 2, 3].map((l) => (
            <option key={`${l}-${p}`} value={`${l}-${p}`}>{l === 1 ? '1 vez' : `${l} veces`} {PERIODOS[p]}</option>
          )))}
        </select>
      </label>
    </>
  );
}

function FilaRecompensa({ r, conAdulto }: { r: Recompensa; conAdulto: ConAdulto }) {
  const [d, setD] = useState<DatosRecompensa>({ titulo: r.titulo, icono: r.icono, coste: r.coste, limite: r.limite, periodo: r.periodo });
  const cambiado = d.titulo !== r.titulo || d.icono !== r.icono || d.coste !== r.coste || d.limite !== r.limite || d.periodo !== r.periodo;
  return (
    <div className="config-item chore-config-item">
      <CamposRecompensa d={d} setD={setD} />
      <button type="button" className="config-add" disabled={!cambiado || !d.titulo.trim()} onClick={() => void conAdulto(() => api.editarRecompensa(r.id, d), 'Recompensa guardada.')}>Guardar</button>
      <button type="button" className="config-delete" onClick={() => {
        if (window.confirm(`¿Eliminar «${r.titulo}»? El historial de canjes se conserva.`)) void conAdulto(() => api.borrarRecompensa(r.id), 'Recompensa eliminada.');
      }}>Eliminar</button>
    </div>
  );
}

function Recompensas({ estado, conAdulto }: { estado: Estado; conAdulto: ConAdulto }) {
  const vacia: DatosRecompensa = { titulo: '', icono: '🎁', coste: 50, limite: null, periodo: null };
  const [nueva, setNueva] = useState<DatosRecompensa>(vacia);
  const alta = async (e: FormEvent) => {
    e.preventDefault();
    if (!nueva.titulo.trim()) return;
    if (await conAdulto(() => api.crearRecompensa(nueva), 'Recompensa añadida.')) setNueva(vacia);
  };
  return (
    <Tarjeta titulo="Recompensas" texto="Se pueden canjear muchas veces. Con límite, cada persona puede usarla N veces por día, semana o mes." cuenta={estado.recompensas.length}>
      <div className="config-items">
        {estado.recompensas.map((r) => <FilaRecompensa key={clave(r.id, r.titulo, r.icono, r.coste, r.limite, r.periodo)} r={r} conAdulto={conAdulto} />)}
      </div>
      <form className="config-add-form chore-add-form" onSubmit={alta}>
        <CamposRecompensa d={nueva} setD={setNueva} />
        <button className="config-add" type="submit">Añadir recompensa</button>
      </form>
    </Tarjeta>
  );
}

// --------------------------------------------------------------------------- opciones de desayuno y cena

function Opciones({ tipo, opciones, conAdulto }: { tipo: 'desayuno' | 'cena'; opciones: Opcion[]; conAdulto: ConAdulto }) {
  const [lista, setLista] = useState<Opcion[]>(opciones);
  const [nueva, setNueva] = useState({ etiqueta: '', icono: '' });
  const cambiado = JSON.stringify(lista) !== JSON.stringify(opciones);
  const cambiar = (id: string, cambios: Partial<Opcion>) => setLista(lista.map((o) => (o.id === id ? { ...o, ...cambios } : o)));
  const marcarDefecto = (id: string) => setLista(lista.map((o) => ({ ...o, por_defecto: o.id === id })));
  const anadir = (e: FormEvent) => {
    e.preventDefault();
    if (!nueva.etiqueta.trim()) return;
    setLista([...lista, { id: `o-${crypto.randomUUID().slice(0, 8)}`, etiqueta: nueva.etiqueta.trim(), icono: nueva.icono.trim() || '🍽️', por_defecto: false }]);
    setNueva({ etiqueta: '', icono: '' });
  };
  return (
    <Tarjeta titulo={tipo === 'desayuno' ? 'Opciones de desayuno' : 'Platos (menú de comidas y cenas)'}
      texto={tipo === 'desayuno' ? 'La opción por defecto es la que aparece marcada si nadie elige.' : 'El catálogo de platos del menú semanal. Los ingredientes de cada plato se editan en Menú → Platos e ingredientes.'} cuenta={lista.length}>
      <div className="config-items">
        {lista.map((o) => (
          <div className="config-item option-config-item" key={o.id}>
            <label className="config-field icon-field"><span>Icono</span><input value={o.icono} maxLength={8} onChange={(e) => cambiar(o.id, { icono: e.target.value })} aria-label={`Icono de ${o.etiqueta}`} /></label>
            <label className="config-field grow-field"><span>Nombre</span><input value={o.etiqueta} maxLength={80} onChange={(e) => cambiar(o.id, { etiqueta: e.target.value })} /></label>
            {tipo === 'desayuno' && (
              <label className="config-check"><input type="radio" name="desayuno-defecto" checked={Boolean(o.por_defecto)} onChange={() => marcarDefecto(o.id)} /> Por defecto</label>
            )}
            <button type="button" className="config-delete" onClick={() => {
              if (window.confirm(`¿Quitar «${o.etiqueta}»? Las elecciones que la usen se borrarán al guardar.`)) setLista(lista.filter((x) => x.id !== o.id));
            }} aria-label={`Quitar ${o.etiqueta}`}>Quitar</button>
          </div>
        ))}
      </div>
      <form className="config-add-form" onSubmit={anadir}>
        <label className="config-field icon-field"><span>Icono</span><input value={nueva.icono} maxLength={8} onChange={(e) => setNueva({ ...nueva, icono: e.target.value })} placeholder="🍽️" /></label>
        <label className="config-field grow-field"><span>Nueva opción</span><input value={nueva.etiqueta} maxLength={80} onChange={(e) => setNueva({ ...nueva, etiqueta: e.target.value })} placeholder="Nombre" required /></label>
        <button className="config-add" type="submit">Añadir a la lista</button>
      </form>
      <div className="save-row">
        {cambiado && <span className="unsaved">Cambios sin guardar</span>}
        <button type="button" className="config-add" disabled={!cambiado || lista.some((o) => !o.etiqueta.trim())}
          onClick={() => void conAdulto(() => api.guardarOpciones(tipo, lista), 'Opciones guardadas.')}>Guardar opciones</button>
      </div>
    </Tarjeta>
  );
}

// --------------------------------------------------------------------------- agenda

function FilaEvento({ e, miembros, conAdulto }: { e: Evento; miembros: Miembro[]; conAdulto: ConAdulto }) {
  const quien = miembros.find((m) => m.id === e.miembro_id)?.nombre ?? 'Familia';
  return (
    <div className="config-item">
      <span className="config-points">{formatoCorto(e.fecha)} {e.hora_inicio ?? 'todo el día'}{e.hora_fin ? `–${e.hora_fin}` : ''}</span>
      <span className="grow-text"><strong>{e.titulo}</strong> · {quien}{e.nota ? ` · ${e.nota}` : ''}</span>
      {e.origen === 'ics'
        ? <span className="config-points" title="Viene del calendario familiar de Google; se cambia allí">Solo lectura</span>
        : <button type="button" className="config-delete" onClick={() => {
          if (window.confirm(`¿Eliminar «${e.titulo}» del ${formatoCorto(e.fecha)}?`)) void conAdulto(() => api.borrarEvento(e.id), 'Evento eliminado.');
        }}>Eliminar</button>}
    </div>
  );
}

function AgendaConfig({ estado, conAdulto }: { estado: Estado; conAdulto: ConAdulto }) {
  const vacio = { titulo: '', miembro_id: '', fecha: estado.hoy, hora_inicio: '17:00', hora_fin: '18:00', nota: '' };
  const [nuevo, setNuevo] = useState(vacio);
  const alta = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!nuevo.titulo.trim() || !nuevo.fecha) return;
    if (await conAdulto(() => api.crearEvento(nuevo), `Evento añadido el ${formatoCorto(nuevo.fecha)}.`)) setNuevo({ ...vacio, fecha: nuevo.fecha });
  };
  return (
    <Tarjeta titulo="Agenda" texto={`Eventos con fecha real. Se listan los de la semana que se ve en el panel (${formatoCorto(estado.semana.desde)} – ${formatoCorto(estado.semana.hasta)}); usa las flechas de la agenda para cambiar de semana.`} cuenta={estado.eventos.length}>
      <div className="config-items">
        {estado.eventos.map((e) => <FilaEvento key={e.id} e={e} miembros={estado.miembros} conAdulto={conAdulto} />)}
        {estado.eventos.length === 0 && <p className="config-empty">No hay eventos esta semana.</p>}
      </div>
      <form className="config-add-form chore-add-form" onSubmit={alta}>
        <label className="config-field grow-field"><span>Evento</span><input value={nuevo.titulo} maxLength={100} onChange={(e) => setNuevo({ ...nuevo, titulo: e.target.value })} placeholder="Ej.: Natación" required /></label>
        <label className="config-field"><span>Quién</span>
          <select value={nuevo.miembro_id} onChange={(e) => setNuevo({ ...nuevo, miembro_id: e.target.value })}>
            <option value="">Toda la familia</option>
            {estado.miembros.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        </label>
        <label className="config-field time-field"><span>Fecha</span><input type="date" value={nuevo.fecha} onChange={(e) => setNuevo({ ...nuevo, fecha: e.target.value })} required /></label>
        <label className="config-field time-field"><span>Inicio</span><input type="time" value={nuevo.hora_inicio} onChange={(e) => setNuevo({ ...nuevo, hora_inicio: e.target.value })} /></label>
        <label className="config-field time-field"><span>Fin</span><input type="time" value={nuevo.hora_fin} onChange={(e) => setNuevo({ ...nuevo, hora_fin: e.target.value })} /></label>
        <label className="config-field grow-field"><span>Nota</span><input value={nuevo.nota} maxLength={300} onChange={(e) => setNuevo({ ...nuevo, nota: e.target.value })} placeholder="Opcional" /></label>
        <button className="config-add" type="submit">Añadir evento</button>
      </form>
      <p className="config-hint">Deja las horas vacías para un evento de todo el día.</p>
    </Tarjeta>
  );
}

// --------------------------------------------------------------------------- distribución

function Distribucion({ disposicion, conAdulto }: { disposicion: Disposicion; conAdulto: ConAdulto }) {
  const guardar = (d: Disposicion) => void conAdulto(() => api.guardarDisposicion(d), 'Distribución guardada en todos los dispositivos.');
  const mover = (s: Seccion, dir: -1 | 1) => {
    const orden = [...disposicion.orden];
    const i = orden.indexOf(s);
    const j = i + dir;
    if (j < 0 || j >= orden.length) return;
    [orden[i], orden[j]] = [orden[j], orden[i]];
    guardar({ ...disposicion, orden });
  };
  return (
    <Tarjeta titulo="Distribución del resumen" texto="Columnas, paneles visibles y su orden. Se aplica a todas las pantallas de casa.">
      <label className="config-field column-setting"><span>Columnas</span>
        <select value={disposicion.columnas} onChange={(e) => guardar({ ...disposicion, columnas: Number(e.target.value) as 1 | 2 })}>
          <option value={2}>Dos columnas</option><option value={1}>Una columna</option>
        </select>
      </label>
      <div className="layout-sections">
        {disposicion.orden.map((s, i) => (
          <div className="layout-section-row" key={s}>
            <label className="config-check">
              <input type="checkbox" checked={disposicion.visibles[s]} onChange={(e) => guardar({ ...disposicion, visibles: { ...disposicion.visibles, [s]: e.target.checked } })} />
              <span>{SECCIONES[s]}</span>
            </label>
            <div className="layout-move-actions">
              <button type="button" onClick={() => mover(s, -1)} disabled={i === 0} aria-label={`Mover ${SECCIONES[s]} arriba`}>↑</button>
              <button type="button" onClick={() => mover(s, 1)} disabled={i === disposicion.orden.length - 1} aria-label={`Mover ${SECCIONES[s]} abajo`}>↓</button>
            </div>
          </div>
        ))}
      </div>
    </Tarjeta>
  );
}

// --------------------------------------------------------------------------- seguridad y copias

function Seguridad({ estado, conAdulto, onSalirAdulto }: { estado: Estado; conAdulto: ConAdulto; onSalirAdulto: () => void }) {
  const [d, setD] = useState({ actual: '', nuevo: '', repetir: '' });
  const [error, setError] = useState('');
  const cambiar = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(d.nuevo)) return setError('El PIN nuevo debe tener entre 4 y 8 cifras.');
    if (d.nuevo !== d.repetir) return setError('Los dos PIN nuevos no coinciden.');
    setError('');
    if (await conAdulto(() => api.cambiarPin(d.actual, d.nuevo), 'PIN cambiado. Las demás sesiones de adulto se han cerrado.')) setD({ actual: '', nuevo: '', repetir: '' });
  };
  return (
    <Tarjeta titulo="PIN de adulto" texto="Protege Config, canjes, ajustes de puntos, cenas y reinicios. Los niños pueden ver el panel, marcar tareas y elegir su desayuno.">
      {estado.pin_inicial && <p className="notice error" role="alert"><span>!</span> Sigues con el PIN inicial de la instalación. Cámbialo ahora.</p>}
      <form className="config-add-form" onSubmit={cambiar}>
        <label className="config-field"><span>PIN actual</span><input type="password" inputMode="numeric" autoComplete="current-password" value={d.actual} onChange={(e) => setD({ ...d, actual: e.target.value.replace(/\D/g, '') })} required /></label>
        <label className="config-field"><span>PIN nuevo (4–8 cifras)</span><input type="password" inputMode="numeric" autoComplete="new-password" value={d.nuevo} onChange={(e) => setD({ ...d, nuevo: e.target.value.replace(/\D/g, '') })} required /></label>
        <label className="config-field"><span>Repite el PIN nuevo</span><input type="password" inputMode="numeric" autoComplete="new-password" value={d.repetir} onChange={(e) => setD({ ...d, repetir: e.target.value.replace(/\D/g, '') })} required /></label>
        <button className="config-add" type="submit">Cambiar PIN</button>
      </form>
      {error && <p className="calendar-sync-error" role="alert">{error}</p>}
      <div className="save-row">
        <button type="button" className="config-delete" onClick={onSalirAdulto}>Salir del modo adulto</button>
      </div>
    </Tarjeta>
  );
}

function Copias({ conAdulto, datosAntiguos, onImportarNavegador, onDescartarNavegador }: Pick<Props, 'conAdulto' | 'datosAntiguos' | 'onImportarNavegador' | 'onDescartarNavegador'>) {
  const fichero = useRef<HTMLInputElement>(null);
  const exportar = () => void conAdulto(async () => {
    const copia = await api.exportar();
    const url = URL.createObjectURL(new Blob([JSON.stringify(copia, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `familyhub-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, 'Copia descargada.');

  const importar = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    let copia: unknown;
    try {
      copia = JSON.parse(await f.text());
    } catch {
      window.alert('El fichero no es un JSON válido.');
      return;
    }
    if (!window.confirm(`¿Restaurar «${f.name}»? Se SUSTITUIRÁ todo lo que hay ahora (familia, tareas, puntos, agenda…). Haz antes una copia si tienes dudas.`)) return;
    void conAdulto(() => api.importar(copia), 'Copia restaurada.');
  };

  return (
    <Tarjeta titulo="Copias de seguridad" texto="Descarga todo en un fichero JSON o restaura una copia. En el servidor hay además una copia automática cada noche (ver docs/DESPLIEGUE.md).">
      <div className="save-row left">
        <button type="button" className="config-add" onClick={exportar}>Descargar copia (JSON)</button>
        <button type="button" className="config-delete" onClick={() => fichero.current?.click()}>Restaurar una copia…</button>
        <input ref={fichero} type="file" accept="application/json,.json" hidden onChange={importar} aria-label="Fichero de copia" />
      </div>
      {datosAntiguos && (
        <div className="legacy-box">
          <p><strong>Este navegador tiene datos de la versión anterior</strong> (guardados solo aquí). Puedes traerlos al servidor: sustituyen lo que hay ahora. Los puntos se conservan como saldo inicial.</p>
          <div className="save-row left">
            <button type="button" className="config-add" onClick={onImportarNavegador}>Importar datos de este navegador</button>
            <button type="button" className="config-delete" onClick={onDescartarNavegador}>No importar</button>
          </div>
        </div>
      )}
    </Tarjeta>
  );
}

export default function ControlCenter(props: Props) {
  const { estado, conAdulto } = props;
  return (
    <section className="control-center" aria-labelledby="config-title">
      <div className="config-intro">
        <p className="eyebrow">AJUSTES DE FAMILY HUB · MODO ADULTO</p>
        <h1 id="config-title">Centro de control</h1>
        <p>Todo se guarda en el servidor de casa y se ve igual en la tablet, los móviles y el panel.</p>
      </div>
      <Seguridad estado={estado} conAdulto={conAdulto} onSalirAdulto={props.onSalirAdulto} />
      <Familia estado={estado} conAdulto={conAdulto} />
      <TipoDeDia estado={estado} conAdulto={conAdulto} />
      <Tareas estado={estado} conAdulto={conAdulto} />
      <Recompensas estado={estado} conAdulto={conAdulto} />
      <Opciones key={clave('d', estado.opciones_desayuno)} tipo="desayuno" opciones={estado.opciones_desayuno} conAdulto={conAdulto} />
      <Opciones key={clave('c', estado.opciones_cena)} tipo="cena" opciones={estado.opciones_cena} conAdulto={conAdulto} />
      <AgendaConfig estado={estado} conAdulto={conAdulto} />
      <Distribucion disposicion={estado.disposicion} conAdulto={conAdulto} />
      <Copias conAdulto={conAdulto} datosAntiguos={props.datosAntiguos} onImportarNavegador={props.onImportarNavegador} onDescartarNavegador={props.onDescartarNavegador} />
    </section>
  );
}
