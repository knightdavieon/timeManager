import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { useLoad } from '../../hooks';
import { PERSONAL_FIELDS } from '../../personal';

export function MyDetailsPage() {
  const { api } = useAuth();
  const { data, error, loading, reload } = useLoad(api.myPersonal);
  return (
    <>
      <h1>My details</h1>
      <section className="card" aria-label="My details">
        <p className="muted">Only you and the owners can see these. Ask an owner to correct them.</p>
        <ErrorText>{error}</ErrorText>
        {error && (
          <button type="button" onClick={() => void reload()}>
            Try again
          </button>
        )}
        {loading && !data && <p className="muted">Loading your details…</p>}
        {data && (
          <dl className="lines">
            {PERSONAL_FIELDS.map(({ key, label }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd className="request-text">{data[key] ?? 'Not set'}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </>
  );
}
