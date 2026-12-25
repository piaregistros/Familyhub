// Tipo de día del hogar y rutinas que aplican (misma regla que backend/app/reglas.py).
import type { ModoDia, Tarea, TipoDiaHoy, TipoDiaTarea } from '../types/family';

export const MODOS_DIA: { valor: ModoDia; etiqueta: string }[] = [
  { valor: 'auto', etiqueta: 'Automático' },
  { valor: 'cole', etiqueta: 'Día de cole' },
  { valor: 'finde', etiqueta: 'Fin de semana' },
  { valor: 'festivo', etiqueta: 'Festivo' },
  { valor: 'vacaciones', etiqueta: 'Vacaciones' },
];

export const TIPOS_DIA_TAREA: { valor: TipoDiaTarea; etiqueta: string }[] = [
  { valor: 'todos', etiqueta: 'Siempre' },
  { valor: 'cole', etiqueta: 'Días de cole' },
  { valor: 'descanso', etiqueta: 'Finde y festivos' },
];

export const ETIQUETA_TIPO_DIA: Record<TipoDiaHoy, string> = {
  cole: 'Día de cole',
  finde: 'Fin de semana',
  festivo: 'Festivo',
  vacaciones: 'Vacaciones',
};

export const ICONO_TIPO_DIA: Record<TipoDiaHoy, string> = {
  cole: '🎒',
  finde: '🛋️',
  festivo: '🎉',
  vacaciones: '🏖️',
};

export function etiquetaTipoDia(tipo: TipoDiaHoy | undefined): string {
  return ETIQUETA_TIPO_DIA[tipo ?? 'cole'] ?? '';
}

/** ¿La tarea toca hoy? «todos» siempre; «cole» solo en días de cole; «descanso» en finde, festivo o vacaciones. */
export function tareaAplicaHoy(tipoTarea: TipoDiaTarea | undefined, tipoHoy: TipoDiaHoy | undefined): boolean {
  const tipo = tipoTarea ?? 'todos';
  const hoy = tipoHoy ?? 'cole';
  if (tipo === 'cole') return hoy === 'cole';
  if (tipo === 'descanso') return hoy !== 'cole';
  return true;
}

export function tareasDeHoy<T extends Pick<Tarea, 'tipo_dia'>>(tareas: T[], tipoHoy: TipoDiaHoy | undefined): T[] {
  return tareas.filter((t) => tareaAplicaHoy(t.tipo_dia, tipoHoy));
}

export type FranjaRutina = 'manana' | 'tarde' | 'noche';

/** Franja de rutinas en curso según la hora de casa («HH:MM»): mañana 05:00–11:59, tarde 12:00–18:59, noche el resto. */
export function franjaRutinaActual(horaCasa: string): FranjaRutina {
  const hora = Number(horaCasa.slice(0, 2));
  if (hora >= 5 && hora < 12) return 'manana';
  if (hora >= 12 && hora < 19) return 'tarde';
  return 'noche';
}

const ORDEN_FRANJA: Record<FranjaRutina, number> = { manana: 0, tarde: 1, noche: 2 };

/** Ordena las tareas empezando por la franja en curso y siguiendo el día (mañana → tarde → noche → mañana…). */
export function priorizarPorFranja<T extends { franja: FranjaRutina }>(tareas: T[], actual: FranjaRutina): T[] {
  const distancia = (f: FranjaRutina) => (ORDEN_FRANJA[f] - ORDEN_FRANJA[actual] + 3) % 3;
  return tareas
    .map((t, i) => ({ t, i }))
    .sort((a, b) => distancia(a.t.franja) - distancia(b.t.franja) || a.i - b.i)
    .map(({ t }) => t);
}
