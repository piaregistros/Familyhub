import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { etiquetaSemana, formatoCorto, lunesDe, sumarDias } from '../lib/fechas';
import { agruparCompra, detalleArticulo, leerArticuloManual } from '../lib/menu';
import type { ListaCompra as Lista } from '../types/family';
import '../menu.css';

interface Props {
  hoy: string;
  revision: number;
  semanaInicial: string | null;
  onError: (e: unknown) => void;
}

export default function ListaCompra({ hoy, revision, semanaInicial, onError }: Props) {
  const [semana, setSemana] = useState<string | null>(semanaInicial);
  const [lista, setLista] = useState<Lista | null>(null);
  const [nuevo, setNuevo] = useState('');
  const [categoria, setCategoria] = useState('otros');
  const [ocultarComprados, setOcultarComprados] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setLista(await api.compra(semana ?? undefined));
    } catch (e) {
      onError(e);
    }
  }, [semana, onError]);

  useEffect(() => {
    // En diferido: evita renders en cascada al montar (regla react-hooks/set-state-in-effect).
    const inicial = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(inicial);
  }, [cargar, revision]);

  if (!lista) return <div className="page-content"><p role="status">Cargando la lista de la compra…</p></div>;
  const lunes = lista.semana.desde;

  const accion = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      onError(e);
    }
    await cargar();
  };

  const anadir = (e: FormEvent) => {
    e.preventDefault();
    const { nombre, cantidad } = leerArticuloManual(nuevo);
    if (!nombre) return;
    setNuevo('');
    void accion(() => api.anadirCompra({ nombre, cantidad, categoria }));
  };

  const visibles = ocultarComprados ? lista.articulos.filter((a) => !a.comprado) : lista.articulos;
  const grupos = agruparCompra(visibles, lista.categorias);
  const comprados = lista.total - lista.pendientes;

  return (
    <div className="page-content compra-page">
      <section className="welcome-row menu-cabecera">
        <div>
          <p className="eyebrow">A PARTIR DEL MENÚ + LO QUE AÑADÁIS</p>
          <h1>Lista de la compra</h1>
          <p className="welcome-copy">
            {lista.total === 0 ? 'Todavía no hay nada en la lista.' : `${lista.pendientes} pendientes de ${lista.total}`}
            {comprados > 0 && ` · ${comprados} comprados`}
          </p>
        </div>
        <div className="menu-acciones">
          <div className="menu-navegacion" role="group" aria-label="Semana de la compra">
            <button type="button" onClick={() => setSemana(sumarDias(lunes, -7))} aria-label="Semana anterior">‹</button>
            <strong>{etiquetaSemana(lunes, hoy)}</strong>
            <button type="button" onClick={() => setSemana(sumarDias(lunes, 7))} aria-label="Semana siguiente">›</button>
          </div>
          <div className="compra-atajos" role="group" aria-label="Ir a esta semana o a la siguiente">
            <button type="button" className={`config-add ${lunes === lunesDe(hoy) ? '' : 'secundario'}`}
              aria-pressed={lunes === lunesDe(hoy)} onClick={() => setSemana(lunesDe(hoy))}>Esta semana</button>
            <button type="button" className={`config-add ${lunes === sumarDias(lunesDe(hoy), 7) ? '' : 'secundario'}`}
              aria-pressed={lunes === sumarDias(lunesDe(hoy), 7)} onClick={() => setSemana(sumarDias(lunesDe(hoy), 7))}>
              Semana siguiente
            </button>
          </div>
          <label className="config-check">
            <input type="checkbox" checked={ocultarComprados} onChange={(e) => setOcultarComprados(e.target.checked)} /> Ocultar comprados
          </label>
          {comprados > 0 && (
            <button type="button" className="config-delete" onClick={() => {
              if (window.confirm(`¿Quitar de la lista los ${comprados} artículos comprados?`)) void accion(() => api.limpiarCompra(lunes));
            }}>Quitar comprados</button>
          )}
        </div>
      </section>
      <p className="menu-rango">Menú del {formatoCorto(lunes)} al {formatoCorto(sumarDias(lunes, 6))}</p>

      <form className="compra-anadir panel" onSubmit={anadir}>
        <label className="config-field grow-field">
          <span>Añadir a mano</span>
          <input value={nuevo} onChange={(e) => setNuevo(e.target.value)} maxLength={120} placeholder="Ej.: Leche, 6 briks" enterKeyHint="done" />
        </label>
        <label className="config-field">
          <span>Categoría</span>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            {lista.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <button type="submit" className="config-add" disabled={!nuevo.trim()}>Añadir</button>
      </form>

      {grupos.length === 0 && (
        <p className="empty-note">
          {lista.total === 0
            ? 'Planifica el menú con platos que tengan ingredientes, o añade artículos a mano.'
            : 'Todo comprado. ¡Bien hecho!'}
        </p>
      )}

      <div className="compra-grupos">
        {grupos.map((g) => (
          <section className="panel compra-grupo" key={g.categoria.id} aria-labelledby={`cat-${g.categoria.id}`}>
            <h2 id={`cat-${g.categoria.id}`}>{g.categoria.nombre} <small>{g.articulos.filter((a) => !a.comprado).length}</small></h2>
            <ul>
              {g.articulos.map((a) => {
                const detalle = detalleArticulo(a);
                return (
                  <li key={a.clave} className={a.comprado ? 'comprado' : ''}>
                    <label>
                      <input type="checkbox" checked={a.comprado}
                        onChange={(e) => void accion(() => api.marcarCompra(lunes, a.clave, e.target.checked))} />
                      <span className="compra-nombre">{a.nombre}</span>
                      {a.origen === 'manual' && <span className="compra-manual" title="Añadido a mano">✍️</span>}
                    </label>
                    {detalle && <small>{detalle}</small>}
                    <button type="button" className="compra-quitar" aria-label={`Quitar ${a.nombre} de la lista`}
                      onClick={() => void accion(() => api.quitarCompra(lunes, a.clave))}>×</button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
