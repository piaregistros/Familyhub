// Utilidades de fechas sin dependencias. Las fechas viajan como texto AAAA-MM-DD (fecha "de casa", la decide el servidor).

export const DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function aFecha(iso: string): Date {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

export function aIso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

export function sumarDias(iso: string, dias: number): string {
  const f = aFecha(iso);
  f.setUTCDate(f.getUTCDate() + dias);
  return aIso(f);
}

/** Lunes de la semana que contiene `iso`. */
export function lunesDe(iso: string): string {
  const f = aFecha(iso);
  const dia = (f.getUTCDay() + 6) % 7;
  return sumarDias(iso, -dia);
}

export function diasDeSemana(lunes: string): string[] {
  return Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
}

export function formatoLargo(iso: string): string {
  return new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(aFecha(iso));
}

export function formatoCorto(iso: string): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(aFecha(iso));
}

export function etiquetaSemana(lunes: string, hoy: string): string {
  const actual = lunesDe(hoy);
  if (lunes === actual) return 'Esta semana';
  if (lunes === sumarDias(actual, 7)) return 'La semana que viene';
  if (lunes === sumarDias(actual, -7)) return 'La semana pasada';
  return `Semana del ${formatoCorto(lunes)} al ${formatoCorto(sumarDias(lunes, 6))}`;
}

/** Franja de rutinas activa según la hora de casa ("HH:MM"): mañana de 05:00 a 08:59, el resto tarde/noche. */
export function bloqueActivo(horaCasa: string): 'manana' | 'tarde-noche' {
  const hora = Number(horaCasa.slice(0, 2));
  return hora >= 5 && hora < 9 ? 'manana' : 'tarde-noche';
}
