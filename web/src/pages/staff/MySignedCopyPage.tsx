import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { SignedCopy } from '../../components/SignedCopy';
import { useLoad } from '../../hooks';

export function MySignedCopyPage() {
  const { api } = useAuth();
  const { id } = useParams();
  const { data, error, loading, reload } = useLoad(api.mySignatures);
  const copy = data?.find((c) => c.id === id);
  return (
    <>
      <Link className="textlink no-print" to="/staff/documents">
        Back to my documents
      </Link>
      <h1 className="no-print">Signed copy</h1>
      <ErrorText>{error}</ErrorText>
      {error && (
        <button type="button" onClick={() => void reload()}>
          Try again
        </button>
      )}
      {loading && !data && <p className="muted">Loading your signed copy…</p>}
      {data && !copy && <p className="muted">This signed copy was not found. Go back and choose one from the list.</p>}
      {copy && <SignedCopy copy={copy} />}
    </>
  );
}
