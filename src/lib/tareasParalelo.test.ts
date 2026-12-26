import { describe, expect, it } from 'vitest';
import type { Franja, Rol } from '../types/family';
import { claveTarea, columnasNinos, construirParalelo, normalizarTitulo, ordenarPorFranja } from './tareasParalelo';

interface M { id: string; nombre: string; rol: Rol; rutinas: boolean; orden: number }
interface T { id: string; titulo: string; miembro_id: string; franja: Franja; orden: number; hecha: boolean }

const m = (id: string, nombre: string, orden: number, rol: Rol = 'nino', rutinas = true): M => ({ id, nombre, rol, rutinas, orden });
let n = 0;
const t = (miembro_id: string, titulo: string, franja: Franja, orden = 0, hecha = false): T =>
  ({ id: `t${n++}`, titulo, miembro_id, franja, orden, hecha });

const laura = m('laura', 'Laura', 1);
const alvaro = m('alvaro', 'Álvaro', 2);
const pablo = m('pablo', 'Pablo', 0, 'adulto', false);

const vista = (filas: { celdas: (T | null)[] }[]) => filas.map((f) => f.celdas.map((c) => c?.titulo ?? '·'));

describe('normalizarTitulo', () => {
  it('ignora mayúsculas, tildes, signos y espacios repetidos', () => {
    expect(normalizarTitulo('  Lavarse   los DIENTES! ')).toBe('lavarse los dientes');
    expect(normalizarTitulo('Preparar la mochila')).toBe(normalizarTitulo('preparar la mochíla'));
  });
  it('la clave distingue la franja', () => {
    expect(claveTarea({ titulo: 'Dientes', franja: 'manana' })).not.toBe(claveTarea({ titulo: 'Dientes', franja: 'noche' }));
  });
});

describe('columnasNinos', () => {
  it('pone Laura y Álvaro primero aunque vengan en otro orden', () => {
    const cols = columnasNinos([pablo, alvaro, laura]);
    expect(cols.map((c) => c.nombre)).toEqual(['Laura', 'Álvaro']);
  });
  it('tolera otros niños y los coloca después por su orden', () => {
    const cols = columnasNinos([m('hugo', 'Hugo', 3), alvaro, m('lucia', 'Lucía', 4), laura]);
    expect(cols.map((c) => c.nombre)).toEqual(['Laura', 'Álvaro', 'Hugo', 'Lucía']);
  });
  it('tolera un solo niño', () => {
    expect(columnasNinos([pablo, alvaro]).map((c) => c.nombre)).toEqual(['Álvaro']);
  });
  it('excluye a quien no tiene rutinas', () => {
    expect(columnasNinos([pablo, laura, { ...alvaro, rutinas: false }]).map((c) => c.nombre)).toEqual(['Laura']);
  });
  it('si no hay niños con rutinas usa otros miembros con rutinas', () => {
    expect(columnasNinos([{ ...pablo, rutinas: true }]).map((c) => c.nombre)).toEqual(['Pablo']);
  });
  it('sin miembros devuelve lista vacía', () => {
    expect(columnasNinos([])).toEqual([]);
    expect(construirParalelo<M, T>([], [])).toEqual({ columnas: [], filas: [] });
  });
});

describe('ordenarPorFranja', () => {
  it('ordena mañana, tarde, noche y respeta orden dentro de la franja', () => {
    const lista = [t('laura', 'N', 'noche'), t('laura', 'T2', 'tarde', 2), t('laura', 'M', 'manana'), t('laura', 'T1', 'tarde', 1)];
    expect(ordenarPorFranja(lista).map((x) => x.titulo)).toEqual(['M', 'T1', 'T2', 'N']);
  });
  it('no reordena por estar hecha', () => {
    const lista = [t('laura', 'A', 'manana', 0, true), t('laura', 'B', 'manana', 1)];
    expect(ordenarPorFranja(lista).map((x) => x.titulo)).toEqual(['A', 'B']);
  });
});

