// MTF Übersicht-Server (Testbetrieb auf dem Laptop)
// Meldet sich stellvertretend bei allen C.M.I. an und zeigt alle Hallen auf einer Seite.
// Start: node server.js   ->   im Browser http://localhost:8080 öffnen
// Benötigt nur Node.js (keine weiteren Pakete).
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const DIR = __dirname;
const cfgFile = path.join(DIR, 'config.json');
if (!fs.existsSync(cfgFile)) {
  console.error('config.json fehlt. Bitte config.beispiel.json kopieren, in config.json umbenennen und ausfüllen.');
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
const PORT = cfg.port || 8080;
const BIND = cfg.nurDieserRechner === false ? '0.0.0.0' : '127.0.0.1';

// ---------- Cookie-Speicher je Halle (damit niemand sich im Browser anmelden muss) ----------
const jarFile = path.join(DIR, 'anmeldungen.json');
let jars = {};
try { jars = JSON.parse(fs.readFileSync(jarFile, 'utf8')); } catch (e) { jars = {}; }
function saveJars() { try { fs.writeFileSync(jarFile, JSON.stringify(jars, null, 1)); } catch (e) {} }
function storeCookies(id, setCookie) {
  if (!setCookie) return;
  [].concat(setCookie).forEach(c => {
    const parts = c.split(';').map(s => s.trim());
    const eq = parts[0].indexOf('=');
    if (eq < 1) return;
    const name = parts[0].slice(0, eq), value = parts[0].slice(eq + 1);
    const attrs = parts.slice(1).join(';').toLowerCase();
    const key = /domain=/.test(attrs) ? 'alle' : id;     // Cookie für mehrere C.M.I. -> für alle Hallen merken
    const jar = jars[key] || (jars[key] = {});
    const maxAge = /max-age=(-?\d+)/.exec(attrs);
    const exp = /expires=([^;]+)/.exec(attrs);
    const gone = (maxAge && +maxAge[1] <= 0) || (exp && Date.parse(exp[1]) < Date.now()) || value === '';
    if (gone) delete jar[name]; else jar[name] = value;
  });
  saveJars();
}
function cookieHeader(id) {
  const jar = Object.assign({}, jars.alle || {}, jars[id] || {});
  return Object.keys(jar).map(k => k + '=' + jar[k]).join('; ');
}
// Adressen aller C.M.I. -> lokale Ports (damit Links zwischen den Hallen auch über den Server laufen)
const PORTAL = (cfg.portal || 'https://cmi.ta.co.at').replace(/\/+$/, '');
const PORTAL_PORT = PORT + 1 + cfg.hallen.length;
const ORIGINS = cfg.hallen.map((h, i) => { const u = new URL(h.url); return [u.protocol + '//' + u.host, PORT + 1 + i]; })
  .concat([[PORTAL, PORTAL_PORT]]);
function rewrite(text, hostname) {
  ORIGINS.forEach(o => { text = text.split(o[0]).join('http://' + hostname + ':' + o[1]); });
  return text;
}

// ---------- Anmeldung beim C.M.I.: Basic oder Digest (je nachdem, was der C.M.I. verlangt) ----------
const crypto = require('crypto');
const md5 = s => crypto.createHash('md5').update(s).digest('hex');
function parseChallenge(hdr) {
  const list = [].concat(hdr || []);
  const d = list.find(x => /^digest/i.test(x));
  if (!d) return null;
  const c = {}; d.replace(/(\w+)=("([^"]*)"|[^,\s]+)/g, (m, k, v, q) => { c[k.toLowerCase()] = q !== undefined ? q : v; });
  return c;
}
function digestHeader(h, ch, method, uri) {
  ch.nc = (ch.nc || 0) + 1;
  const nc = ('00000000' + ch.nc.toString(16)).slice(-8);
  const cnonce = crypto.randomBytes(8).toString('hex');
  const ha1 = md5(h.benutzer + ':' + ch.realm + ':' + (h.passwort || ''));
  const ha2 = md5(method + ':' + uri);
  const qop = ch.qop ? (ch.qop.split(',').map(s => s.trim()).indexOf('auth') >= 0 ? 'auth' : ch.qop.split(',')[0].trim()) : null;
  const resp = qop ? md5([ha1, ch.nonce, nc, cnonce, qop, ha2].join(':')) : md5([ha1, ch.nonce, ha2].join(':'));
  let s = 'Digest username="' + h.benutzer + '", realm="' + ch.realm + '", nonce="' + ch.nonce + '", uri="' + uri + '", response="' + resp + '"';
  if (ch.opaque) s += ', opaque="' + ch.opaque + '"';
  if (ch.algorithm) s += ', algorithm=' + ch.algorithm;
  if (qop) s += ', qop=' + qop + ', nc=' + nc + ', cnonce="' + cnonce + '"';
  return s;
}

// ---------- Weiterleitung zu einem C.M.I. ----------
function makeProxy(h, id, port) {
  const target = new URL(h.url);
  const origin = target.protocol + '//' + target.host;
  const lib = target.protocol === 'https:' ? https : http;
  const basic = h.benutzer ? 'Basic ' + Buffer.from(h.benutzer + ':' + (h.passwort || '')).toString('base64') : null;
  let challenge = null;   // zuletzt verlangte Digest-Anmeldung

  function send(method, url, headers, body, cb) {
    const hd = Object.assign({}, headers);
    if (h.benutzer) hd.authorization = challenge ? digestHeader(h, challenge, method, url) : basic;
    const up = lib.request({ protocol: target.protocol, hostname: target.hostname, port: target.port || undefined, method, path: url, headers: hd }, cb);
    up.on('error', e => cb(null, e));
    up.end(body);
  }

  const server = http.createServer((req, res) => {
    const self = 'http://' + (req.headers.host || ('localhost:' + port));
    const headers = Object.assign({}, req.headers);
    headers.host = target.host;
    headers['accept-encoding'] = 'identity';
    delete headers.cookie; delete headers.authorization;
    const ck = cookieHeader(id);
    if (ck) headers.cookie = ck;
    if (headers.referer) headers.referer = headers.referer.split(self).join(origin);
    if (headers.origin) headers.origin = origin;

    const chunks = [];
    req.on('data', d => chunks.push(d));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (req.method === 'POST' && /urlencoded/.test(String(req.headers['content-type'] || ''))) {
        const felder = body.toString('latin1').split('&').map(x => decodeURIComponent(x.split('=')[0] || '')).filter(Boolean);
        console.log(h.name + '  Formular gesendet an ' + req.url.slice(0, 60) + '  Felder: ' + felder.join(', '));   // nur Namen, keine Werte
      }
      let tries = 0;
      const handle = (upRes, err) => {
        if (err) { res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('C.M.I. ' + h.name + ' nicht erreichbar: ' + err.message); }
        const ch = upRes.statusCode === 401 && h.benutzer ? parseChallenge(upRes.headers['www-authenticate']) : null;
        if (ch && tries++ < 1) { upRes.resume(); challenge = ch; return send(req.method, req.url, headers, body, handle); }
        storeCookies(id, upRes.headers['set-cookie']);
        const sc = [].concat(upRes.headers['set-cookie'] || []).map(c => c.split('=')[0]);
        const wa = upRes.headers['www-authenticate'];
        console.log(h.name + '  ' + req.method + ' ' + req.url.slice(0, 60) + '  ->  ' + upRes.statusCode +
          (wa ? '  Anmeldung verlangt: ' + String(wa).slice(0, 40) : '') +
          (upRes.headers.location ? '  weiter zu ' + upRes.headers.location.slice(0, 60) : '') + (sc.length ? '  Cookies: ' + sc.join(',') : ''));
        const out = Object.assign({}, upRes.headers);
        delete out['set-cookie'];
        delete out['x-frame-options'];
        delete out['content-security-policy'];
        delete out['strict-transport-security'];
        if (h.benutzer) delete out['www-authenticate'];   // Zugang hinterlegt: keine Anmelde-Abfrage im Browser
        const hn = String(req.headers.host || 'localhost').split(':')[0];
        if (out.location) out.location = rewrite(out.location, hn);
        const type = String(out['content-type'] || '');
        if (/text|javascript|json|xml/.test(type)) {
          const parts = [];
          upRes.on('data', d => parts.push(d));
          upRes.on('end', () => {
            const buf = Buffer.from(rewrite(Buffer.concat(parts).toString('latin1'), hn), 'latin1');
            delete out['transfer-encoding'];
            out['content-length'] = buf.length;
            res.writeHead(upRes.statusCode, out); res.end(buf);
          });
        } else {
          res.writeHead(upRes.statusCode, out); upRes.pipe(res);
        }
      };
      send(req.method, req.url, headers, body, handle);
    });
  });

  // Selbsttest beim Start: zeigt im Fenster, wie der C.M.I. antwortet
  let lastTest = '';
  server.selbsttest = (leise) => {
    const u = target.pathname + target.search;
    let tries = 0;
    const done = (r, err) => {
      if (err) return console.log('[Test] ' + h.name + ': nicht erreichbar (' + err.message + ')');
      const ch = r.statusCode === 401 && h.benutzer ? parseChallenge(r.headers['www-authenticate']) : null;
      if (ch && tries++ < 1) { r.resume(); challenge = ch; return send('GET', u, { host: target.host, 'accept-encoding': 'identity' }, Buffer.alloc(0), done); }
      storeCookies(id, r.headers['set-cookie']);
      const p = []; r.on('data', d => p.push(d));
      r.on('end', () => {
        const txt = Buffer.concat(p).toString('latin1').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        const line = '[Test] ' + h.name + ': ' + r.statusCode + (r.headers['www-authenticate'] ? '  Anmeldeart: ' + String(r.headers['www-authenticate']).split(' ')[0] : '') +
          (challenge ? '  (Digest)' : h.benutzer ? '  (Basic)' : '') + '  Text: ' + txt;
        if (!leise || line !== lastTest) console.log(line + (leise ? '  (' + new Date().toLocaleTimeString() + ')' : ''));
        lastTest = line;
      });
    };
    send('GET', u, { host: target.host, 'accept-encoding': 'identity', cookie: cookieHeader(id) }, Buffer.alloc(0), done);
  };
  return server;
}

