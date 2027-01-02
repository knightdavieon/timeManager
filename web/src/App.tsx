import { Navigate, Route, Routes } from 'react-router-dom';
import type { Transport } from './api/transport';
import { AuthProvider, homePathFor, useAuth } from './auth/AuthContext';
import { RequireRole } from './auth/RequireRole';
import { LogoProvider } from './branding/Logo';
import { KioskPage } from './kiosk/KioskPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { LoginPage } from './pages/LoginPage';
import { Layout, type NavGroup } from './pages/Layout';
import { BulkShiftsPage } from './pages/owner/BulkShiftsPage';
import { DashboardPage } from './pages/owner/DashboardPage';
import { DevicesPage } from './pages/owner/DevicesPage';
import { DocumentsPage } from './pages/owner/DocumentsPage';
import { LocksPage } from './pages/owner/LocksPage';
import { NewEmployeesPage } from './pages/owner/NewEmployeesPage';
import { OwnersPage } from './pages/owner/OwnersPage';
import { PayrollPage } from './pages/owner/PayrollPage';
import { PaySettingsPage } from './pages/owner/PaySettingsPage';
import { PrintTimesheetsPage } from './pages/owner/PrintTimesheetsPage';
import { PunchIssuesPage } from './pages/owner/PunchIssuesPage';
import { RequestsPage } from './pages/owner/RequestsPage';
import { SettingsPage } from './pages/owner/SettingsPage';
import { ShiftsPage } from './pages/owner/ShiftsPage';
import { SignedCopyPage } from './pages/owner/SignedCopyPage';
import { StaffPage } from './pages/owner/StaffPage';
import { TimesheetPage } from './pages/owner/TimesheetPage';
import { JoinOwnerPage } from './pages/public/JoinOwnerPage';
import { JoinPage } from './pages/public/JoinPage';
import { MyDetailsPage } from './pages/staff/MyDetailsPage';
import { MyDocumentsPage } from './pages/staff/MyDocumentsPage';
import { MyHoursPage } from './pages/staff/MyHoursPage';
import { MyShiftsPage } from './pages/staff/MyShiftsPage';
import { MySignedCopyPage } from './pages/staff/MySignedCopyPage';
import { StaffHome } from './pages/staff/StaffHome';

const OWNER_NAV: NavGroup[] = [
  { title: 'Overview', items: [{ to: '/owner/dashboard', label: 'Dashboard', icon: 'home' }] },
  {
    title: 'Time',
    items: [
      { to: '/owner/timesheet', label: 'Timesheet', icon: 'sheet' },
      { to: '/owner/punch-issues', label: 'Punch issues', icon: 'warn' },
      { to: '/owner/requests', label: 'Requests', icon: 'inbox' },
    ],
  },
  {
    title: 'Schedule',
    items: [
      { to: '/owner/shifts', label: 'Shifts', icon: 'calendar' },
      { to: '/owner/bulk-shifts', label: 'Bulk', icon: 'copy' },
    ],
  },
  {
    title: 'Pay',
    items: [
      { to: '/owner/payroll', label: 'Payroll', icon: 'pay' },
      { to: '/owner/pay-settings', label: 'Pay settings', icon: 'rate' },
    ],
  },
  {
    title: 'Team',
    items: [
      { to: '/owner/staff', label: 'Staff', icon: 'people' },
      { to: '/owner/new-employees', label: 'New employees', icon: 'link' },
      { to: '/owner/documents', label: 'Documents', icon: 'sign' },
      { to: '/owner/owners', label: 'Owners', icon: 'person' },
    ],
  },
  {
    title: 'Settings',
    items: [
      { to: '/owner/devices', label: 'Devices', icon: 'tablet' },
      { to: '/owner/locks', label: 'Locks', icon: 'lock' },
      { to: '/owner/settings', label: 'Logo', icon: 'image' },
      { to: '/owner/password', label: 'Change password', icon: 'key' },
    ],
  },
];

const STAFF_NAV: NavGroup[] = [
  {
    items: [
      { to: '/staff/shifts', label: 'My shifts', icon: 'calendar' },
      { to: '/staff/hours', label: 'My hours', icon: 'clock' },
      { to: '/staff/documents', label: 'My documents', icon: 'sign' },
      { to: '/staff/details', label: 'My details', icon: 'person' },
      { to: '/staff/password', label: 'Change password', icon: 'key' },
    ],
  },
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
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="shifts" element={<ShiftsPage />} />
        <Route path="bulk-shifts" element={<BulkShiftsPage />} />
        <Route path="timesheet" element={<TimesheetPage />} />
        <Route path="timesheet/print" element={<PrintTimesheetsPage />} />
        <Route path="punch-issues" element={<PunchIssuesPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="payroll" element={<PayrollPage />} />
        <Route path="pay-settings" element={<PaySettingsPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="documents/signed/:staffId/:id" element={<SignedCopyPage />} />
        <Route path="new-employees" element={<NewEmployeesPage />} />
        <Route path="owners" element={<OwnersPage />} />
        <Route path="locks" element={<LocksPage />} />
        <Route path="devices" element={<DevicesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="password" element={<ChangePasswordPage />} />
        <Route index element={<Navigate to="/owner/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/owner/dashboard" replace />} />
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
        <Route path="documents" element={<MyDocumentsPage />} />
        <Route path="details" element={<MyDetailsPage />} />
        <Route path="documents/signed/:id" element={<MySignedCopyPage />} />
        <Route path="password" element={<ChangePasswordPage />} />
        <Route index element={<StaffHome />} />
        <Route path="*" element={<Navigate to="/staff" replace />} />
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
        {/* So do the links, which work without a login and must not end anyone's session. */}
        <Route path="/join" element={<JoinPage transport={transport} />} />
        <Route path="/join-owner" element={<JoinOwnerPage transport={transport} />} />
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
