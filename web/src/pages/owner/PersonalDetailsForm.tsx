import { useCallback, useState, type FormEvent } from 'react';
import type { PersonalDetails, User } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction, useLoad } from '../../hooks';
import { PERSONAL_FIELDS, personalProblem, type PersonalKey } from '../../personal';

interface Props {
  person: User;
  onStart: () => void;
  onChanged: (message: string) => void;
}

function DetailsForm({ person, saved, onStart, onChanged }: Props & { saved: PersonalDetails }) {
  const { api } = useAuth();
  const [values, setValues] = useState(
    () => Object.fromEntries(PERSONAL_FIELDS.map(({ key }) => [key, saved[key] ?? ''])) as Record<PersonalKey, string>,
  );
  const [problems, setProblems] = useState<Partial<Record<PersonalKey, string>>>({});
  const { busy, error, run } = useAction();

  function save(e: FormEvent) {
    e.preventDefault();
    onStart();
    const found: typeof problems = {};
    const body: PersonalDetails = { phone: null, address: null, emergencyName: null, emergencyPhone: null };
    for (const { key } of PERSONAL_FIELDS) {
      const value = values[key].trim();
      const problem = value && personalProblem(key, value);
      if (problem) found[key] = problem;
      body[key] = value || null;
    }
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    void run(async () => {
      await api.setPersonal(person.id, body);
      onChanged(`Personal details saved for ${person.name}.`);
    });
  }

  return (
    <form aria-label="Personal details" onSubmit={save} noValidate>
      <div className="fields">
        {PERSONAL_FIELDS.map(({ key, label, type, maxLength }) => (
          <Field
            key={key}
            label={label}
            type={type}
            maxLength={maxLength}
            autoComplete="off"
            placeholder="Not set"
            value={values[key]}
            error={problems[key]}
            disabled={busy}
            onChange={(value) => setValues((v) => ({ ...v, [key]: value }))}
          />
        ))}
        <button type="submit" disabled={busy}>
          Save personal details
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
      <p className="muted">Only owners and {person.name} can see these. Copies already signed do not change.</p>
    </form>
  );
}

/** Loads first: an empty form shown after a failed load could wipe what is already saved. */
export function PersonalDetailsForm(props: Props) {
  const { api } = useAuth();
  const { id } = props.person;
  const { data, error, loading, reload } = useLoad(useCallback(() => api.getPersonal(id), [api, id]));
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {error && (
        <button type="button" onClick={() => void reload()}>
          Load personal details again
        </button>
      )}
      {loading && !data && <p className="muted">Loading personal details…</p>}
      {data && <DetailsForm {...props} saved={data} />}
    </>
  );
}
