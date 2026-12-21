import { useAuth } from '../auth/AuthContext';
import { Layout } from './Layout';

export function StaffHome() {
  const { user } = useAuth();
  return (
    <Layout title="My home">
      <h1>Hi, {user?.name}</h1>
      <section className="card">
        <p>Clock in and out on the cafe kiosk tablet.</p>
        <p className="muted">Coming next: my shifts, my hours, change my password.</p>
      </section>
    </Layout>
  );
}
