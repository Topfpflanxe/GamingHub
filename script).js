/* =========================================================
   GAME HUB – script.js
   Vanilla JavaScript + Supabase als Cloud-Datenbank.
   Alle Besucher sehen dieselben Projekte, nur du (Admin) darfst ändern.

   Inhalt:
   1. Konfiguration & Beispieldaten
   2. Hilfsfunktionen
   3. Speicher (Supabase)
   4. Zustand (State)
   5. UI-Helfer (Toasts, Bestätigungsdialog)
   6. Öffentlicher Bereich (Filter, Suche, Karten)
   7. Authentifizierung (Login / Logout)
   8. Admin-Dashboard
   9. Projekt-Editor
   10. Hub-Einstellungen
   11. Export / Import
   12. Start (init)

   HINWEIS ZUR SICHERHEIT:
   Der anon-Key unten darf öffentlich sein. Geschützt wird alles
   durch die Row-Level-Security-Regeln (siehe supabase-setup.sql).
   Dein Passwort steht NICHT mehr im Code, es liegt bei Supabase.
   ========================================================= */
'use strict';

/* ---------------------------------------------------------
   1. Konfiguration & Beispieldaten
   --------------------------------------------------------- */
// >>> HIER DEINE SUPABASE-DATEN EINTRAGEN (Project Settings → API) <<<
const SUPABASE_URL = 'https://gvgmwnnfcudxotpnuegi.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_327Lr2vDK4xiaGNeTTIRxA_DrFGpjm3';
// Die E-Mail des Admin-Users, den du in Supabase unter Authentication angelegt hast.
const ADMIN_EMAIL = 'keyofmister1@gmail.com';

// Alte Browser-Speicher-Schlüssel (nur noch für den einmaligen Umzug in die Cloud)
const LEGACY_KEYS = {
  projects: 'gamehub.projects.v1',
  settings: 'gamehub.settings.v1',
};

// Vorschläge im Kategorie-Feld (eigene Kategorien sind jederzeit möglich)
const DEFAULT_CATEGORIES = ['Spiel', 'Tool', 'Website', 'Experiment'];

const DEFAULT_SETTINGS = {
  title: 'Game Hub',
  tagline: 'Alle meine selbst programmierten Spiele und Websites an einem Ort.',
  about:
    'Dieser Hub sammelt meine eigenen Projekte: vom Browserspiel über Tools bis zur ' +
    'Website. Alles wird von mir selbst entwickelt und laufend erweitert. Stöbere durch ' +
    'die Sammlung, nutze Suche und Filter und öffne ein Projekt mit einem Klick.',
};

// Beispielprojekte – Pfade bitte im Admin-Dashboard an deine Ordner anpassen.
const SAMPLE_PROJECTS = [
  {
    id: 'sample-highway6',
    name: 'HIGHWAY 6',
    description: 'Rasantes Motorradspiel im Browser: Überhole den Verkehr auf der Autobahn in Ego-Perspektive.',
    url: 'highway-6/index.html',
    category: 'Spiel',
    image: '',
    active: true,
    createdAt: 1700000005000,
  },
  {
    id: 'sample-papierbande',
    name: 'Papierbande',
    description: 'Handyspiel mit Papiermännchen: Baue deine Base aus, erlebe Abenteuer und bestehe Kämpfe.',
    url: 'papierbande/index.html',
    category: 'Spiel',
    image: '',
    active: true,
    createdAt: 1700000004000,
  },
  {
    id: 'sample-lucid',
    name: 'LUCID',
    description: 'Bildbearbeitung im Browser mit Lightroom-artigen Reglern und dem Maskottchen Blendling.',
    url: 'lucid/index.html',
    category: 'Tool',
    image: '',
    active: true,
    createdAt: 1700000003000,
  },
  {
    id: 'sample-chunkworld',
    name: 'ChunkWorld',
    description: 'Pixel-Welt im Stil eines Fabrikspiels, gebaut in Unity mit Chunks, Bäumen und Steinen.',
    url: '',
    category: 'Experiment',
    image: '',
    active: true,
    createdAt: 1700000002000,
  },
  {
    id: 'sample-website',
    name: 'Beispiel-Website',
    description: 'Platzhalter für eine eigene Website. Bearbeite oder lösche ihn im Admin-Dashboard.',
    url: 'https://example.com',
    category: 'Website',
    image: '',
    active: true,
    createdAt: 1700000001000,
  },
];

