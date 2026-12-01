import type { Miembro, Recompensa } from '../types/family';

const TEXTO_PERIODO = { dia: 'al día', semana: 'a la semana', mes: 'al mes' } as const;
const TEXTO_AHORA = { dia: 'hoy', semana: 'esta semana', mes: 'este mes' } as const;

export function textoLimite(recompensa: Recompensa): string {
  if (!recompensa.limite || !recompensa.periodo) return 'Sin límite';
  const veces = recompensa.limite === 1 ? '1 vez' : `${recompensa.limite} veces`;
  return `${veces} ${TEXTO_PERIODO[recompensa.periodo]} por persona`;
}

export type Disponibilidad = { puede: boolean; motivo: string };

export function disponibilidad(recompensa: Recompensa, miembro: Miembro): Disponibilidad {
  if (recompensa.limite && recompensa.periodo) {
    const usados = recompensa.usos[miembro.id] ?? 0;
    if (usados >= recompensa.limite) return { puede: false, motivo: `Ya usada ${TEXTO_AHORA[recompensa.periodo]}` };
  }
  if (miembro.puntos < recompensa.coste) return { puede: false, motivo: `Faltan ${recompensa.coste - miembro.puntos} pts` };
  return { puede: true, motivo: 'Canjear' };
}
