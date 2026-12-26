// FamilyStars (Fase 0): color propio por niño, pastilla de estrellas y temporizador del Happy Rush.
import type { HappyRush, MetaEstrellas } from '../types/family';
import { normalizarTitulo } from './tareasParalelo';

export type TonoNino = 'laura' | 'alvaro' | 'otro';

/** Laura rosa palo suave, Álvaro menta (decisiones de Pablo). El resto de niños alterna los dos tonos. */
export function tonoNino(nombre: string, indice = 0): TonoNino {
  const n = normalizarTitulo(nombre);
  if (n === 'laura') return 'laura';
  if (n === 'alvaro') return 'alvaro';
  return indice % 2 === 0 ? 'laura' : 'alvaro';
}

/** Pastilla amarilla «+N ★» con los puntos reales de la tarea. */
export function textoPastilla(puntos: number): string {
  return `+${puntos} ★`;
}

export function metaDe(estrellas: MetaEstrellas[] | undefined, miembroId: string): MetaEstrellas | undefined {
  return estrellas?.find((e) => e.miembro_id === miembroId);
}

/** Texto bajo la barra de progreso de un niño. */
export function textoMeta(m: MetaEstrellas): string {
  if (m.puede_canjear) return `¡Ya puedes canjear: ${m.plan}!`;
  return `A ${m.faltan} ★ de «${m.plan}»`;
}

/** mm:ss para el temporizador. */
export function formatoReloj(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Segundos que quedan del Happy Rush en el cliente: parte del restante que dio el servidor
 * y descuenta el tiempo transcurrido desde que se recibió (el servidor decide si fue a tiempo).
 */
export function restanteLocal(rush: Pick<HappyRush, 'estado' | 'restante_s' | 'duracion_s'>, recibidoEn: number, ahora: number): number {
  if (rush.estado !== 'en_curso') return rush.estado === 'inactivo' ? rush.duracion_s : 0;
  return Math.max(0, rush.restante_s - Math.floor((ahora - recibidoEn) / 1000));
}

/** Ids de las recompensas que son la meta de un niño (se gestionan en su columna, no en la lista general). */
export function idsMetas(estrellas: MetaEstrellas[] | undefined): Set<string> {
  return new Set((estrellas ?? []).map((e) => e.recompensa_id));
}
