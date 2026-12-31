/**
 * دور الكنترول — مدارس الأندلس الأهلية — Google Apps Script مستقل
 * (منفصل عن سكربت تجهيز اللجان، فما يأثر عليه)
 *
 * التركيب:
 * 1) افتح script.new وامسح الموجود والصق هذا الكود كاملًا واحفظ
 * 2) Deploy ← New deployment ← Web app
 *    Execute as: Me    |    Who has access: Anyone
 * 3) انسخ رابط الـ Web app (ينتهي بـ /exec) وأرسله
 *
 * كلمة مرور الإدارة: أول كلمة تكتبها في صفحة الإدارة (٤ أحرف فأكثر) تصير هي كلمة المرور.
 */
const PROPS = PropertiesService.getScriptProperties();
const CACHE = CacheService.getScriptCache();
const TZ = 'Asia/Riyadh';

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function rnd_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 16); }

/* التخزين مقسّم أجزاء لأن الحد لكل خانة 9 كيلوبايت */
function save_(s) {
  const t = JSON.stringify(s), n = Math.ceil(t.length / 2500), o = { S_n: String(n) };
  for (let i = 0; i < n; i++) o['S_' + i] = t.substr(i * 2500, 2500);
  PROPS.setProperties(o);
  try { CACHE.put('S', t, 21600); } catch (e) { CACHE.remove('S'); }
}
function stored_() {
  const p = PROPS.getProperties(), n = +p.S_n || 0;
  let t = '';
  for (let i = 0; i < n; i++) t += p['S_' + i] || '';
  return t ? JSON.parse(t) : { d: '', n: 0, open: true, q: [], h: [], names: [], k: rnd_() };
}
/* قراءة داخل القفل فقط */
function load_() {
  const c = CACHE.get('S'), s = c ? JSON.parse(c) : stored_();
  const d = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  if (s.d !== d) { s.d = d; s.n = 0; s.q = []; s.h = []; save_(s); }   // كل يوم يبدأ من رقم 1
  else if (!c) save_(s);
  return s;
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(load_()); } finally { lock.releaseLock(); }
}
function read_() {
  const c = CACHE.get('S');
  if (c) {
    const s = JSON.parse(c);
    if (s.d === Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')) return s;
  }
  return locked_(function (s) { return s; });
}

/* متوسط مدة التسليم بالملي ثانية من آخر 8 تسليمات اليوم */
function avg_(s) {
  const a = s.h.filter(function (x) { return x.r === 'd' && x.ct; }).slice(-8);
  if (!a.length) return 180000;
  const m = a.reduce(function (t, x) { return t + x.dt - x.ct; }, 0) / a.length;
  return Math.min(900000, Math.max(30000, m));
}
function view_(s, id) {
  const now = Date.now(), inside = s.q.filter(function (x) { return x.s === 'c'; }), avg = avg_(s);
  const o = { ok: true, now: now, open: s.open, total: s.q.length, inside: inside.map(function (x) { return x.n; }), avg: avg };
  if (id) {
    const i = s.q.findIndex(function (x) { return x.id === id; });
    if (i >= 0) {
      const x = s.q[i];
      let a = 0;
      s.q.forEach(function (y, j) { if (y.s === 'c' || j < i) a++; });
      o.me = { n: x.n, nm: x.nm, t: x.t, s: x.s, c: x.c, ack: !!x.ack, a: x.s === 'c' ? 0 : a };
      if (x.s === 'w') o.me.eta = now + a * avg / Math.max(1, inside.length);
    } else {
      const h = s.h.find(function (y) { return y.id === id; });
      o.me = h ? { n: h.n, nm: h.nm, s: h.r, dt: h.dt } : { s: 'x' };
    }
  }
  return o;
}
function admin_(s) {
  return { ok: true, now: Date.now(), open: s.open, k: s.k, names: s.names, avg: avg_(s),
    q: s.q.map(function (x) { return { id: x.id, n: x.n, nm: x.nm, t: x.t, s: x.s, c: x.c, ct: x.ct, ack: !!x.ack }; }),
    h: s.h.filter(function (x) { return x.r === 'd'; }).map(function (x) { return { n: x.n, nm: x.nm, t: x.t, dt: x.dt }; }) };
}
function auth_(key, create) {
  key = String(key || '');
  const saved = PROPS.getProperty('ADMIN_PASSWORD');
  if (saved) return key === saved;
  if (!create || key.length < 4) return false;
  PROPS.setProperty('ADMIN_PASSWORD', key);
  return true;
}
function book_(s, nm, tok) {
  const x = { id: rnd_(), tok: tok, n: ++s.n, nm: nm, t: Date.now(), s: 'w', c: 0 };
  s.q.push(x);
  return x;
}
function call_(x) { x.s = 'c'; x.c++; x.ct = x.ct || Date.now(); x.ack = false; }
function next_(s) { const x = s.q.find(function (y) { return y.s === 'w'; }); if (x) call_(x); }

function doGet(e) {
  const p = (e && e.parameter) || {}, s = read_();
  if (!p.k || p.k !== s.k) return json_({ ok: false, error: 'link' });
  const o = view_(s, p.id);
  if (p.names) o.names = s.names;
  return json_(o);
}

function doPost(e) {
  let d = {};
  try { d = JSON.parse(e.postData.contents || '{}'); } catch (err) {}

  if (d.action === 'admin') {
    if (!auth_(d.key, d.op === 'login')) return json_({ ok: false, error: 'auth' });
    if (d.op === 'state') return json_(admin_(read_()));
    return json_(locked_(function (s) {
      const i = s.q.findIndex(function (x) { return x.id === d.id; }), x = s.q[i];
      if (d.op === 'next') next_(s);
      else if (d.op === 'open') s.open = !!d.v;
      else if (d.op === 'names') {
        const seen = {};
        s.names = (Array.isArray(d.v) ? d.v : []).map(function (v) { return String(v).replace(/\s+/g, ' ').trim().slice(0, 60); })
          .filter(function (v) { return v && !seen[v] && (seen[v] = 1); }).slice(0, 300);
      }
      else if (d.op === 'add') {
        if (s.names.indexOf(d.v) >= 0 && !s.q.some(function (y) { return y.nm === d.v; })) book_(s, d.v, '');
      }
      else if (x && (d.op === 'done' || d.op === 'doneNext')) {
        s.q.splice(i, 1);
        s.h.push({ id: x.id, n: x.n, nm: x.nm, t: x.t, ct: x.ct, dt: Date.now(), r: 'd' });
        if (d.op === 'doneNext') next_(s);
      }
      else if (x && d.op === 'call') call_(x);
      else if (x && d.op === 'later') { s.q.splice(i, 1); x.s = 'w'; x.ct = 0; x.ack = false; s.q.push(x); }
      else if (x && d.op === 'del') { s.q.splice(i, 1); s.h.push({ id: x.id, n: x.n, nm: x.nm, t: x.t, dt: Date.now(), r: 'r' }); }
      save_(s);
      return admin_(s);
    }));
  }

  return json_(locked_(function (s) {
    if (!d.k || d.k !== s.k) return { ok: false, error: 'link' };
    if (d.action === 'join') {
      if (s.names.indexOf(d.name) < 0) return { ok: false, error: 'name' };
      let x = s.q.find(function (y) { return y.nm === d.name; });
      if (!x) {
        if (!s.open) return { ok: false, error: 'closed' };
        x = book_(s, d.name, String(d.tok || '').slice(0, 40));
        save_(s);
      }
      const o = view_(s, x.id);
      o.id = x.id; o.mine = !!x.tok && x.tok === d.tok;
      return o;
    }
    const i = s.q.findIndex(function (y) { return y.id === d.id; }), x = s.q[i];
    if (x && d.action === 'ack') { x.ack = true; save_(s); }
    if (x && d.action === 'cancel') {
      if (!x.tok || x.tok !== d.tok) return { ok: false, error: 'owner' };
      s.q.splice(i, 1);
      s.h.push({ id: x.id, n: x.n, nm: x.nm, t: x.t, dt: Date.now(), r: 'r' });
      save_(s);
    }
    return view_(s, d.id);
  }));
}
