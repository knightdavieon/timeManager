import { Navigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { useLoad } from '../../hooks';

/** Where staff land: their documents while there is something to sign, otherwise their shifts. */
export function StaffHome() {
  const { api } = useAuth();
  const { data, loading } = useLoad(api.myDocuments);
  if (loading) return <p className="muted">Loading…</p>;
  // If this could not be checked, shifts and hours must still open. Documents stays in the menu.
  const toSign = Array.isArray(data) && data.some((d) => d.status === 'to_sign');
  return <Navigate to={toSign ? '/staff/documents' : '/staff/shifts'} replace />;
}
