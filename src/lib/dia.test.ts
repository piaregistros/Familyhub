import { describe, expect, it } from 'vitest';
import { etiquetaTipoDia, franjaRutinaActual, priorizarPorFranja, tareaAplicaHoy, tareasDeHoy } from './dia';

describe('tareaAplicaHoy', () => {
  it('las tareas «siempre» aplican cualquier día', () => {
    for (const hoy of ['cole', 'finde', 'festivo', 'vacaciones'] as const) expect(tareaAplicaHoy('todos', hoy)).toBe(true);
    expect(tareaAplicaHoy(undefined, 'festivo')).toBe(true);
  });
  it('las tareas de cole solo aplican en días de cole', () => {
    expect(tareaAplicaHoy('cole', 'cole')).toBe(true);
    expect(tareaAplicaHoy('cole', 'finde')).toBe(false);
    expect(tareaAplicaHoy('cole', 'festivo')).toBe(false);
    expect(tareaAplicaHoy('cole', 'vacaciones')).toBe(false);
  });
  it('las tareas de descanso aplican en finde, festivo y vacaciones', () => {
    expect(tareaAplicaHoy('descanso', 'cole')).toBe(false);
    expect(tareaAplicaHoy('descanso', 'finde')).toBe(true);
    expect(tareaAplicaHoy('descanso', 'festivo')).toBe(true);
    expect(tareaAplicaHoy('descanso', 'vacaciones')).toBe(true);
  });
});

describe('tareasDeHoy', () => {
  const tareas = [
    { id: 'cama', tipo_dia: 'todos' as const },
    { id: 'deberes', tipo_dia: 'cole' as const },
    { id: 'mochila', tipo_dia: 'cole' as const },
    { id: 'bici', tipo_dia: 'descanso' as const },
  ];
  it('en día de cole quita las de descanso', () => {
    expect(tareasDeHoy(tareas, 'cole').map((t) => t.id)).toEqual(['cama', 'deberes', 'mochila']);
  });
  it('en festivo quita deberes y mochila', () => {
    expect(tareasDeHoy(tareas, 'festivo').map((t) => t.id)).toEqual(['cama', 'bici']);
  });
});

describe('etiquetaTipoDia', () => {
  it('da el texto en español', () => {
    expect(etiquetaTipoDia('cole')).toBe('Día de cole');
    expect(etiquetaTipoDia('finde')).toBe('Fin de semana');
    expect(etiquetaTipoDia('festivo')).toBe('Festivo');
    expect(etiquetaTipoDia('vacaciones')).toBe('Vacaciones');
  });
});

describe('priorizarPorFranja', () => {
  const t = (id: string, franja: 'manana' | 'tarde' | 'noche') => ({ id, franja });
  const lista = [t('a', 'manana'), t('b', 'tarde'), t('c', 'noche'), t('d', 'tarde')];
  it('empieza por la franja en curso', () => {
    expect(priorizarPorFranja(lista, 'tarde').map((x) => x.id)).toEqual(['b', 'd', 'c', 'a']);
    expect(priorizarPorFranja(lista, 'noche').map((x) => x.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(priorizarPorFranja(lista, 'manana').map((x) => x.id)).toEqual(['a', 'b', 'd', 'c']);
  });
  it('calcula la franja por la hora', () => {
    expect(franjaRutinaActual('07:30')).toBe('manana');
    expect(franjaRutinaActual('13:00')).toBe('tarde');
    expect(franjaRutinaActual('20:30')).toBe('noche');
    expect(franjaRutinaActual('02:00')).toBe('noche');
  });
});
