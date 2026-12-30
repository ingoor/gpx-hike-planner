// The version number and the list of changes in the About screen, read from the git history when the app is built, so
// nobody has to keep them up to date. Every merged pull request is one version: 1.1, 1.2 … for the app with four steps,
// 2.0 for the one-screen app, then 2.1, 2.2 …
import { execFileSync } from 'node:child_process';

const ONE_SCREEN = 130; // the pull request that is version 2.0
const SHOWN = 20;

// log: one line per merged pull request, newest first: date, tab, "Merge pull request #n…", tab, title of the pull request
export function readChanges(log) {
  const merged = log.split('\n').map((line) => {
    const [date, subject = '', title = ''] = line.split('\t');
    const m = subject.match(/^Merge pull request #(\d+)(?:: (.+))?/);
    return m && { date, pull: Number(m[1]), title: title.trim() || m[2] || `Change ${m[1]}` };
  }).filter(Boolean).reverse();
  const second = merged.findIndex((c) => c.pull === ONE_SCREEN);
  return merged
    .map((c, i) => ({ version: second >= 0 && i >= second ? `2.${i - second}` : `1.${i + 1}`, date: c.date, title: c.title }))
    .reverse();
}

// { version, preview, changes }. version: null when the history cannot be read. preview: number of the pull request
// that this build is a preview of, else null
export function appInfo(base) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const preview = Number(base.match(/\/pr-(\d+)\/$/)?.[1]) || null;
  try {
    // The publishing workflow fetches only the newest commit
    if (git('rev-parse', '--is-shallow-repository') === 'true') git('fetch', '--quiet', '--no-tags', '--unshallow', 'origin');
    const changes = readChanges(git('log', '--merges', '--date-order', '--grep=^Merge pull request #', '--format=%cs%x09%s%x09%b'));
    return { version: changes[0]?.version ?? null, preview, changes: changes.slice(0, SHOWN) };
  } catch (e) {
    console.warn(`The version and the changes are missing in this build: ${e.message}`);
    return { version: null, preview, changes: [] };
  }
}
