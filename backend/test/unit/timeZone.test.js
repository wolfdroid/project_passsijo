/**
 * The time helpers must not depend on the machine's time zone (developer guide 8.3: "test it
 * under both UTC and Asia/Jakarta process settings"). Each case runs the same code in two fresh
 * Node processes, one with TZ=UTC and one with TZ=Asia/Jakarta, and compares the answers.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SRC = new URL('../../src/', import.meta.url);
const urlOf = (path) => new URL(path, SRC).href;

// Runs in a child process: imports the helpers and prints their answers for fixed instants.
const PROBE = `
const time = await import(${JSON.stringify(urlOf('shared/time.js'))});
const docs = await import(${JSON.stringify(urlOf('modules/documents/documents.rules.js'))});
const sim = await import(${JSON.stringify(urlOf('modules/simulator/simulator.rules.js'))});
const instants = ['2026-12-02T16:59:59.999Z', '2026-12-02T17:00:00.000Z', '2026-12-31T18:30:00.000Z', '2028-02-28T20:00:00.000Z'];
const out = instants.map((iso) => {
  const d = new Date(iso);
  const range = time.jakartaDayRange(d);
  return {
    iso,
    jakartaDate: time.jakartaDate(d),
    dayStart: range.start.toISOString(),
    dayEnd: range.end.toISOString(),
    db: time.toDbTimestamp(d),
    shown: docs.jakartaDateTime(iso),
  };
});
out.push({ statement: docs.statementPeriod('2026-11') });
out.push({ due: sim.settlementDueAt({ sessionDate: '2026-12-04', settlementLocalMinute: 16 * 60 }) });
out.push({ zone: process.env.TZ, offsetMinutes: new Date('2026-12-02T00:00:00Z').getTimezoneOffset() });
process.stdout.write(JSON.stringify(out));
`;

function runIn(timeZone) {
  const text = execFileSync(process.execPath, ['--input-type=module', '-e', PROBE], {
    env: { ...process.env, TZ: timeZone },
    encoding: 'utf8',
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
  });
  return JSON.parse(text);
}

describe('time helpers do not depend on the machine time zone', () => {
  test('UTC and Asia/Jakarta processes give the same answers', () => {
    const utc = runIn('UTC');
    const jakarta = runIn('Asia/Jakarta');

    // The two processes really ran in different zones...
    expect(utc.at(-1)).toEqual({ zone: 'UTC', offsetMinutes: 0 });
    expect(jakarta.at(-1)).toEqual({ zone: 'Asia/Jakarta', offsetMinutes: -420 });
    // ...and every helper answered the same.
    expect(jakarta.slice(0, -1)).toEqual(utc.slice(0, -1));
  });

  test('the Jakarta day changes at 17:00 UTC', () => {
    const [before, after] = runIn('UTC');
    expect(before).toMatchObject({ jakartaDate: '2026-12-02', dayStart: '2026-12-01T17:00:00.000Z' });
    expect(after).toMatchObject({ jakartaDate: '2026-12-03', dayStart: '2026-12-02T17:00:00.000Z' });
  });
});
