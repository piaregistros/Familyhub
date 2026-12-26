// Tipos que devuelve la API de Family Hub (backend/app/estado.py).

export interface TurnoTrabajo {
  configurado: boolean;
  hoy: { titulo: string; detalle: string } | null;
  manana: { titulo: string; detalle: string } | null;
}

export type Franja = 'manana' | 'tarde' | 'noche';
export type Rol = 'adulto' | 'nino';
export type Periodo = 'dia' | 'semana' | 'mes';
export type Seccion = 'tareas' | 'agenda' | 'desayuno' | 'cena' | 'recompensas';
/** Cuándo aplica una tarea: siempre, solo días de cole, o finde/festivos/vacaciones. */
export type TipoDiaTarea = 'todos' | 'cole' | 'descanso';
/** Modo de día elegido en Config. */
export type ModoDia = 'auto' | 'cole' | 'finde' | 'festivo' | 'vacaciones';
/** Tipo de día efectivo de hoy. */
export type TipoDiaHoy = 'cole' | 'finde' | 'festivo' | 'vacaciones';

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
  tipo_dia: TipoDiaTarea;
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
  /** «local» = creado en Family Hub; «ics» = del calendario familiar de Google (solo lectura). */
  origen?: 'local' | 'ics';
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
  /** Día siguiente a hoy (AAAA-MM-DD), para elegir por la tarde el desayuno de mañana. */
  manana?: string;
  /** Desayunos ya elegidos para mañana (miembro → opción). */
  desayunos_manana?: Record<string, string>;
  opciones_cena: Opcion[];
  cenas: Record<string, string>;
  /** Comida del mediodía de cada día de la semana mostrada (fecha → plato). */
  comidas: Record<string, string>;
  disposicion: Disposicion;
  modo_dia: ModoDia;
  tipo_dia_hoy: TipoDiaHoy;
  turno_trabajo: TurnoTrabajo;
  /** FamilyStars: meta y progreso de cada niño. */
  estrellas?: MetaEstrellas[];
  happy_rush?: HappyRush;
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


export interface Ingrediente {
  nombre: string;
  cantidad?: string;
  categoria?: string;
}

export type Momento = 'almuerzo' | 'comida' | 'cena';
export type TipoPlato = Momento;

export interface Plato {
  id: string;
  etiqueta: string;
  icono: string;
  orden: number;
  categoria: string;
  ingredientes: Ingrediente[];
  /** Para qué sirve el plato: almuerzo de cole, comida y/o cena. */
  tipos: TipoPlato[];
  /** Plato rápido, para días de turno largo o guardia. */
  rapido: boolean;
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
  /** Tipo de día según el calendario escolar (cole, finde, festivo, vacaciones). */
  tipo_dia?: TipoDiaHoy;
  almuerzo: ComidaDia;
  comida: ComidaDia;
  cena: ComidaDia;
}

export interface DiaPropuesta {
  fecha: string;
  tipo_dia: TipoDiaHoy;
  turno: string | null;
  almuerzo: string | null;
  comida: string | null;
  cena: string | null;
}

export interface PropuestaMenu {
  lunes: string;
  origen: 'ia' | 'local';
  modelo: string | null;
  nota: string;
  dias: DiaPropuesta[];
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

export interface TareaPantalla {
  id: string;
  titulo: string;
  franja: Franja;
  puntos: number;
  tipo_dia: TipoDiaTarea;
  hecha: boolean;
}

export interface RutinaPantalla {
  id: string;
  nombre: string;
  avatar: string;
  color: string;
  rol: Rol;
  puntos: number;
  hechas: number;
  total: number;
  tareas: TareaPantalla[];
}

export interface DesayunoPantalla {
  miembro_id: string;
  nombre: string;
  avatar: string;
  opcion: string | null;
  icono: string | null;
  elegido: boolean;
}

export interface EventoPantalla {
  id: string;
  titulo: string;
  miembro_id: string | null;
  miembro_nombre: string | null;
  fecha: string;
  hora_inicio: string | null;
  hora_fin: string | null;
  origen?: 'local' | 'ics';
}

export interface Pantalla {
  hoy: string;
  modo_dia: ModoDia;
  tipo_dia_hoy: TipoDiaHoy;
  turno_trabajo: TurnoTrabajo;
  rutinas: RutinaPantalla[];
  desayunos: DesayunoPantalla[];
  eventos: EventoPantalla[];
  manana: string;
  ahora: string;
  revision: number;
  personas: PersonaMenu[];
  platos: Record<string, { etiqueta: string; icono: string }>;
  dia_hoy: DiaMenu | null;
  dia_manana: DiaMenu | null;
  semana: { desde: string; dias: DiaMenu[] };
  compra: { pendientes: number; articulos: string[] };
  estrellas?: MetaEstrellas[];
  happy_rush?: HappyRush;
}

// ---------------------------------------------------------------- FamilyStars (Fase 0)

/** Meta de estrellas canjeable de un niño (estrellas separadas: cada niño su saldo y su meta). */
export interface MetaEstrellas {
  miembro_id: string;
  nombre: string;
  estrellas: number;
  recompensa_id: string;
  plan: string;
  meta: number;
  faltan: number;
  puede_canjear: boolean;
  progreso: number;
}

export interface PersonaRush {
  clave: string;
  nombre: string;
  tarea: string;
  miembro_id: string | null;
  rol: Rol;
}

export type EstadoRush = 'inactivo' | 'en_curso' | 'completado' | 'expirado';

export interface HappyRush {
  duracion_s: number;
  fecha: string;
  bloque: 'comida' | 'cena';
  premiado_bloque: boolean;
  personas: PersonaRush[];
  estado: EstadoRush;
  restante_s: number;
  sesion_bloque: 'comida' | 'cena' | null;
  premiado: boolean;
  a_tiempo?: boolean;
  premiados?: string[];
}
