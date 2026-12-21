import { useEffect, useState } from 'react';
import type { User } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Layout } from './Layout';

export function OwnerDashboard() {
  const { api, user } = useAuth();
  const [staff, setStaff] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listStaff()
      .then((list) => !cancelled && setStaff(list))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [api]);

  return (
    <Layout title="Owner dashboard">
      <h1>Owner dashboard</h1>
      <p>Welcome, {user?.name}.</p>

      <section className="card">
        <h2>Staff</h2>
        {error && <p className="error">{error}</p>}
        {!staff && !error && <p className="muted">Loading staff…</p>}
        {staff && (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{s.email}</td>
                  <td>{s.role}</td>
                  <td>{s.active ? 'Active' : 'Inactive'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card muted">
        Coming next: shift calendar, timesheets, kiosk devices, staff management.
      </section>
    </Layout>
  );
}
