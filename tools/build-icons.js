'use strict';
// Renders src/menuicons.js into the PNG files the right-click menu uses (assets/menu-icons/<light|dark>/<name>.png and <name>@2x.png).
// Run by hand when an icon changes:   node tools/build-icons.js   (needs playwright-core and its Chromium; the PNGs are committed, the app does not need this)
const fs = require('fs'), path = require('path');
const { ICONS, COLORS, svg } = require('../src/menuicons.js');
(async () => {
  let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
  const chromium = pw.chromium;
  const b = await chromium.launch();
  for (const scale of [1, 2]) {
    const page = await (await b.newContext({ deviceScaleFactor: scale, viewport: { width: 16, height: 16 } })).newPage();
    for (const theme of Object.keys(COLORS)) {
      const dir = path.join(__dirname, '..', 'assets', 'menu-icons', theme); fs.mkdirSync(dir, { recursive: true });
      for (const name of Object.keys(ICONS)) {
        await page.setContent(`<body style="margin:0;background:transparent">${svg(name, COLORS[theme])}</body>`);
        await page.screenshot({ path: path.join(dir, name + (scale === 2 ? '@2x' : '') + '.png'), omitBackground: true, clip: { x: 0, y: 0, width: 16, height: 16 } });
      }
    }
  }
  await b.close(); console.log(Object.keys(ICONS).length + ' icons x 2 themes x 2 sizes');
})();
