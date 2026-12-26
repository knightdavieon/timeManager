import { Navigate, Route, Routes } from 'react-router-dom';
import type { Transport } from './api/transport';
import { AuthProvider, homePathFor, useAuth } from './auth/AuthContext';
import { RequireRole } from './auth/RequireRole';
import { LogoProvider } from './branding/Logo';
import { KioskPage } from './kiosk/KioskPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { LoginPage } from './pages/LoginPage';
import { Layout, type NavItem } from './pages/Layout';
import { BulkShiftsPage } from './pages/owner/BulkShiftsPage';
import { DevicesPage } from './pages/owner/DevicesPage';
import { PayrollPage } from './pages/owner/PayrollPage';
import { PaySettingsPage } from './pages/owner/PaySettingsPage';
import { PunchIssuesPage } from './pages/owner/PunchIssuesPage';
import { RequestsPage } from './pages/owner/RequestsPage';
import { SettingsPage } from './pages/owner/SettingsPage';
import { ShiftsPage } from './pages/owner/ShiftsPage';
import { StaffPage } from './pages/owner/StaffPage';
import { TimesheetPage } from './pages/owner/TimesheetPage';
import { MyHoursPage } from './pages/staff/MyHoursPage';
import { MyShiftsPage } from './pages/staff/MyShiftsPage';

const OWNER_NAV: NavItem[] = [
  { to: '/owner/shifts', label: 'Shifts' },
  { to: '/owner/bulk-shifts', label: 'Bulk shifts' },
  { to: '/owner/timesheet', label: 'Timesheet' },
  { to: '/owner/punch-issues', label: 'Punch issues' },
  { to: '/owner/requests', label: 'Requests' },
  { to: '/owner/payroll', label: 'Payroll' },
  { to: '/owner/pay-settings', label: 'Pay settings' },
  { to: '/owner/staff', label: 'Staff' },
  { to: '/owner/devices', label: 'Devices' },
  { to: '/owner/settings', label: 'Settings' },
  { to: '/owner/password', label: 'Change password' },
];

const STAFF_NAV: NavItem[] = [
  { to: '/staff/shifts', label: 'My shifts' },
  { to: '/staff/hours', label: 'My hours' },
  { to: '/staff/password', label: 'Change password' },
];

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
        path="/owner"
        element={
          <RequireRole role="owner">
            <Layout nav={OWNER_NAV} />
          </RequireRole>
        }
      >
        <Route path="shifts" element={<ShiftsPage />} />
        <Route path="bulk-shifts" element={<BulkShiftsPage />} />
        <Route path="timesheet" element={<TimesheetPage />} />
        <Route path="punch-issues" element={<PunchIssuesPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="payroll" element={<PayrollPage />} />
        <Route path="pay-settings" element={<PaySettingsPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="devices" element={<DevicesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="password" element={<ChangePasswordPage />} />
        <Route index element={<Navigate to="/owner/shifts" replace />} />
        <Route path="*" element={<Navigate to="/owner/shifts" replace />} />
      </Route>
      <Route
        path="/staff"
        element={
          <RequireRole role="staff">
            <Layout nav={STAFF_NAV} />
          </RequireRole>
        }
      >
        <Route path="shifts" element={<MyShiftsPage />} />
        <Route path="hours" element={<MyHoursPage />} />
        <Route path="password" element={<ChangePasswordPage />} />
        <Route index element={<Navigate to="/staff/shifts" replace />} />
        <Route path="*" element={<Navigate to="/staff/shifts" replace />} />
      </Route>
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}

export function App({ transport }: { transport: Transport }) {
  return (
    <LogoProvider transport={transport}>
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
    </LogoProvider>
  );
}
