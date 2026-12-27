import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, type DocumentType, type MyDocument, type SignedDocument, type SignInput } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { missingText } from '../../documents';
import { errorMessage } from '../../errorMessage';
import { useLoad } from '../../hooks';
import { formatManilaDateTime } from '../../time';
import { SignForm, type Signer } from './SignForm';

/** Refusals after which the document on screen is out of date. */
const OUTDATED = ['VERSION_CHANGED', 'ALREADY_SIGNED', 'DETAILS_MISSING'];

interface Notice {
  type: DocumentType;
  title: string;
  /** "signed", or the code of the refusal. */
  outcome: string;
}

function noticeText({ title, outcome }: Notice, doc?: MyDocument): string {
  if (outcome === 'signed') return `${title}: signed.`;
  // For example signed on another phone, or by an earlier try that got no answer.
  if (outcome === 'ALREADY_SIGNED' || doc?.status === 'signed') return `${title}: you already signed this.`;
  return `${title}: ${errorMessage(new ApiError(409, outcome, ''))}`;
}

function DocumentState({ doc }: { doc: MyDocument }) {
  if (doc.status === 'to_sign') return <span className="badge open">To sign</span>;
  return (
    <span>
      <span className="badge">Signed</span> {doc.signedAt && formatManilaDateTime(doc.signedAt)}
    </span>
  );
}

function SignedCopies({ copies }: { copies: ReturnType<typeof useLoad<SignedDocument[]>> }) {
  const newestFirst = [...(copies.data ?? [])].sort((a, b) => Date.parse(b.signedAt) - Date.parse(a.signedAt));
  return (
    <section className="card" aria-label="My signed copies">
      <h2>My signed copies</h2>
      <ErrorText>{copies.error}</ErrorText>
      {copies.error && (
        <button type="button" onClick={() => void copies.reload()}>
          Try again
        </button>
      )}
      {copies.loading && !copies.data && <p className="muted">Loading signed copies…</p>}
      {copies.data?.length === 0 && <p className="muted">You have not signed anything yet.</p>}
      <ul className="people">
        {newestFirst.map((c) => (
          <li key={c.id}>
            <Link className="textlink" to={`/staff/documents/signed/${encodeURIComponent(c.id)}`}>
              {c.title}, version {c.version}
            </Link>
            <span className="muted">{formatManilaDateTime(c.signedAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MyDocumentsPage() {
  const { api } = useAuth();
  const docs = useLoad(api.myDocuments);
  const copies = useLoad(api.mySignatures);
  const [chosen, setChosen] = useState<DocumentType | null>(null);
  /** Kept between documents, so it is typed once. */
  const [signer, setSigner] = useState<Signer>({ fullName: '', address: '' });
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Goes up when a document must be read and signed afresh: the tick and signature are cleared. */
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // The confirm button is far below the text. This brings the reader back to the top.
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  const published = docs.data?.filter((d) => d.status !== 'unpublished') ?? [];
  const toSign = published.filter((d) => d.status === 'to_sign');
  const current = toSign.find((d) => d.type === chosen) ?? toSign.find((d) => d.missing.length === 0) ?? toSign[0];

  async function sign(doc: MyDocument, input: SignInput) {
    setNotice(null);
    setSending(true);
    let outcome = 'signed';
    try {
      await api.signDocument(doc.type, input).catch((err: unknown) => {
        if (!(err instanceof ApiError) || !OUTDATED.includes(err.code)) throw err;
        outcome = err.code;
      });
      await Promise.all([docs.reload(), copies.reload()]);
    } finally {
      setSending(false);
    }
    // After a change, stay on this document. After signing, go on to the next one.
    setChosen(outcome === 'signed' || outcome === 'ALREADY_SIGNED' ? null : doc.type);
    setAttempt((n) => n + 1);
    setNotice({ type: doc.type, title: doc.title, outcome });
  }

  return (
    <>
      <h1>My documents</h1>
      {notice && (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role={notice.outcome === 'signed' ? 'status' : 'alert'}
          className={notice.outcome === 'signed' ? undefined : 'notice'}
        >
          {noticeText(notice, docs.data?.find((d) => d.type === notice.type))}
        </p>
      )}
      <ErrorText>{docs.error}</ErrorText>
      {docs.error && (
        <button type="button" onClick={() => void docs.reload()}>
          Try again
        </button>
      )}
      {docs.loading && !docs.data && <p className="muted">Loading documents…</p>}
      {/* After a failed reload the text here may be old, so it is not offered for signing. */}
      {docs.data && !docs.error && (
        <>
          <section className="card" aria-label="Documents">
            {published.length === 0 ? (
              <p className="muted">There is nothing to sign.</p>
            ) : (
              <>
                {toSign.length > 0 && <p>Read and sign each document below. You may not be able to clock in until everything is signed.</p>}
                <ul className="people">
                  {published.map((d) => (
                    <li key={d.type}>
                      <strong>{d.title}</strong>
                      <DocumentState doc={d} />
                      {d.status === 'to_sign' && d !== current && (
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => {
                            setNotice(null);
                            setChosen(d.type);
                          }}
                        >
                          Read {d.title}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          {current && (
            <section className="card" aria-label={current.title}>
              <h2>{current.title}</h2>
              <p className="muted">Version {current.version}</p>
              <p className="doc-text">{current.text}</p>
              {current.missing.length > 0 ? (
                <p className="notice">
                  You cannot sign this yet. Not set yet: {missingText(current.missing)}. Ask the owner to complete your
                  details, then open this page again.
                </p>
              ) : (
                <SignForm
                  key={`${current.type}-${attempt}`}
                  doc={current}
                  signer={signer}
                  onSigner={setSigner}
                  onSign={(input) => sign(current, input)}
                />
              )}
            </section>
          )}
        </>
      )}
      <SignedCopies copies={copies} />
    </>
  );
}
