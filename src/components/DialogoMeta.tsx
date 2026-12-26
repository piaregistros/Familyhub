import { useState } from 'react';
import type { MetaEstrellas, PersonaRush } from '../types/family';

interface MetaProps {
  meta: MetaEstrellas;
  onGuardar: (plan: string, meta: number) => void;
  onCerrar: () => void;
}

/** Edición por adultos de la meta de estrellas de un niño: texto del plan canjeable y coste. */
export function DialogoMeta({ meta, onGuardar, onCerrar }: MetaProps) {
  const [plan, setPlan] = useState(meta.plan);
  const [coste, setCoste] = useState(String(meta.meta));
  const n = Number(coste);
  const valido = plan.trim().length > 0 && Number.isInteger(n) && n >= 1;
  return (
    <div className="fs-dialogo-fondo" role="presentation" onClick={onCerrar}>
      <form className="fs-dialogo" role="dialog" aria-modal="true" aria-labelledby="fs-meta-titulo" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (valido) onGuardar(plan.trim(), n); }}>
        <h2 id="fs-meta-titulo">Meta de estrellas de {meta.nombre}</h2>
        <label>Plan canjeable
          <input value={plan} maxLength={80} onChange={(e) => setPlan(e.target.value)} />
        </label>
        <label>Coste en estrellas
          <input type="number" inputMode="numeric" min={1} max={100000} value={coste} onChange={(e) => setCoste(e.target.value)} />
        </label>
        <div className="fs-dialogo-acciones">
          <button type="button" className="rush-btn rush-btn-sec" onClick={onCerrar}>Cancelar</button>
          <button type="submit" className="rush-btn" disabled={!valido}>Guardar</button>
        </div>
      </form>
    </div>
  );
}

interface RushProps {
  personas: PersonaRush[];
  onGuardar: (tareas: Record<string, string>) => void;
  onCerrar: () => void;
}

/** Edición por adultos de la tarea de cada persona en el Happy Rush. */
export function DialogoRush({ personas, onGuardar, onCerrar }: RushProps) {
  const [tareas, setTareas] = useState<Record<string, string>>(() => Object.fromEntries(personas.map((p) => [p.clave, p.tarea])));
  const valido = personas.every((p) => (tareas[p.clave] ?? '').trim().length > 0);
  return (
    <div className="fs-dialogo-fondo" role="presentation" onClick={onCerrar}>
      <form className="fs-dialogo" role="dialog" aria-modal="true" aria-labelledby="fs-rush-titulo" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (valido) onGuardar(Object.fromEntries(personas.map((p) => [p.clave, tareas[p.clave].trim()])));
        }}>
        <h2 id="fs-rush-titulo">Tareas del Happy Rush</h2>
        {personas.map((p) => (
          <label key={p.clave}>{p.nombre}
            <input value={tareas[p.clave] ?? ''} maxLength={80} onChange={(e) => setTareas({ ...tareas, [p.clave]: e.target.value })} />
          </label>
        ))}
        <div className="fs-dialogo-acciones">
          <button type="button" className="rush-btn rush-btn-sec" onClick={onCerrar}>Cancelar</button>
          <button type="submit" className="rush-btn" disabled={!valido}>Guardar</button>
        </div>
      </form>
    </div>
  );
}
