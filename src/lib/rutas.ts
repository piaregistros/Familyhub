/** Rutas de la aplicación (sin router: el servidor devuelve index.html para cualquier ruta). */
export function esPantalla(ruta: string): boolean {
  return /^\/pantalla\/?$/.test(ruta);
}
