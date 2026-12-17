import { describe, expect, it } from 'vitest';
import type { ArticuloCompra, ComidaDia, PersonaMenu } from '../types/family';
import { agruparCompra, describirComida, detalleArticulo, leerArticuloManual, leerIngredientes, semanaCompra, textoComensales, escribirIngredientes } from './menu';

const personas: PersonaMenu[] = [
  { id: 'pablo', nombre: 'Pablo', avatar: '', color: '', rol: 'adulto' },
  { id: 'estefi', nombre: 'Estefi', avatar: '', color: '', rol: 'adulto' },
  { id: 'laura', nombre: 'Laura', avatar: '', color: '', rol: 'nino' },
  { id: 'alvaro', nombre: 'Álvaro', avatar: '', color: '', rol: 'nino' },
];
const nombres: Record<string, string> = { pasta: 'Pasta', tortilla: 'Tortilla' };
const nombre = (id: string | null) => (id ? nombres[id] : undefined);
const comida = (c: Partial<ComidaDia>): ComidaDia => ({ plato_id: 'pasta', por_persona: {}, fuera: [], comen: 4, ...c });

describe('describirComida', () => {
  it('enseña el plato del día y los platos por persona', () => {
    expect(describirComida(comida({}), nombre, personas)).toBe('Pasta');
    expect(describirComida(comida({ por_persona: { laura: 'tortilla' } }), nombre, personas)).toBe('Pasta · Laura: Tortilla');
  });
  it('no repite el plato de quien está fuera ni de quien come lo mismo', () => {
    expect(describirComida(comida({ por_persona: { laura: 'tortilla', pablo: 'pasta' }, fuera: ['laura'], comen: 3 }), nombre, personas)).toBe('Pasta');
  });
  it('distingue sin planificar y nadie en casa', () => {
    expect(describirComida(comida({ plato_id: null }), nombre, personas)).toBe('Sin planificar');
    expect(describirComida(comida({ fuera: personas.map((p) => p.id), comen: 0 }), nombre, personas)).toBe('Nadie en casa');
  });
});

describe('textoComensales', () => {
  it('dice quién está fuera', () => {
    expect(textoComensales(comida({}), personas)).toBe('');
    expect(textoComensales(comida({ fuera: ['pablo'], comen: 3 }), personas)).toBe('Comen 3 de 4 (Pablo fuera)');
  });
});

const articulo = (a: Partial<ArticuloCompra>): ArticuloCompra => ({
  clave: 'x', nombre: 'x', categoria: 'otros', cantidades: [], platos: [], personas: null, comprado: false, quitado: false, origen: 'menu', ...a,
});

describe('lista de la compra', () => {
  it('agrupa por categoría y deja fuera las vacías', () => {
    const grupos = agruparCompra(
      [articulo({ clave: 'pan', categoria: 'panaderia' }), articulo({ clave: 'tomate', categoria: 'frutas_verduras' }), articulo({ clave: 'raro', categoria: 'inventada' })],
      [{ id: 'frutas_verduras', nombre: 'Frutas y verduras' }, { id: 'panaderia', nombre: 'Panadería' }, { id: 'bebidas', nombre: 'Bebidas' }],
    );
    expect(grupos.map((g) => g.categoria.nombre)).toEqual(['Frutas y verduras', 'Panadería', 'Otros']);
  });
  it('junta cantidades y platos', () => {
    expect(detalleArticulo(articulo({ cantidades: ['2', '500 g'], platos: ['Pasta', 'Pizza'] }))).toBe('2 · 500 g · Pasta, Pizza');
    expect(detalleArticulo(articulo({}))).toBe('');
  });
  it('la semana de la compra es el lunes', () => {
    expect(semanaCompra(null, '2026-12-17')).toBe('2026-12-14');
    expect(semanaCompra('2026-12-23', '2026-12-17')).toBe('2026-12-21');
  });
  it('lee artículos manuales con cantidad', () => {
    expect(leerArticuloManual('Leche')).toEqual({ nombre: 'Leche', cantidad: '' });
    expect(leerArticuloManual(' Leche , 6 briks ')).toEqual({ nombre: 'Leche', cantidad: '6 briks' });
  });
});

describe('ingredientes de un plato', () => {
  it('separa cantidad y nombre', () => {
    expect(leerIngredientes('500 g de pasta\nTomate\n\n2 latas de atún')).toEqual([
      { nombre: 'pasta', cantidad: '500 g' },
      { nombre: 'Tomate', cantidad: '' },
      { nombre: 'atún', cantidad: '2 latas' },
    ]);
  });
  it('vuelve a texto', () => {
    expect(escribirIngredientes([{ nombre: 'pasta', cantidad: '500 g' }, { nombre: 'Tomate' }])).toBe('500 g de pasta\nTomate');
  });
});
