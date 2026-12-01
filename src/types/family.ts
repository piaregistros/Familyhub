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
