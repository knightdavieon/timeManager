import { useState } from 'react';
import { ApiError, type OwnerDocument } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { DOCUMENT_NAMES, FILL_INS, unfilledBrackets, unknownFillIns } from '../../documents';
import { errorMessage } from '../../errorMessage';
import { useAction } from '../../hooks';
import { formatManilaDateTime } from '../../time';

function publishError(err: unknown): string {
  // The server's message names the bracket or fill-in it refused.
  if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') return `Not published. ${err.message}`;
  if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.code !== 'HTTP_ERROR') {
    return `Not published. ${errorMessage(err)}`;
  }
  return 'The server did not confirm this, so it may or may not be published. Your text is still here. Check your connection and the version shown for this document. If the version did not go up, publish again.';
}

/** Edits one document. The typed text lives only on this screen until it is published. */
export function DocumentEditor({ doc, onPublished }: { doc: OwnerDocument; onPublished: () => void }) {
  const { api } = useAuth();
  const [title, setTitle] = useState(doc.title);
  const [text, setText] = useState(doc.text);
  const [requireResign, setRequireResign] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction(publishError);
  const name = DOCUMENT_NAMES[doc.type] ?? doc.title;
  const published = doc.version > 0;
  const all = `${title}\n${text}`;
  const brackets = unfilledBrackets(all);

  function problem(): string | null {
    if (!title.trim() || !text.trim()) return 'Not published. Enter a title and the text.';
    if (brackets.length) return `Not published. Fill in these brackets first: ${brackets.join(', ')}`;
    const unknown = unknownFillIns(all);
    if (unknown.length) {
      return `Not published. The app does not know ${unknown.join(', ')}. Remove it, or use one from the list of fill-ins.`;
    }
    return null;
  }

  function check(): boolean {
    setDone(null);
    const found = problem();
    setError(found);
    return !found;
  }

  function publish() {
    if (!check()) return;
    void run(async () => {
      try {
        const saved = await api.publishDocument(doc.type, { title, text, requireResign });
        setRequireResign(false);
        setDone(`${name} is published as version ${saved.version}.`);
      } finally {
        // Also after an unclear answer, so the version shown is the real one. The typed text stays.
        onPublished();
      }
    });
  }

  const question = [
    `Publish ${name}?`,
    'Once both documents are published, staff who have not signed cannot clock in. Clocking out always works.',
    published &&
      (requireResign
        ? 'Everyone must sign this new version before their next clock in.'
        : 'People who already signed do not need to sign again.'),
    'A published document cannot be taken back.',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className="card" aria-label={name}>
      <div className="section-head">
        <h2>{name}</h2>
        {published ? (
          <span className="badge">
            Version {doc.version}
            {doc.publishedAt && `, published ${formatManilaDateTime(doc.publishedAt)}`}
          </span>
        ) : (
          <span className="badge open">Not published</span>
        )}
      </div>
      <div className="stack">
        <label>
          Title
          <input value={title} disabled={busy} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Text
          <textarea rows={18} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
        </label>
        <p className="muted">
          The app fills these in for each person:{' '}
          {Object.entries(FILL_INS)
            .map(([code, meaning]) => `${code} (${meaning})`)
            .join(', ')}
          . The text is shown exactly as typed.
        </p>
        {brackets.length > 0 && (
          <div className="notice" role="group" aria-label={`Brackets to fill in for ${name}`}>
            <strong>Fill in these brackets before publishing:</strong>
            <ul>
              {brackets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        )}
        {published && (
          <label className="tick">
            <input
              type="checkbox"
              checked={requireResign}
              disabled={busy}
              onChange={(e) => setRequireResign(e.target.checked)}
            />
            Ask staff who already signed to sign again
          </label>
        )}
        <p className="muted">Changes are not saved until you publish. Leaving this page loses them.</p>
        <ErrorText>{error}</ErrorText>
        {done && <p role="status">{done}</p>}
        <ConfirmAction
          label={`Publish ${name}`}
          tone="normal"
          question={question}
          confirmLabel="Yes, publish"
          disabled={busy}
          onAsk={check}
          onConfirm={publish}
        />
      </div>
    </section>
  );
}
