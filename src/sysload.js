'use strict';
// How loaded is this whole computer (not just this app)? Used for the colour behind CPU and RAM beside the address bar, and for
// "free memory automatically". Pure helpers take their readings as arguments so they can be tested; CpuMeter reads the real machine.
const os = require('os');
const clamp = n => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));

// Total and idle processor time, added up over every core (milliseconds since boot).
function cpuTimes(cpus = os.cpus()) {
  let idle = 0, total = 0;
  for (const c of cpus || []) { const t = c.times || {}; idle += t.idle || 0; total += (t.user || 0) + (t.nice || 0) + (t.sys || 0) + (t.idle || 0) + (t.irq || 0); }
  return { idle, total };
}
// Percent of processor time spent working between two readings (0 to 100).
function cpuPercent(prev, cur) {
  const dt = cur.total - prev.total, di = cur.idle - prev.idle;
  return dt > 0 ? clamp(100 * (1 - di / dt)) : 0;
}
// Percent of this computer's memory that is in use. "Free" is what the system reports as available (on Windows that includes the cache it can hand back).
function memPercent(total = os.totalmem(), free = os.freemem()) { return total > 0 ? clamp(100 * (1 - free / total)) : 0; }

class CpuMeter {
  constructor(read = cpuTimes) { this.read = read; this.prev = null; }
  // Percent busy since the last call. The first call has nothing to compare with, so it reports 0.
  sample() { const cur = this.read(); const p = this.prev ? cpuPercent(this.prev, cur) : 0; this.prev = cur; return p; }
}
module.exports = { cpuTimes, cpuPercent, memPercent, CpuMeter };
