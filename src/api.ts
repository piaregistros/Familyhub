// Cliente de la API. Todas las escrituras llevan la cabecera X-Familyhub (protección CSRF del backend).
import type { Canje, Disposicion, Estado, ModoDia, ListaCompra, MenuSemana, HappyRush, MetaEstrellas, Momento, Movimiento, Opcion, Pantalla, Plato, PropuestaMenu } from './types/family';
import type { AlertasBrain } from './lib/alertasBrain';

export class ApiError extends Error {
  status: number;
  necesitaPin: boolean;
  constructor(message: string, status: number, necesitaPin = false) {
    super(message);
    this.status = status;
    this.necesitaPin = necesitaPin;
  }
}

async function peticion<T>(metodo: string, url: string, cuerpo?: unknown): Promise<T> {
  const init: RequestInit = { method: metodo, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (metodo !== 'GET') {
    init.headers = { ...init.headers, 'X-Familyhub': '1', 'Content-Type': 'application/json' };
    if (cuerpo !== undefined) init.body = JSON.stringify(cuerpo);
  }
  let respuesta: Response;
  try {
    respuesta = await fetch(url, init);
  } catch {
    throw new ApiError('Sin conexión con el servidor de Family Hub.', 0);
  }
  const texto = await respuesta.text();
  let datos: unknown;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = null;
  }
  if (!respuesta.ok) {
    const detalle = (datos as { detail?: unknown; pin?: boolean } | null) ?? {};
    const mensaje = typeof detalle.detail === 'string' ? detalle.detail : `Error ${respuesta.status}`;
    throw new ApiError(mensaje, respuesta.status, respuesta.status === 401 && Boolean(detalle.pin));
  }
  return datos as T;
}

type Ok = { ok: true };
type Datos = Record<string, unknown>;

