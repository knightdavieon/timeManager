import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

const dir = path.join(__dirname, '..', 'prisma', 'migrations');
const OFFLINE = '20261225000000_offline_kiosk';

it('the offline kiosk migration keeps every record and the one-open-entry index', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'tm-migration-'));
  const db = new DatabaseSync(path.join(tmp, 'old.db'));
  try {
    const apply = (name: string) => db.exec(readFileSync(path.join(dir, name, 'migration.sql'), 'utf8'));
    const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < OFFLINE).sort();
    expect(older).toHaveLength(4);
    older.forEach(apply);

    db.exec(`
      INSERT INTO users (id, name, email, passwordHash, pinHash, updatedAt) VALUES ('u1', 'Ana', 'a@t.com', 'h', 'p', 1), ('u2', 'Ben', 'b@t.com', 'h', NULL, 1);
      INSERT INTO shifts (id, staffId, start, "end", note) VALUES ('s1', 'u1', 1000, 2000, 'Bar');
      INSERT INTO devices (id, name, tokenHash, lastSeenAt) VALUES ('d1', 'Tablet', 'hash', 5);
      INSERT INTO pairing_codes (id, codeHash, expiresAt) VALUES ('c1', 'code', 9);
      INSERT INTO pin_failures (id, deviceId, at) VALUES ('f1', 'd1', 7);
      INSERT INTO logos (id, contentType, data, updatedAt) VALUES ('logo', 'image/png', x'0102', 3);
      INSERT INTO time_entries (id, userId, clockIn, clockOut, deviceId, autoClosed) VALUES
        ('e1', 'u1', 1000, 2000, 'd1', 0), ('e2', 'u1', 3000, 4000, NULL, 1), ('e3', 'u1', 5000, NULL, 'd1', 0);
    `);
    const tables = ['users', 'shifts', 'devices', 'pairing_codes', 'pin_failures', 'logos', 'time_entries'];
    const read = () => tables.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY id`).all());
    const before = read();
    apply(OFFLINE);

    // Every old column is unchanged; the only new ones are these, empty.
    const after = read();
    const entryExtras = { clockInReceivedAt: null, clockOutReceivedAt: null, flags: '', autoCloseDueAt: null };
    const deviceExtras = { lastSyncAt: null, pendingCount: 0 };
    tables.forEach((t, i) => {
      const extras = t === 'time_entries' ? entryExtras : t === 'devices' ? deviceExtras : {};
      expect(after[i], t).toEqual(before[i].map((row) => ({ ...row, ...extras })));
    });

    // Written as v0.9.0 does, without the new columns.
    const insert = (id: string, user: string) =>
      db.exec(`INSERT INTO time_entries (id, userId, clockIn) VALUES ('${id}', '${user}', 6000)`);
    expect(() => insert('e4', 'u1')).toThrow(/UNIQUE/);
    insert('e5', 'u2');
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  } finally {
    db.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

it('the shift alerts migration only adds its table', () => {
  const sql = readFileSync(path.join(dir, '20261226000000_shift_alerts', 'migration.sql'), 'utf8');
  const db = new DatabaseSync(':memory:');
  try {
    const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < '20261226').sort();
    older.forEach((n) => db.exec(readFileSync(path.join(dir, n, 'migration.sql'), 'utf8')));
    const objects = () => db.prepare("SELECT name, sql FROM sqlite_master WHERE tbl_name <> 'shift_alerts' ORDER BY name").all();
    const before = objects();
    expect(before.map((o) => o.name)).toContain('time_entries_one_open_per_user');
    db.exec(sql);
    expect(objects()).toEqual(before);
    expect(sql).not.toMatch(/^\s*(DROP|ALTER|DELETE|UPDATE|INSERT)/im);
  } finally {
    db.close();
  }
});

it('the corrections and leave migration only adds its tables', () => {
  const NAME = '20261227000000_corrections_and_leave';
  const sql = readFileSync(path.join(dir, NAME, 'migration.sql'), 'utf8');
  const db = new DatabaseSync(':memory:');
  try {
    const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < NAME).sort();
    older.forEach((n) => db.exec(readFileSync(path.join(dir, n, 'migration.sql'), 'utf8')));
    const objects = () =>
      db
        .prepare("SELECT name, sql FROM sqlite_master WHERE tbl_name NOT IN ('correction_requests', 'leave_requests') ORDER BY name")
        .all();
    const before = objects();
    expect(before.map((o) => o.name)).toContain('time_entries_one_open_per_user');
    db.exec(sql);
    expect(objects()).toEqual(before);
    expect(sql).not.toMatch(/^\s*(DROP|ALTER|DELETE|UPDATE|INSERT)/im);
  } finally {
    db.close();
  }
});

it('the replaced entries migration only adds its table, and keeps earlier corrections', () => {
  const NAME = '20261228000000_replaced_entries';
  const sql = readFileSync(path.join(dir, NAME, 'migration.sql'), 'utf8');
  const db = new DatabaseSync(':memory:');
  try {
    const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < NAME).sort();
    older.forEach((n) => db.exec(readFileSync(path.join(dir, n, 'migration.sql'), 'utf8')));
    db.exec(`
      INSERT INTO users (id, name, email, passwordHash, updatedAt) VALUES ('u1', 'Ana', 'a@t.com', 'h', 1);
      INSERT INTO time_entries (id, userId, clockIn, clockOut) VALUES ('e1', 'u1', 1000, 2000);
      INSERT INTO correction_requests (id, staffId, deviceId, date, clockIn, clockOut, reason, status, createdAt, entryId, originalClockIn)
        VALUES ('r1', 'u1', 'd1', '2026-12-09', 1000, 2000, 'Forgot', 'approved', 5, 'e1', 1500);
    `);
    const state = () => [
      db.prepare("SELECT name, sql FROM sqlite_master WHERE tbl_name <> 'replaced_entries' ORDER BY name").all(),
      db.prepare('SELECT * FROM time_entries').all(),
      db.prepare('SELECT * FROM correction_requests').all(),
    ];
    const before = state();
    expect(before[0].map((o) => o.name)).toContain('time_entries_one_open_per_user');
    db.exec(sql);
    expect(state()).toEqual(before);
    expect(sql).not.toMatch(/^\s*(DROP|ALTER|DELETE|UPDATE|INSERT)/im);
  } finally {
    db.close();
  }
});

it('the payroll migration only adds its tables', () => {
  const NAME = '20261229000000_payroll';
  const sql = readFileSync(path.join(dir, NAME, 'migration.sql'), 'utf8');
  const db = new DatabaseSync(':memory:');
  try {
    const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < NAME).sort();
    older.forEach((n) => db.exec(readFileSync(path.join(dir, n, 'migration.sql'), 'utf8')));
    const objects = () =>
      db
        .prepare(
          `SELECT name, sql FROM sqlite_master WHERE name <> 'sqlite_sequence' AND
           tbl_name NOT IN ('pay_settings', 'holidays', 'daily_rates', 'short_decisions') ORDER BY name`,
        )
        .all();
    const before = objects();
    expect(before.map((o) => o.name)).toContain('time_entries_one_open_per_user');
    db.exec(sql);
    expect(objects()).toEqual(before);
    expect(sql).not.toMatch(/^\s*(DROP|ALTER|DELETE|UPDATE|INSERT)/im);
  } finally {
    db.close();
  }
});

it('the rest day pay migration only adds its table', () => {
  const NAME = '20261230000000_rest_day_pay';
  const sql = readFileSync(path.join(dir, NAME, 'migration.sql'), 'utf8');
  const db = new DatabaseSync(':memory:');
  try {
    const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < NAME).sort();
    older.forEach((n) => db.exec(readFileSync(path.join(dir, n, 'migration.sql'), 'utf8')));
    const objects = () =>
      db.prepare("SELECT name, sql FROM sqlite_master WHERE tbl_name <> 'rest_day_decisions' ORDER BY name").all();
    const before = objects();
    expect(before.map((o) => o.name)).toContain('time_entries_one_open_per_user');
    db.exec(sql);
    expect(objects()).toEqual(before);
    expect(sql).not.toMatch(/^\s*(DROP|ALTER|DELETE|UPDATE|INSERT)/im);
  } finally {
    db.close();
  }
});

it('the documents migration only adds its tables and changes no record', () => {
  const NAME = '20261231000000_documents';
  const sql = readFileSync(path.join(dir, NAME, 'migration.sql'), 'utf8');
  const db = new DatabaseSync(':memory:');
  try {
    const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < NAME).sort();
    older.forEach((n) => db.exec(readFileSync(path.join(dir, n, 'migration.sql'), 'utf8')));
    db.exec(`
      INSERT INTO users (id, name, email, passwordHash, pinHash, updatedAt) VALUES ('u1', 'Ana', 'a@t.com', 'h', 'p', 1);
      INSERT INTO shifts (id, staffId, start, "end", note) VALUES ('s1', 'u1', 1000, 2000, 'Bar');
      INSERT INTO devices (id, name, tokenHash) VALUES ('d1', 'Tablet', 'hash');
      INSERT INTO time_entries (id, userId, clockIn, clockOut, deviceId) VALUES ('e1', 'u1', 1000, 2000, 'd1'), ('e2', 'u1', 3000, NULL, 'd1');
      INSERT INTO kiosk_punches (id, staffId, action, punchedAt, receivedAt, deviceId, status, reason) VALUES ('k1', 'u1', 'in', 1, 2, 'd1', 'open', 'WRONG_PIN');
      INSERT INTO correction_requests (id, staffId, deviceId, date, clockIn, clockOut, reason, createdAt) VALUES ('r1', 'u1', 'd1', '2026-12-09', 1, 2, 'Forgot', 5);
      INSERT INTO leave_requests (id, staffId, deviceId, fromDate, toDate, reason, createdAt) VALUES ('l1', 'u1', 'd1', '2026-12-09', '2026-12-09', 'Trip', 5);
      INSERT INTO daily_rates (staffId, dailyRate, effectiveFrom) VALUES ('u1', 65000, '2026-12-01');
    `);
    const added = ['document_versions', 'document_signatures', 'employment_details'];
    const objects = () =>
      (db.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE name <> 'sqlite_sequence' ORDER BY name").all() as
        { name: string; tbl_name: string; sql: string }[]).filter((o) => !added.includes(o.tbl_name));
    const before = objects();
    const tables = before.filter((o) => o.sql?.startsWith('CREATE TABLE')).map((o) => o.name);
    expect(tables).toHaveLength(18);
    const rows = () => tables.map((t) => db.prepare(`SELECT * FROM "${t}"`).all());
    const rowsBefore = rows();
    expect(before.map((o) => o.name)).toContain('time_entries_one_open_per_user');
    db.exec(sql);
    expect(objects()).toEqual(before);
    expect(rows()).toEqual(rowsBefore);
    for (const t of added) expect(db.prepare(`SELECT * FROM ${t}`).all()).toEqual([]); // nothing is published
    expect(sql).not.toMatch(/^\s*(DROP|ALTER|DELETE|UPDATE|INSERT)/im);
  } finally {
    db.close();
  }
});

describe('the owners and hiring migration (SAFE-2)', () => {
  const NAME = '20270102000000_owners_and_hiring';
  const sql = readFileSync(path.join(dir, NAME, 'migration.sql'), 'utf8');
  const added = [
    'main_owner', 'owner_invitations', 'owner_events', 'unlocks', 'employee_links', 'employee_applications', 'personal_details',
  ];
  function onOldDatabase(job: (db: DatabaseSync) => void) {
    const db = new DatabaseSync(':memory:');
    try {
      const older = readdirSync(dir).filter((n) => /^\d/.test(n) && n < NAME).sort();
      older.forEach((n) => db.exec(readFileSync(path.join(dir, n, 'migration.sql'), 'utf8')));
      job(db);
    } finally {
      db.close();
    }
  }
  const owner = (id: string, createdAt: string, role = 'owner', active = 1) =>
    `INSERT INTO users (id, name, email, passwordHash, pinHash, role, active, createdAt, updatedAt)
     VALUES ('${id}', '${id}', '${id}@t.com', 'hash-${id}', 'pin-${id}', '${role}', ${active}, ${createdAt}, 1);`;

  it('only adds tables, keeps every record and names the oldest owner', () => {
    onOldDatabase((db) => {
      db.exec(`
        ${owner('staff', '1000', 'staff')} ${owner('second', '3000')} ${owner('first', '2000', 'owner', 0)}
        INSERT INTO time_entries (id, userId, clockIn) VALUES ('e1', 'staff', 3000);
        INSERT INTO daily_rates (staffId, dailyRate, effectiveFrom) VALUES ('staff', 65000, '2026-12-01');
      `);
      const objects = () =>
        (db.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE name <> 'sqlite_sequence' ORDER BY name").all() as
          { name: string; tbl_name: string; sql: string }[]).filter((o) => !added.includes(o.tbl_name));
      const before = objects();
      const tables = before.filter((o) => o.sql?.startsWith('CREATE TABLE')).map((o) => o.name);
      expect(tables).toHaveLength(21);
      expect(before.map((o) => o.name)).toContain('time_entries_one_open_per_user');
      const rows = () => tables.map((t) => db.prepare(`SELECT * FROM "${t}"`).all());
      const rowsBefore = rows();
      db.exec(sql);
      expect(objects()).toEqual(before);
      expect(rows()).toEqual(rowsBefore);
      expect(db.prepare('SELECT * FROM main_owner').all()).toEqual([{ id: 'main', userId: 'first' }]);
      for (const t of added.slice(1)) expect(db.prepare(`SELECT * FROM ${t}`).all()).toEqual([]);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(sql).not.toMatch(/^\s*(DROP|ALTER|DELETE|UPDATE)/im);
    });
  });

  it.each([
    ['dates kept as text', ["'2026-12-02 00:00:00'", "'2026-12-01T00:00:00.000Z'"], 'b'],
    ['a mix of both', [String(Date.parse('2026-12-02')), "'2026-12-01 00:00:00'"], 'b'],
    ['the same moment: the one saved first', ['5', '5'], 'a'],
  ])('reads %s', (_name, [a, b], expected) => {
    onOldDatabase((db) => {
      db.exec(owner('a', a) + owner('b', b) + sql);
      expect(db.prepare('SELECT userId FROM main_owner').all()).toEqual([{ userId: expected }]);
    });
  });

  it('also works without any owner', () => {
    onOldDatabase((db) => {
      db.exec(sql);
      expect(db.prepare('SELECT * FROM main_owner').all()).toEqual([]);
    });
  });
});
