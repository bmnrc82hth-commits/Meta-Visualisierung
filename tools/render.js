// Erzeugt für jede Halle in hallen/<name>/:
//   1.png        Hintergrund mit MTF-Logo
//   vorschau.png Vorschau mit Beispielwerten (aus beispielwerte.json)
// und im Hauptordner die ZIP-Datei MTF_<Halle>_CMI.zip mit den vier C.M.I.-Dateien.
// Aufruf:  node tools/render.js            (alle Hallen)
//          node tools/render.js meta-hall  (nur eine Halle)
// Logo: tools/mtf_logo.png
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const tools = path.join(root, 'tools');
const hallenDir = path.join(root, 'hallen');

const logoFile = ['mtf_logo.png', 'mtf_logo.jpg']
  .map(f => path.join(tools, f)).find(f => fs.existsSync(f));
const mime = { '.png': 'image/png', '.jpg': 'image/jpeg' }[path.extname(logoFile)];
const logoSrc = `data:${mime};base64,${fs.readFileSync(logoFile).toString('base64')}`;

function cgiToHtml(cgi, sample) {
  return cgi.split(/\r?\n/).map(l => {
    if (l.startsWith('t ')) return l.slice(2);
    if (l.startsWith('c o c ')) { const k = l.slice(6).trim(); return sample[k] ?? '--'; }
    return '';
  }).join('\n');
}

(async () => {
  const only = process.argv[2];
  const hallen = fs.readdirSync(hallenDir)
    .filter(h => fs.existsSync(path.join(hallenDir, h, '1.cgi')))
    .filter(h => !only || h === only);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });

  // Hintergrund einmal rendern
  const bg = fs.readFileSync(path.join(tools, 'background.html'), 'utf8').replace('LOGO_SRC', logoSrc);
  await page.setContent(bg, { waitUntil: 'load' });
  const bgPng = await page.screenshot();

  for (const h of hallen) {
    const dir = path.join(hallenDir, h);
    fs.writeFileSync(path.join(dir, '1.png'), bgPng);

    const sampleFile = path.join(dir, 'beispielwerte.json');
    const sample = fs.existsSync(sampleFile) ? JSON.parse(fs.readFileSync(sampleFile, 'utf8')) : {};
    const html = fs.readFileSync(path.join(dir, '1.html'), 'utf8');
    const style = html.match(/<style[\s\S]*<\/style>/)[0];
    const script = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1]
      .replace(/^\s*\$\(.*$/m, '');                     // jQuery-Zeile (nur auf dem C.M.I.)
    const body = cgiToHtml(fs.readFileSync(path.join(dir, '1.cgi'), 'utf8'), sample);
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8">${style}
      <style>body{margin:0}#values{position:relative;background:url(data:image/png;base64,${bgPng.toString('base64')}) no-repeat}</style>
      </head><body><div id="values">${body}</div></body></html>`, { waitUntil: 'load' });
    await page.addScriptTag({ content: script });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(dir, process.env.OUT || 'vorschau.png') });

    const name = h.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join('_');
    const zip = path.join(root, `MTF_${name}_CMI.zip`);
    if (fs.existsSync(zip)) fs.unlinkSync(zip);
    execFileSync('zip', ['-q', '-j', '-X', zip, ...['1.html', '1.cgi', '1.png', 'config.tas'].map(f => path.join(dir, f))]);
    console.log(`OK: ${h} -> vorschau.png, 1.png, ${path.basename(zip)}`);
  }
  await browser.close();
})();