// ---------- Übersichtsseite ----------
function overviewHtml() {
  let html = fs.readFileSync(path.join(DIR, '..', 'uebersicht', 'MTF_Uebersicht.html'), 'utf8');
  const list = cfg.hallen.map((h, i) => {
    const p = new URL(h.url);
    return "  { name: " + JSON.stringify(h.name) + ", url: 'http://' + location.hostname + ':" + (PORT + 1 + i) + "' + " + JSON.stringify(p.pathname + p.search + p.hash) + " }";
  }).join(',\n');
  html = html.replace('<span class="hint">', '<a class="btn" id="mtflogin" target="_blank" rel="noopener">Anmelden (Webportal)</a>' +
    '<script>document.getElementById("mtflogin").href = "http://" + location.hostname + ":' + PORTAL_PORT + '/";</script>\n  <span class="hint">');
  return html.replace(/var HALLEN = \[[\s\S]*?\];/, 'var HALLEN = [\n' + list + '\n];');
}

http.createServer((req, res) => {
  if (req.url === '/' || req.url.indexOf('/index') === 0) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(overviewHtml());
  } else { res.writeHead(404); res.end(); }
}).listen(PORT, BIND, () => console.log('Übersicht:  http://localhost:' + PORT));

cfg.hallen.forEach((h, i) => {
  const port = PORT + 1 + i, id = 'h' + i;
  const srv = makeProxy(h, id, port);
  srv.listen(port, BIND, () => { console.log(h.name + ':  http://localhost:' + port + '  ->  ' + h.url); setTimeout(() => srv.selbsttest(false), 500 + i * 300); });
  setInterval(() => srv.selbsttest(true), 4 * 60 * 1000);   // hält die Anmeldung wach
});

// Webportal (Anmeldung) ebenfalls über den Server, damit die Anmeldung hier gespeichert wird
makeProxy({ name: 'Webportal', url: PORTAL + '/' }, 'portal', PORTAL_PORT)
  .listen(PORTAL_PORT, BIND, () => console.log('Webportal (Anmeldung):  http://localhost:' + PORTAL_PORT + '  ->  ' + PORTAL));