/* ---------------------------------------------------------
   2. Hilfsfunktionen
   --------------------------------------------------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Maskiert HTML-Sonderzeichen, damit eingegebene Texte nie als Code laufen. */
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const uid = () => 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

/** Erlaubt nur http(s)-URLs oder relative Pfade. Gibt '' zurück, wenn ungültig. */
function sanitizeUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) {
    try {
      const u = new URL(value.startsWith('//') ? 'https:' + value : value);
      return u.protocol === 'http:' || u.protocol === 'https:' ? value : '';
    } catch {
      return '';
    }
  }
  return value; // relativer Pfad, z. B. "spiel/index.html"
}

/** Wie sanitizeUrl, erlaubt zusätzlich eingebettete Bilder (data:image/…). */
function sanitizeImage(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml)[;,]/i.test(value)) return value;
  return sanitizeUrl(value);
}

/** Erzeugt ein stimmiges Platzhalterbild (Blau/Violett-Verlauf mit Initialen). */
function placeholderImage(name, category) {
  const seed = hashString(`${name}|${category}`);
  const h1 = 225 + (seed % 75); // Blau- bis Violetttöne
  const h2 = h1 + 35;
  const initials = ([...String(name)].filter((c) => /[\p{L}\p{N}]/u.test(c)).slice(0, 2).join('') || '?').toUpperCase();
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 360'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
    `<stop offset='0' stop-color='hsl(${h1} 70% 30%)'/><stop offset='1' stop-color='hsl(${h2} 80% 11%)'/></linearGradient></defs>` +
    `<rect width='640' height='360' fill='url(#g)'/>` +
    `<g stroke='rgba(255,255,255,.07)' stroke-width='1'>` +
    Array.from({ length: 12 }, (_, i) => `<path d='M${i * 56} 0V360'/>`).join('') +
    Array.from({ length: 7 }, (_, i) => `<path d='M0 ${i * 56}H640'/>`).join('') +
    `</g>` +
    `<text x='320' y='210' text-anchor='middle' font-family='Segoe UI,Arial,sans-serif' font-size='120' font-weight='800' fill='rgba(255,255,255,.88)'>${esc(initials)}</text>` +
    `</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

const imageFor = (p) => sanitizeImage(p.image) || placeholderImage(p.name, p.category);

/** Bringt jedes Projekt-Objekt in ein sauberes, vollständiges Format. */
function normalizeProject(p) {
  if (!p || typeof p !== 'object') return null;
  const name = String(p.name ?? '').trim();
  if (!name) return null;
  return {
    id: String(p.id || uid()),
    name: name.slice(0, 60),
    description: String(p.description ?? '').trim().slice(0, 240),
    url: sanitizeUrl(p.url),
    category: String(p.category ?? '').trim().slice(0, 30) || 'Sonstiges',
    image: sanitizeImage(p.image),
    active: p.active !== false,
    createdAt: Number(p.createdAt) || Date.now(),
  };
}

/** Skaliert ein hochgeladenes Bild auf 640×360 (zugeschnitten) und gibt eine Data-URL zurück. */
function fileToThumbnail(file, width = 640, height = 360) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Bitte eine Bilddatei wählen.'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
      img.onload = () => {
        let sw = img.width, sh = img.height, sx = 0, sy = 0;
        const target = width / height;
        if (sw / sh > target) { const nw = sh * target; sx = (sw - nw) / 2; sw = nw; }
        else { const nh = sw / target; sy = (sh - nh) / 2; sh = nh; }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ---------------------------------------------------------
   3. Speicher (Supabase)
   --------------------------------------------------------- */
const sb = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const toRow = (p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  url: p.url,
  category: p.category,
  image: p.image,
  active: p.active,
  created_at: p.createdAt,
});
const fromRow = (r) => normalizeProject({ ...r, createdAt: r.created_at });

async function loadProjects() {
  const { data, error } = await sb.from('projects').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data.map(fromRow).filter(Boolean);
}

async function loadSettings() {
  const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (!data) return { ...DEFAULT_SETTINGS };
  return {
    title: data.title || DEFAULT_SETTINGS.title,
    tagline: data.tagline || DEFAULT_SETTINGS.tagline,
    about: data.about || DEFAULT_SETTINGS.about,
  };
}

/** Führt eine Supabase-Abfrage aus, zeigt bei Fehlern einen Toast und liefert true/false. */
async function run(query, failMsg) {
  const { error } = await query;
  if (error) {
    console.error(error);
    toast(`${failMsg} (${error.message})`, 'error');
    return false;
  }
  return true;
}

const saveProject = (p) => run(sb.from('projects').upsert(toRow(p)), 'Speichern fehlgeschlagen.');
const removeProject = (id) => run(sb.from('projects').delete().eq('id', id), 'Löschen fehlgeschlagen.');
const saveSettings = (settings) => run(sb.from('settings').upsert({ id: 1, ...settings }), 'Speichern fehlgeschlagen.');

async function replaceAllProjects(list) {
  if (!(await run(sb.from('projects').delete().neq('id', ''), 'Speichern fehlgeschlagen.'))) return false;
  return list.length ? run(sb.from('projects').insert(list.map(toRow)), 'Speichern fehlgeschlagen.') : true;
}

/** Sperrt einen Button, solange ein Speichervorgang läuft (verhindert Doppelklicks). */
async function withBusy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } finally { if (btn) btn.disabled = false; }
}

/** Einmaliger Umzug: Projekte aus dem alten Browser-Speicher in die Cloud hochladen. */
async function offerLegacyImport() {
  if (state.projects.length) return;
  let list = [];
  let legacySettings = null;
  try {
    const raw = localStorage.getItem(LEGACY_KEYS.projects);
    if (raw) list = JSON.parse(raw).map(normalizeProject).filter(Boolean);
    const rawS = localStorage.getItem(LEGACY_KEYS.settings);
    if (rawS) legacySettings = { ...DEFAULT_SETTINGS, ...JSON.parse(rawS) };
  } catch { /* nichts zu übernehmen */ }
  if (!list.length) return;

  const ok = await confirmDialog({
    title: 'Lokale Projekte gefunden',
    text: `In diesem Browser liegen noch ${list.length} Projekte aus der alten Version. In die Cloud hochladen?`,
    confirmLabel: 'Hochladen',
  });
  if (!ok) return;
  if (!(await replaceAllProjects(list))) return;
  state.projects = list;
  if (legacySettings && (await saveSettings(legacySettings))) state.settings = legacySettings;
  refreshAll();
  toast('Projekte in die Cloud übernommen.', 'success');
}

/* ---------------------------------------------------------
   4. Zustand (State)
   --------------------------------------------------------- */
const state = {
  projects: [],
  settings: { ...DEFAULT_SETTINGS },
  search: '',
  category: 'Alle',
  admin: false,
  view: 'public', // 'public' | 'admin'
  loading: true,
};

/* ---------------------------------------------------------
   5. UI-Helfer
   --------------------------------------------------------- */
function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 320);
  }, 3200);
}

/** Zeigt einen Bestätigungsdialog und liefert true/false. */
function confirmDialog({ title, text, confirmLabel = 'Bestätigen' }) {
  const dlg = $('#confirm-dialog');
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-ok').textContent = confirmLabel;
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'confirm'), { once: true });
    dlg.returnValue = 'cancel';
    dlg.showModal();
  });
}

const ICON = {
  lock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
};

/** Zählt eine Zahl sanft hoch (reine Optik). */
function animateCount(el, to) {
  const from = Number(el.textContent) || 0;
  if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = to; return; }
  const start = performance.now();
  const duration = 700;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3)));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------------------------------------------------------
   6. Öffentlicher Bereich
   --------------------------------------------------------- */
const activeProjects = () => state.projects.filter((p) => p.active);

function applySettings() {
  const { title, tagline, about } = state.settings;
  document.title = `${title} – Meine Spiele & Websites`;
  $('#brand-name').textContent = title;
  $('#hero-title').textContent = title;
  $('#footer-name').textContent = title;
  $('#hero-tagline').textContent = tagline;
  $('#about-text').textContent = about;
}

function renderStats() {
  const list = activeProjects();
  animateCount($('#stat-projects'), list.length);
  animateCount($('#stat-categories'), new Set(list.map((p) => p.category)).size);
}

function renderChips() {
  const cats = [...new Set(activeProjects().map((p) => p.category))].sort((a, b) => a.localeCompare(b, 'de'));
  const all = ['Alle', ...cats];
  if (!all.includes(state.category)) state.category = 'Alle';
  $('#chips').innerHTML = all
    .map((c) => `<button type="button" class="chip${c === state.category ? ' is-active' : ''}" data-cat="${esc(c)}" aria-pressed="${c === state.category}">${esc(c)}</button>`)
    .join('');
}

function cardHtml(p, i) {
  const inner = `
    <div class="card-media">
      <img src="${esc(imageFor(p))}" alt="Vorschaubild von ${esc(p.name)}" loading="lazy" data-name="${esc(p.name)}" data-cat="${esc(p.category)}">
      <span class="badge">${esc(p.category)}</span>
    </div>
    <div class="card-body">
      <h3>${esc(p.name)}</h3>
      <p>${esc(p.description || 'Keine Beschreibung vorhanden.')}</p>
      <div class="card-foot">
        ${p.url ? `<span class="card-open">Öffnen ${ICON.arrow}</span>` : '<span class="card-soon">Bald verfügbar</span>'}
      </div>
    </div>`;
  const style = `style="--i:${Math.min(i, 12)}"`;
  return p.url
    ? `<a class="card" ${style} href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(p.name)} öffnen">${inner}</a>`
    : `<article class="card" ${style}>${inner}</article>`;
}

