import { describe, expect, it } from 'vitest';
import type { MetaEstrellas } from '../types/family';
import { formatoReloj, idsMetas, metaDe, restanteLocal, textoMeta, textoPastilla, tonoNino } from './familystars';

const meta = (id: string, estrellas: number, m = 30): MetaEstrellas => ({
  miembro_id: id, nombre: id, estrellas, recompensa_id: `r-meta-${id}`, plan: 'Eliges el plan del finde',
  meta: m, faltan: Math.max(0, m - estrellas), puede_canjear: estrellas >= m,
  progreso: Math.min(100, Math.round((estrellas * 100) / m)),
});

describe('tonoNino', () => {
  it('Laura es rosa palo y Álvaro menta, con o sin tilde', () => {
    expect(tonoNino('Laura')).toBe('laura');
    expect(tonoNino('Álvaro')).toBe('alvaro');
    expect(tonoNino('alvaro', 0)).toBe('alvaro');
  });
  it('otros niños alternan los dos tonos', () => {
    expect(tonoNino('Lucía', 0)).toBe('laura');
    expect(tonoNino('Hugo', 1)).toBe('alvaro');
  });
});

describe('pastilla y metas separadas', () => {
  it('muestra los puntos reales de cada tarea', () => {
    expect(textoPastilla(1)).toBe('+1 ★');
    expect(textoPastilla(10)).toBe('+10 ★');
  });
  it('cada niño tiene su propia meta', () => {
    const lista = [meta('laura', 24), meta('alvaro', 30)];
    expect(metaDe(lista, 'laura')?.estrellas).toBe(24);
    expect(textoMeta(meta('laura', 24))).toBe('A 6 ★ de «Eliges el plan del finde»');
    expect(textoMeta(meta('alvaro', 30))).toBe('¡Ya puedes canjear: Eliges el plan del finde!');
    expect(metaDe(undefined, 'laura')).toBeUndefined();
    expect([...idsMetas(lista)]).toEqual(['r-meta-laura', 'r-meta-alvaro']);
  });
});

describe('temporizador Happy Rush', () => {
  it('formatea mm:ss', () => {
    expect(formatoReloj(600)).toBe('10:00');
    expect(formatoReloj(65)).toBe('01:05');
    expect(formatoReloj(-3)).toBe('00:00');
  });
  it('descuenta el tiempo desde que llegó el estado y no baja de cero', () => {
    const r = { estado: 'en_curso' as const, restante_s: 600, duracion_s: 600 };
    expect(restanteLocal(r, 1000, 1000)).toBe(600);
    expect(restanteLocal(r, 1000, 61_000)).toBe(540);
    expect(restanteLocal(r, 1000, 900_000)).toBe(0);
    expect(restanteLocal({ ...r, estado: 'inactivo' }, 0, 5000)).toBe(600);
    expect(restanteLocal({ ...r, estado: 'completado' }, 0, 5000)).toBe(0);
  });
});
