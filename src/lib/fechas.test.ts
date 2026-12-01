import { describe, expect, it } from 'vitest';
import { bloqueActivo, diasDeSemana, etiquetaSemana, lunesDe, sumarDias } from './fechas';

describe('fechas', () => {
  it('calcula el lunes de la semana', () => {
    expect(lunesDe('2026-12-01')).toBe('2026-11-30'); // martes
    expect(lunesDe('2026-11-30')).toBe('2026-11-30'); // lunes
    expect(lunesDe('2026-12-06')).toBe('2026-11-30'); // domingo
  });

  it('suma días cruzando meses, años y cambios de hora', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(sumarDias('2027-03-27', 2)).toBe('2027-03-29');
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('devuelve los 7 días de la semana', () => {
    const dias = diasDeSemana('2026-11-30');
    expect(dias).toHaveLength(7);
    expect(dias[6]).toBe('2026-12-06');
  });

  it('nombra la semana respecto a hoy', () => {
    expect(etiquetaSemana('2026-11-30', '2026-12-01')).toBe('Esta semana');
    expect(etiquetaSemana('2026-12-07', '2026-12-01')).toBe('La semana que viene');
    expect(etiquetaSemana('2026-11-23', '2026-12-01')).toBe('La semana pasada');
    expect(etiquetaSemana('2026-12-14', '2026-12-01')).toMatch(/^Semana del/);
  });

  it('elige la franja de rutinas por la hora de casa', () => {
    expect(bloqueActivo('04:59')).toBe('tarde-noche');
    expect(bloqueActivo('05:00')).toBe('manana');
    expect(bloqueActivo('08:59')).toBe('manana');
    expect(bloqueActivo('09:00')).toBe('tarde-noche');
  });
});
