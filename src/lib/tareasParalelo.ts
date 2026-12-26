// Tareas de los niños en paralelo: columnas Laura | Álvaro y filas compartidas de tareas comparables.
import type { Franja, Rol } from '../types/family';

export interface MiembroColumna {
  id: string;
  nombre: string;
  rol: Rol;
  rutinas: boolean;
  orden: number;
}

export interface TareaAlineable {
  id: string;
  titulo: string;
  miembro_id: string;
  franja: Franja;
  orden?: number;
  hecha: boolean;
}

export interface ColumnaParalela<M extends MiembroColumna, T extends TareaAlineable> {
  miembro: M;
  tareas: T[];
  hechas: number;
  total: number;
}

export interface FilaParalela<T extends TareaAlineable> {
  /** Clave de comparación de la fila (franja + título normalizado). */
  clave: string;
  franja: Franja;
  /** Una celda por columna, en el mismo orden que `columnas`; null = hueco neutro (sin tarea comparable). */
  celdas: (T | null)[];
}

export interface Paralelo<M extends MiembroColumna, T extends TareaAlineable> {
  columnas: ColumnaParalela<M, T>[];
  filas: FilaParalela<T>[];
}

const ORDEN_FRANJA: Record<Franja, number> = { manana: 0, tarde: 1, noche: 2 };

/** Título comparable: minúsculas, sin tildes, sin signos y con espacios simples. */
export function normalizarTitulo(titulo: string): string {
  return titulo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

/** Clave de una tarea comparable: misma franja y mismo título normalizado. */
export function claveTarea(t: Pick<TareaAlineable, 'titulo' | 'franja'>): string {
  return `${t.franja}|${normalizarTitulo(t.titulo)}`;
}

function prioridadNombre(nombre: string): number {
  const n = normalizarTitulo(nombre);
  if (n === 'laura') return 0;
  if (n === 'alvaro') return 1;
  return 2;
}

/**
 * Columnas de los niños con rutinas: primero Laura, después Álvaro y luego el resto por su orden.
 * Si no hay ningún niño con rutinas, se usan los demás miembros que sí las tengan (p. ej. un adulto).
 */
export function columnasNinos<M extends MiembroColumna>(miembros: M[]): M[] {
  const conRutinas = miembros.filter((m) => m.rutinas);
  const ninos = conRutinas.filter((m) => m.rol === 'nino');
  const base = ninos.length > 0 ? ninos : conRutinas;
  return base
    .map((m, i) => ({ m, i }))
    .sort((a, b) => prioridadNombre(a.m.nombre) - prioridadNombre(b.m.nombre)
      || (a.m.rol === b.m.rol ? 0 : a.m.rol === 'nino' ? -1 : 1)
      || a.m.orden - b.m.orden
      || a.i - b.i)
    .map(({ m }) => m);
}

/** Orden estable: franja (mañana → tarde → noche), después `orden` y posición original. Nunca depende de «hecha». */
export function ordenarPorFranja<T extends TareaAlineable>(tareas: T[]): T[] {
  return tareas
    .map((t, i) => ({ t, i }))
    .sort((a, b) => ORDEN_FRANJA[a.t.franja] - ORDEN_FRANJA[b.t.franja]
      || (a.t.orden ?? 0) - (b.t.orden ?? 0)
      || a.i - b.i)
    .map(({ t }) => t);
}


function claveFila<T extends TareaAlineable>(fila: (T | null)[]): string {
  const t = fila.find((c) => c !== null);
  return t ? claveTarea(t) : '';
}

/**
 * Alinea una columna nueva con las filas de una misma franja (subsecuencia común más larga por título).
 * Las tareas exclusivas de la columna nueva quedan justo antes de la siguiente tarea comparable,
 * y las que no tienen pareja posterior, al final de la franja.
 */
function alinearColumna<T extends TareaAlineable>(filas: (T | null)[][], nuevas: T[], ancho: number): (T | null)[][] {
  const a = filas.map(claveFila);
  const b = nuevas.map(claveTarea);
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const salida: (T | null)[][] = [];
  const soloNueva = (t: T): (T | null)[] => [...new Array<T | null>(ancho).fill(null), t];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      salida.push([...filas[i], nuevas[j]]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      salida.push([...filas[i], null]);
      i++;
    } else {
      salida.push(soloNueva(nuevas[j]));
      j++;
    }
  }
  while (i < a.length) salida.push([...filas[i++], null]);
  while (j < b.length) salida.push(soloNueva(nuevas[j++]));
  return salida;
}

const FRANJAS: Franja[] = ['manana', 'tarde', 'noche'];

/**
 * Construye las columnas de los niños y las filas compartidas de tareas comparables.
 * `tareas` debe venir ya filtrada por el tipo de día de hoy (tareasDeHoy).
 * El resultado no depende de qué tareas estén hechas: al completar una, se queda en su sitio.
 */
export function construirParalelo<M extends MiembroColumna, T extends TareaAlineable>(miembros: M[], tareas: T[]): Paralelo<M, T> {
  const ordenadas = columnasNinos(miembros);
  const columnas: ColumnaParalela<M, T>[] = ordenadas.map((miembro) => {
    const propias = ordenarPorFranja(tareas.filter((t) => t.miembro_id === miembro.id));
    return { miembro, tareas: propias, hechas: propias.filter((t) => t.hecha).length, total: propias.length };
  });
  const filas: (T | null)[][] = [];
  for (const franja of FRANJAS) {
    let bloque: (T | null)[][] = [];
    columnas.forEach((col, idx) => {
      const propias = col.tareas.filter((t) => t.franja === franja);
      if (idx === 0) bloque = propias.map((t) => [t]);
      else bloque = alinearColumna(bloque, propias, idx);
    });
    filas.push(...bloque);
  }
  return {
    columnas,
    filas: filas.map((celdas) => {
      const t = celdas.find((c) => c !== null);
      return { clave: claveFila(celdas), franja: t ? t.franja : 'manana', celdas };
    }),
  };
}