function renderGrid() {
  const q = state.search.trim().toLowerCase();
  const list = activeProjects().filter((p) => {
    if (state.category !== 'Alle' && p.category !== state.category) return false;
    if (!q) return true;
    return [p.name, p.description, p.category].some((t) => t.toLowerCase().includes(q));
  });

  $('#grid').innerHTML = list.map(cardHtml).join('');
  $('#result-count').textContent = state.loading
    ? 'Lade Projekte …'
    : list.length
      ? `${list.length} ${list.length === 1 ? 'Projekt' : 'Projekte'}`
      : '';

  const empty = $('#empty');
  empty.hidden = state.loading || list.length > 0;
  if (!list.length) {
    const noProjects = activeProjects().length === 0;
    $('#empty-title').textContent = noProjects ? 'Noch keine Projekte' : 'Keine Projekte gefunden';
    $('#empty-text').textContent = noProjects
      ? 'Sobald Projekte aktiviert sind, erscheinen sie hier.'
      : 'Versuche einen anderen Suchbegriff oder eine andere Kategorie.';
    $('#reset-filters').hidden = noProjects;
  }
}

function renderPublic() {
  applySettings();
  renderStats();
  renderChips();
  renderGrid();
}

function bindPublicEvents() {
  $('#search').addEventListener('input', (e) => { state.search = e.target.value; renderGrid(); });

  $('#chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    state.category = chip.dataset.cat;
    renderChips();
    renderGrid();
  });

  $('#reset-filters').addEventListener('click', () => {
    state.search = '';
    state.category = 'Alle';
    $('#search').value = '';
    renderChips();
    renderGrid();
  });

  // Leuchteffekt, der dem Mauszeiger auf der Karte folgt
  $('#grid').addEventListener('pointermove', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  });

  // Fehlerhafte Bild-URLs durch Platzhalter ersetzen (error bubbelt nicht → capture)
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.name || img.dataset.fallback) return;
    img.dataset.fallback = '1';
    img.src = placeholderImage(img.dataset.name, img.dataset.cat || '');
  }, true);

  // Mobile Navigation
  const setNav = (open) => {
    document.body.classList.toggle('nav-open', open);
    $('#burger').setAttribute('aria-expanded', String(open));
  };
  $('#burger').addEventListener('click', () => setNav(!document.body.classList.contains('nav-open')));
  $('#nav-links').addEventListener('click', (e) => {
    if (!e.target.closest('a')) return;
    setNav(false);
    if (state.view === 'admin') setView('public'); // Navigation führt zurück zum Hub
  });
  $('.brand').addEventListener('click', () => { setNav(false); if (state.view === 'admin') setView('public'); });
}

