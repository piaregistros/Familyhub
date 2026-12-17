// Tipos que devuelve la API de Family Hub (backend/app/estado.py).

export type Franja = 'manana' | 'tarde' | 'noche';
export type Rol = 'adulto' | 'nino';
export type Periodo = 'dia' | 'semana' | 'mes';
export type Seccion = 'tareas' | 'agenda' | 'desayuno' | 'cena' | 'recompensas';

export interface Miembro {
  id: string;
  nombre: string;
  avatar: string;
  color: string;
  rol: Rol;
  rutinas: boolean;
  desayuno: boolean;
  orden: number;
  puntos: number;
}

export interface Tarea {
  id: string;
  titulo: string;
  miembro_id: string;
  franja: Franja;
  puntos: number;
  recurrente: boolean;
  orden: number;
  hecha: boolean;
  hecha_fecha: string | null;
}

export interface Recompensa {
  id: string;
  titulo: string;
  icono: string;
  coste: number;
  limite: number | null;
  periodo: Periodo | null;
  orden: number;
  /** Canjes de cada miembro en el periodo actual (solo si hay límite). */
  usos: Record<string, number>;
}

export interface Evento {
  id: string;
  titulo: string;
  miembro_id: string | null;
  fecha: string; // AAAA-MM-DD
  hora_inicio: string | null;
  hora_fin: string | null;
  nota: string | null;
}

export interface Opcion {
  id: string;
  etiqueta: string;
  icono: string;
  por_defecto?: boolean;
  orden?: number;
}

export interface Disposicion {
  columnas: 1 | 2;
  visibles: Record<Seccion, boolean>;
  orden: Seccion[];
}

export interface Estado {
  hoy: string;
  ahora: string;
  zona: string;
  semana: { desde: string; hasta: string };
  revision: number;
  pin_configurado: boolean;
  pin_inicial: boolean;
  adulto: boolean;
  google_client_id: string;
  miembros: Miembro[];
  tareas: Tarea[];
  recompensas: Recompensa[];
  eventos: Evento[];
  opciones_desayuno: Opcion[];
  desayunos: Record<string, string>;
  opciones_cena: Opcion[];
  cenas: Record<string, string>;
  disposicion: Disposicion;
}

export type TipoMovimiento = 'tarea' | 'deshacer' | 'canje' | 'anulacion_canje' | 'ajuste' | 'importacion';

export interface Movimiento {
  id: number;
  miembro_id: string;
  miembro_nombre: string;
  puntos: number;
  tipo: TipoMovimiento;
  ref: string | null;
  nota: string | null;
  fecha: string;
  creado: string;
}

export interface Canje {
  id: number;
  recompensa_id: string;
  miembro_id: string;
  miembro_nombre: string;
  titulo: string;
  coste: number;
  anulado: boolean;
  fecha: string;
  creado: string;
}

// --------------------------------------------------------------------------- planificador de comidas

export type Momento = 'comida' | 'cena';

export interface Ingrediente {
  nombre: string;
  cantidad?: string;
  categoria?: string;
}

export interface Plato {
  id: string;
  etiqueta: string;
  icono: string;
  orden: number;
  categoria: string;
  ingredientes: Ingrediente[];
}

export interface Categoria {
  id: string;
  nombre: string;
}

export interface PersonaMenu {
  id: string;
  nombre: string;
  avatar: string;
  color: string;
  rol: Rol;
}

export interface ComidaDia {
  plato_id: string | null;
  /** miembro_id → plato_id cuando alguien come algo distinto del plato del día. */
  por_persona: Record<string, string>;
  /** miembro_id de quien no come en casa (turno, guardia, comedor…). */
  fuera: string[];
  comen: number;
}

export interface DiaMenu {
  fecha: string;
  comida: ComidaDia;
  cena: ComidaDia;
}

export interface MenuSemana {
  hoy: string;
  semana: { desde: string; hasta: string };
  anterior_con_menu: boolean;
  personas: PersonaMenu[];
  platos: Plato[];
  categorias: Categoria[];
  dias: DiaMenu[];
}

export interface ArticuloCompra {
  clave: string;
  id?: string;
  nombre: string;
  categoria: string;
  cantidades: string[];
  platos: string[];
  personas: number | null;
  comprado: boolean;
  quitado: boolean;
  origen: 'menu' | 'manual';
}

export interface ListaCompra {
  semana: { desde: string; hasta: string };
  categorias: Categoria[];
  articulos: ArticuloCompra[];
  pendientes: number;
  total: number;
}

export interface Pantalla {
  hoy: string;
  manana: string;
  ahora: string;
  revision: number;
  personas: PersonaMenu[];
  platos: Record<string, { etiqueta: string; icono: string }>;
  dia_hoy: DiaMenu | null;
  dia_manana: DiaMenu | null;
  semana: { desde: string; dias: DiaMenu[] };
  compra: { pendientes: number; articulos: string[] };
}
