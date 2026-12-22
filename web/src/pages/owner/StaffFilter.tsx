import type { User } from '../../api';

interface Props {
  staff: User[] | null;
  value: string;
  onChange: (staffId: string) => void;
}

export function StaffFilter({ staff, value, onChange }: Props) {
  return (
    <label>
      Show staff
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Everyone</option>
        {staff
          ?.filter((s) => s.role === 'staff')
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.active ? '' : ' (inactive)'}
            </option>
          ))}
      </select>
    </label>
  );
}
