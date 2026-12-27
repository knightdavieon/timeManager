import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SignatureStatus } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { DataTable } from '../../components/DataTable';
import { ErrorText } from '../../components/ErrorText';
import { DOCUMENT_NAMES } from '../../documents';
import { useLoad } from '../../hooks';
import { formatManilaDateTime } from '../../time';
import { DocumentEditor } from './DocumentEditor';

function LoadProblem({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {error && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </>
  );
}

function StatusRow({ row }: { row: SignatureStatus }) {
  const last = row.signedAt && `Version ${row.version}, ${formatManilaDateTime(row.signedAt)}`;
  return (
    <tr role="row">
      <td role="cell">{row.staffName}</td>
      <td role="cell">{DOCUMENT_NAMES[row.type] ?? row.type}</td>
      <td role="cell">
        {row.status === 'signed' ? (
          <span className="badge">Signed</span>
        ) : (
          <span className="badge open">Needs to sign</span>
        )}
        {last && (
          <span className="entry-note">
            {row.status !== 'signed' && 'Signed before: '}
            {last}
          </span>
        )}
      </td>
    </tr>
  );
}

function PersonCopies({ staffId }: { staffId: string }) {
  const { api } = useAuth();
  const copies = useLoad(useCallback(() => api.listSignatures(staffId), [api, staffId]));
  const newestFirst = [...(copies.data ?? [])].sort((a, b) => Date.parse(b.signedAt) - Date.parse(a.signedAt));
  return (
    <>
      <LoadProblem error={copies.error} onRetry={() => void copies.reload()} />
      {copies.loading && !copies.data && <p className="muted">Loading signed copies…</p>}
      {copies.data?.length === 0 && <p className="muted">This person has not signed anything yet.</p>}
      <ul className="people">
        {newestFirst.map((c) => (
          <li key={c.id}>
            <Link
              className="textlink"
              to={`/owner/documents/signed/${encodeURIComponent(staffId)}/${encodeURIComponent(c.id)}`}
            >
              {c.title}, version {c.version}
            </Link>
            <span className="muted">{formatManilaDateTime(c.signedAt)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Any staff member, also inactive ones, whose records are kept. */
function SignedCopies() {
  const { api } = useAuth();
  const staff = useLoad(api.listStaff);
  const [staffId, setStaffId] = useState('');
  return (
    <section className="card" aria-label="Signed copies">
      <h2>Signed copies</h2>
      <LoadProblem error={staff.error} onRetry={() => void staff.reload()} />
      <div className="fields">
        <label>
          Staff member
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">Choose a person</option>
            {staff.data
              ?.filter((s) => s.role === 'staff')
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.active ? '' : ' (inactive)'}
                </option>
              ))}
          </select>
        </label>
      </div>
      {staffId && <PersonCopies key={staffId} staffId={staffId} />}
    </section>
  );
}

export function DocumentsPage() {
  const { api } = useAuth();
  const docs = useLoad(api.listDocuments);
  const status = useLoad(api.signatureStatus);

  return (
    <>
      <h1>Documents</h1>
      <section className="card" aria-label="Who has signed">
        <h2>Who has signed</h2>
        <LoadProblem error={status.error} onRetry={() => void status.reload()} />
        {status.loading && !status.data && <p className="muted">Loading the list…</p>}
        {/* An old list next to an error could be wrong, so it is hidden. */}
        {status.data && !status.error && status.data.length === 0 && (
          <p className="muted">Nobody to show yet. Active staff are listed here once a document is published.</p>
        )}
        {status.data && !status.error && status.data.length > 0 && (
          <DataTable label="Who has signed" heads={['Name', 'Document', 'Status']}>
            {status.data.map((row) => (
              <StatusRow key={`${row.staffId} ${row.type}`} row={row} />
            ))}
          </DataTable>
        )}
      </section>
      <SignedCopies />
      <LoadProblem error={docs.error} onRetry={() => void docs.reload()} />
      {docs.loading && !docs.data && <p className="muted">Loading documents…</p>}
      {docs.data?.map((doc) => (
        <DocumentEditor
          key={doc.type}
          doc={doc}
          onPublished={() => {
            void docs.reload();
            void status.reload();
          }}
        />
      ))}
    </>
  );
}
