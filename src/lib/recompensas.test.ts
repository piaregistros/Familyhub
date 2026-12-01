import { describe, expect, it } from 'vitest';
import type { Miembro, Recompensa } from '../types/family';
import { disponibilidad, textoLimite } from './recompensas';

const laura: Miembro = { id: 'laura', nombre: 'Laura', avatar: '👧🏻', color: '', rol: 'nino', rutinas: true, desayuno: true, orden: 1, puntos: 70 };
const base: Recompensa = { id: 'r', titulo: 'Peli', icono: '🍿', coste: 50, limite: null, periodo: null, orden: 0, usos: {} };

describe('recompensas', () => {
  it('describe el límite', () => {
    expect(textoLimite(base)).toBe('Sin límite');
    expect(textoLimite({ ...base, limite: 1, periodo: 'semana' })).toBe('1 vez a la semana por persona');
    expect(textoLimite({ ...base, limite: 2, periodo: 'dia' })).toBe('2 veces al día por persona');
  });

  it('permite canjear con puntos y sin límite agotado', () => {
    expect(disponibilidad(base, laura)).toEqual({ puede: true, motivo: 'Canjear' });
    expect(disponibilidad({ ...base, coste: 100 }, laura)).toEqual({ puede: false, motivo: 'Faltan 30 pts' });
  });

  it('bloquea si ya se usó en el periodo', () => {
    const r = { ...base, limite: 1, periodo: 'semana' as const, usos: { laura: 1 } };
    expect(disponibilidad(r, laura)).toEqual({ puede: false, motivo: 'Ya usada esta semana' });
    expect(disponibilidad({ ...r, usos: { otro: 1 } }, laura).puede).toBe(true);
  });
});
