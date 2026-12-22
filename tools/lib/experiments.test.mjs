// node --test tools/lib/experiments.test.mjs
// Design experiments are for dev only: which build shows one (tools/lib/experiments.mjs), the pre-push hook that keeps
// them off main, and a development build's headers (tools/lib/headers.mjs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimentFor } from './experiments.mjs';
import { unlisted } from './headers.mjs';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A folder with these files, gone when the test ends. */
function folder(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ptctb-experiments-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}
const MANGO = { 'experiments/shown.json': '{ "shown": "mango" }', 'experiments/mango/build.mjs': '' };

test('dev shows the experiment that shown.json names, and no other build does', t => {
  const root = folder(t, MANGO);
  assert.equal(experimentFor({ root, branch: 'dev', onPages: true }), 'mango');
  assert.equal(experimentFor({ root, branch: 'dev', onPages: false }), 'mango');
  for (const branch of ['', 'main', 'some-branch']) assert.equal(experimentFor({ root, branch, onPages: false }), null, branch);
});

test('dev shows the site itself when no experiment is named, or there are none', t => {
  assert.equal(experimentFor({ root: folder(t, { ...MANGO, 'experiments/shown.json': '{ "shown": null }' }), branch: 'dev', onPages: true }), null);
  assert.equal(experimentFor({ root: folder(t, {}), branch: 'dev', onPages: true }), null);
});

test('a release build stops when experiments/ is on main, shown or not', t => {
  for (const shown of ['"mango"', 'null']) {
    const root = folder(t, { ...MANGO, 'experiments/shown.json': `{ "shown": ${shown} }` });
    assert.throws(() => experimentFor({ root, branch: 'main', onPages: true }), /experiments\/ is on main/);
  }
  assert.equal(experimentFor({ root: folder(t, {}), branch: 'main', onPages: true }), null);
});

test('a name without its folder stops the build rather than showing something else', t => {
  const root = folder(t, { ...MANGO, 'experiments/shown.json': '{ "shown": "kiwi" }' });
  assert.throws(() => experimentFor({ root, branch: 'dev', onPages: true }), /"kiwi"/);
});

const sh = spawnSync('sh', ['-c', 'exit 0']).status === 0;
test('the pre-push hook refuses experiments/ on main and lets everything else through', { skip: !sh && 'there is no sh here' }, t => {
  const root = folder(t, { 'a.txt': 'a' });
  // Not the environment of a hook this test may itself be running under.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (...args) => {
    const run = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=none', ...args], { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'x'); return git('rev-parse', 'HEAD'); };
  git('init', '-q');
  const plain = commit();
  for (const [name, text] of Object.entries(MANGO)) { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); }
  const withOne = commit();

  const none = '0'.repeat(40);
  const push = (...refs) => spawnSync('sh', [path.join(repo, 'tools', 'git-hooks', 'pre-push').replaceAll('\\', '/'), 'origin', 'x'], {
    cwd: root, env, encoding: 'utf8', input: refs.map(([sha, branch]) => `refs/heads/x ${sha} refs/heads/${branch} ${none}\n`).join(''),
  });
  const refused = push([withOne, 'main']);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /push REFUSED \(main\)/);
  assert.equal(push([plain, 'dev'], [withOne, 'main']).status, 1, 'also among other branches');
  for (const refs of [[[withOne, 'dev']], [[plain, 'main']], [[none, 'main']], []]) {
    const run = push(...refs);
    assert.equal(run.status, 0, `${JSON.stringify(refs)}: ${run.stderr}`);
  }
});

test('a development build says noindex in the block that has the security headers', () => {
  // Two blocks for one address pattern don't add up on Pages: the second one replaces the first.
  const all = unlisted(fs.readFileSync(path.join(repo, '_headers'), 'utf8')).replaceAll('\r\n', '\n');
  const blocks = all.split('\n').filter(line => line === '/*');
  assert.equal(blocks.length, 1);
  const block = all.split('\n/*\n')[1].split(/\n(?! )/)[0];
  for (const header of ['X-Robots-Tag: noindex', 'Content-Security-Policy:', 'X-Frame-Options: DENY']) assert.ok(block.includes(header), header);
  assert.throws(() => unlisted('/assets/*\n  A: b\n'), /one block/);
});
