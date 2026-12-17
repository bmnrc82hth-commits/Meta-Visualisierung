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
const PORTAL_START = cfg.portal || 'https://cmi.ta.co.at/portal/ta/overview/';
const PORTAL = new URL(PORTAL_START).origin;
const LOGIN = cfg.webportal || (cfg.hallen.find(h => h.benutzer) || {});   // { benutzer, passwort } für die automatische Anmeldung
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
        if (r.statusCode === 401 && id !== 'portal') autoLogin(() => {});
        if (!leise || line !== lastTest) console.log(line + (leise ? '  (' + new Date().toLocaleTimeString() + ')' : ''));
        lastTest = line;
      });
    };
    send('GET', u, { host: target.host, 'accept-encoding': 'identity', cookie: cookieHeader(id) }, Buffer.alloc(0), done);
  };
  return server;
}

// ---------- Automatische Anmeldung im TA-Webportal ----------
// Holt die Anmeldeseite, sucht das Formular mit Passwortfeld, füllt Benutzer/Passwort aus,
// schickt es ab und öffnet danach jede Halle einmal, damit alle Sitzungs-Cookies gespeichert sind.
const HOSTJAR = {};
cfg.hallen.forEach((h, i) => { HOSTJAR[new URL(h.url).host] = 'h' + i; });
HOSTJAR[new URL(PORTAL).host] = 'portal';
function jarFor(u) { return HOSTJAR[u.host] || ('x:' + u.host); }