/* ---------------------------------------------------------
   7. Authentifizierung
   --------------------------------------------------------- */
let failedAttempts = 0;
let lockedUntil = 0;

function renderNavControls() {
  const box = $('#nav-admin');
  if (!state.admin) {
    box.innerHTML = `<button type="button" class="btn btn-outline" data-nav="login">${ICON.lock}<span>Admin</span></button>`;
    return;
  }
  box.innerHTML =
    `<button type="button" class="btn btn-outline" data-nav="toggle-view">${state.view === 'admin' ? 'Hub ansehen' : 'Dashboard'}</button>` +
    `<button type="button" class="btn btn-ghost" data-nav="logout">Abmelden</button>`;
}

function setView(view) {
  state.view = view;
  document.body.dataset.view = view;
  $('#public-view').hidden = view === 'admin';
  $('#admin-root').hidden = view !== 'admin';
  renderNavControls();
  window.scrollTo({ top: 0 });
}

function openLogin() {
  $('#login-form').reset();
  $('#login-error').textContent = '';
  $('#login-password').type = 'password';
  $('#toggle-password').textContent = 'Anzeigen';
  $('#login-dialog').showModal();
  $('#login-password').focus();
}

async function handleLogin(e) {
  e.preventDefault();
  const error = $('#login-error');
  const remaining = Math.ceil((lockedUntil - Date.now()) / 1000);
  if (remaining > 0) { error.textContent = `Zu viele Versuche. Bitte warte ${remaining} Sekunden.`; return; }

  if (!sb) { error.textContent = 'Supabase konnte nicht geladen werden.'; return; }

  const submit = $('#login-submit');
  submit.disabled = true;
  const { error: authError } = await sb.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: $('#login-password').value,
  });
  submit.disabled = false;

  if (!authError) {
    failedAttempts = 0;
    $('#login-dialog').close();
    await enterAdmin();
    toast('Erfolgreich angemeldet.', 'success');
  } else {
    failedAttempts++;
    if (failedAttempts >= 3) { lockedUntil = Date.now() + 10000; failedAttempts = 0; }
    error.textContent = 'Falsches Passwort.';
    const form = $('#login-form');
    form.classList.remove('shake');
    void form.offsetWidth; // Animation neu starten
    form.classList.add('shake');
    $('#login-password').select();
  }
}

