// Utilidades del planificador de comidas y de la lista de la compra (sin dependencias).
import type { ArticuloCompra, Categoria, ComidaDia, PersonaMenu, Plato } from '../types/family';
import { lunesDe } from './fechas';

export type ConAdulto = (accion: () => Promise<unknown>, mensaje: string) => Promise<boolean>;

export function platoPorId(platos: Plato[], id: string | null | undefined): Plato | undefined {
  return id ? platos.find((p) => p.id === id) : undefined;
}

/** Texto de lo que se come: «Pasta», «Pasta · Laura: Tortilla», «Nadie en casa» o «Sin planificar». */
export function describirComida(
  comida: ComidaDia,
  nombrePlato: (id: string | null) => string | undefined,
  personas: PersonaMenu[],
): string {
  if (!comida.plato_id) return 'Sin planificar';
  if (personas.length > 0 && comida.comen === 0) return 'Nadie en casa';
  const partes = [nombrePlato(comida.plato_id) ?? 'Plato borrado'];
  for (const p of personas) {
    const propio = comida.por_persona[p.id];
    if (propio && propio !== comida.plato_id && !comida.fuera.includes(p.id)) {
      partes.push(`${p.nombre}: ${nombrePlato(propio) ?? 'Plato borrado'}`);
    }
  }
  return partes.join(' · ');
}

/** «Comen 3 de 4 (Pablo fuera)», o cadena vacía si comen todos. */
export function textoComensales(comida: ComidaDia, personas: PersonaMenu[]): string {
  if (comida.fuera.length === 0) return '';
  const nombres = personas.filter((p) => comida.fuera.includes(p.id)).map((p) => p.nombre);
  return `Comen ${comida.comen} de ${personas.length} (${nombres.join(', ')} fuera)`;
}

export interface GrupoCompra {
  categoria: Categoria;
  articulos: ArticuloCompra[];
}

/** Agrupa la lista por categoría respetando el orden de categorías del servidor. */
export function agruparCompra(articulos: ArticuloCompra[], categorias: Categoria[]): GrupoCompra[] {
  const grupos: GrupoCompra[] = [];
  for (const categoria of categorias) {
    const delGrupo = articulos.filter((a) => a.categoria === categoria.id);
    if (delGrupo.length) grupos.push({ categoria, articulos: delGrupo });
  }
  const conocidas = new Set(categorias.map((c) => c.id));
  const resto = articulos.filter((a) => !conocidas.has(a.categoria));
  if (resto.length) grupos.push({ categoria: { id: 'otros', nombre: 'Otros' }, articulos: resto });
  return grupos;
}

/** Detalle de un artículo: «500 g · Pasta, Pizza» */
export function detalleArticulo(a: ArticuloCompra): string {
  return [...a.cantidades, a.platos.join(', ')].filter(Boolean).join(' · ');
}

/** Semana (lunes) a la que pertenece la lista de la compra que se está mirando. */
export function semanaCompra(semana: string | null, hoy: string): string {
  return lunesDe(semana ?? hoy);
}

/** «tomate, 2» → { nombre: 'tomate', cantidad: '2' }; sin coma, solo nombre. */
export function leerArticuloManual(texto: string): { nombre: string; cantidad: string } {
  const [nombre, ...resto] = texto.split(',');
  return { nombre: nombre.trim(), cantidad: resto.join(',').trim() };
}

/** Ingredientes escritos uno por línea («500 g de pasta») → lista para la API. */
export function leerIngredientes(texto: string): { nombre: string; cantidad: string }[] {
  return texto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((linea) => {
      const m = /^(\d+(?:[.,]\d+)?\s*(?:g|kg|l|ml|ud|uds|unidad|unidades|lata|latas|bote|botes|paquete|paquetes)?)\s+(?:de\s+)?(.+)$/i.exec(linea);
      return m ? { nombre: m[2].trim(), cantidad: m[1].trim() } : { nombre: linea, cantidad: '' };
    });
}

export function escribirIngredientes(ingredientes: { nombre: string; cantidad?: string }[]): string {
  return ingredientes.map((i) => (i.cantidad ? `${i.cantidad} de ${i.nombre}` : i.nombre)).join('\n');
}
