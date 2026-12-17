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
const ORIGINS = cfg.hallen.map((h, i) => { const u = new URL(h.url); return [u.protocol + '//' + u.host, PORT + 1 + i]; });
function rewrite(text, hostname) {
  ORIGINS.forEach(o => { text = text.split(o[0]).join('http://' + hostname + ':' + o[1]); });
  return text;
}

// ---------- Weiterleitung zu einem C.M.I. ----------
function makeProxy(h, id, port) {
  const target = new URL(h.url);
  const origin = target.protocol + '//' + target.host;
  const lib = target.protocol === 'https:' ? https : http;
  const auth = h.benutzer ? 'Basic ' + Buffer.from(h.benutzer + ':' + (h.passwort || '')).toString('base64') : null;

  return http.createServer((req, res) => {
    const self = 'http://' + (req.headers.host || ('localhost:' + port));
    const headers = Object.assign({}, req.headers);
    headers.host = target.host;
    headers['accept-encoding'] = 'identity';
    delete headers.cookie;
    const ck = cookieHeader(id);
    if (ck) headers.cookie = ck;
    if (auth) headers.authorization = auth;
    if (headers.referer) headers.referer = headers.referer.split(self).join(origin);
    if (headers.origin) headers.origin = origin;

    const up = lib.request({
      protocol: target.protocol, hostname: target.hostname, port: target.port || undefined,
      method: req.method, path: req.url, headers
    }, upRes => {
      storeCookies(id, upRes.headers['set-cookie']);
      const sc = [].concat(upRes.headers['set-cookie'] || []).map(c => c.split('=')[0]);
      console.log(h.name + '  ' + req.method + ' ' + req.url.slice(0, 60) + '  ->  ' + upRes.statusCode +
        (upRes.headers.location ? '  weiter zu ' + upRes.headers.location.slice(0, 60) : '') + (sc.length ? '  Cookies: ' + sc.join(',') : ''));
      const out = Object.assign({}, upRes.headers);
      delete out['set-cookie'];
      delete out['x-frame-options'];
      delete out['content-security-policy'];
      delete out['strict-transport-security'];
      if (auth) delete out['www-authenticate'];   // Zugang hinterlegt: keine Anmelde-Abfrage im Browser
      const hn = String(req.headers.host || 'localhost').split(':')[0];
      if (out.location) out.location = rewrite(out.location, hn);
      const type = String(out['content-type'] || '');
      if (/text|javascript|json|xml/.test(type)) {
        const chunks = [];
        upRes.on('data', d => chunks.push(d));
        upRes.on('end', () => {
          let body = rewrite(Buffer.concat(chunks).toString('latin1'), hn);
          const buf = Buffer.from(body, 'latin1');
          delete out['transfer-encoding'];
          out['content-length'] = buf.length;
          res.writeHead(upRes.statusCode, out); res.end(buf);
        });
      } else {
        res.writeHead(upRes.statusCode, out); upRes.pipe(res);
      }
    });
    up.on('error', e => { res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }); res.end('C.M.I. ' + h.name + ' nicht erreichbar: ' + e.message); });
    req.pipe(up);
  });
}

// ---------- Übersichtsseite ----------
function overviewHtml() {
  let html = fs.readFileSync(path.join(DIR, '..', 'uebersicht', 'MTF_Uebersicht.html'), 'utf8');
  const list = cfg.hallen.map((h, i) => {
    const p = new URL(h.url);
    return "  { name: " + JSON.stringify(h.name) + ", url: 'http://' + location.hostname + ':" + (PORT + 1 + i) + "' + " + JSON.stringify(p.pathname + p.search + p.hash) + " }";
  }).join(',\n');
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
  makeProxy(h, id, port).listen(port, BIND, () => console.log(h.name + ':  http://localhost:' + port + '  ->  ' + h.url));
});
