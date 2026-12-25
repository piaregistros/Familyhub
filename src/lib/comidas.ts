// Qué comida destaca según la hora de casa (Europe/Madrid, la da el servidor en estado.ahora).

export type FocoComida = 'desayuno' | 'comida' | 'cena';

/**
 * Franja culinaria según la hora de casa («HH:MM»):
 * - 05:00–11:59 → desayuno
 * - 12:00–16:29 → comida
 * - 16:30–04:59 → cena
 */
export function focoComida(horaCasa: string): FocoComida {
  const hora = Number(horaCasa.slice(0, 2));
  const minuto = Number(horaCasa.slice(3, 5)) || 0;
  const minutos = hora * 60 + minuto;
  if (minutos >= 5 * 60 && minutos < 12 * 60) return 'desayuno';
  if (minutos >= 12 * 60 && minutos < 16 * 60 + 30) return 'comida';
  return 'cena';
}

export const ETIQUETA_FOCO: Record<FocoComida, string> = {
  desayuno: 'Desayuno',
  comida: 'Comida',
  cena: 'Cena',
};
