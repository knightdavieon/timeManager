import { useCallback, useState, type FormEvent } from 'react';
import type { Employment, EmploymentType, User } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { EMPLOYMENT_TYPES } from '../../documents';
import { useAction, useLoad } from '../../hooks';

interface Props {
  person: User;
  onStart: () => void;
  onChanged: (message: string) => void;
}

function JobForm({ person, saved, onStart, onChanged }: Props & { saved: Employment }) {
  const { api } = useAuth();
  const [position, setPosition] = useState(saved.position ?? '');
  const [startDate, setStartDate] = useState(saved.startDate ?? '');
  const [employmentType, setEmploymentType] = useState<EmploymentType | ''>(saved.employmentType ?? '');
  const { busy, error, run } = useAction();

  function save(e: FormEvent) {
    e.preventDefault();
    onStart();
    void run(async () => {
      await api.setEmployment(person.id, {
        position: position.trim() || null,
        startDate: startDate || null,
        employmentType: employmentType || null,
      });
      onChanged(`Job details saved for ${person.name}.`);
    });
  }

  return (
    <form aria-label="Job details" onSubmit={save} noValidate>
      <div className="fields">
        <label>
          Position
          <input value={position} autoComplete="off" disabled={busy} onChange={(e) => setPosition(e.target.value)} />
        </label>
        <label>
          Start date
          <input type="date" value={startDate} disabled={busy} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label>
          Employment type
          <select
            value={employmentType}
            disabled={busy}
            onChange={(e) => setEmploymentType(e.target.value as EmploymentType | '')}
          >
            <option value="">Not set</option>
            {EMPLOYMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy}>
          Save job details
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
      <p className="muted">
        These fill in the documents this person signs. The daily rate is under Pay settings. Copies already signed do
        not change.
      </p>
    </form>
  );
}

/** Loads first: an empty form shown after a failed load could wipe what is already saved. */
export function JobDetails(props: Props) {
  const { api } = useAuth();
  const { id } = props.person;
  const { data, error, loading, reload } = useLoad(useCallback(() => api.getEmployment(id), [api, id]));
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {error && (
        <button type="button" onClick={() => void reload()}>
          Load job details again
        </button>
      )}
      {loading && !data && <p className="muted">Loading job details…</p>}
      {data && <JobForm {...props} saved={data} />}
    </>
  );
}