async function enterAdmin() {
  state.admin = true;
  // Als Admin auch inaktive Projekte laden (Besucher sehen nur aktive)
  try { state.projects = await loadProjects(); } catch (err) { toast('Projekte konnten nicht geladen werden.', 'error'); }
  mountAdmin();
  setView('admin');
  refreshAll();
  offerLegacyImport();
}

async function logout() {
  await sb.auth.signOut();
  state.admin = false;
  state.projects = state.projects.filter((p) => p.active);
  unmountAdmin();
  setView('public');
  renderPublic();
  toast('Abgemeldet.');
}

function bindAuthEvents() {
  $('#nav-admin').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nav]');
    if (!btn) return;
    document.body.classList.remove('nav-open');
    if (btn.dataset.nav === 'login') openLogin();
    if (btn.dataset.nav === 'logout') logout();
    if (btn.dataset.nav === 'toggle-view') setView(state.view === 'admin' ? 'public' : 'admin');
  });
  $('#login-form').addEventListener('submit', handleLogin);
  $('#toggle-password').addEventListener('click', () => {
    const input = $('#login-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('#toggle-password').textContent = show ? 'Verbergen' : 'Anzeigen';
  });
}

/* ---------------------------------------------------------
   8. Admin-Dashboard
   Der Admin-Code liegt in <template>-Tags und wird erst nach
   erfolgreicher Anmeldung in die Seite eingefügt.
   --------------------------------------------------------- */
function mountAdmin() {
  if ($('#dashboard')) return;
  $('#admin-root').append($('#tpl-dashboard').content.cloneNode(true));
  document.body.append($('#tpl-dialogs').content.cloneNode(true));
  bindAdminEvents();
}

