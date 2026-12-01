import { DatabaseSync } from 'node:sqlite';

export function openHspDemoStore(path, run = '') {
  if (run && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(run)) throw new Error('INVALID_HSP_RUN_NAME');
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS hsp_demo_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state TEXT NOT NULL
    );
  `);
  // Preserve the original singleton for existing runs and keep named receipts separately.
  db.exec('CREATE TABLE IF NOT EXISTS hsp_demo_runs (name TEXT PRIMARY KEY, state TEXT NOT NULL)');
  const read = run ? db.prepare('SELECT state FROM hsp_demo_runs WHERE name = ?')
    : db.prepare('SELECT state FROM hsp_demo_state WHERE id = 1');
  const write = run ? db.prepare('INSERT INTO hsp_demo_runs VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET state = excluded.state')
    : db.prepare(`
    INSERT INTO hsp_demo_state VALUES (1, ?)
    ON CONFLICT(id) DO UPDATE SET state = excluded.state
  `);
  return {
    qaRoomId: run ? `shared-receipt-${run}` : 'shared-receipt',
    read() {
      const row = run ? read.get(run) : read.get();
      return row ? JSON.parse(row.state) : null;
    },
    change(initial, update) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const state = this.read() ?? initial();
        const result = update(state);
        const json = JSON.stringify(state);
        if (run) write.run(run, json);
        else write.run(json);
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}
