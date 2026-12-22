import { Navigate, Route, Routes } from 'react-router-dom';
import type { Transport } from './api/transport';
import { AuthProvider, homePathFor, useAuth } from './auth/AuthContext';
import { RequireRole } from './auth/RequireRole';
import { KioskPage } from './kiosk/KioskPage';
import { LoginPage } from './pages/LoginPage';
import { OwnerDashboard } from './pages/OwnerDashboard';
import { StaffHome } from './pages/StaffHome';

function HomeRedirect() {
  const { status, user } = useAuth();
  if (status === 'loading') return <p className="muted center">Loading…</p>;
  return <Navigate to={user ? homePathFor(user.role) : '/login'} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/owner/*"
        element={
          <RequireRole role="owner">
            <OwnerDashboard />
          </RequireRole>
        }
      />
      <Route
        path="/staff/*"
        element={
          <RequireRole role="staff">
            <StaffHome />
          </RequireRole>
        }
      />
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}

export function App({ transport }: { transport: Transport }) {
  return (
    <Routes>
      {/* The kiosk stays outside AuthProvider so it never touches a staff/owner session. */}
      <Route path="/kiosk" element={<KioskPage transport={transport} />} />
      <Route
        path="*"
        element={
          <AuthProvider transport={transport}>
            <AppRoutes />
          </AuthProvider>
        }
      />
    </Routes>
  );
}