function unmountAdmin() {
  $('#admin-root').replaceChildren();
  $$('[data-admin-dialog]').forEach((d) => { if (d.open) d.close(); d.remove(); });
}

function renderDashboard() {
  const list = $('#dash-list');
  if (!list) return;
  const total = state.projects.length;
  const active = state.projects.filter((p) => p.active).length;
  $('#dash-stats').innerHTML = [
    ['Projekte gesamt', total],
    ['Aktiv', active],
    ['Inaktiv', total - active],
    ['Kategorien', new Set(state.projects.map((p) => p.category)).size],
  ].map(([label, n]) => `<div class="stat"><span>${label}</span><strong>${n}</strong></div>`).join('');

  if (!total) {
    list.innerHTML = '<div class="dash-empty">Noch keine Projekte. Lege mit „+ Neues Projekt“ los.</div>';
    return;
  }
  list.innerHTML = state.projects.map((p) => `
    <div class="row${p.active ? '' : ' is-off'}" data-id="${esc(p.id)}">
      <img class="row-thumb" src="${esc(imageFor(p))}" alt="" loading="lazy" data-name="${esc(p.name)}" data-cat="${esc(p.category)}">
      <div class="row-main">
        <strong>${esc(p.name)}</strong>
        <span class="row-meta">${esc(p.category)} · ${esc(p.url || 'keine URL')}</span>
      </div>
      <span class="status${p.active ? '' : ' off'}">${p.active ? 'Aktiv' : 'Inaktiv'}</span>
      <label class="switch row-switch" title="${p.active ? 'Deaktivieren' : 'Aktivieren'}">
        <input type="checkbox" data-action="toggle" ${p.active ? 'checked' : ''} aria-label="${esc(p.name)} aktiv">
        <span></span>
      </label>
      <button type="button" class="icon-btn row-edit" data-action="edit" aria-label="${esc(p.name)} bearbeiten" title="Bearbeiten">${ICON.edit}</button>
      <button type="button" class="icon-btn danger row-delete" data-action="delete" aria-label="${esc(p.name)} löschen" title="Löschen">${ICON.trash}</button>
    </div>`).join('');
}

/** Rendert nach jeder Änderung Dashboard und öffentliche Ansicht neu. */
function refreshAll() {
  renderDashboard();
  renderPublic();
}

function bindAdminEvents() {
  const root = $('#dashboard');

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.dataset.action === 'toggle') return;
    const action = btn.dataset.action;
    const id = btn.closest('.row')?.dataset.id;

    if (action === 'new') openEditor(null);
    if (action === 'edit') openEditor(id);
    if (action === 'settings') openSettings();
    if (action === 'export') exportData();
    if (action === 'import') $('#import-file').click();
    if (action === 'delete') deleteProject(id);
    if (action === 'reset') {
      const ok = await confirmDialog({
        title: 'Beispieldaten laden?',
        text: 'Alle aktuellen Projekte werden durch die Beispielprojekte ersetzt.',
        confirmLabel: 'Ersetzen',
      });
      if (!ok) return;
      const samples = SAMPLE_PROJECTS.map((p) => ({ ...p }));
      if (await withBusy(btn, () => replaceAllProjects(samples))) {
        state.projects = samples;
        refreshAll();
        toast('Beispielprojekte geladen.', 'success');
      }
    }
  });

  // Aktivieren / Deaktivieren
  root.addEventListener('change', async (e) => {
    if (e.target.dataset.action !== 'toggle') return;
    const project = state.projects.find((p) => p.id === e.target.closest('.row').dataset.id);
    if (!project) return;
    const active = e.target.checked;
    if (await saveProject({ ...project, active })) {
      project.active = active;
      toast(`„${project.name}“ ist jetzt ${active ? 'aktiv' : 'inaktiv'}.`, 'success');
    }
    refreshAll();
  });

  $('#import-file').addEventListener('change', importData);
  bindEditorEvents();
  bindSettingsEvents();
}

