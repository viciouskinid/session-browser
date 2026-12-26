'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('one capture records traffic from the first load and exports it on Finish', () => {
  const m = src('main.js'), s = src('sitesave.js');
  assert.match(m, /beforeLoad: live \? minBuffers => traffic\.start\(/);
  assert.match(m, /session\.finish\(live \? \(\) => stopCaptureRecording\(sid\) : null\)/);
  assert.match(m, /downloads\.addText\([^\n]*site-traffic \$\{url\.hostname\}\.md`, traffic\.exportText\(\)\)/);
  assert.ok(s.indexOf('if (beforeLoad) await beforeLoad') < s.indexOf('wc.loadURL(url)'));
  assert.match(s, /if \(!beforeLoad\) await dbg\.sendCommand\('Network\.enable'/);
});

test('unzipping never opens the system file explorer', () => {
  const body = src('main.js').split('function extractAndOpen')[1].split('\n}')[0];
  assert.ok(!body.includes('shell.openPath'));
});

test('several accounts can be picked and acted on', () => {
  assert.match(src('preload.js'), /'sess:picked'/);
  assert.match(src('preload.js'), /'acct-pick'/);
  assert.match(src('main.js'), /function accountsMenu\(ids\)/);
  assert.match(src('ui/ui.js'), /e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey/);
  assert.match(src('ui/ui.css'), /\.item\.picked/);
});
