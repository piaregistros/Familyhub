import { useEffect, useRef, useState, type FormEvent } from 'react';

interface Props {
  abierto: boolean;
  motivo: string;
  onCancelar: () => void;
  onPin: (pin: string) => Promise<string | null>; // devuelve un mensaje de error o null si ha ido bien
}

const MAX_PIN = 8;
const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'limpiar', '0', 'borrar'] as const;

export default function PinDialog({ abierto, motivo, onCancelar, onPin }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (abierto && !d.open) {
      setPin('');
      setError('');
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!abierto && d.open) {
      d.close();
    }
  }, [abierto]);

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (!pin.trim()) return;
    setEnviando(true);
    const fallo = await onPin(pin.trim());
    setEnviando(false);
    if (fallo) {
      setError(fallo);
      setPin('');
    }
  };

  // Teclado táctil: escribe en el mismo estado que el <input>, que sigue funcionando con teclado físico.
  const pulsar = (tecla: (typeof TECLAS)[number]) => {
    if (enviando) return;
    setError('');
    if (tecla === 'limpiar') setPin('');
    else if (tecla === 'borrar') setPin((p) => p.slice(0, -1));
    else setPin((p) => (p.length < MAX_PIN ? p + tecla : p));
    campo.current?.focus({ preventScroll: true });
  };

  return (
    <dialog ref={dialogo} className="pin-dialog" aria-labelledby="pin-title" onCancel={(e) => { e.preventDefault(); onCancelar(); }}>
      <form onSubmit={enviar}>
        <span className="pin-lock" aria-hidden="true">🔒</span>
        <h2 id="pin-title">PIN de adulto</h2>
        <p>{motivo}</p>
        <label className="config-field pin-field">
          <span>PIN</span>
          <input
            ref={campo}
            type="password"
            inputMode="none"
            autoComplete="off"
            pattern="[0-9]*"
            maxLength={MAX_PIN}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            autoFocus
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'pin-error' : undefined}
          />
        </label>
        <div className="pin-keypad" role="group" aria-label="Teclado numérico">
          {TECLAS.map((tecla) => (
            tecla === 'limpiar' ? (
              <button key={tecla} type="button" className="pin-key pin-key-alt" onClick={() => pulsar(tecla)} aria-label="Limpiar PIN" disabled={enviando || pin.length === 0}>Limpiar</button>
            ) : tecla === 'borrar' ? (
              <button key={tecla} type="button" className="pin-key pin-key-alt" onClick={() => pulsar(tecla)} aria-label="Borrar el último dígito" disabled={enviando || pin.length === 0}>⌫</button>
            ) : (
              <button key={tecla} type="button" className="pin-key" onClick={() => pulsar(tecla)} aria-label={`Dígito ${tecla}`} disabled={enviando}>{tecla}</button>
            )
          ))}
        </div>
        {error && <p className="pin-error" id="pin-error" role="alert">{error}</p>}
        <div className="pin-actions">
          <button type="button" className="config-delete" onClick={onCancelar}>Cancelar</button>
          <button type="submit" className="config-add" disabled={enviando || pin.length < 4}>{enviando ? 'Comprobando…' : 'Entrar'}</button>
        </div>
      </form>
    </dialog>
  );
}