function req2(method, url, body, extra, cb, hops) {
  hops = hops || 0;
  const u = new URL(url);
  const lib = u.protocol === 'https:' ? https : http;
  const hd = Object.assign({ 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MTF-Uebersicht', 'accept': 'text/html,application/xhtml+xml,*/*', 'accept-encoding': 'identity', 'accept-language': 'de-AT,de;q=0.9' }, extra || {});
  const ck = cookieHeader(jarFor(u)); if (ck) hd.cookie = ck;
  if (body) { hd['content-type'] = hd['content-type'] || 'application/x-www-form-urlencoded'; hd['content-length'] = Buffer.byteLength(body); }
  const r = lib.request({ protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, method, path: u.pathname + u.search, headers: hd }, res => {
    storeCookies(jarFor(u), res.headers['set-cookie']);
    const parts = []; res.on('data', d => parts.push(d));
    res.on('end', () => {
      const loc = res.headers.location;
      if (loc && res.statusCode >= 300 && res.statusCode < 400 && hops < 12) {
        const next = new URL(loc, u).toString();
        const keep = res.statusCode === 307 || res.statusCode === 308;
        return req2(keep ? method : 'GET', next, keep ? body : null, { referer: url }, cb, hops + 1);
      }
      cb(null, { status: res.statusCode, url, text: Buffer.concat(parts).toString('utf8') });
    });
  });
  r.on('error', e => cb(e));
  r.setTimeout(20000, () => r.destroy(new Error('Zeitüberschreitung')));
  r.end(body || undefined);
}
const get2 = (url, cb) => req2('GET', url, null, null, cb);
const attr = (tag, n) => { const m = new RegExp('\\s' + n + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? (m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]) : null; };
const unent = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
function findLoginForm(html) {
  const forms = html.match(/<form[\s\S]*?<\/form>/gi) || [];
  for (const f of forms) {
    if (!/type\s*=\s*["']?password/i.test(f)) continue;
    const open = /<form[^>]*>/i.exec(f)[0];
    const inputs = (f.match(/<input[^>]*>/gi) || []).map(t => ({ name: attr(t, 'name'), type: (attr(t, 'type') || 'text').toLowerCase(), value: unent(attr(t, 'value') || ''), checked: /\schecked/i.test(t) }));
    (f.match(/<button[^>]*>/gi) || []).forEach(t => { if (attr(t, 'name') && (attr(t, 'type') || 'submit').toLowerCase() === 'submit') inputs.push({ name: attr(t, 'name'), type: 'submit', value: unent(attr(t, 'value') || '') }); });
    return { action: unent(attr(open, 'action') || ''), method: (attr(open, 'method') || 'post').toUpperCase(), inputs };
  }
  return null;
}
let loginLaeuft = false, letzterLogin = 0, warten = [];
function autoLogin(fertig) {
  fertig = fertig || (() => {});
  if (!LOGIN.benutzer) { console.log('[Anmeldung] kein Benutzer in config.json'); return fertig(); }
  if (loginLaeuft) return warten.push(fertig);
  if (Date.now() - letzterLogin < 90 * 1000) return fertig();
  loginLaeuft = true; letzterLogin = Date.now(); warten = [fertig];
  const ende = msg => { if (msg) console.log('[Anmeldung] ' + msg); loginLaeuft = false; const w = warten; warten = []; w.forEach(f => f()); };
  get2(PORTAL_START, (e, r) => {
    if (e) return ende('Webportal nicht erreichbar: ' + e.message);
    const form = findLoginForm(r.text);
    if (!form) { console.log('[Anmeldung] kein Anmeldeformular gefunden (Status ' + r.status + ', Seite ' + r.url + ') - evtl. schon angemeldet'); return hallenOeffnen(r, ende); }
    let userSet = false, pwSet = false;
    const pairs = [];
    form.inputs.forEach(i => {
      if (!i.name) return;
      let v = i.value;
      if (i.type === 'password') { if (pwSet) return; v = LOGIN.passwort || ''; pwSet = true; }
      else if (!userSet && /^(text|email)$/.test(i.type)) { v = LOGIN.benutzer; userSet = true; }
      else if (i.type === 'checkbox' || i.type === 'radio') { if (!i.checked && !/remember|stay|keep|angemeldet|merken|persist/i.test(i.name)) return; v = i.value || 'on'; }
      else if (i.type === 'submit' || i.type === 'image' || i.type === 'button' || i.type === 'reset') { if (pairs.some(p => p.sub)) return; pairs.push({ k: i.name, v, sub: true }); return; }
      pairs.push({ k: i.name, v });
    });
    const action = new URL(form.action || r.url, r.url).toString();
    console.log('[Anmeldung] Formular ' + form.method + ' ' + action + '  Felder: ' + pairs.map(p => p.k).join(', '));
    const body = pairs.map(p => encodeURIComponent(p.k) + '=' + encodeURIComponent(p.v)).join('&');
    const done = (e2, r2) => {
      if (e2) return ende('Fehler beim Anmelden: ' + e2.message);
      const nochLogin = !!findLoginForm(r2.text);
      console.log('[Anmeldung] Antwort ' + r2.status + '  Seite ' + r2.url + (nochLogin ? '  -> Anmeldeformular kommt wieder (Benutzer/Passwort falsch?)' : '  -> angemeldet'));
      const fehler = /(falsch|ung(ü|&uuml;)ltig|invalid|incorrect|fehlgeschlagen)[^<]{0,80}/i.exec(r2.text);
      if (nochLogin && fehler) console.log('[Anmeldung] Meldung: ' + fehler[0].replace(/\s+/g, ' '));
      get2(PORTAL_START, (e3, r3) => hallenOeffnen(r3 || r2, ende));
    };
    if (form.method === 'GET') { const a = new URL(action); a.search = body; get2(a.toString(), done); }
    else req2('POST', action, body, { referer: r.url, origin: PORTAL }, done);
  });
}
function hallenOeffnen(seite, ende) {
  // Links aus dem Webportal zu den Hallen (falls das Portal z.B. einen Anmelde-Schlüssel im Link mitgibt)
  const links = [];
  const html = (seite && seite.text) || '';
  (html.match(/(href|src|data-[\w-]+)\s*=\s*["'][^"']+["']/gi) || []).forEach(m => {
    const v = unent(m.replace(/^[^=]+=\s*["']|["']$/g, ''));
    try { const u = new URL(v, seite.url); if (HOSTJAR[u.host] && HOSTJAR[u.host] !== 'portal') links.push(u.toString()); } catch (e) {}
  });
  const todo = Array.from(new Set(links)).concat(cfg.hallen.map(h => h.url.split('#')[0]));
  let n = 0;
  const weiter = () => {
    if (n >= todo.length) {
      const ck = Object.keys(jars.alle || {});
      return ende('fertig. Gemeinsame Cookies: ' + (ck.length ? ck.join(',') : 'keine') + '  Portal-Cookies: ' + Object.keys(jars.portal || {}).join(','));
    }
    const url = todo[n++];
    get2(url, (e, r) => {
      if (!e && n > todo.length - cfg.hallen.length) {
        const h = cfg.hallen[n - 1 - (todo.length - cfg.hallen.length)];
        const txt = r.text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
        console.log('[Anmeldung] ' + h.name + ': ' + r.status + '  ' + txt);
      }
      weiter();
    });
  };
  weiter();
}

// ---------- Übersichtsseite ----------
function overviewHtml() {
  let html = fs.readFileSync(path.join(DIR, '..', 'uebersicht', 'MTF_Uebersicht.html'), 'utf8');
  const list = cfg.hallen.map((h, i) => {
    const p = new URL(h.url);
    return "  { name: " + JSON.stringify(h.name) + ", url: 'http://' + location.hostname + ':" + (PORT + 1 + i) + "' + " + JSON.stringify(p.pathname + p.search + p.hash) + " }";
  }).join(',\n');
  html = html.replace('<span class="hint">', '<a class="btn" id="mtflogin" target="_blank" rel="noopener">Anmelden (Webportal)</a>' +
    '<script>document.getElementById("mtflogin").href = "http://" + location.hostname + ":' + PORTAL_PORT + '' + JSON.stringify(new URL(PORTAL_START).pathname).slice(1, -1) + '";</script>\n  <span class="hint">');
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
  srv.listen(port, BIND, () => { console.log(h.name + ':  http://localhost:' + port + '  ->  ' + h.url); });
  setTimeout(() => autoLogin(() => srv.selbsttest(false)), 300);
  setInterval(() => srv.selbsttest(true), 4 * 60 * 1000);   // hält die Anmeldung wach
});

// Webportal (Anmeldung) ebenfalls über den Server, damit die Anmeldung hier gespeichert wird
makeProxy({ name: 'Webportal', url: PORTAL + '/' }, 'portal', PORTAL_PORT)
  .listen(PORTAL_PORT, BIND, () => console.log('Webportal (Anmeldung):  http://localhost:' + PORTAL_PORT + '  ->  ' + PORTAL));