export const api = {
  estado: (semana?: string) => peticion<Estado>('GET', `/api/estado${semana ? `?semana=${semana}` : ''}`),
  revision: () => peticion<{ revision: number; hoy: string }>('GET', '/api/revision'),
  movimientos: (miembroId?: string) =>
    peticion<Movimiento[]>('GET', `/api/movimientos?limite=200${miembroId ? `&miembro_id=${encodeURIComponent(miembroId)}` : ''}`),
  canjes: () => peticion<Canje[]>('GET', '/api/canjes?limite=100'),

  entrarAdulto: (pin: string) => peticion<Ok & { minutos: number; pin_inicial: boolean }>('POST', '/api/adulto', { pin }),
  salirAdulto: () => peticion<Ok>('DELETE', '/api/adulto'),
  cambiarPin: (actual: string, nuevo: string) => peticion<Ok>('PUT', '/api/adulto/pin', { actual, nuevo }),

  marcarTarea: (id: string, hecha: boolean) => peticion<Ok & { puntos: number; cambio: boolean }>('POST', `/api/tareas/${id}/marcar`, { hecha }),
  reiniciarRutinas: () => peticion<Ok & { reiniciadas: number }>('POST', '/api/rutinas/reiniciar'),
  crearTarea: (datos: Datos) => peticion<Ok>('POST', '/api/tareas', datos),
  editarTarea: (id: string, datos: Datos) => peticion<Ok>('PUT', `/api/tareas/${id}`, datos),
  borrarTarea: (id: string) => peticion<Ok>('DELETE', `/api/tareas/${id}`),

  crearMiembro: (datos: Datos) => peticion<Ok>('POST', '/api/miembros', datos),
  editarMiembro: (id: string, datos: Datos) => peticion<Ok>('PUT', `/api/miembros/${id}`, datos),
  borrarMiembro: (id: string, destino?: string) =>
    peticion<Ok>('DELETE', `/api/miembros/${id}${destino ? `?destino=${encodeURIComponent(destino)}` : ''}`),
  ajustarPuntos: (miembroId: string, puntos: number, nota: string) =>
    peticion<Ok>('POST', '/api/movimientos', { miembro_id: miembroId, puntos, nota }),

  crearRecompensa: (datos: Datos) => peticion<Ok>('POST', '/api/recompensas', datos),
  editarRecompensa: (id: string, datos: Datos) => peticion<Ok>('PUT', `/api/recompensas/${id}`, datos),
  borrarRecompensa: (id: string) => peticion<Ok>('DELETE', `/api/recompensas/${id}`),
  canjear: (recompensaId: string, miembroId: string) =>
    peticion<Ok & { saldo: number }>('POST', '/api/canjes', { recompensa_id: recompensaId, miembro_id: miembroId }),
  anularCanje: (id: number) => peticion<Ok>('POST', `/api/canjes/${id}/anular`),

  guardarOpciones: (tipo: 'desayuno' | 'cena', opciones: Opcion[]) => peticion<Ok>('PUT', `/api/opciones/${tipo}`, opciones),
  elegirDesayuno: (miembroId: string, opcionId: string, fecha?: string) =>
    peticion<Ok>('PUT', '/api/desayunos', { miembro_id: miembroId, opcion_id: opcionId, ...(fecha ? { fecha } : {}) }),
  planificarCena: (fecha: string, opcionId: string | null) => peticion<Ok>('PUT', '/api/cenas', { fecha, opcion_id: opcionId }),

  crearEvento: (datos: Datos) => peticion<Ok>('POST', '/api/eventos', datos),
  editarEvento: (id: string, datos: Datos) => peticion<Ok>('PUT', `/api/eventos/${id}`, datos),
  borrarEvento: (id: string) => peticion<Ok>('DELETE', `/api/eventos/${id}`),

  guardarDisposicion: (disposicion: Disposicion) => peticion<Disposicion>('PUT', '/api/disposicion', disposicion),
  exportar: () => peticion<Datos>('GET', '/api/exportar'),
  importar: (copia: unknown) => peticion<Ok>('POST', '/api/importar', copia),
  importarNavegador: (datos: Record<string, unknown>) => peticion<Ok>('POST', '/api/importar-navegador', datos),

  // Planificador de comidas
  menu: (semana?: string) => peticion<MenuSemana>('GET', `/api/menu${semana ? `?semana=${semana}` : ''}`),
  planificarMenu: (fecha: string, momento: Momento, platoId: string | null, porPersona?: Record<string, string | null>) =>
    peticion<Ok>('PUT', '/api/menu', { fecha, momento, plato_id: platoId, ...(porPersona ? { por_persona: porPersona } : {}) }),
  presencia: (fecha: string, miembroId: string, momento: Momento, enCasa: boolean) =>
    peticion<Ok>('PUT', '/api/menu/presencia', { fecha, miembro_id: miembroId, momento, en_casa: enCasa }),
  copiarSemanaAnterior: (semana: string, sobrescribir = false) =>
    peticion<Ok & { copiados: number }>('POST', '/api/menu/copiar-semana-anterior', { semana, sobrescribir }),
  proponerMenu: (lunes: string) => peticion<PropuestaMenu>('POST', '/api/menu/proponer', { lunes }),
  aplicarPropuesta: (propuesta: PropuestaMenu) =>
    peticion<Ok & { aplicados: number; lunes: string }>('POST', '/api/menu/aplicar-propuesta', { lunes: propuesta.lunes, dias: propuesta.dias }),
  platos: () => peticion<Plato[]>('GET', '/api/platos'),
  crearPlato: (datos: Datos) => peticion<Ok & { id: string }>('POST', '/api/platos', datos),
  editarPlato: (id: string, datos: Datos) => peticion<Ok>('PUT', `/api/platos/${encodeURIComponent(id)}`, datos),
  borrarPlato: (id: string) => peticion<Ok>('DELETE', `/api/platos/${encodeURIComponent(id)}`),

  compra: (semana?: string) => peticion<ListaCompra>('GET', `/api/compra${semana ? `?semana=${semana}` : ''}`),
  anadirCompra: (datos: Datos) => peticion<Ok & { id: string }>('POST', '/api/compra', datos),
  marcarCompra: (semana: string, clave: string, comprado: boolean) =>
    peticion<Ok>('PUT', '/api/compra/marcar', { semana, clave, comprado }),
  quitarCompra: (semana: string, clave: string) => peticion<Ok>('POST', '/api/compra/quitar', { semana, clave }),
  limpiarCompra: (semana: string) => peticion<Ok & { quitados: number }>('POST', '/api/compra/limpiar', { semana }),

  modoDia: (modo: ModoDia) => peticion<Ok & { modo_dia: ModoDia; tipo_dia_hoy: string }>('PUT', '/api/modo-dia', { modo_dia: modo }),

  pantalla: () => peticion<Pantalla>('GET', '/api/pantalla'),
  editarMetaEstrellas: (miembroId: string, datos: { plan?: string; meta?: number }) =>
    peticion<Ok & { meta: MetaEstrellas }>('PUT', `/api/estrellas/${encodeURIComponent(miembroId)}`, datos),
  canjearMetaEstrellas: (miembroId: string) =>
    peticion<Ok & { canje_id: number; saldo: number }>('POST', `/api/estrellas/${encodeURIComponent(miembroId)}/canjear`),
  editarTareasRush: (tareas: Record<string, string>) =>
    peticion<Ok>('PUT', '/api/happy-rush/tareas', { tareas }),
  empezarRush: () => peticion<Ok & { happy_rush: HappyRush }>('POST', '/api/happy-rush/empezar'),
  completarRush: () => peticion<Ok & { happy_rush: HappyRush }>('POST', '/api/happy-rush/completar'),
  reiniciarRush: () => peticion<Ok & { happy_rush: HappyRush }>('POST', '/api/happy-rush/reiniciar'),
  alertasBrain: () => peticion<AlertasBrain>('GET', '/api/brain/alertas?dias=30&tipo=todos'),
};
