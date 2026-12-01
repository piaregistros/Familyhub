import { describe, expect, it } from 'vitest';
import { leerDatosAntiguos, MARCA_IMPORTADO, marcarTratados } from './navegador';

function almacen(inicial: Record<string, string> = {}) {
  const datos = new Map(Object.entries(inicial));
  return {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => { datos.set(k, v); },
    datos,
  };
}

describe('datos antiguos del navegador', () => {
  it('no ofrece nada si no hay miembros', () => {
    expect(leerDatosAntiguos(almacen())).toBeNull();
    expect(leerDatosAntiguos(almacen({ familyHub_members: '[]' }))).toBeNull();
  });

  it('lee las claves familyHub_* e ignora las dañadas', () => {
    const a = almacen({
      familyHub_members: JSON.stringify([{ id: 'm1', name: 'Papá', points: 3 }]),
      familyHub_chores: '{roto',
      otra_app: '1',
    });
    const datos = leerDatosAntiguos(a);
    expect(datos).not.toBeNull();
    expect(Object.keys(datos!)).toEqual(['familyHub_members']);
  });

  it('no vuelve a ofrecerlos una vez tratados y no borra nada', () => {
    const a = almacen({ familyHub_members: JSON.stringify([{ id: 'm1' }]) });
    marcarTratados(a, 'descartado');
    expect(a.datos.get(MARCA_IMPORTADO)).toMatch(/^descartado/);
    expect(a.datos.has('familyHub_members')).toBe(true);
    expect(leerDatosAntiguos(a)).toBeNull();
  });
});
