import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../api-server/package.json', import.meta.url));
const { transform } = require('esbuild');
const { readFile } = await import('node:fs/promises');
const source = await readFile(new URL('../src/lib/seasonReportNavigation.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const { seasonReportDestination: destination } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const seasons = [
  { id: 71, leagueId: 2, year: '2026' },
  { id: 72, leagueId: 2, year: '2027' },
  { id: 73, leagueId: 3, year: '2027' },
];
const allowed = { leagueId: 2, year: '2027', view: 'player', seasons, canAccess: () => true };
assert.equal(destination(allowed), '/season-report?view=player&seasonId=72');
assert.equal(destination({ ...allowed, view: 'team', year: '2026' }), '/season-report?view=team&seasonId=71');
assert.equal(destination({ ...allowed, leagueId: 3 }), '/season-report?view=player&seasonId=73');
for (const patch of [{ leagueId: null }, { year: null }, { year: '2025' }, { leagueId: 4 }, { seasons: [] }, { canAccess: () => false }]) {
  assert.equal(destination({ ...allowed, ...patch }), null);
}
let permissionArgs;
destination({ ...allowed, canAccess: (...args) => { permissionArgs = args; return true; } });
assert.deepEqual(permissionArgs, [2, 'season-report', '2027']);
console.log('PASS season links: Team/Player, exact year/competition, missing scope and campaign-specific permissions.');