describe('construirParalelo', () => {
  const semilla = (hechaLaura: string[] = [], hechaAlvaro: string[] = []) => {
    const base: [string, Franja][] = [
      ['Hacer la cama', 'manana'],
      ['Lavarse los dientes', 'manana'],
      ['Vestirse y peinarse', 'manana'],
      ['Deberes del cole', 'tarde'],
      ['Recoger la habitación', 'tarde'],
      ['Preparar la mochila para mañana', 'noche'],
      ['Lavarse los dientes antes de dormir', 'noche'],
    ];
    return base.flatMap(([titulo, franja], i) => [
      t('laura', titulo, franja, i, hechaLaura.includes(titulo)),
      t('alvaro', titulo, franja, i, hechaAlvaro.includes(titulo)),
    ]);
  };

  it('alinea tareas iguales de Laura y Álvaro en la misma fila', () => {
    const p = construirParalelo([pablo, laura, alvaro], semilla());
    expect(p.columnas.map((c) => c.miembro.nombre)).toEqual(['Laura', 'Álvaro']);
    expect(p.filas).toHaveLength(7);
    for (const f of p.filas) {
      expect(f.celdas[0]?.titulo).toBe(f.celdas[1]?.titulo);
    }
    expect(p.filas.map((f) => f.franja)).toEqual(['manana', 'manana', 'manana', 'tarde', 'tarde', 'noche', 'noche']);
  });

  it('empareja títulos equivalentes aunque cambien tildes o mayúsculas', () => {
    const p = construirParalelo([laura, alvaro], [
      t('laura', 'Recoger la habitación', 'tarde'),
      t('alvaro', 'RECOGER LA HABITACION', 'tarde'),
    ]);
    expect(p.filas).toHaveLength(1);
    expect(p.filas[0].celdas.every(Boolean)).toBe(true);
  });

  it('coloca tareas exclusivas con hueco neutro en la otra columna', () => {
    const p = construirParalelo([laura, alvaro], [
      t('laura', 'Hacer la cama', 'manana', 0),
      t('laura', 'Dar de comer al gato', 'manana', 1),
      t('laura', 'Vestirse', 'manana', 2),
      t('alvaro', 'Hacer la cama', 'manana', 0),
      t('alvaro', 'Sacar la basura', 'manana', 1),
      t('alvaro', 'Vestirse', 'manana', 2),
    ]);
    expect(vista(p.filas)).toEqual([
      ['Hacer la cama', 'Hacer la cama'],
      ['Dar de comer al gato', '·'],
      ['·', 'Sacar la basura'],
      ['Vestirse', 'Vestirse'],
    ]);
  });

  it('una tarea exclusiva al final queda al final de su franja, no en la siguiente', () => {
    const p = construirParalelo([laura, alvaro], [
      t('laura', 'Cama', 'manana', 0),
      t('alvaro', 'Cama', 'manana', 0),
      t('alvaro', 'Regar plantas', 'manana', 1),
      t('laura', 'Deberes', 'tarde', 2),
      t('alvaro', 'Deberes', 'tarde', 2),
    ]);
    expect(vista(p.filas)).toEqual([
      ['Cama', 'Cama'],
      ['·', 'Regar plantas'],
      ['Deberes', 'Deberes'],
    ]);
  });

  it('no empareja el mismo título en franjas distintas', () => {
    const p = construirParalelo([laura, alvaro], [
      t('laura', 'Dientes', 'manana'),
      t('alvaro', 'Dientes', 'noche'),
    ]);
    expect(vista(p.filas)).toEqual([
      ['Dientes', '·'],
      ['·', 'Dientes'],
    ]);
  });

  it('las completadas se quedan en su sitio y la alineación no cambia', () => {
    const antes = construirParalelo([laura, alvaro], semilla());
    const despues = construirParalelo([laura, alvaro], semilla(['Hacer la cama', 'Deberes del cole'], ['Lavarse los dientes']));
    expect(vista(despues.filas)).toEqual(vista(antes.filas));
    expect(despues.filas[0].celdas[0]?.hecha).toBe(true);
    expect(despues.filas[0].celdas[1]?.hecha).toBe(false);
    expect(despues.columnas[0].hechas).toBe(2);
    expect(despues.columnas[1].hechas).toBe(1);
    expect(despues.columnas[0].total).toBe(7);
  });

  it('con un solo niño hay una columna y una celda por fila', () => {
    const p = construirParalelo([laura], [t('laura', 'B', 'tarde'), t('laura', 'A', 'manana')]);
    expect(p.columnas).toHaveLength(1);
    expect(vista(p.filas)).toEqual([['A'], ['B']]);
  });

  it('con tres niños alinea las tareas comunes en la misma fila', () => {
    const hugo = m('hugo', 'Hugo', 3);
    const p = construirParalelo([hugo, alvaro, laura], [
      t('laura', 'Cama', 'manana', 0),
      t('alvaro', 'Cama', 'manana', 0),
      t('hugo', 'Piano', 'manana', 0),
      t('hugo', 'Cama', 'manana', 1),
      t('laura', 'Deberes', 'tarde', 1),
    ]);
    expect(p.columnas.map((c) => c.miembro.nombre)).toEqual(['Laura', 'Álvaro', 'Hugo']);
    expect(vista(p.filas)).toEqual([
      ['·', '·', 'Piano'],
      ['Cama', 'Cama', 'Cama'],
      ['Deberes', '·', '·'],
    ]);
  });

  it('ignora tareas de miembros que no tienen columna', () => {
    const p = construirParalelo([pablo, laura, alvaro], [t('pablo', 'Lavavajillas', 'noche'), t('laura', 'Cama', 'manana')]);
    expect(vista(p.filas)).toEqual([['Cama', '·']]);
  });

  it('cada columna conserva el orden de sus propias tareas', () => {
    const tareas = [
      t('laura', 'A', 'manana', 0), t('laura', 'B', 'manana', 1), t('laura', 'C', 'manana', 2),
      t('alvaro', 'C', 'manana', 0), t('alvaro', 'A', 'manana', 1), t('alvaro', 'B', 'manana', 2),
    ];
    const p = construirParalelo([laura, alvaro], tareas);
    const col = (i: number) => p.filas.map((f) => f.celdas[i]?.titulo).filter(Boolean);
    expect(col(0)).toEqual(['A', 'B', 'C']);
    expect(col(1)).toEqual(['C', 'A', 'B']);
  });
});
