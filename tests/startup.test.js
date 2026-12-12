'use strict';
// The app must get through its start-up. Electron itself is not available to the tests, so main.js is loaded against a fake 'electron'
// (tests/startup-harness.js) that records every IPC handler and reports any error raised while starting, such as two handlers with one name
// ("Attempted to register a second handler for ...") which stops the real app from opening at all.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process'), path = require('path');

test('main.js starts without errors and registers every handler once', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'startup-harness.js')], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
  assert.match(r.stdout, /no start-up errors/);
  assert.ok(Number((/handlers registered: (\d+)/.exec(r.stdout) || [])[1]) > 60, 'the handlers were registered');
});
