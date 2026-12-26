/**
 * Etiqueta corta para las pastillas de desayuno del frontpage: quita prefijos genéricos
 * («Tostada de…», «Tostada de mantequilla de…») para que quepan en una línea.
 * El nombre completo sigue disponible en `title` y en el resumen compacto.
 */
export function etiquetaCortaDesayuno(etiqueta: string): string {
  const corta = etiqueta
    .replace(/^tostadas?\s+(de\s+)?(mantequilla\s+de\s+)?/i, '')
    .replace(/^bocadillo\s+de\s+/i, '')
    .trim();
  if (!corta || corta.length === etiqueta.trim().length) return etiqueta;
  return corta.charAt(0).toUpperCase() + corta.slice(1);
}