async function deleteProject(id) {
  const project = state.projects.find((p) => p.id === id);
  if (!project) return;
  const ok = await confirmDialog({
    title: 'Projekt löschen?',
    text: `„${project.name}“ wird endgültig entfernt. Das kann nicht rückgängig gemacht werden.`,
    confirmLabel: 'Löschen',
  });
  if (!ok) return;
  if (await removeProject(id)) {
    state.projects = state.projects.filter((p) => p.id !== id);
    refreshAll();
    toast('Projekt gelöscht.', 'success');
  }
}

/* ---------------------------------------------------------
   9. Projekt-Editor (Hinzufügen & Bearbeiten)
   --------------------------------------------------------- */
let editingId = null;
let pendingImage = '';

function updatePreview() {
  const name = $('#f-name').value.trim() || 'Neu';
  const category = $('#f-category').value.trim() || 'Sonstiges';
  $('#f-preview').src = sanitizeImage(pendingImage) || placeholderImage(name, category);
}

function clearErrors() {
  $$('[data-error]', $('#editor-form')).forEach((el) => { el.textContent = ''; el.closest('.field')?.classList.remove('has-error'); });
}

function setError(key, message) {
  const el = $(`[data-error="${key}"]`, $('#editor-form'));
  if (!el) return;
  el.textContent = message;
  el.closest('.field')?.classList.add('has-error');
}

function openEditor(id) {
  const project = id ? state.projects.find((p) => p.id === id) : null;
  editingId = project ? project.id : null;
  pendingImage = project?.image || '';
  clearErrors();

  const cats = [...new Set([...DEFAULT_CATEGORIES, ...state.projects.map((p) => p.category)])];
  $('#category-list').innerHTML = cats.map((c) => `<option value="${esc(c)}"></option>`).join('');

  $('#editor-title').textContent = project ? 'Projekt bearbeiten' : 'Neues Projekt';
  $('#f-name').value = project?.name || '';
  $('#f-category').value = project?.category || '';
  $('#f-url').value = project?.url || '';
  $('#f-description').value = project?.description || '';
  $('#f-image').value = pendingImage.startsWith('data:') ? '' : pendingImage;
  $('#f-image').placeholder = pendingImage.startsWith('data:') ? 'Hochgeladenes Bild aktiv' : 'Bild-URL (optional)';
  $('#f-active').checked = project ? project.active : true;
  updatePreview();
  $('#editor-dialog').showModal();
  $('#f-name').focus();
}

function bindEditorEvents() {
  $('#f-name').addEventListener('input', updatePreview);
  $('#f-category').addEventListener('input', updatePreview);

  $('#f-image').addEventListener('input', (e) => {
    pendingImage = e.target.value.trim();
    updatePreview();
  });

  $('#f-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      pendingImage = await fileToThumbnail(file);
      $('#f-image').value = '';
      $('#f-image').placeholder = 'Hochgeladenes Bild aktiv';
      updatePreview();
    } catch (err) {
      setError('image', err.message);
    }
  });

  $('#f-clear-image').addEventListener('click', () => {
    pendingImage = '';
    $('#f-image').value = '';
    $('#f-image').placeholder = 'Bild-URL (optional)';
    updatePreview();
  });

  $('#editor-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();

    const name = $('#f-name').value.trim();
    const urlRaw = $('#f-url').value.trim();
    const url = sanitizeUrl(urlRaw);
    let valid = true;

    if (!name) { setError('name', 'Bitte einen Namen eingeben.'); valid = false; }
    if (urlRaw && !url) { setError('url', 'Bitte eine gültige https://-URL oder einen relativen Pfad angeben.'); valid = false; }
    if (pendingImage && !sanitizeImage(pendingImage)) { setError('image', 'Ungültige Bild-URL.'); valid = false; }
    if (!valid) return;

    const data = {
      name,
      url,
      category: $('#f-category').value.trim() || 'Sonstiges',
      description: $('#f-description').value.trim(),
      image: sanitizeImage(pendingImage),
      active: $('#f-active').checked,
    };

    const existing = editingId ? state.projects.find((p) => p.id === editingId) : null;
    const project = existing
      ? normalizeProject({ ...existing, ...data })
      : normalizeProject({ ...data, id: uid(), createdAt: Date.now() });

    if (await withBusy(e.submitter, () => saveProject(project))) {
      if (existing) Object.assign(existing, project);
      else state.projects.unshift(project);
      refreshAll();
      $('#editor-dialog').close();
      toast(existing ? 'Änderungen gespeichert.' : 'Projekt hinzugefügt.', 'success');
    }
  });
}

