import { describe, expect, it } from 'vitest';
import { etiquetaCortaDesayuno } from './desayunoEtiqueta';

describe('etiquetaCortaDesayuno', () => {
  it('quita prefijos genéricos de tostada', () => {
    expect(etiquetaCortaDesayuno('Tostada de pavo y queso')).toBe('Pavo y queso');
    expect(etiquetaCortaDesayuno('Tostada de mantequilla de cacahuete y miel')).toBe('Cacahuete y miel');
    expect(etiquetaCortaDesayuno('Tostada de mantequilla de cacahuete y mermelada')).toBe('Cacahuete y mermelada');
  });
  it('deja igual las etiquetas sin prefijo', () => {
    expect(etiquetaCortaDesayuno('Cereales')).toBe('Cereales');
    expect(etiquetaCortaDesayuno('Batido')).toBe('Batido');
    expect(etiquetaCortaDesayuno('Tostada')).toBe('Tostada');
  });
});
