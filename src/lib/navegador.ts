// Datos de la versión antigua (todo en localStorage). Se ofrecen para importarlos una sola vez al servidor.

export const CLAVES_ANTIGUAS = [
  'familyHub_members',
  'familyHub_chores',
  'familyHub_rewards',
  'familyHub_events',
  'familyHub_breakfast_options',
  'familyHub_dinner_options',
  'familyHub_dashboard_layout',
  'familyHub_breakfast_selections',
  'familyHub_dinner_plan',
] as const;

export const MARCA_IMPORTADO = 'familyHub_importado_al_servidor';

/** Devuelve los datos antiguos si los hay y aún no se han importado ni descartado. */
export function leerDatosAntiguos(almacen: Pick<Storage, 'getItem'> = localStorage): Record<string, unknown> | null {
  if (almacen.getItem(MARCA_IMPORTADO)) return null;
  const datos: Record<string, unknown> = {};
  for (const clave of CLAVES_ANTIGUAS) {
    const texto = almacen.getItem(clave);
    if (!texto) continue;
    try {
      datos[clave] = JSON.parse(texto);
    } catch {
      // clave dañada: se ignora
    }
  }
  const miembros = datos.familyHub_members;
  return Array.isArray(miembros) && miembros.length > 0 ? datos : null;
}

/** Marca los datos como tratados. No se borran: quedan como copia en este navegador. */
export function marcarTratados(almacen: Pick<Storage, 'setItem'> = localStorage, como: 'importado' | 'descartado' = 'importado') {
  almacen.setItem(MARCA_IMPORTADO, `${como} ${new Date().toISOString()}`);
}
