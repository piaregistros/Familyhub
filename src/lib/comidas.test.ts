import { describe, expect, it } from 'vitest';
import { focoComida, modoDesayuno } from './comidas';

describe('focoComida', () => {
  it('por la mañana destaca el desayuno', () => {
    expect(focoComida('05:00')).toBe('desayuno');
    expect(focoComida('08:15')).toBe('desayuno');
    expect(focoComida('11:59')).toBe('desayuno');
  });
  it('al mediodía destaca la comida', () => {
    expect(focoComida('12:00')).toBe('comida');
    expect(focoComida('14:30')).toBe('comida');
    expect(focoComida('16:29')).toBe('comida');
  });
  it('por la tarde y la noche destaca la cena', () => {
    expect(focoComida('16:30')).toBe('cena');
    expect(focoComida('20:00')).toBe('cena');
    expect(focoComida('23:59')).toBe('cena');
  });
  it('de madrugada sigue destacando la cena', () => {
    expect(focoComida('00:10')).toBe('cena');
    expect(focoComida('04:59')).toBe('cena');
  });
});

describe('modoDesayuno', () => {
  it('de madrugada y por la mañana muestra el desayuno de hoy', () => {
    expect(modoDesayuno('00:00')).toBe('hoy');
    expect(modoDesayuno('08:15')).toBe('hoy');
    expect(modoDesayuno('14:59')).toBe('hoy');
  });
  it('por la tarde y la noche se elige el desayuno de mañana', () => {
    expect(modoDesayuno('15:00')).toBe('manana');
    expect(modoDesayuno('18:30')).toBe('manana');
    expect(modoDesayuno('23:59')).toBe('manana');
  });
});
