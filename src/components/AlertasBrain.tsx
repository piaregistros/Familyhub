import { formatoCorto } from '../lib/fechas';
import {
  etiquetaTipo,
  etiquetaUrgencia,
  mostrarEnPantalla,
  mostrarEnResumen,
  textoPlazo,
  type AlertasBrain,
} from '../lib/alertasBrain';

function fechaCorta(fecha?: string): string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return '';
  try {
    return formatoCorto(fecha);
  } catch {
    return fecha;
  }
}

export function TarjetaAlertasBrain({ datos, variante }: { datos: AlertasBrain | null; variante: 'resumen' | 'pantalla' }) {
  if (variante === 'pantalla') {
    if (!mostrarEnPantalla(datos) || !datos) return null;
    return (
      <aside className="pantalla-brain" aria-label="Próximos vencimientos y garantías">
        <h2>Próximos vencimientos y garantías</h2>
        <ul>
          {datos.items.slice(0, 4).map((item, i) => (
            <li key={item.document_id ?? `${item.titulo}-${i}`}>
              <span className={`brain-urgencia brain-urgencia-${item.urgencia}`}>{etiquetaUrgencia(item.urgencia)}</span>
              <span className="brain-titulo">{item.titulo}</span>
              <small>{etiquetaTipo(item.tipo)} · {textoPlazo(item.dias_restantes)}</small>
            </li>
          ))}
        </ul>
      </aside>
    );
  }

  if (!mostrarEnResumen(datos) || !datos) return null;

  return (
    <section className="panel brain-alertas" aria-labelledby="brain-alertas-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">BRAIN</p>
          <h2 id="brain-alertas-title">Próximos vencimientos y garantías</h2>
        </div>
        {datos.disponible && <span className="count-badge">{datos.items.length}</span>}
      </div>
      {!datos.disponible ? (
        <p className="brain-aviso">Brain no está disponible ahora. Family Hub sigue funcionando.</p>
      ) : datos.items.length === 0 ? (
        <p className="brain-aviso">No hay vencimientos ni garantías en los próximos 30 días.</p>
      ) : (
        <ul className="brain-lista">
          {datos.items.map((item, i) => (
            <li key={item.document_id ?? `${item.titulo}-${i}`}>
              <span className={`brain-urgencia brain-urgencia-${item.urgencia}`}>{etiquetaUrgencia(item.urgencia)}</span>
              <div>
                <strong>{item.titulo}</strong>
                <small>
                  {etiquetaTipo(item.tipo)}
                  {item.fecha ? ` · ${fechaCorta(item.fecha)}` : ''}
                  {' · '}
                  {textoPlazo(item.dias_restantes)}
                </small>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
