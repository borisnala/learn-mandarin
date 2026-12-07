// Renders art/icon.svg into every icon the app ships: node scripts/render_icons.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, ".."), svg = fs.readFileSync(path.join(root, "art/icon.svg"), "utf8");
(async () => {
  const b = await chromium.launch();
  const out = [["icon-512.png", 512, 0], ["icon-192.png", 192, 0], ["apple-touch-icon.png", 180, 0], ["favicon-32.png", 32, 0], ["icon-maskable.png", 512, .1]];
  for (const [name, size, pad] of out) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    // maskable: the glyph inside the 80% safe zone, the tile colour to the edge
    const inner = Math.round(size * (1 - pad * 2));
    await p.setContent(`<body style="margin:0;background:#eceef2;display:grid;place-items:center;height:${size}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</body>`);
    await p.screenshot({ path: path.join(root, "public", name) });
    await p.close();
  }
  await b.close();
})();
