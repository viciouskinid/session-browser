'use strict';
// The flat line icons of the right-click menu, same drawing style as ui/icons.js (16 x 16, 1.5 px round strokes, one colour).
// A native menu cannot draw SVG, so tools/build-icons.js turns each one into PNGs under assets/menu-icons/{light,dark}/ (light = for a light menu,
// dark strokes) in two sizes (name.png 16 px, name@2x.png 32 px). main.js loads them for the menu that matches the system theme.
const ICONS = {
  back: '<path d="M13 8H3M7 4L3 8l4 4"/>',
  forward: '<path d="M3 8h10M9 4l4 4-4 4"/>',
  reload: '<path d="M13 8a5 5 0 1 1-1.6-3.7"/><path d="M13 2.8v3h-3"/>',
  copy: '<rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.2"/><path d="M10.5 5.5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h1.5"/>',
  cut: '<circle cx="4.5" cy="11.5" r="1.8"/><circle cx="11.5" cy="11.5" r="1.8"/><path d="M5.6 10L11 2.5M10.4 10L5 2.5"/>',
  paste: '<rect x="3.5" y="3" width="9" height="10.5" rx="1.2"/><path d="M6 3V2.2h4V3M6 7h4M6 9.5h4"/>',
  pasteplain: '<rect x="3.5" y="3" width="9" height="10.5" rx="1.2"/><path d="M6 3V2.2h4V3M6 6.5h4M8 6.5v5"/>',
  selectall: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke-dasharray="2.2 1.6"/><path d="M5.5 8l1.8 1.8 3.2-3.6"/>',
  undo: '<path d="M3.5 6.5h6a3 3 0 0 1 0 6H6"/><path d="M6 3.8L3.3 6.5 6 9.2"/>',
  redo: '<path d="M12.5 6.5h-6a3 3 0 0 0 0 6H10"/><path d="M10 3.8l2.7 2.7L10 9.2"/>',
  newtab: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M8 5.8v4.4M5.8 8h4.4"/>',
  external: '<path d="M9 3h4v4M13 3L7.5 8.5"/><path d="M11 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.5"/>',
  link: '<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.6.6"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.6-.6"/>',
  image: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1"/><path d="M3 12l3.5-3.2 2.5 2.2 2-1.8 2.5 2.3"/>',
  save: '<path d="M8 2.5v7M5 7l3 3 3-3M3 12.5h10"/>',
  search: '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>',
  key: '<circle cx="5.5" cy="10.5" r="2.5"/><path d="M7.3 8.7L13 3M11 5l1.8 1.8M9.5 6.5l1.5 1.5"/>',
  spell: '<path d="M2.5 9.5L5 3l2.5 6.5M3.4 7.4h3.2"/><path d="M9 11.5l2 2 3.5-4.5"/>',
  add: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5.5v5M5.5 8h5"/>',
  define: '<path d="M3 3.5a1 1 0 0 1 1-1h8v10H4.5A1.5 1.5 0 0 0 3 13.5z"/><path d="M3 13.5h9.5M6 5.5h4"/>',
  synonyms: '<path d="M3 5.5h9M9.5 3L12 5.5 9.5 8M13 10.5H4M6.5 8L4 10.5 6.5 13"/>',
  settings: '<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>',
  console: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M4.8 6.5L7 8.5l-2.2 2M8.5 10.5h2.7"/>',
  exit: '<path d="M6.5 2.8H4a1 1 0 0 0-1 1v8.4a1 1 0 0 0 1 1h2.5M9.5 5.2L12.3 8 9.5 10.8M12.3 8H6.5"/>',
  print: '<path d="M4.5 6V2.5h7V6M4.5 11.5h-1a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-1"/><rect x="4.5" y="9.5" width="7" height="4"/>'
};
const COLORS = { light: '#4b5263', dark: '#c9ced8' };   // stroke colour for a light menu / for a dark menu
const svg = (name, color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
module.exports = { ICONS, COLORS, svg };
