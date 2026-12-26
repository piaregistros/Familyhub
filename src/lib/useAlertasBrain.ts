import { useEffect, useState } from 'react';
import { api } from '../api';
import type { AlertasBrain } from './alertasBrain';

export function useAlertasBrain(intervaloMs = 60_000) {
  const [datos, setDatos] = useState<AlertasBrain | null>(null);

  useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      try {
        const respuesta = await api.alertasBrain();
        if (vivo) setDatos(respuesta);
      } catch {
        if (vivo) setDatos({
          configured: true,
          disponible: false,
          items: [],
          resumen: { total: 0, alta: 0, media: 0, baja: 0 },
        });
      }
    };
    const inicial = window.setTimeout(() => void cargar(), 0);
    const sondeo = window.setInterval(() => void cargar(), intervaloMs);
    return () => {
      vivo = false;
      window.clearTimeout(inicial);
      window.clearInterval(sondeo);
    };
  }, [intervaloMs]);

  return datos;
}