/* ---------------------------------------------------------
   10. Hub-Einstellungen
   --------------------------------------------------------- */
function openSettings() {
  $('#s-title').value = state.settings.title;
  $('#s-tagline').value = state.settings.tagline;
  $('#s-about').value = state.settings.about;
  $('#settings-dialog').showModal();
}

function bindSettingsEvents() {
  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const settings = {
      title: $('#s-title').value.trim() || DEFAULT_SETTINGS.title,
      tagline: $('#s-tagline').value.trim() || DEFAULT_SETTINGS.tagline,
      about: $('#s-about').value.trim() || DEFAULT_SETTINGS.about,
    };
    if (await withBusy(e.submitter, () => saveSettings(settings))) {
      state.settings = settings;
      applySettings();
      $('#settings-dialog').close();
      toast('Einstellungen gespeichert.', 'success');
    }
  });
}

/* ---------------------------------------------------------
   11. Export / Import
   Die Daten liegen in Supabase. Export/Import dient als
   zusätzliches Backup als JSON-Datei.
   --------------------------------------------------------- */
function exportData() {
  const payload = { app: 'game-hub', version: 1, exportedAt: new Date().toISOString(), settings: state.settings, projects: state.projects };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `game-hub-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Export erstellt.', 'success');
}

async function importData(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    const list = Array.isArray(json) ? json : json.projects;
    if (!Array.isArray(list)) throw new Error('Format nicht erkannt.');
    const projects = list.map(normalizeProject).filter(Boolean);

    const ok = await confirmDialog({
      title: 'Daten importieren?',
      text: `${projects.length} Projekte werden importiert und ersetzen die aktuellen Projekte.`,
      confirmLabel: 'Importieren',
    });
    if (!ok) return;

    let settings = null;
    if (json.settings && typeof json.settings === 'object') {
      settings = {
        title: String(json.settings.title || DEFAULT_SETTINGS.title).slice(0, 30),
        tagline: String(json.settings.tagline || DEFAULT_SETTINGS.tagline).slice(0, 160),
        about: String(json.settings.about || DEFAULT_SETTINGS.about).slice(0, 500),
      };
    }
    if (!(await replaceAllProjects(projects))) return;
    if (settings && (await saveSettings(settings))) state.settings = settings;
    state.projects = projects;
    refreshAll();
    toast('Import abgeschlossen.', 'success');
  } catch (err) {
    toast('Import fehlgeschlagen: ' + err.message, 'error');
  }
}

/* ---------------------------------------------------------
   12. Start
   --------------------------------------------------------- */
async function init() {
  $('#year').textContent = new Date().getFullYear();

  bindPublicEvents();
  bindAuthEvents();

  // Dialoge: Schließen-Buttons und Klick auf den Hintergrund
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) closeBtn.closest('dialog')?.close();
    else if (e.target instanceof HTMLDialogElement && e.target.open) e.target.close();
  });

  renderPublic();
  renderNavControls();

  if (!sb || SUPABASE_URL.includes('DEIN-PROJEKT')) {
    state.loading = false;
    renderPublic();
    toast('Supabase ist noch nicht eingerichtet. Trage URL und Key in script.js ein.', 'error');
    return;
  }

  try {
    // Ist der Admin noch angemeldet? (Supabase merkt sich die Sitzung selbst)
    const { data } = await sb.auth.getSession();
    const isAdmin = data.session?.user?.email === ADMIN_EMAIL;

    const [settings, projects] = await Promise.all([loadSettings(), loadProjects()]);
    state.settings = settings;
    state.projects = projects;
    state.loading = false;
    renderPublic();

    if (isAdmin) {
      state.admin = true;
      mountAdmin();
      renderDashboard();
      renderNavControls();
      offerLegacyImport();
    }
  } catch (err) {
    console.error(err);
    state.loading = false;
    renderPublic();
    toast('Projekte konnten nicht geladen werden. Bitte Seite neu laden.', 'error');
  }
}

document.addEventListener('DOMContentLoaded', init);
