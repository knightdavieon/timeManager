import { useState } from 'react';
import type { User } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { useLoad } from '../../hooks';
import { AddStaffForm } from './AddStaffForm';
import { ManageStaff } from './ManageStaff';

export function StaffPage() {
  const { api } = useAuth();
  const staff = useLoad(api.listStaff);
  const [open, setOpen] = useState<{ view: 'add' } | { view: 'manage'; id: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const managed = open?.view === 'manage' ? staff.data?.find((s) => s.id === open.id) : undefined;

  function show(next: typeof open) {
    setMessage(null);
    setOpen(next);
  }

  function changed(text: string) {
    setMessage(text);
    void staff.reload();
  }

  return (
    <>
      <div className="section-head">
        <h1>Staff</h1>
        <button type="button" className="primary" onClick={() => show({ view: 'add' })}>
          Add staff
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {open?.view === 'add' && (
        <AddStaffForm
          onAdded={(user) => {
            setOpen({ view: 'manage', id: user.id });
            changed(`${user.name} was added. Set a PIN so they can use the kiosk.`);
          }}
          onClose={() => show(null)}
        />
      )}
      {managed && (
        <ManageStaff
          key={managed.id}
          person={managed}
          onStart={() => setMessage(null)}
          onChanged={changed}
          onClose={() => show(null)}
        />
      )}
      <section className="card">
        <ErrorText>{staff.error}</ErrorText>
        {staff.error && (
          <button type="button" onClick={() => void staff.reload()}>
            Try again
          </button>
        )}
        {staff.loading && !staff.data && <p className="muted">Loading staff…</p>}
        {staff.data && (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {staff.data.map((s: User) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{s.email}</td>
                  <td>{s.active ? 'Active' : 'Inactive'}</td>
                  <td>
                    {s.role === 'owner' ? (
                      <span className="badge">Owner</span>
                    ) : (
                      <button type="button" onClick={() => show({ view: 'manage', id: s.id })}>
                        Manage {s.name}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
