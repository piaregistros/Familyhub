export type UrgenciaAlerta = 'alta' | 'media' | 'baja';
export type TipoAlerta = 'vencimiento' | 'garantia';

export interface AlertaBrain {
  document_id?: string;
  titulo: string;
  fecha?: string;
  dias_restantes: number;
  tipo: TipoAlerta;
  urgencia: UrgenciaAlerta;
  emisor?: string | null;
}

export interface ResumenAlertas {
  total: number;
  alta: number;
  media: number;
  baja: number;
}

export interface AlertasBrain {
  configured: boolean;
  disponible: boolean;
  items: AlertaBrain[];
  resumen: ResumenAlertas;
  error?: string;
}

export function textoPlazo(dias: number): string {
  if (dias === 0) return 'hoy';
  if (dias === 1) return 'mañana';
  if (dias === -1) return 'ayer';
  if (dias < 0) return `hace ${Math.abs(dias)} días`;
  return `en ${dias} días`;
}

export function etiquetaTipo(tipo: string): string {
  return tipo === 'garantia' ? 'Garantía' : 'Vencimiento';
}

export function etiquetaUrgencia(urgencia: string): string {
  if (urgencia === 'alta') return 'Alta';
  if (urgencia === 'media') return 'Media';
  return 'Baja';
}

/** En /pantalla solo se muestra si Brain está disponible y hay alertas. */
export function mostrarEnPantalla(datos: AlertasBrain | null): boolean {
  return Boolean(datos && datos.configured && datos.disponible && datos.items.length > 0);
}

/** En Resumen se oculta si no está configurado. Si está configurado, se muestra aunque esté vacío o no disponible. */
export function mostrarEnResumen(datos: AlertasBrain | null): boolean {
  return Boolean(datos && datos.configured);
}
