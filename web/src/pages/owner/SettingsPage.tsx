import { useRef, useState, type FormEvent } from 'react';
import type { LogoType } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useLogo } from '../../branding/Logo';
import { readDataUrl } from '../../branding/readDataUrl';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks';
import { MAX_LOGO_BYTES } from '../../limits';

const LOGO_TYPES: readonly string[] = ['image/png', 'image/jpeg'] satisfies LogoType[];

function fileProblem(file: File): string | null {
  if (!LOGO_TYPES.includes(file.type)) return 'The logo must be a PNG or JPEG image. Choose a different file.';
  if (file.size > MAX_LOGO_BYTES) return 'That image is over 1 MB. Choose a smaller one.';
  return null;
}

export function SettingsPage() {
  const { api } = useAuth();
  const { logo, reload, onBroken } = useLogo();
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, setError, run } = useAction();
  const hasLogo = logo.status === 'ready' || logo.status === 'failed';

  function choose(next: File | null) {
    const problem = next && fileProblem(next);
    setMessage(null);
    setError(problem);
    setFile(problem ? null : next);
  }

  async function save(action: () => Promise<unknown>, done: string) {
    setMessage(null);
    if (!(await run(action))) return;
    setFile(null);
    if (input.current) input.current.value = '';
    setMessage(done);
    await reload();
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Choose a PNG or JPEG image, up to 1 MB.');
      return;
    }
    void save(async () => {
      const url = await readDataUrl(file);
      await api.setLogo({ contentType: file.type as LogoType, data: url.slice(url.indexOf(',') + 1) });
    }, 'Logo saved.');
  }

  return (
    <>
      <h1>Settings</h1>
      <form className="card" aria-label="Logo" onSubmit={onSubmit} noValidate>
        <h2>Logo</h2>
        <p className="muted">
          Shown on the login page, the kiosk tablet and at the top of every page. A tablet that is already open shows a
          new logo after its page is reloaded.
        </p>
        {logo.status === 'ready' && (
          <img className="logo-preview" src={logo.src} alt="Current logo" onError={onBroken} />
        )}
        {logo.status === 'none' && <p>No logo yet. Only the app name is shown.</p>}
        {logo.status === 'failed' && <p>The logo could not be loaded. Only the app name is shown.</p>}
        <div className="fields">
          <label>
            Image file (PNG or JPEG, up to 1 MB)
            <input
              ref={input}
              type="file"
              accept={LOGO_TYPES.join(',')}
              disabled={busy}
              onChange={(e) => choose(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <ErrorText>{error}</ErrorText>
        {message && <p role="status">{message}</p>}
        <div className="toolbar">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : hasLogo ? 'Replace logo' : 'Upload logo'}
          </button>
          {hasLogo && (
            <ConfirmAction
              label="Remove logo"
              question="Remove the logo? Only the app name will be shown."
              confirmLabel="Yes, remove"
              disabled={busy}
              onConfirm={() => void save(api.removeLogo, 'Logo removed.')}
            />
          )}
        </div>
      </form>
    </>
  );
}
