import { useState, type FormEvent } from 'react';
import type { User } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks';
import { MIN_PASSWORD } from '../../limits';
import { JobDetails } from './JobDetails';
import { PersonalDetailsForm } from './PersonalDetailsForm';

interface Props {
  person: User;
  /** Called before each attempt, so an old success message does not sit next to a new error. */
  onStart: () => void;
  onChanged: (message: string) => void;
  onClose: () => void;
}

export function ManageStaff({ person, onStart, onChanged, onClose }: Props) {
  const { api } = useAuth();
  const [name, setName] = useState(person.name);
  const [email, setEmail] = useState(person.email);
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, setError, run } = useAction();

  function saveDetails(e: FormEvent) {
    e.preventDefault();
    onStart();
    if (!name.trim() || !email.trim()) {
      setError('Enter a name and an email.');
      return;
    }
    void run(async () => {
      const user = await api.updateStaff(person.id, { name: name.trim(), email: email.trim() });
      onChanged(`Details saved for ${user.name}.`);
    });
  }

  function savePin(e: FormEvent) {
    e.preventDefault();
    onStart();
    // Forget the PIN as soon as it is submitted, whatever the outcome.
    setPin('');
    if (!/^\d{4,6}$/.test(pin)) {
      setError('The PIN must be 4 to 6 digits.');
      return;
    }
    void run(async () => {
      await api.setStaffPin(person.id, pin);
      onChanged(`New PIN set for ${person.name}.`);
    });
  }

  function resetPassword() {
    onStart();
    setPassword('');
    void run(async () => {
      await api.resetStaffPassword(person.id, password);
      onChanged(`Password reset. ${person.name} was signed out of other sessions. Tell them the new password in person.`);
    });
  }

  function setActive(active: boolean) {
    onStart();
    void run(async () => {
      await api.updateStaff(person.id, { active });
      onChanged(active ? `${person.name} is active again.` : `${person.name} was deactivated.`);
    });
  }

  return (
    <section className="card" aria-label={`Manage ${person.name}`}>
      <div className="section-head">
        <h2>Manage {person.name}</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      <ErrorText>{error}</ErrorText>

      <form className="fields" onSubmit={saveDetails} noValidate>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" disabled={busy} />
        </label>
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            disabled={busy}
          />
        </label>
        <button type="submit" disabled={busy}>
          Save details
        </button>
      </form>

      <JobDetails person={person} onStart={onStart} onChanged={onChanged} />
      <PersonalDetailsForm person={person} onStart={onStart} onChanged={onChanged} />

      <form className="fields" onSubmit={savePin} noValidate>
        <label>
          New kiosk PIN (4 to 6 digits)
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            autoComplete="off"
            disabled={busy}
          />
        </label>
        <button type="submit" disabled={busy || !pin}>
          Set PIN
        </button>
      </form>

      {/* Enter must not skip the confirmation, so the form itself never submits. */}
      <form className="fields" onSubmit={(e) => e.preventDefault()} noValidate>
        <label>
          New password (at least {MIN_PASSWORD} characters)
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            disabled={busy}
          />
        </label>
        <ConfirmAction
          label="Reset password"
          question={`Reset the password for ${person.name}? Their old password will stop working and they will be signed out everywhere.`}
          confirmLabel="Yes, reset"
          disabled={busy || password.length < MIN_PASSWORD}
          onConfirm={resetPassword}
        />
      </form>

      {person.active ? (
        <ConfirmAction
          key="deactivate"
          label="Deactivate"
          question={`Deactivate ${person.name}? They cannot log in or use the kiosk. Their history is kept.`}
          confirmLabel="Yes, deactivate"
          disabled={busy}
          onConfirm={() => setActive(false)}
        />
      ) : (
        <button type="button" disabled={busy} onClick={() => setActive(true)}>
          Make active again
        </button>
      )}
    </section>
  );
}
