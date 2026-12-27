import { useEffect, useState } from 'react';
import type { HappyRush as Datos } from '../types/family';
import { formatoReloj, restanteLocal, tonoNino } from '../lib/familystars';

interface Props {
  rush: Datos;
  /** Momento (Date.now) en que se recibió `rush`, para descontar el tiempo transcurrido. */
  recibidoEn: number;
  variante: 'resumen' | 'pantalla';
  onEmpezar?: () => void;
  onCompletar?: () => void;
  onReiniciar?: () => void;
  onEditar?: () => void;
}

const NOMBRE_BLOQUE = { comida: 'después de comer', cena: 'después de cenar' } as const;

/** Happy Rush: 10 minutos para recoger entre los cuatro, con una tarea por persona. */
export default function HappyRush({ rush, recibidoEn, variante, onEmpezar, onCompletar, onReiniciar, onEditar }: Props) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (rush.estado !== 'en_curso') return;
    const id = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [rush.estado, rush.restante_s]);

  const restante = restanteLocal(rush, recibidoEn, Math.max(ahora, recibidoEn));
  const agotado = rush.estado === 'en_curso' && restante <= 0;
  const estado = agotado ? 'expirado' : rush.estado;
  // En /pantalla se puede iniciar, completar y reiniciar el Happy Rush, pero no editar tareas (eso pide PIN).
  const pref = variante === 'pantalla' ? 'pp' : 'fp';

  let mensaje = '';
  if (estado === 'completado') {
    mensaje = rush.premiado ? '¡Completado a tiempo! +1 ★ para cada niño' : '¡Completado! La estrella de esta comida ya estaba dada';
  } else if (estado === 'expirado') {
    mensaje = 'Se acabó el tiempo. No pasa nada: podéis volver a intentarlo.';
  } else if (rush.premiado_bloque) {
    mensaje = `La estrella de la ${rush.bloque} de hoy ya está dada`;
  }

  return (
    <section className={`happy-rush ${pref}-rush estado-${estado}`} aria-label="Happy Rush" data-rush-estado={estado}>
      <div className="rush-info">
        <p className="rush-etiqueta">Happy Rush · {NOMBRE_BLOQUE[rush.bloque]}</p>
        <p className="rush-titulo">10 minutos, todos a recoger</p>
        <ul className="rush-personas">
          {rush.personas.map((p, i) => (
            <li key={p.clave} className={`rush-persona ${p.rol === 'nino' ? `tono-${tonoNino(p.nombre, i)}` : 'tono-adulto'}`} data-rush-persona={p.clave}>
              <strong>{p.nombre}</strong> <span>{p.tarea}</span>
            </li>
          ))}
        </ul>
        {mensaje && <p className="rush-mensaje" role="status">{mensaje}</p>}
      </div>
      <div className="rush-reloj">
        <div className="rush-tiempo" role="timer" aria-label={`Quedan ${formatoReloj(restante)}`}>{formatoReloj(estado === 'completado' ? 0 : restante)}</div>
        <div className="rush-acciones">
            {estado === 'en_curso' ? (
              <>
                <button type="button" className="rush-btn rush-btn-ok" onClick={onCompletar}>✓ Completado</button>
                <button type="button" className="rush-btn rush-btn-sec" onClick={onReiniciar}>↺ Reiniciar</button>
              </>
            ) : (
              <>
                <button type="button" className="rush-btn" onClick={onEmpezar}>Empezar 10 min</button>
                {estado !== 'inactivo' && (
                  <button type="button" className="rush-btn rush-btn-sec" onClick={onReiniciar}>↺ Reiniciar</button>
                )}
              </>
            )}
            {onEditar && (
              <button type="button" className="rush-btn rush-btn-sec" onClick={onEditar} title="Pide PIN de adulto" aria-label="Editar tareas del Happy Rush">✏️</button>
            )}
        </div>
      </div>
    </section>
  );
}
