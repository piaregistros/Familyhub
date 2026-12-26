import type { CSSProperties, ReactNode } from 'react';
import type { MiembroColumna, Paralelo, TareaAlineable } from '../lib/tareasParalelo';
import type { MetaEstrellas } from '../types/family';
import { metaDe, textoMeta, textoPastilla, tonoNino } from '../lib/familystars';

const ETIQUETA_FRANJA = { manana: 'Mañana', tarde: 'Tarde', noche: 'Noche' } as const;

interface Props<T extends TareaAlineable> {
  paralelo: Paralelo<MiembroColumna & { avatar: string; puntos: number }, T>;
  /** Solo lectura (vista /pantalla): los checks no son botones. */
  soloLectura?: boolean;
  onMarcar?: (tarea: T) => void;
  /** Franja en curso, para resaltarla (opcional). */
  franjaActual?: string;
  variante: 'resumen' | 'pantalla';
  /** FamilyStars: meta de estrellas de cada niño (separadas). */
  estrellas?: MetaEstrellas[];
  /** Acciones de adulto por niño (solo resumen): editar meta/plan y canjear. */
  onEditarMeta?: (meta: MetaEstrellas) => void;
  onCanjearMeta?: (meta: MetaEstrellas) => void;
}

/**
 * Rejilla con filas compartidas: cada fila es una tarea comparable y cada columna un niño,
 * así las tareas comparables quedan exactamente a la misma altura. Las completadas se quedan en su sitio.
 */
export default function TareasParalelo<T extends TareaAlineable & { puntos: number }>({ paralelo, soloLectura, onMarcar, franjaActual, variante, estrellas, onEditarMeta, onCanjearMeta }: Props<T>) {
  const { columnas, filas } = paralelo;
  const n = Math.max(1, columnas.length);
  const pref = variante === 'pantalla' ? 'pp' : 'fp';
  const estilo = { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` } as CSSProperties;

  if (columnas.length === 0) {
    return <p className={variante === 'pantalla' ? 'pantalla-vacio' : 'empty-note'}>No hay rutinas activas.</p>;
  }

  let filaGrid = 2;
  const elementos: ReactNode[] = [];

  const cabeceras = columnas.map((c, i) => {
    const pct = c.total ? Math.round((c.hechas / c.total) * 100) : 0;
    return (
      <div className={`${pref}-col-cabecera tono-${tonoNino(c.miembro.nombre, i)}`} key={`cab-${c.miembro.id}`} role="columnheader" data-columna={c.miembro.id}
        style={{ gridColumn: i + 1, gridRow: 1 }}>
        <div className={`${pref}-nombre`}>
          <h3><span aria-hidden="true">{c.miembro.avatar}</span> {c.miembro.nombre}</h3>
          <span className={`${pref}-puntos estrellas-total`} aria-label={`${c.miembro.puntos} estrellas de ${c.miembro.nombre}`}>★ {c.miembro.puntos}</span>
        </div>
        <div className={`${pref}-progreso-fila`}>
          <div className={`${pref}-progreso`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Progreso de ${c.miembro.nombre}`}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <span className={`${pref}-cuenta`}>{c.hechas}/{c.total}</span>
        </div>
      </div>
    );
  });

  filas.forEach((fila, fi) => {
    const nuevaFranja = fi === 0 || filas[fi - 1].franja !== fila.franja;
    if (nuevaFranja) {
      elementos.push(
        <div className={`${pref}-franja${fila.franja === franjaActual ? ' ahora' : ''}`} key={`franja-${fila.franja}`} role="rowheader"
          style={{ gridColumn: `1 / span ${n}`, gridRow: filaGrid }}>
          {ETIQUETA_FRANJA[fila.franja]}{fila.franja === franjaActual ? ' · ahora' : ''}
        </div>,
      );
      filaGrid++;
    }
    const filaActual = filaGrid;
    fila.celdas.forEach((t, ci) => {
      const col = columnas[ci];
      const clases = [
        `${pref}-celda`,
        `tono-${tonoNino(col.miembro.nombre, ci)}`,
        t ? '' : 'hueco',
        t?.hecha ? 'hecha' : '',
        t && franjaActual && t.franja === franjaActual ? 'ahora' : '',
      ].filter(Boolean).join(' ');
      elementos.push(
        <div className={clases} key={`${fi}-${ci}`} role="cell" data-fila={fi} data-col={col.miembro.id}
          style={{ gridColumn: ci + 1, gridRow: filaActual }}>
          {t ? (
            <div className={`${pref}-tarea`}>
              {soloLectura ? (
                <span className={`${pref}-check`} role="img" aria-label={`${col.miembro.nombre}: ${t.titulo}, ${t.hecha ? 'hecha' : 'pendiente'}`}>{t.hecha ? '✓' : ''}</span>
              ) : (
                <button type="button" className={`${pref}-check`} onClick={() => onMarcar?.(t)}
                  aria-pressed={t.hecha} aria-label={`${t.hecha ? 'Marcar pendiente' : 'Completar'}: ${t.titulo} (${col.miembro.nombre})`}>
                  {t.hecha ? '✓' : ''}
                </button>
              )}
              <span className={`${pref}-texto`}>
                <strong>{t.titulo}</strong>
                <span className={`${pref}-pastilla pastilla-estrellas`} aria-label={`${t.puntos} estrellas`}>{textoPastilla(t.puntos)}</span>
              </span>
            </div>
          ) : (
            <span className={`${pref}-hueco`} aria-label="Sin tarea comparable">—</span>
          )}
        </div>,
      );
    });
    filaGrid++;
  });

  return (
    <div className={`${pref}-grid`} style={estilo} role="table" aria-label="Tareas de hoy en paralelo">
      {cabeceras}
      {filas.length === 0 && (
        <p className={`${pref}-vacio ${variante === 'pantalla' ? 'pantalla-vacio' : 'empty-note'}`} style={{ gridColumn: `1 / span ${n}`, gridRow: 2 }}>Sin rutinas hoy</p>
      )}
      {elementos}
      {estrellas && estrellas.length > 0 && columnas.map((c, i) => {
        const meta = metaDe(estrellas, c.miembro.id);
        if (!meta) return null;
        return (
          <div className={`${pref}-meta tono-${tonoNino(c.miembro.nombre, i)}`} key={`meta-${c.miembro.id}`} role="cell"
            data-meta={c.miembro.id} style={{ gridColumn: i + 1, gridRow: filaGrid }}>
            <div className={`${pref}-meta-fila`}>
              <span className={`${pref}-meta-estrellas`}>★ {meta.estrellas} / {meta.meta}</span>
              <span className={`${pref}-meta-plan`}>{meta.plan}</span>
            </div>
            <div className={`${pref}-meta-barra`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={meta.progreso}
              aria-label={`Progreso de ${c.miembro.nombre} hacia su canjeable`}>
              <span style={{ width: `${meta.progreso}%` }} />
            </div>
            <p className={`${pref}-meta-texto`}>{textoMeta(meta)}</p>
            {!soloLectura && (onEditarMeta || onCanjearMeta) && (
              <div className={`${pref}-meta-acciones`}>
                {onCanjearMeta && (
                  <button type="button" className={`${pref}-meta-canjear`} disabled={!meta.puede_canjear} onClick={() => onCanjearMeta(meta)}
                    title="Pide PIN de adulto">🎁 Canjear</button>
                )}
                {onEditarMeta && (
                  <button type="button" className={`${pref}-meta-editar`} onClick={() => onEditarMeta(meta)}
                    aria-label={`Editar meta de estrellas de ${c.miembro.nombre}`} title="Pide PIN de adulto">✏️ Meta</button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
