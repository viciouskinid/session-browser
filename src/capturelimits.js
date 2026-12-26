'use strict';
// v74: the size limits of the traffic recorder and of "Save this site's files", in MB. Chosen in Settings; raised for one go by the panel's warning button.
const CHOICES = { captureReplyMB: [1, 2, 4, 8, 16, 32], captureTotalMB: [50, 100, 200, 400], saveFileMB: [50, 100, 150, 250], saveTotalMB: [200, 400, 600, 1000] };
const DEFAULTS = { captureReplyMB: 4, captureTotalMB: 100, saveFileMB: 150, saveTotalMB: 200 };
const CEILING = { captureReplyMB: 128, captureTotalMB: 1000, saveFileMB: 600, saveTotalMB: 1500 };
const RAISE = 4;
function get(ui, factor = 1) {
  const o = {};
  for (const [k, list] of Object.entries(CHOICES)) o[k] = Math.min(CEILING[k], (list.includes(ui && ui[k]) ? ui[k] : DEFAULTS[k]) * factor);
  return { reply: o.captureReplyMB * 1048576, total: o.captureTotalMB * 1048576, file: o.saveFileMB * 1048576, saveTotal: o.saveTotalMB * 1048576, mb: o };
}
module.exports = { CHOICES, DEFAULTS, CEILING, RAISE, get };
