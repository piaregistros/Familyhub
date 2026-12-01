import { useEffect, useRef, useState, type FormEvent } from 'react';

interface Props {
  abierto: boolean;
  motivo: string;
  onCancelar: () => void;
  onPin: (pin: string) => Promise<string | null>; // devuelve un mensaje de error o null si ha ido bien
}

export default function PinDialog({ abierto, motivo, onCancelar, onPin }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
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

  return (
    <dialog ref={dialogo} className="pin-dialog" aria-labelledby="pin-title" onCancel={(e) => { e.preventDefault(); onCancelar(); }}>
      <form onSubmit={enviar}>
        <span className="pin-lock" aria-hidden="true">🔒</span>
        <h2 id="pin-title">PIN de adulto</h2>
        <p>{motivo}</p>
        <label className="config-field pin-field">
          <span>PIN</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]*"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            autoFocus
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'pin-error' : undefined}
          />
        </label>
        {error && <p className="pin-error" id="pin-error" role="alert">{error}</p>}
        <div className="pin-actions">
          <button type="button" className="config-delete" onClick={onCancelar}>Cancelar</button>
          <button type="submit" className="config-add" disabled={enviando || pin.length < 4}>{enviando ? 'Comprobando…' : 'Entrar'}</button>
        </div>
      </form>
    </dialog>
  );
}
