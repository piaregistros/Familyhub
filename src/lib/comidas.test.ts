import { describe, expect, it } from 'vitest';
import { focoComida } from './comidas';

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
