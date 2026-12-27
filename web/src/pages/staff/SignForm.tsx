import { useState, type FormEvent } from 'react';
import { ApiError, type MyDocument, type SignInput } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { SignaturePad } from '../../components/SignaturePad';
import { errorMessage } from '../../errorMessage';
import { useAction } from '../../hooks';
import { MAX_SIGNATURE_BYTES } from '../../limits';

export interface Signer {
  fullName: string;
  address: string;
}

/** The server may or may not have saved it. */
const isUnclear = (err: unknown) =>
  !(err instanceof ApiError) || err.code === 'NETWORK_ERROR' || err.code === 'HTTP_ERROR' || err.status >= 500;

function signError(err: unknown): string {
  if (isUnclear(err)) {
    return 'The server did not confirm your signature. Check your connection, then tap Confirm and sign again. It is never saved twice.';
  }
  if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
    return 'Your signature was not accepted and nothing was saved. Check your name and address, clear the signature, draw it again and confirm.';
  }
  return errorMessage(err);
}

interface Props {
  doc: MyDocument;
  signer: Signer;
  onSigner: (signer: Signer) => void;
  /** Throws when it was not signed and this form should say so. */
  onSign: (input: SignInput) => Promise<void>;
}

/** Name, address, tick and signature for one document. Nothing here is stored on the device. */
export function SignForm({ doc, signer, onSigner, onSign }: Props) {
  const [agreed, setAgreed] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(0);
  const { busy, error, setError, run } = useAction(signError);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const fullName = signer.fullName.trim();
    const address = signer.address.trim();
    const missing = [
      !fullName && 'type your full name',
      !address && 'type your address',
      !agreed && 'tick “I agree”',
      !signature && 'draw your signature',
    ].filter(Boolean);
    if (missing.length || !signature) {
      setError(`Not sent yet. Please ${missing.join(', ')}.`);
      return;
    }
    if ((signature.length * 3) / 4 > MAX_SIGNATURE_BYTES) {
      setError('Not sent yet. The signature picture is too large. Clear it and draw a simpler one.');
      return;
    }
    void run(() => onSign({ version: doc.version, revision: doc.revision, fullName, address, signature }));
  }

  return (
    <form className="stack" aria-label={`Sign ${doc.title}`} onSubmit={submit} noValidate>
      <h3>Sign this document</h3>
      <label>
        Full name
        <input
          autoComplete="name"
          value={signer.fullName}
          disabled={busy}
          onChange={(e) => onSigner({ ...signer, fullName: e.target.value })}
        />
      </label>
      <label>
        Address
        <textarea
          rows={2}
          autoComplete="street-address"
          value={signer.address}
          disabled={busy}
          onChange={(e) => onSigner({ ...signer, address: e.target.value })}
        />
      </label>
      <label className="tick">
        <input type="checkbox" checked={agreed} disabled={busy} onChange={(e) => setAgreed(e.target.checked)} />I agree
      </label>
      <div>
        <p className="muted">Draw your signature in the box with your finger.</p>
        <SignaturePad key={drawing} disabled={busy} onChange={setSignature} />
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setSignature(null);
          setDrawing(drawing + 1);
        }}
      >
        Clear signature
      </button>
      <ErrorText>{error}</ErrorText>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Sending…' : 'Confirm and sign'}
      </button>
    </form>
  );
}
