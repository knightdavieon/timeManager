import { useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { Icon } from '../../components/Icon';
import { SignedCopy } from '../../components/SignedCopy';
import { useLoad } from '../../hooks';

export function SignedCopyPage() {
  const { api } = useAuth();
  const { staffId = '', id } = useParams();
  const { data, error, loading, reload } = useLoad(useCallback(() => api.listSignatures(staffId), [api, staffId]));
  const copy = data?.find((c) => c.id === id);
  return (
    <>
      <div className="no-print">
        <Link className="textlink" to="/owner/documents">
          Back to documents
        </Link>
        <h1>Signed copy</h1>
        <div className="toolbar">
          <button type="button" className="primary" disabled={!copy} onClick={() => window.print()}>
            <Icon name="print" size={20} />
            Print or save as PDF
          </button>
          <span className="muted">To save a PDF, choose it as the printer in the next window.</span>
        </div>
        <ErrorText>{error}</ErrorText>
        {error && (
          <button type="button" onClick={() => void reload()}>
            Try again
          </button>
        )}
        {loading && !data && <p className="muted">Loading the signed copy…</p>}
        {data && !copy && <p className="muted">This signed copy was not found. Go back and choose one from the list.</p>}
      </div>
      {copy && <SignedCopy copy={copy} cafeLine />}
    </>
  );
}
