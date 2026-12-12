// Run by tests/startup.test.js (not a test itself). Loads src/main.js against a fake 'electron' and runs its start-up, to catch errors that would stop the real app from starting.
const Module = require('module'), path = require('path'), fs = require('fs'), os = require('os');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-smoke-'));
const handlers = new Set(), errors = [];
const deep = (name = 'x') => new Proxy(function () {}, { get: (t, k) => k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : k === 'length' ? 0 : deep(name + '.' + String(k)), apply: () => deep(name + '()'), construct: () => deep('new ' + name), has: () => true });
const ipcMain = { handle: (ch) => { if (handlers.has(ch)) errors.push('Attempted to register a second handler for ' + ch); handlers.add(ch); }, on: () => {}, once: () => {}, removeHandler: () => {} };
const withDeep = (base, name) => new Proxy(base, { get: (t, k) => k in t ? t[k] : (k === 'then' ? undefined : deep(name + '.' + String(k))) });
const app = withDeep({ requestSingleInstanceLock: () => true, whenReady: () => Promise.resolve(), getPath: () => tmp, getVersion: () => '0', on: () => {}, once: () => {}, quit: () => errors.push('app.quit called'), isPackaged: false, getAppMetrics: () => [], commandLine: { appendSwitch() {} }, setAppUserModelId() {}, getName: () => 'x' }, 'app');
const electron = new Proxy({}, { get: (t, k) => k === 'ipcMain' ? ipcMain : k === 'app' ? app : k === 'dialog' ? { showErrorBox: (a, b) => errors.push('dialog: ' + a + ' ' + b), showMessageBox: async () => ({ response: 0 }) } : k === 'safeStorage' ? { isEncryptionAvailable: () => false } : k === 'nativeTheme' ? { shouldUseDarkColors: false, on() {} } : deep(String(k)) });
const orig = Module._load;
Module._load = function (req, ...a) { return req === 'electron' ? electron : orig.call(this, req, ...a); };
process.on('uncaughtException', e => errors.push('uncaught: ' + e.message)); process.on('unhandledRejection', e => errors.push('unhandled: ' + (e && e.message)));
require(path.join(process.argv[2] || path.join(__dirname, '..'), 'src', 'main.js'));
setTimeout(() => { console.log('handlers registered:', handlers.size); console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no start-up errors'); process.exit(errors.length ? 1 : 0); }, 1500);
