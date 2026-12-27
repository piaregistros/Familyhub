import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import ControlCenter from './ControlCenter';
import Historial from './components/Historial';
import ListaCompra from './components/ListaCompra';
import MenuSemanal from './components/MenuSemanal';
import PinDialog from './components/PinDialog';
import Resumen from './components/Resumen';
import { leerDatosAntiguos, marcarTratados } from './lib/navegador';
import type { MetaEstrellas, Estado, Miembro, Tarea } from './types/family';
import './App.css';
import './extra.css';

type Aviso = { mensaje: string; tipo: 'success' | 'error' } | null;
type Vista = 'resumen' | 'menu' | 'compra' | 'historial' | 'config';

const RUTAS: Record<string, Vista> = { '/': 'resumen', '/menu': 'menu', '/compra': 'compra', '/historial': 'historial' };

function vistaDeRuta(ruta: string): Vista {
  return RUTAS[ruta.replace(/\/+$/, '') || '/'] ?? 'resumen';
}

const SONDEO_MS = 15_000;

export default function App() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [recibidoEn, setRecibidoEn] = useState(() => Date.now());
  const [errorCarga, setErrorCarga] = useState('');
  const [vista, setVistaEstado] = useState<Vista>(() => vistaDeRuta(window.location.pathname));
  const [semanaCompra, setSemanaCompra] = useState<string | null>(null);
  const setVista = useCallback((v: Vista) => {
    setVistaEstado(v);
    const ruta = Object.entries(RUTAS).find(([, x]) => x === v)?.[0];
    if (ruta && window.location.pathname !== ruta) window.history.pushState(null, '', ruta);
  }, []);

  // Al cambiar de pestaña o vista se vuelve arriba (en el panel táctil se quedaba a media página).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [vista]);

  useEffect(() => {
    const alVolver = () => setVistaEstado(vistaDeRuta(window.location.pathname));
    window.addEventListener('popstate', alVolver);
    return () => window.removeEventListener('popstate', alVolver);
  }, []);
  const [seleccionado, setSeleccionado] = useState('todos');
  const [aviso, setAviso] = useState<Aviso>(null);
  const [pin, setPin] = useState<{ motivo: string } | null>(null);
  const [datosAntiguos, setDatosAntiguos] = useState(() => leerDatosAntiguos());
  const resolverPin = useRef<((ok: boolean) => void) | null>(null);
  const estadoRef = useRef<Estado | null>(null);
  const semanaRef = useRef<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const nuevo = await api.estado(semanaRef.current ?? undefined);
      estadoRef.current = nuevo;
      setEstado(nuevo);
      setRecibidoEn(Date.now());
      setErrorCarga('');
    } catch (e) {
      setErrorCarga(e instanceof Error ? e.message : 'No se pudo cargar Family Hub.');
    }
  }, []);

  // Carga inicial y sincronización entre dispositivos: se consulta la revisión cada pocos segundos
  // y al volver a la pestaña; si ha cambiado (o ha cambiado el día en casa) se recarga el estado.
  useEffect(() => {
    const inicial = window.setTimeout(() => void cargar(), 0);
    const comprobar = async () => {
      try {
        const r = await api.revision();
        const actual = estadoRef.current;
        if (!actual || r.revision !== actual.revision || r.hoy !== actual.hoy) await cargar();
      } catch {
        setErrorCarga('Sin conexión con el servidor. Reintentando…');
      }
    };
    const temporizador = window.setInterval(comprobar, SONDEO_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') void cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.clearInterval(temporizador);
      document.removeEventListener('visibilitychange', alVolver);
      window.clearTimeout(inicial);
    };
  }, [cargar]);

  useEffect(() => {
    if (!aviso) return;
    const t = window.setTimeout(() => setAviso(null), aviso.tipo === 'error' ? 8000 : 3500);
    return () => window.clearTimeout(t);
  }, [aviso]);

  const avisarError = (e: unknown) => setAviso({ mensaje: e instanceof Error ? e.message : 'Algo ha fallado.', tipo: 'error' });

  const pedirPin = useCallback((motivo: string) => new Promise<boolean>((resolve) => {
    resolverPin.current = resolve;
    setPin({ motivo });
  }), []);

  const cerrarPin = (ok: boolean) => {
    setPin(null);
    resolverPin.current?.(ok);
    resolverPin.current = null;
  };

  const comprobarPin = async (valor: string): Promise<string | null> => {
    try {
      const r = await api.entrarAdulto(valor);
      if (estadoRef.current) {
        estadoRef.current = { ...estadoRef.current, adulto: true, pin_inicial: r.pin_inicial };
        setEstado(estadoRef.current);
      }
      cerrarPin(true);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'No se pudo comprobar el PIN.';
    }
  };

  /** Ejecuta una acción de adulto: pide el PIN si hace falta (o si la sesión caducó), avisa y refresca. */
  const conAdulto = useCallback(async (accion: () => Promise<unknown>, mensaje: string): Promise<boolean> => {
    const intentar = async () => {
      await accion();
      setAviso({ mensaje, tipo: 'success' });
      await cargar();
      return true;
    };
    try {
      if (!estadoRef.current?.adulto && !(await pedirPin('Esta acción necesita el PIN de un adulto.'))) return false;
      return await intentar();
    } catch (e) {
      if (e instanceof ApiError && e.necesitaPin) {
        if (!(await pedirPin('La sesión de adulto ha caducado. Vuelve a escribir el PIN.'))) return false;
        try {
          return await intentar();
        } catch (e2) {
          avisarError(e2);
          return false;
        }
      }
      avisarError(e);
      await cargar();
      return false;
    }
  }, [cargar, pedirPin]);

  /** Abre la sesión de adulto (pide el PIN si hace falta) sin ejecutar ninguna acción. */
  const desbloquearAdulto = useCallback(async () => {
    if (estadoRef.current?.adulto) return true;
    return pedirPin('El ajuste manual de puntos es solo para adultos.');
  }, [pedirPin]);

  const abrirConfig = async () => {
    if (estadoRef.current?.adulto || (await pedirPin('Config es solo para adultos.'))) setVista('config');
  };

  const salirAdulto = async () => {
    await api.salirAdulto().catch(() => undefined);
    setVista('resumen');
    await cargar();
    setAviso({ mensaje: 'Modo adulto cerrado.', tipo: 'success' });
  };

  const marcar = async (t: Tarea) => {
    try {
      const r = await api.marcarTarea(t.id, !t.hecha);
      const quien = estadoRef.current?.miembros.find((m) => m.id === t.miembro_id)?.nombre ?? '';
      setAviso({ mensaje: !t.hecha ? `¡${r.puntos} puntos para ${quien}!` : `«${t.titulo}» vuelve a estar pendiente.`, tipo: 'success' });
    } catch (e) {
      avisarError(e);
    }
    await cargar();
  };

  const desayuno = async (miembroId: string, opcionId: string, fecha?: string) => {
    try {
      await api.elegirDesayuno(miembroId, opcionId, fecha);
    } catch (e) {
      avisarError(e);
    }
    await cargar();
  };

  const editarMeta = (meta: MetaEstrellas, plan: string, coste: number) => {
    void conAdulto(() => api.editarMetaEstrellas(meta.miembro_id, { plan, meta: coste }), `Meta de ${meta.nombre} guardada.`);
  };
  const canjearMeta = (meta: MetaEstrellas) => {
    if (!window.confirm(`¿Canjear «${meta.plan}» para ${meta.nombre} por ${meta.meta} estrellas?`)) return;
    void conAdulto(() => api.canjearMetaEstrellas(meta.miembro_id), `${meta.nombre} ha canjeado «${meta.plan}». ¡A disfrutar!`);
  };
  const accionRush = async (accion: 'empezar' | 'completar' | 'reiniciar') => {
    try {
      if (accion === 'empezar') await api.empezarRush();
      else if (accion === 'reiniciar') await api.reiniciarRush();
      else {
        const r = await api.completarRush();
        const hr = r.happy_rush;
        if (hr.a_tiempo === false) setAviso({ mensaje: 'Se acabó el tiempo. No pasa nada: podéis volver a intentarlo.', tipo: 'success' });
        else if (hr.premiados && hr.premiados.length > 0) setAviso({ mensaje: '¡Happy Rush completado! +1 ★ para cada niño.', tipo: 'success' });
        else setAviso({ mensaje: '¡Happy Rush completado! La estrella de esta comida ya estaba dada.', tipo: 'success' });
      }
    } catch (e) {
      avisarError(e);
    }
    await cargar();
  };
  const editarRush = (tareas: Record<string, string>) => {
    void conAdulto(() => api.editarTareasRush(tareas), 'Tareas del Happy Rush guardadas.');
  };
  const pedirEditarRush = async () => estadoRef.current?.adulto || pedirPin('Editar las metas y el Happy Rush es solo para adultos.');

  const canjear = (recompensaId: string, miembro: Miembro) => {
    const r = estadoRef.current?.recompensas.find((x) => x.id === recompensaId);
    if (!r || !window.confirm(`¿Canjear «${r.titulo}» para ${miembro.nombre} por ${r.coste} puntos?`)) return;
    void conAdulto(() => api.canjear(recompensaId, miembro.id), `${miembro.nombre} ha canjeado «${r.titulo}». ¡A disfrutar!`);
  };

  const reiniciar = () => {
    if (!window.confirm('¿Reiniciar las rutinas de hoy? Volverán a estar pendientes y los puntos ya ganados se conservan.')) return;
    void conAdulto(() => api.reiniciarRutinas(), 'Rutinas de hoy reiniciadas. Los puntos se conservan.');
  };

  const cambiarSemana = (lunes: string | null) => {
    semanaRef.current = lunes;
    void cargar();
  };

  const importarNavegador = async () => {
    if (!datosAntiguos) return;
    if (!window.confirm('¿Importar los datos guardados en este navegador? Sustituirán todo lo que hay ahora en el servidor.')) return;
    if (await conAdulto(() => api.importarNavegador(datosAntiguos), 'Datos del navegador importados al servidor.')) {
      marcarTratados(localStorage, 'importado');
      setDatosAntiguos(null);
    }
  };

  const descartarNavegador = () => {
    if (!window.confirm('¿No importar los datos antiguos? Se quedan guardados en este navegador por si acaso, pero no se volverá a preguntar.')) return;
    marcarTratados(localStorage, 'descartado');
    setDatosAntiguos(null);
  };

  if (!estado) {
    return (
      <main className="family-app loading-screen" aria-busy={!errorCarga}>
        <span className="brand-mark" aria-hidden="true">🏡</span>
        <p role="status">{errorCarga || 'Cargando Family Hub…'}</p>
        {errorCarga && <button type="button" className="config-add" onClick={() => void cargar()}>Reintentar</button>}
      </main>
    );
  }

  return (
    <main className="family-app">
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      <header className="topbar">
        <button type="button" className="brand brand-button" onClick={() => setVista('resumen')} aria-label="Family Hub, ir al resumen">
          <span className="brand-mark" aria-hidden="true">🏡</span>
          <span>family<span className="brand-accent">hub</span></span>
        </button>
        <nav className="main-nav" aria-label="Navegación principal">
          <button className={`nav-link ${vista === 'resumen' ? 'active' : ''}`} type="button" onClick={() => setVista('resumen')} aria-current={vista === 'resumen' ? 'page' : undefined}>Resumen</button>
          <button className={`nav-link ${vista === 'menu' ? 'active' : ''}`} type="button" onClick={() => setVista('menu')} aria-current={vista === 'menu' ? 'page' : undefined}>Menú</button>
          <button className={`nav-link ${vista === 'compra' ? 'active' : ''}`} type="button" onClick={() => setVista('compra')} aria-current={vista === 'compra' ? 'page' : undefined}>Compra</button>
          <button className={`nav-link ${vista === 'historial' ? 'active' : ''}`} type="button" onClick={() => setVista('historial')} aria-current={vista === 'historial' ? 'page' : undefined}>Historial</button>
          <button className={`nav-link config-nav-link ${vista === 'config' ? 'active' : ''}`} type="button" onClick={() => void abrirConfig()} aria-current={vista === 'config' ? 'page' : undefined}>
            {estado.adulto ? '🔓' : '🔒'} Config
          </button>
        </nav>
        {estado.adulto && <button className="reset-button" type="button" onClick={() => void salirAdulto()}>Salir modo adulto</button>}
      </header>

      <div id="contenido">
        {errorCarga && <div className="notice error offline" role="alert"><span>!</span> {errorCarga}</div>}
        {aviso && (
          <div className={`notice toast ${aviso.tipo}`} role={aviso.tipo === 'error' ? 'alert' : 'status'}>
            <span aria-hidden="true">{aviso.tipo === 'success' ? '✓' : '!'}</span> {aviso.mensaje}
            <button type="button" aria-label="Cerrar aviso" onClick={() => setAviso(null)}>×</button>
          </div>
        )}
        {datosAntiguos && vista === 'resumen' && (
          <div className="notice legacy-banner" role="status">
            <span aria-hidden="true">📦</span> Este navegador guarda datos de la versión anterior.
            <button type="button" className="config-add" onClick={() => void importarNavegador()}>Importarlos</button>
            <button type="button" className="config-delete" onClick={descartarNavegador}>No, gracias</button>
          </div>
        )}

        {vista === 'resumen' && (
          <Resumen
            estado={estado}
            seleccionado={estado.miembros.some((m) => m.id === seleccionado) ? seleccionado : 'todos'}
            onSeleccionar={setSeleccionado}
            onMarcar={(t) => void marcar(t)}
            onReiniciar={reiniciar}
            onDesayuno={(m, o, fecha) => void desayuno(m, o, fecha)}
            onCanjear={canjear}
            onSemana={cambiarSemana}
            onNavegar={(destino) => { if (destino === 'config') void abrirConfig(); else setVista(destino); }}
            onPinAdulto={() => { if (!estadoRef.current?.adulto) void pedirPin('Escribe el PIN de adulto para activar el modo adulto.'); }}
            recibidoEn={recibidoEn}
            onEditarMeta={editarMeta}
            onCanjearMeta={canjearMeta}
            onRush={(a) => void accionRush(a)}
            onEditarRush={editarRush}
            onPedirEditarRush={pedirEditarRush}
            onAjusteManual={() => {
              void (async () => {
                if (estadoRef.current?.adulto || (await desbloquearAdulto())) setVista('historial');
              })();
            }}
          />
        )}
        {vista === 'menu' && (
          <MenuSemanal hoy={estado.hoy} revision={estado.revision} conAdulto={conAdulto} onError={avisarError}
            onIrCompra={(semana) => { setSemanaCompra(semana); setVista('compra'); }} />
        )}
        {vista === 'compra' && <ListaCompra hoy={estado.hoy} revision={estado.revision} semanaInicial={semanaCompra} onError={avisarError} />}
        {vista === 'historial' && <Historial estado={estado} conAdulto={conAdulto} desbloquearAdulto={desbloquearAdulto} />}
        {vista === 'config' && (
          <div className="page-content config-page">
            {estado.adulto ? (
              <ControlCenter
                estado={estado}
                conAdulto={conAdulto}
                onSalirAdulto={() => void salirAdulto()}
                datosAntiguos={datosAntiguos}
                onImportarNavegador={() => void importarNavegador()}
                onDescartarNavegador={descartarNavegador}
              />
            ) : (
              <section className="config-card locked">
                <h1>🔒 Config bloqueada</h1>
                <p>La sesión de adulto ha caducado.</p>
                <button type="button" className="config-add" onClick={() => void abrirConfig()}>Escribir PIN</button>
              </section>
            )}
          </div>
        )}
      </div>

      <PinDialog abierto={pin !== null} motivo={pin?.motivo ?? ''} onCancelar={() => cerrarPin(false)} onPin={comprobarPin} />
    </main>
  );
}
