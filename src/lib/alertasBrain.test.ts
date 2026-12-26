import { describe, expect, it } from 'vitest';
import { etiquetaTipo, mostrarEnPantalla, mostrarEnResumen, textoPlazo, type AlertasBrain } from './alertasBrain';

const base = (extra: Partial<AlertasBrain>): AlertasBrain => ({
  configured: true,
  disponible: true,
  items: [],
  resumen: { total: 0, alta: 0, media: 0, baja: 0 },
  ...extra,
});

describe('alertas de Brain', () => {
  it('describe el plazo en español', () => {
    expect(textoPlazo(0)).toBe('hoy');
    expect(textoPlazo(1)).toBe('mañana');
    expect(textoPlazo(6)).toBe('en 6 días');
    expect(textoPlazo(-2)).toBe('hace 2 días');
  });

  it('traduce el tipo', () => {
    expect(etiquetaTipo('garantia')).toBe('Garantía');
    expect(etiquetaTipo('vencimiento')).toBe('Vencimiento');
  });

  it('oculta la tarjeta de pantalla si no está configurada o no hay alertas', () => {
    expect(mostrarEnPantalla(null)).toBe(false);
    expect(mostrarEnPantalla(base({ configured: false, disponible: false }))).toBe(false);
    expect(mostrarEnPantalla(base({ disponible: false }))).toBe(false);
    expect(mostrarEnPantalla(base({ items: [] }))).toBe(false);
    expect(mostrarEnPantalla(base({
      items: [{ titulo: 'ITV', dias_restantes: 6, tipo: 'vencimiento', urgencia: 'alta' }],
    }))).toBe(true);
  });

  it('en Resumen se oculta si Brain no está configurado', () => {
    expect(mostrarEnResumen(base({ configured: false }))).toBe(false);
    expect(mostrarEnResumen(base({ disponible: false }))).toBe(true);
    expect(mostrarEnResumen(base({ items: [] }))).toBe(true);
  });
});
