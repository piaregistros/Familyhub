import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { diasDeSemana, DIAS_CORTOS, etiquetaSemana, formatoCorto, formatoLargo, sumarDias } from '../lib/fechas';
import { describirComida, escribirIngredientes, leerIngredientes, textoComensales, type ConAdulto } from '../lib/menu';
import type { DiaMenu, MenuSemana, Momento, Plato, PropuestaMenu, TipoPlato } from '../types/family';
import '../menu.css';

interface Props {
  hoy: string;
  revision: number;
  conAdulto: ConAdulto;
  onError: (e: unknown) => void;
  onIrCompra: (semana: string) => void;
}

interface Editor {
  fecha: string;
  momento: Momento;
  platoId: string;
  porPersona: Record<string, string>;
  fuera: string[];
}

const NOMBRE_MOMENTO: Record<Momento, string> = { almuerzo: 'Almuerzo', comida: 'Comida', cena: 'Cena' };
const ICONO_MOMENTO: Record<Momento, string> = { almuerzo: '🎒', comida: '☀️', cena: '🌙' };
const ETIQUETA_TIPO: Record<TipoPlato, string> = { almuerzo: 'Almuerzo cole', comida: 'Comida', cena: 'Cena' };
const NOMBRE_TIPO_DIA: Record<string, string> = { cole: 'Cole', finde: 'Finde', festivo: 'Festivo', vacaciones: 'Vacaciones' };
const DIAS_LARGOS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export default function MenuSemanal({ hoy, revision, conAdulto, onError, onIrCompra }: Props) {
  const [semana, setSemana] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuSemana | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [verPlatos, setVerPlatos] = useState(false);
  const [propuesta, setPropuesta] = useState<PropuestaMenu | null>(null);
  const [proponiendo, setProponiendo] = useState(false);
  const [aplicada, setAplicada] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setMenu(await api.menu(semana ?? undefined));
    } catch (e) {
      onError(e);
    }
  }, [semana, onError]);

  useEffect(() => {
    // En diferido: evita renders en cascada al montar (regla react-hooks/set-state-in-effect).
    const inicial = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(inicial);
  }, [cargar, revision]);

  if (!menu) return <div className="page-content"><p role="status">Cargando el menú…</p></div>;

  const lunes = menu.semana.desde;
  const dias = diasDeSemana(lunes);
  const plato = (id: string | null | undefined) => (id ? menu.platos.find((p) => p.id === id) : undefined);
  const nombre = (id: string | null) => plato(id)?.etiqueta;

  const abrir = (dia: DiaMenu, momento: Momento) => {
    const c = dia[momento];
    setEditor({ fecha: dia.fecha, momento, platoId: c.plato_id ?? '', porPersona: { ...c.por_persona }, fuera: [...c.fuera] });
  };

  const proponer = async () => {
    setProponiendo(true);
    setAplicada(null);
    let borrador: PropuestaMenu | null = null;
    const ok = await conAdulto(async () => {
      borrador = await api.proponerMenu(menu.semana.desde);
    }, 'Propuesta de menú preparada. Revísala antes de aplicarla.');
    setProponiendo(false);
    if (ok && borrador) setPropuesta(borrador);
  };

  const aplicarPropuesta = async () => {
    if (!propuesta) return;
    const ocupada = menu.dias.some((d) => d.almuerzo?.plato_id || d.comida.plato_id || d.cena.plato_id);
    if (ocupada && !window.confirm('Esta semana ya tiene platos planificados. ¿Sustituirlos por la propuesta?')) return;
    const lunesPropuesta = propuesta.lunes;
    const ok = await conAdulto(() => api.aplicarPropuesta(propuesta), 'Propuesta aplicada al menú y a la lista de la compra.');
    if (ok) {
      setPropuesta(null);
      setAplicada(lunesPropuesta);
    }
    await cargar();
  };

  const guardar = async () => {
    if (!editor) return;
    const original = menu.dias.find((d) => d.fecha === editor.fecha)?.[editor.momento];
    const ok = await conAdulto(async () => {
      await api.planificarMenu(editor.fecha, editor.momento, editor.platoId || null, editor.platoId ? editor.porPersona : undefined);
      if (editor.platoId && original) {
        for (const p of menu.personas) {
          const antes = original.fuera.includes(p.id);
          const ahora = editor.fuera.includes(p.id);
          if (antes !== ahora) await api.presencia(editor.fecha, p.id, editor.momento, !ahora);
        }
      }
    }, editor.platoId ? `${NOMBRE_MOMENTO[editor.momento]} guardada.` : `${NOMBRE_MOMENTO[editor.momento]} quitada.`);
    if (ok) setEditor(null);
    await cargar();
  };

  const copiar = async () => {
    const ocupada = menu.dias.some((d) => d.almuerzo?.plato_id || d.comida.plato_id || d.cena.plato_id);
    let sobrescribir = false;
    if (ocupada) {
      sobrescribir = window.confirm(
        'Esta semana ya tiene platos planificados.\n\nAceptar: sustituirlos por los de la semana anterior.\nCancelar: copiar solo en los huecos libres.',
      );
    }
    if (await conAdulto(() => api.copiarSemanaAnterior(lunes, sobrescribir), 'Menú de la semana anterior copiado.')) await cargar();
  };

  return (
    <div className="page-content menu-page">
      <section className="welcome-row menu-cabecera">
        <div>
          <p className="eyebrow">MENÚ PARA {menu.personas.length} {menu.personas.map((p) => p.nombre.toUpperCase()).join(' · ')}</p>
          <h1>Menú semanal</h1>
          <p className="welcome-copy">Almuerzo de cole, comida y cena de cada día. Toca un hueco para cambiarlo (pide PIN de adulto).</p>
        </div>
        <div className="menu-acciones">
          <div className="menu-navegacion" role="group" aria-label="Cambiar de semana">
            <button type="button" onClick={() => setSemana(sumarDias(lunes, -7))} aria-label="Semana anterior">‹</button>
            <strong>{etiquetaSemana(lunes, hoy)}</strong>
            <button type="button" onClick={() => setSemana(sumarDias(lunes, 7))} aria-label="Semana siguiente">›</button>
          </div>
          <button type="button" className="config-add" onClick={() => void proponer()} disabled={proponiendo}>
            {proponiendo ? '✨ Preparando propuesta…' : '✨ Proponer semana'}
          </button>
          <button type="button" className="config-add secundario" onClick={() => void copiar()} disabled={!menu.anterior_con_menu}
            title={menu.anterior_con_menu ? 'Copia comida, cena, platos por persona y quién come fuera' : 'La semana anterior no tiene menú'}>
            ⧉ Copiar semana anterior
          </button>
          <button type="button" className="config-add secundario" onClick={() => onIrCompra(lunes)}>🛒 Lista de la compra</button>
          <button type="button" className="config-add secundario" onClick={() => setVerPlatos((v) => !v)} aria-expanded={verPlatos}>
            📖 Platos e ingredientes
          </button>
        </div>
      </section>

      <p className="menu-rango">{formatoCorto(dias[0])} – {formatoCorto(dias[6])}</p>

      {aplicada && (
        <div className="propuesta-aplicada panel" role="status">
          <span>✅ Propuesta aplicada a la semana del {formatoCorto(aplicada)}.</span>
          <button type="button" className="config-add" onClick={() => onIrCompra(aplicada)}>🛒 Ver lista de la compra de esta semana</button>
          <button type="button" className="config-delete" onClick={() => setAplicada(null)} aria-label="Cerrar aviso">Cerrar</button>
        </div>
      )}

      {propuesta && (
        <section className="propuesta panel" role="dialog" aria-modal="false" aria-labelledby="propuesta-titulo">
          <div className="section-heading">
            <div>
              <p className="eyebrow">BORRADOR · NO SE GUARDA HASTA QUE LO APLIQUES</p>
              <h2 id="propuesta-titulo">
                ✨ Propuesta para la semana del {formatoCorto(propuesta.lunes)}
              </h2>
            </div>
            <span className={`propuesta-origen origen-${propuesta.origen}`}>
              {propuesta.origen === 'ia' ? `🤖 Qwen local${propuesta.modelo ? ` (${propuesta.modelo})` : ''}` : '🧮 Planificador automático'}
            </span>
          </div>
          <p className="welcome-copy">{propuesta.nota}</p>
          <div className="propuesta-tabla" role="table" aria-label="Propuesta de menú">
            <div className="propuesta-fila propuesta-cabecera" role="row">
              <span role="columnheader">Día</span>
              <span role="columnheader">🎒 Almuerzo (cole)</span>
              <span role="columnheader">☀️ Comida</span>
              <span role="columnheader">🌙 Cena</span>
            </div>
            {propuesta.dias.map((d, i) => (
              <div className={`propuesta-fila ${d.tipo_dia === 'cole' ? 'dia-cole' : ''}`} role="row" key={d.fecha}>
                <span role="rowheader">
                  <strong>{DIAS_LARGOS[i]}</strong> <small>{formatoCorto(d.fecha)}</small>
                  <small className="propuesta-tipo">{NOMBRE_TIPO_DIA[d.tipo_dia] ?? d.tipo_dia}</small>
                  {d.turno && <small className="propuesta-turno">🩺 {d.turno}</small>}
                </span>
                {(['almuerzo', 'comida', 'cena'] as Momento[]).map((m) => {
                  const pl = plato(d[m]);
                  return <span role="cell" key={m}>{pl ? `${pl.icono} ${pl.etiqueta}` : '—'}</span>;
                })}
              </div>
            ))}
          </div>
          <div className="save-row">
            <button type="button" className="config-delete" onClick={() => setPropuesta(null)}>Descartar</button>
            <button type="button" className="config-add" onClick={() => void aplicarPropuesta()}>Aplicar a esta semana</button>
          </div>
        </section>
      )}

      <div className="menu-semana" role="table" aria-label="Menú de la semana">
        <div className="menu-fila menu-fila-cabecera" role="row">
          <span role="columnheader" />
          {dias.map((d, i) => (
            <span role="columnheader" key={d} className={d === hoy ? 'es-hoy' : ''}>
              {DIAS_CORTOS[i]} <small>{formatoCorto(d)}</small>{d === hoy && <em>Hoy</em>}
            </span>
          ))}
        </div>
        {(['almuerzo', 'comida', 'cena'] as Momento[]).map((momento) => (
          <div className={`menu-fila ${momento === 'almuerzo' ? 'menu-fila-almuerzo' : ''}`} role="row" key={momento}>
            <span className="menu-momento" role="rowheader">{ICONO_MOMENTO[momento]} {momento === 'almuerzo' ? 'Almuerzo (cole)' : NOMBRE_MOMENTO[momento]}</span>
            {menu.dias.map((dia) => {
              const c = dia[momento] ?? { plato_id: null, por_persona: {}, fuera: [], comen: menu.personas.length };
              const cole = (dia.tipo_dia ?? 'cole') === 'cole';
              const p = plato(c.plato_id);
              const texto = describirComida(c, nombre, menu.personas);
              const comensales = textoComensales(c, menu.personas);
              return (
                <button type="button" role="cell" key={dia.fecha}
                  className={`menu-celda ${c.plato_id ? '' : 'vacia'} ${dia.fecha === hoy ? 'es-hoy' : ''} ${momento === 'almuerzo' && cole ? 'dia-cole' : ''} ${momento === 'almuerzo' && !cole ? 'sin-cole' : ''}`}
                  onClick={() => abrir(dia, momento)}
                  aria-label={`${NOMBRE_MOMENTO[momento]} del ${formatoLargo(dia.fecha)}: ${texto}${comensales ? `. ${comensales}` : ''}. Cambiar`}>
                  <span className="menu-celda-icono" aria-hidden="true">{p?.icono ?? '+'}</span>
                  <span className="menu-celda-texto">{texto}</span>
                  {comensales && <small>{comensales}</small>}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {editor && (
        <div className="menu-editor panel" role="dialog" aria-modal="false" aria-labelledby="menu-editor-titulo">
          <h2 id="menu-editor-titulo">
            {NOMBRE_MOMENTO[editor.momento]} del {formatoLargo(editor.fecha)}
          </h2>
          <fieldset className="menu-platos">
            <legend>Plato para todos</legend>
            <label className={`menu-plato ${editor.platoId === '' ? 'elegido' : ''}`}>
              <input type="radio" name="plato-dia" checked={editor.platoId === ''} onChange={() => setEditor({ ...editor, platoId: '' })} />
              <span aria-hidden="true">—</span> Sin planificar
            </label>
            {menu.platos.filter((p) => !p.tipos || p.tipos.includes(editor.momento) || p.id === editor.platoId).map((p) => (
              <label key={p.id} className={`menu-plato ${editor.platoId === p.id ? 'elegido' : ''}`}>
                <input type="radio" name="plato-dia" checked={editor.platoId === p.id} onChange={() => setEditor({ ...editor, platoId: p.id })} />
                <span aria-hidden="true">{p.icono}</span> {p.etiqueta}
              </label>
            ))}
          </fieldset>

          {editor.platoId && (
            <div className="menu-personas">
              <h3>Quién come y qué</h3>
              {menu.personas.map((p) => {
                const fuera = editor.fuera.includes(p.id);
                return (
                  <div className={`menu-persona ${fuera ? 'fuera' : ''}`} key={p.id}>
                    <span className="menu-persona-nombre"><span aria-hidden="true">{p.avatar}</span> {p.nombre}</span>
                    <label className="config-check">
                      <input type="checkbox" checked={!fuera}
                        onChange={(e) => setEditor({
                          ...editor,
                          fuera: e.target.checked ? editor.fuera.filter((x) => x !== p.id) : [...editor.fuera, p.id],
                        })} />
                      Come en casa
                    </label>
                    <label className="config-field">
                      <span className="sr-only">Plato de {p.nombre}</span>
                      <select value={editor.porPersona[p.id] ?? ''} disabled={fuera}
                        onChange={(e) => {
                          const porPersona = { ...editor.porPersona };
                          if (e.target.value) porPersona[p.id] = e.target.value; else delete porPersona[p.id];
                          setEditor({ ...editor, porPersona });
                        }}>
                        <option value="">El plato del día</option>
                        {menu.platos.filter((x) => x.id !== editor.platoId).map((x) => <option key={x.id} value={x.id}>{x.icono} {x.etiqueta}</option>)}
                      </select>
                    </label>
                  </div>
                );
              })}
            </div>
          )}

          <div className="save-row">
            <button type="button" className="config-delete" onClick={() => setEditor(null)}>Cancelar</button>
            <button type="button" className="config-add" onClick={() => void guardar()}>Guardar</button>
          </div>
        </div>
      )}

      {verPlatos && <Platos platos={menu.platos} categorias={menu.categorias} conAdulto={conAdulto} onCambio={cargar} />}
    </div>
  );
}

// --------------------------------------------------------------------------- catálogo de platos

function Platos({ platos, categorias, conAdulto, onCambio }: {
  platos: Plato[];
  categorias: MenuSemana['categorias'];
  conAdulto: ConAdulto;
  onCambio: () => Promise<void>;
}) {
  const [editando, setEditando] = useState<string | null>(null);
  const [form, setForm] = useState<{ etiqueta: string; icono: string; categoria: string; ingredientes: string; tipos: TipoPlato[]; rapido: boolean }>(
    { etiqueta: '', icono: '🍽️', categoria: 'otros', ingredientes: '', tipos: ['comida', 'cena'], rapido: false },
  );

  const empezar = (p?: Plato) => {
    setEditando(p ? p.id : 'nuevo');
    setForm(p
      ? {
        etiqueta: p.etiqueta, icono: p.icono, categoria: p.categoria, ingredientes: escribirIngredientes(p.ingredientes),
        tipos: p.tipos ?? ['comida', 'cena'], rapido: Boolean(p.rapido),
      }
      : { etiqueta: '', icono: '🍽️', categoria: 'otros', ingredientes: '', tipos: ['comida', 'cena'], rapido: false });
  };

  const guardar = async () => {
    // Conserva la categoría de cada ingrediente si ya la tenía; si no, la del plato.
    const previo = platos.find((p) => p.id === editando)?.ingredientes ?? [];
    const ingredientes = leerIngredientes(form.ingredientes).map((i) => ({
      ...i,
      categoria: previo.find((x) => x.nombre.toLowerCase() === i.nombre.toLowerCase())?.categoria ?? form.categoria,
    }));
    const datos = { etiqueta: form.etiqueta, icono: form.icono, categoria: form.categoria, ingredientes, tipos: form.tipos, rapido: form.rapido };
    const ok = editando === 'nuevo'
      ? await conAdulto(() => api.crearPlato(datos), 'Plato añadido.')
      : await conAdulto(() => api.editarPlato(editando!, datos), 'Plato guardado.');
    if (ok) setEditando(null);
    await onCambio();
  };

  const borrar = async (p: Plato) => {
    if (!window.confirm(`¿Quitar «${p.etiqueta}»? Se quitará también de los días en los que esté planificado.`)) return;
    await conAdulto(() => api.borrarPlato(p.id), 'Plato quitado.');
    await onCambio();
  };

  return (
    <section className="panel platos-panel" aria-labelledby="platos-titulo">
      <div className="section-heading">
        <div>
          <p className="eyebrow">CATÁLOGO · ANTES «OPCIONES DE CENA»</p>
          <h2 id="platos-titulo">Platos e ingredientes</h2>
        </div>
        <button type="button" className="config-add" onClick={() => empezar()}>+ Nuevo plato</button>
      </div>
      <p className="welcome-copy">Los ingredientes de cada plato son los que forman la lista de la compra. Uno por línea, por ejemplo «500 g de pasta».</p>
      <ul className="platos-lista">
        {platos.map((p) => (
          <li key={p.id}>
            <span className="plato-icono" aria-hidden="true">{p.icono}</span>
            <div>
              <strong>{p.etiqueta}</strong>
              <small>{p.ingredientes.length ? p.ingredientes.map((i) => (i.cantidad ? `${i.cantidad} de ${i.nombre}` : i.nombre)).join(', ') : 'Sin ingredientes: no aparece en la compra'}</small>
              <small className="plato-tipos">
                {(p.tipos ?? ['comida', 'cena']).map((t) => ETIQUETA_TIPO[t]).join(' · ')}{p.rapido ? ' · ⚡ Rápido' : ''}
              </small>
            </div>
            <button type="button" className="config-add secundario" onClick={() => empezar(p)} aria-label={`Editar ${p.etiqueta}`}>Editar</button>
            <button type="button" className="config-delete" onClick={() => void borrar(p)} aria-label={`Quitar ${p.etiqueta}`}>Quitar</button>
          </li>
        ))}
      </ul>
      {editando && (
        <form className="plato-form" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
          <h3>{editando === 'nuevo' ? 'Nuevo plato' : 'Editar plato'}</h3>
          <div className="plato-form-fila">
            <label className="config-field icon-field"><span>Icono</span><input value={form.icono} maxLength={8} onChange={(e) => setForm({ ...form, icono: e.target.value })} /></label>
            <label className="config-field grow-field"><span>Nombre</span><input value={form.etiqueta} maxLength={80} required onChange={(e) => setForm({ ...form, etiqueta: e.target.value })} /></label>
            <label className="config-field"><span>Categoría de sus ingredientes en la compra</span>
              <select value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })}>
                {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
          </div>
          <fieldset className="plato-tipos-form">
            <legend>¿Para qué sirve?</legend>
            {(['almuerzo', 'comida', 'cena'] as TipoPlato[]).map((t) => (
              <label className="config-check" key={t}>
                <input type="checkbox" checked={form.tipos.includes(t)}
                  onChange={(e) => setForm({
                    ...form,
                    tipos: e.target.checked ? [...form.tipos, t] : form.tipos.filter((x) => x !== t),
                  })} />
                {ICONO_MOMENTO[t]} {ETIQUETA_TIPO[t]}
              </label>
            ))}
            <label className="config-check">
              <input type="checkbox" checked={form.rapido} onChange={(e) => setForm({ ...form, rapido: e.target.checked })} />
              ⚡ Rápido (días de turno/guardia)
            </label>
          </fieldset>
          <label className="config-field"><span>Ingredientes (uno por línea)</span>
            <textarea rows={5} value={form.ingredientes} onChange={(e) => setForm({ ...form, ingredientes: e.target.value })} placeholder={'500 g de pasta\nTomate triturado\nQueso rallado'} />
          </label>
          <div className="save-row">
            <button type="button" className="config-delete" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" className="config-add" disabled={!form.etiqueta.trim() || form.tipos.length === 0}>Guardar plato</button>
          </div>
        </form>
      )}
    </section>
  );
}
