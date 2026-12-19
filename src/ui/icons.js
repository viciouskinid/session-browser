'use strict';
// The flat line icons shared by the Downloads panel and the download balloon, so both always show the same picture for the same action.
// Drawn as SVG (centred, and they follow the theme colour). Callers give every icon a tooltip and an accessible label.
const ICONS = {
  folder: '<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.7H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>',
  rename: '<path d="M10.5 3.5l2 2L6 12l-2.8.8L4 10z"/><path d="M9 5l2 2"/>',
  remove: '<circle cx="8" cy="8" r="5.5"/><path d="M5.5 8h5"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v4M9.2 7v4"/>',
  pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
  play: '<path d="M5 3.5l7 4.5-7 4.5z"/>',
  cancel: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  clear: '<path d="M3 4.5h8M3 8h5.5M3 11.5h4"/><path d="M10.5 9.5l3 3M13.5 9.5l-3 3"/>',
  x: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  // a folder with a zip down the middle: open the extracted folder. The second has a cross beside the zip: extract, open, and delete the zip.
  zip: '<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.7H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M8 6.4v5.2" stroke-dasharray="1.1 1.5"/>',
  zipdel: '<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.7H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M5.2 6.4v5.2" stroke-dasharray="1.1 1.5"/><path d="M8.8 8l3 3M11.8 8l-3 3"/>',
  zipup: '<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.7H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M8 11.4V6.6M5.8 8.6 8 6.4l2.2 2.2" stroke-linecap="round" stroke-linejoin="round"/>',   // a folder with an arrow up out of it: zip this folder again
  bolt: '<path d="M8.8 1.8L3.8 9h3.7l-.6 5.2 5.3-7.4H8.3z"/>',
  eye: '<path d="M1.5 8S4 3.6 8 3.6 14.5 8 14.5 8 12 12.4 8 12.4 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/>',
  eyeoff: '<path d="M1.5 8S4 3.6 8 3.6 14.5 8 14.5 8 12 12.4 8 12.4 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/><path d="M2.5 2.5l11 11"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.6-3.7"/><path d="M13 2.8v3h-3"/>',
  signin: '<path d="M7 3h5a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H7"/><path d="M3 8h7M7.5 5.5L10 8l-2.5 2.5"/>',
  link: '<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.6.6"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.6-.6"/>',
  newtab: '<rect x="2.5" y="4" width="11" height="9" rx="1.5"/><path d="M2.5 7h11M8 8.8v2.6M6.7 10.1h2.6"/>',
  explore: '<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.7H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M5 8.5h6M5 10.8h4"/>',
  back: '<path d="M9.5 3.5L5 8l4.5 4.5"/>',
  up: '<path d="M8 13V3.5M4 7l4-4 4 4"/>',
  copy: '<rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.2"/><path d="M3 10.5V4a1 1 0 0 1 1-1h6.5"/>',
  open: '<path d="M9 3h4v4M13 3L7.5 8.5"/><path d="M11 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.5"/>'
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.5'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = ICONS[name] || ''; return s;
}
