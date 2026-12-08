/* HZTM — Horizon Z Teknologi Mandiri */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.12.1/firebase-app.js";
import {
  getFirestore, collection, doc, addDoc, setDoc, getDoc, updateDoc, deleteDoc, deleteField,
  onSnapshot, query, orderBy, where, serverTimestamp, getDocs, runTransaction
} from "https://www.gstatic.com/firebasejs/12.12.1/firebase-firestore.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut,
  onAuthStateChanged, deleteUser, reauthenticateWithPopup
} from "https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js";

// ── FIREBASE ─────────────────────────────
const firebaseConfig = {
  apiKey: "AIzaSyBVhUx7thdJyxqRXkv2GBSY-WZaUmbYQgA",
  authDomain: "hztm-official-web.firebaseapp.com",
  projectId: "hztm-official-web",
  storageBucket: "hztm-official-web.firebasestorage.app",
  messagingSenderId: "932193177985",
  appId: "1:932193177985:web:479f16fbae5a38a4955880"
};
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

const AREA = 'Kecamatan Lawang, Kabupaten Malang';
const LAWANG = [-7.8354, 112.6947];
const ACTIVE = ['baru', 'dikonfirmasi', 'dikirim'];
const STATUS = {
  baru: ['MENUNGGU PENGECEKAN', 'new'], dikonfirmasi: ['DISETUJUI', 'confirmed'],
  dikirim: ['SEDANG DIKIRIM', 'shipping'], selesai: ['SELESAI', 'done'], dibatalkan: ['DIBATALKAN', 'cancelled']
};
// Isi awal beranda. Setelah disimpan dari panel admin, yang dipakai data dari Firestore.
const HOME_DEFAULT = {
  title: 'HZTM', highlight: 'MAIN WEBSITE',
  subtitle: 'Horizon Z Teknologi Mandiri · Est. 2026',
  desc: '',
  tags: '',
  infos: [], contacts: [{ label: 'Email', value: 'hztm2243@gmail.com' }], links: [],
  founderName: '', founderBio: '', founderPhoto: ''
};

// ── STATE ────────────────────────────────
let currentUser = null, userProfile = null, isAdmin = false;
let SETTINGS = {}, HOME = { ...HOME_DEFAULT }, QRIS = {}, DONATE = {};
let allProducts = [], myOrders = [], myQuestions = [], adminOrders = [], adminQuestions = [];
let cart = readCart();
let userSubs = [], adminSubs = [];
let homeLoaded = false;
let notifItems = [], seenKeys = new Set(), loadedFeeds = new Set();
let map = null, marker = null, point = null;
let storeMap = null, storeMarker = null, storePoint = null;
let reviews = [], myReviews = [], allReviews = [], posts = [];
const loaded = {}; // data mana yang sudah datang dari server
let authReady = false, adminFormsReady = false, shownRoute = '';
const scrollPos = {};
let detailId = null, detailPhotos = [], buyNow = null, isOwner = false, extraPhotos = [];

// ── HELPERS ──────────────────────────────
const $ = id => document.getElementById(id);
const val = id => $(id).value.trim();
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
const formatRp = v => 'Rp ' + (parseInt(v) || 0).toLocaleString('id-ID');
const millis = t => t?.toDate ? t.toDate().getTime() : 0;
const dateStr = t => millis(t) ? new Date(millis(t)).toLocaleString('id-ID') : '—';
const byTime = (a, b) => millis(b.time) - millis(a.time);
const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
const code = id => '#' + String(id).slice(-6).toUpperCase();
const safeUrl = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
const safeImg = u => /^(https?:\/\/|data:image\/)/i.test(String(u || '')) ? String(u) : '';
const waLink = n => 'https://wa.me/62' + String(n || '').replace(/\D/g, '').replace(/^(62|0)/, '');
const badge = s => `<span class="status-badge status-${STATUS[s]?.[1] || 'new'}">${STATUS[s]?.[0] || esc(s)}</span>`;
const mapLink = o => Number.isFinite(o.lat) && Number.isFinite(o.lng)
  ? `<a class="link-wa" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${o.lat},${o.lng}">📍 Lihat Lokasi</a>` : '';
const button = (act, id, label, cls = 'btn-secondary') =>
  `<button class="btn btn-sm ${cls}" data-act="${act}" data-id="${esc(id)}">${label}</button>`;
const buyerStamp = () => ({ updatedAt: serverTimestamp(), lastBy: 'buyer' });

function notify(msg, duration = 4500) {
  const el = $('notif');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), duration);
}
// Jendela popup ikut riwayat browser, supaya tombol back HP menutupnya
const anyModal = () => document.querySelector('.modal-overlay.open:not(#modal-setname)');
function openModal(id) {
  $(id)?.classList.add('open');
  if (id !== 'modal-setname' && !history.state?.modal) history.pushState({ ...history.state, modal: true }, '');
}
function closeModal(id) {
  const el = $(id);
  if (!el?.classList.contains('open')) return;
  el.classList.remove('open');
  if (id !== 'modal-setname' && !anyModal() && history.state?.modal) history.back();
}
const loadingHtml = (n = 3) => '<div class="skeleton" aria-label="Memuat">' + '<i></i>'.repeat(n) + '</div>';
const failHtml = '<div class="empty-state">Gagal memuat. Periksa koneksi lalu muat ulang halaman.</div>';

// Tombol terkunci dan bertuliskan proses sampai selesai
async function busy(btn, label, work) {
  if (!btn || btn.disabled) return work && !btn ? work() : undefined;
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = label;
  try { return await work(); }
  finally { btn.disabled = false; btn.innerHTML = old; }
}
const withBusy = (fn, label) => (...args) =>
  busy(window.event?.target?.closest?.('button'), label, () => fn(...args));

// Minta skrip email mengecek sekarang juga. Kalau gagal, cek berkala tetap jalan.
function pingNotif() {
  const url = String(SETTINGS.notifUrl || '');
  if (url.startsWith('https://script.google.com/')) fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true }).catch(() => {});
}
async function attempt(fn, ok, fail = 'Gagal menyimpan.') {
  try { await fn(); if (ok) notify('✓ ' + ok); return true; }
  catch (e) { console.error(e); notify('✗ ' + fail); return false; }
}

// Kecilkan gambar sebelum disimpan (batas satu dokumen Firestore 1 MB)
function readImage(file, max = 800, keepSharp = false) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const c = document.createElement('canvas');
      c.width = Math.round(image.width * scale);
      c.height = Math.round(image.height * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(image, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let data = keepSharp ? c.toDataURL('image/png') : '';
      if (!data || data.length > 700000) data = c.toDataURL('image/jpeg', keepSharp ? 0.92 : 0.8);
      data.length > 900000 ? reject(new Error('Gambar terlalu besar')) : resolve(data);
    };
    image.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
    image.src = url;
  });
}

// ── INIT ─────────────────────────────────
function init() {
  history.scrollRestoration = 'manual';
  if (history.state?.modal) history.replaceState({ ...history.state, modal: false }, '');
  listenCore();
  renderCart(); renderNotifications();
  showRoute();
  window.addEventListener('popstate', () => { hideOverlays(); showRoute(); });
  onAuthStateChanged(auth, async user => {
    stopUser();
    currentUser = user;
    userProfile = null;
    try {
      if (user) {
        await loadOrCreateUserProfile(user);
        listenUser();
        await checkAdminSession();
      }
    } finally {
      authReady = true;
      renderNavUser();
      showRoute(true);
    }
  });
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (el) runAction(el);
    const hint = e.target.closest('[data-hint]');
    if (hint) { e.preventDefault(); const t = hint.closest('.form-group').querySelector('.hint-text'); t.hidden = !t.hidden; }
    for (const [panel, opener] of [['user-dropdown', 'nav-user-area'], ['notif-panel', 'nav-bell']]) {
      if (!$(panel).contains(e.target) && !$(opener).contains(e.target)) $(panel).style.display = 'none';
    }
  });
  $('order-note').addEventListener('input', markNote);
  document.querySelectorAll('.modal-overlay').forEach(o =>
    o.addEventListener('click', e => { if (e.target === o) closeModal(o.id); }));
}

// Dimuat untuk semua halaman: pengaturan dan teks beranda saja
function listenCore() {
  onSnapshot(doc(db, 'settings', 'main'), s => {
    SETTINGS = s.exists() ? s.data() : {}; if (!s.metadata.fromCache || s.exists()) loaded.settings = true;
    applyBg(); renderPayment(); renderSummary(); renderMyOrders(); renderAdminOrders();
  }, e => console.error(e));
  onSnapshot(doc(db, 'settings', 'home'), s => {
    // saat offline jangan tampilkan teks bawaan, biarkan tetap "memuat"
    if (!s.exists() && s.metadata.fromCache) return;
    const first = !homeLoaded;
    HOME = { ...HOME_DEFAULT, ...(s.exists() ? s.data() : {}) }; homeLoaded = true; renderHome();
    $('hero').classList.remove('loading');
    if (first && isAdmin && shownRoute === 'admin') fillAdminForms();
  }, e => {
    console.error(e);
    $('hero').classList.remove('loading');
    $('home-desc').textContent = 'Gagal memuat. Periksa koneksi lalu muat ulang halaman.';
  });
}

// Sumber data lain dimuat saat halaman yang butuh pertama kali dibuka
const SOURCES = {
  qa: [() => query(collection(db, 'questions'), where('published', '==', true)),
    s => renderQAPublic(rows(s).filter(q => q.answer).sort(byTime)), ['qa-public-list']],
  products: [() => query(collection(db, 'products'), orderBy('codeNum', 'asc')), s => {
    allProducts = rows(s);
    renderProducts(); renderCart(); renderAdminProducts(); renderAdminOrders(); renderMyOrders();
    if (isAdmin) { renderAdminReviews(); generateNextCode(); }
  }, ['product-list']],
  reviews: [() => query(collection(db, 'reviews'), where('hidden', '==', false)),
    s => { reviews = rows(s); renderProducts(); renderReviews(); }, ['review-list']],
  posts: [() => query(collection(db, 'posts'), orderBy('time', 'desc')),
    s => { posts = rows(s); renderPosts(); }, ['post-list']],
  qris: [() => doc(db, 'settings', 'qris'), s => { QRIS = s.exists() ? s.data() : {}; renderMyOrders(); }, []],
  donate: [() => doc(db, 'settings', 'donate'), s => { DONATE = s.exists() ? s.data() : {}; renderPayment(); }, []]
};
const started = new Set();
function need(...names) {
  for (const name of names) {
    if (started.has(name)) continue;
    started.add(name);
    const [ref, render, boxes] = SOURCES[name];
    boxes.forEach(id => { $(id).innerHTML = loadingHtml(); });
    onSnapshot(ref(), s => { loaded[name] = true; render(s); },
      e => { console.error(e); boxes.forEach(id => { $(id).innerHTML = failHtml; }); });
  }
}
const PAGE_DATA = {
  home: ['qa'], marketplace: ['products', 'reviews'], detail: ['products', 'reviews'], keranjang: ['products'],
  order: ['products'], pesanan: ['products', 'qris'], feed: ['posts'], donasi: ['donate'], admin: ['products']
};

// ── BERANDA ──────────────────────────────
function applyBg() {
  const img = $('hero-bg-img');
  const url = safeImg(SETTINGS.bgUrl);
  if (url) img.src = url;
  img.style.display = url ? 'block' : 'none';
}

function contactHref(v) {
  const s = String(v || '').trim();
  if (safeUrl(s)) return s;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'mailto:' + s;
  if (/^(\+62|62|0)[\d\s-]{8,}$/.test(s)) return waLink(s);
  return '';
}

function renderHome() {
  $('home-title').textContent = HOME.title;
  $('home-highlight').textContent = HOME.highlight;
  $('home-subtitle').textContent = HOME.subtitle;
  $('home-desc').textContent = HOME.desc;
  $('home-tags').innerHTML = String(HOME.tags || '').split(',').map(t => t.trim()).filter(Boolean)
    .map(t => `<span class="hero-tag">${esc(t)}</span>`).join('');
  const link = (href, text) => href
    ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
  const section = (id, html) => { $(id).hidden = !html; $(id).querySelector('.home-body').innerHTML = html; };
  section('home-infos', (HOME.infos || []).map(i =>
    `<article class="card"><h3>${esc(i.a)}</h3><p>${esc(i.b)}</p></article>`).join(''));
  section('home-contacts', (HOME.contacts || []).map(c =>
    `<div class="card"><small>${esc(c.a || c.label)}</small><div>${link(contactHref(c.b || c.value), c.b || c.value)}</div></div>`).join(''));
  section('home-links', (HOME.links || []).map(l =>
    `<div class="card">${link(safeUrl(l.b), l.a || l.b)}</div>`).join(''));
  const photo = safeImg(HOME.founderPhoto);
  section('home-founder', HOME.founderName || HOME.founderBio || photo
    ? `${photo ? `<img src="${esc(photo)}" alt="Foto pendiri"/>` : ''}
       <div><h3>${esc(HOME.founderName)}</h3><p>${esc(HOME.founderBio)}</p></div>` : '');
}

function renderQAPublic(list) {
  $('qa-public-list').innerHTML = list.length ? list.map(q => `
    <div class="qa-item">
      <div class="qa-q">${esc(q.question)}<small class="qa-author">— ${esc(q.name || 'Anonim')}</small></div>
      <div class="qa-a"><span class="qa-admin-label">Admin · ${esc(q.adminName || 'HZTM')}</span>${esc(q.answer)}</div>
    </div>`).join('') : '<div class="qa-empty">Belum ada pertanyaan yang ditampilkan.</div>';
}

// ── QRIS & DONASI ────────────────────────
function payBlock(data, name, linkLabel) {
  const img = safeImg(data.img), url = safeUrl(data.link);
  let html = '';
  if (img) html += `<img class="qr-img" src="${esc(img)}" alt="${name}"/>
    <a class="btn btn-secondary btn-sm" href="${esc(img)}" download="${name}.${img.startsWith('data:image/jpeg') ? 'jpg' : 'png'}" target="_blank" rel="noopener">Unduh Gambar</a>`;
  if (url) html += `<a class="btn btn-primary btn-sm" href="${esc(url)}" target="_blank" rel="noopener">${linkLabel}</a>`;
  return html ? `<div class="pay-block">${html}</div>` : '';
}
function renderPayment() {
  $('donate-content').innerHTML = !loaded.donate ? loadingHtml(2) :
    payBlock({ img: DONATE.img, link: DONATE.link ?? SETTINGS.donateUrl }, 'donasi-hztm', 'Donasi Sekarang')
    || '<p class="note">Donasi belum tersedia.</p>';
}

// QRIS statis milik admin diubah menjadi QRIS yang sudah berisi nominal (format EMV: tag, panjang, isi)
function tlv(text) {
  const parts = [];
  for (let i = 0; i < text.length;) {
    const head = text.slice(i, i + 4), len = Number(head.slice(2));
    if (!/^\d{4}$/.test(head) || i + 4 + len > text.length) return null;
    parts.push([head.slice(0, 2), text.slice(i + 4, i + 4 + len)]);
    i += 4 + len;
  }
  return parts;
}
function crc16(text) {
  let crc = 0xFFFF;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let k = 0; k < 8; k++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
const validQris = s => typeof s === 'string' && s.startsWith('000201') && !!tlv(s)
  && s.slice(-8, -4) === '6304' && crc16(s.slice(0, -4)) === s.slice(-4).toUpperCase();
const merchantName = s => tlv(s)?.find(p => p[0] === '59')?.[1] || '';
function qrisWithAmount(payload, amount) {
  // 01 = jenis QR (12: dinamis), 54 = nominal, 55-57 = biaya tambahan, 63 = kode periksa
  const parts = tlv(payload).filter(p => !['01', '54', '55', '56', '57', '63'].includes(p[0]));
  parts.splice(1, 0, ['01', '12']);
  const at = parts.findIndex(p => Number(p[0]) > 54);
  parts.splice(at < 0 ? parts.length : at, 0, ['54', String(amount)]);
  const body = parts.map(([tag, v]) => tag + String(v.length).padStart(2, '0') + v).join('') + '6304';
  return body + crc16(body);
}
const QR_MAKER = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
const QR_READER = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
let qrMakerState = '';
const qrCache = new Map();
function qrisImage(payload, amount) {
  const key = amount + '|' + payload;
  if (qrCache.has(key)) return qrCache.get(key);
  const qr = window.qrcode(0, 'M');
  qr.addData(qrisWithAmount(payload, amount));
  qr.make();
  const n = qr.getModuleCount(), cell = 8, pad = 4 * cell, size = n * cell + 2 * pad;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size + 56 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size + 56);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  }
  ctx.textAlign = 'center';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(merchantName(payload), size / 2, size + 8, size - 20);
  ctx.fillText(formatRp(amount), size / 2, size + 40, size - 20);
  const url = canvas.toDataURL('image/png');
  qrCache.set(key, url);
  return url;
}
function qrisHtml(o) {
  if (!loaded.qris) return loadingHtml(2);
  const amount = Math.round(Number(o.total));
  if (validQris(QRIS.payload) && amount > 0 && qrMakerState !== 'gagal') {
    if (!window.qrcode) {
      if (!qrMakerState) {
        qrMakerState = 'memuat';
        loadScript(QR_MAKER).then(() => { qrMakerState = ''; }, () => { qrMakerState = 'gagal'; }).then(renderMyOrders);
      }
      return loadingHtml(2);
    }
    try {
      const img = qrisImage(QRIS.payload, amount), link = safeUrl(QRIS.link);
      return `<div class="pay-block"><img class="qr-img" src="${img}" alt="QRIS ${formatRp(amount)}"/>
        <a class="btn btn-secondary btn-sm" href="${img}" download="qris-hztm-${code(o.id).slice(1)}.png">Unduh QRIS</a>
        ${link ? `<a class="btn btn-primary btn-sm" href="${esc(link)}" target="_blank" rel="noopener">Bayar lewat Link</a>` : ''}
        <p class="note">Bayar sebelum waktu habis. Pesanan hanya akan diproses jika pembayaran masuk.</p></div>`;
    } catch (e) { console.error(e); }
  }
  const still = payBlock(QRIS, 'qris-hztm', 'Bayar lewat Link');
  return still ? still + `<p class="note">Isi nominal ${formatRp(amount)} secara manual.</p>`
    : '<p class="note">QRIS belum tersedia. Silakan hubungi kontak resmi di beranda.</p>';
}

// Membaca isi kode QR dari gambar yang diunggah admin
async function readQris(src) {
  if (!window.jsQR) await loadScript(QR_READER);
  const image = new Image();
  image.src = src;
  await image.decode();
  for (const max of [1200, 900, 600, 400]) {
    const scale = Math.min(1, max / Math.max(image.width, image.height));
    const canvas = Object.assign(document.createElement('canvas'),
      { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const found = window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
    if (found && validQris(found.data)) return found.data;
  }
  return '';
}
function showQrisState(payload, hasImage) {
  $('qris-state').textContent = validQris(payload)
    ? `Nominal otomatis AKTIF — nama penerima: ${merchantName(payload) || '(tidak terbaca)'}`
    : hasImage ? 'Nominal otomatis BELUM aktif. Tekan "Simpan QRIS".' : '';
}

// ── AKUN ─────────────────────────────────
async function loadOrCreateUserProfile(user) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) userProfile = snap.data();
  else {
    userProfile = { uid: user.uid, email: user.email, photo: user.photoURL || '', displayName: '' };
    await setDoc(ref, { ...userProfile, createdAt: serverTimestamp() });
  }
  if (!userProfile.displayName) openModal('modal-setname');
}

async function saveDisplayName() {
  const name = val('input-displayname');
  if (!name) return notify('⚠ Nama tidak boleh kosong.');
  await attempt(async () => {
    await updateDoc(doc(db, 'users', currentUser.uid), { displayName: name });
    userProfile.displayName = name;
    closeModal('modal-setname');
    renderNavUser();
  }, `Selamat datang, ${name}!`, 'Gagal menyimpan nama.');
}

function renderNavUser() {
  $('nav-bell').hidden = !currentUser;
  const area = $('nav-user-area');
  if (!currentUser || !userProfile) {
    area.innerHTML = '<button class="btn btn-secondary btn-sm" onclick="openModal(\'modal-login\')">Login</button>';
    return;
  }
  const name = userProfile.displayName || 'User';
  const photo = safeImg(userProfile.photo || currentUser.photoURL);
  area.innerHTML = `<button class="nav-user-btn" onclick="toggleDropdown()">
    ${photo ? `<img src="${esc(photo)}" alt="" class="nav-avatar"/>` : `<span class="nav-avatar nav-avatar-text">${esc(name[0].toUpperCase())}</span>`}
    <span class="nav-uname">${esc(name)}</span><span class="nav-chevron">▾</span></button>`;
  $('ud-name').textContent = name;
  $('ud-email').textContent = currentUser.email || '';
  $('ud-photo').src = photo;
}
const toggle = id => { $(id).style.display = $(id).style.display === 'block' ? 'none' : 'block'; };

async function hasActiveOrder() {
  const snap = await getDocs(query(collection(db, 'orders'),
    where('uid', '==', currentUser.uid), where('status', 'in', ACTIVE)));
  return !snap.empty;
}

async function loginGoogle() {
  await attempt(async () => { await signInWithPopup(auth, provider); closeModal('modal-login'); }, '', 'Login gagal. Coba lagi.');
}

async function logoutUser() {
  $('user-dropdown').style.display = 'none';
  if (currentUser && await hasActiveOrder()) return notify('⚠ Tidak bisa logout — masih ada pesanan aktif.');
  if (currentUser) await deleteDoc(doc(db, 'adminSessions', currentUser.uid)).catch(() => {});
  stopUser();
  await signOut(auth);
  showPage('home');
  notify('✓ Logout berhasil.');
}

async function confirmDeleteAccount() {
  $('user-dropdown').style.display = 'none';
  if (currentUser && await hasActiveOrder()) return notify('⚠ Selesaikan semua pesanan terlebih dahulu.');
  openModal('modal-delete-account');
}

async function deleteAccount() {
  if (!currentUser) return;
  await attempt(async () => {
    await reauthenticateWithPopup(currentUser, provider); // agar data tidak terhapus setengah jalan
    const snap = await getDocs(query(collection(db, 'orders'), where('uid', '==', currentUser.uid)));
    await Promise.all(snap.docs.map(d => updateDoc(doc(db, 'orders', d.id), {
      userDeleted: true, userName: (userProfile?.displayName || '?') + ' (akun dihapus)', ...buyerStamp()
    })));
    await Promise.all(myReviews.map(v => deleteDoc(doc(db, 'reviews', v.id))));
    await deleteDoc(doc(db, 'adminSessions', currentUser.uid)).catch(() => {});
    await deleteDoc(doc(db, 'users', currentUser.uid));
    stopUser();
    await deleteUser(currentUser);
    showPage('home');
  }, 'Akun berhasil dihapus.', 'Gagal hapus akun. Coba login ulang lalu hapus lagi.');
}

// ── LISTENER PENGGUNA ────────────────────
function listenUser() {
  const uid = currentUser.uid;
  userSubs = [
    onSnapshot(query(collection(db, 'orders'), where('uid', '==', uid)), s => {
      myOrders = rows(s).sort(byTime); loaded.myOrders = true;
      renderMyOrders(); buildNotifications('myOrders');
    }, e => console.error(e)),
    onSnapshot(query(collection(db, 'questions'), where('uid', '==', uid)), s => {
      myQuestions = rows(s).sort(byTime);
      renderMyQuestions(); buildNotifications('myQuestions');
    }, e => console.error(e)),
    onSnapshot(query(collection(db, 'reviews'), where('uid', '==', uid)),
      s => { myReviews = rows(s); renderMyOrders(); renderReviews(); }, e => console.error(e))
  ];
  getDoc(doc(db, 'owners', uid)).then(s => { isOwner = currentUser?.uid === uid && s.exists(); renderPosts(); })
    .catch(() => {});
}
function stopUser() {
  stopAdmin();
  userSubs.forEach(u => u()); userSubs = [];
  loaded.myOrders = false;
  myOrders = []; myQuestions = []; myReviews = []; notifItems = []; isOwner = false; renderPosts();
  seenKeys = new Set(); loadedFeeds = new Set();
  renderNotifications(); renderMyOrders(); renderMyQuestions();
}

// ── NOTIFIKASI DALAM WEB ─────────────────
function buildNotifications(feed) {
  const items = [];
  const add = (id, time, text, page) => { if (millis(time)) items.push({ key: `${id}|${millis(time)}|${text}`, at: millis(time), text, page }); };
  myOrders.filter(o => o.lastBy === 'admin').forEach(o =>
    add(o.id, o.updatedAt, `Pesanan ${code(o.id)}: ${STATUS[o.status]?.[0] || o.status}`, 'pesanan'));
  myQuestions.filter(q => q.answer).forEach(q => add(q.id, q.answeredAt, 'Pertanyaan kamu sudah dijawab admin', 'bantuan'));
  if (isAdmin) {
    adminOrders.filter(o => o.lastBy !== 'admin').forEach(o => {
      const text = o.cancelRequest ? 'minta dibatalkan'
        : o.userConfirmDone && o.status === 'dikirim' ? 'dikonfirmasi selesai oleh pembeli'
        : o.status === 'baru' ? (millis(o.updatedAt) > millis(o.time) ? 'diubah pembeli' : 'baru masuk') : '';
      if (text) add(o.id, o.updatedAt || o.time, `Admin: pesanan ${code(o.id)} ${text}`, 'admin');
    });
    adminQuestions.filter(q => !q.answer).forEach(q => add(q.id, q.time, 'Admin: ada pertanyaan baru', 'admin'));
  }
  items.sort((a, b) => b.at - a.at);
  const fresh = items.filter(i => !seenKeys.has(i.key));
  fresh.forEach(i => seenKeys.add(i.key));
  // data pertama tidak dimunculkan sebagai popup
  if (loadedFeeds.has(feed) && fresh.length) notify('🔔 ' + fresh[0].text, 6000);
  loadedFeeds.add(feed);
  notifItems = items.slice(0, 20);
  renderNotifications();
}

function renderNotifications() {
  const readAt = userProfile?.notifReadAt || 0;
  const unread = notifItems.filter(i => i.at > readAt).length;
  $('bell-count').textContent = unread;
  $('bell-count').hidden = !unread;
  $('notif-list').innerHTML = notifItems.length ? notifItems.map(i => `
    <button class="notif-item${i.at > readAt ? ' unread' : ''}" data-act="goto" data-id="${i.page}">
      ${esc(i.text)}<small>${new Date(i.at).toLocaleString('id-ID')}</small></button>`).join('')
    : '<p class="note">Belum ada notifikasi.</p>';
}

async function openNotifications() {
  toggle('notif-panel');
  if ($('notif-panel').style.display !== 'block' || !notifItems.length || !userProfile) return;
  const readAt = Math.max(Date.now(), notifItems[0].at);
  userProfile.notifReadAt = readAt;
  $('bell-count').hidden = true;
  await updateDoc(doc(db, 'users', currentUser.uid), { notifReadAt: readAt }).catch(() => {});
}

// ── NAVIGASI ─────────────────────────────
// Tiap halaman punya alamat (#marketplace, #barang/ID) supaya tombol back HP bekerja
const PAGES = ['home', 'marketplace', 'detail', 'keranjang', 'order', 'pesanan', 'feed', 'bantuan', 'donasi', 'admin'];
const NEEDS_LOGIN = ['pesanan', 'order'];
const routeKey = name => name === 'detail' ? 'barang?id=' + detailId : name;
const routeUrl = name => name === 'home' ? '/' : '/' + routeKey(name);
function readAddress() {
  // alamat titipan dari 404.html, atau link lama yang memakai #
  const saved = new URLSearchParams(location.search).get('buka') || location.hash.slice(1);
  if (saved) history.replaceState(history.state, '', '/' + saved.replace(/^barang\//, 'barang?id='));
  return [location.pathname.slice(1), new URLSearchParams(location.search).get('id')];
}

function hideOverlays() {
  document.querySelectorAll('.modal-overlay.open:not(#modal-setname)').forEach(m => m.classList.remove('open'));
  $('user-dropdown').style.display = 'none';
  $('notif-panel').style.display = 'none';
}

function showPage(name, { replace = false } = {}) {
  if (NEEDS_LOGIN.includes(name) && authReady && !currentUser) { openModal('modal-login'); return; }
  const wasModal = history.state?.modal;
  hideOverlays();
  const n = history.state?.n || 0;
  if (routeKey(name) === shownRoute) {
    if (wasModal) history.replaceState({ n }, '', routeUrl(name));
  } else if (replace || wasModal) history.replaceState({ n }, '', routeUrl(name));
  else history.pushState({ n: n + 1 }, '', routeUrl(name));
  delete scrollPos[routeKey(name)];
  renderPage(name);
}

// Baca alamat sekarang (dibuka pertama kali, muat ulang, atau tombol back)
function showRoute(force) {
  const [first, id] = readAddress();
  let name = PAGES.includes(first) ? first : 'home';
  if (first === 'barang' && id) {
    name = 'detail';
    if (detailId !== id) loadDetail(id);
  }
  if (name === 'detail' && !detailId) name = 'marketplace';
  if (NEEDS_LOGIN.includes(name) && authReady && !currentUser) {
    name = 'home';
    history.replaceState({ n: history.state?.n || 0 }, '', routeUrl(name));
  }
  if (force || routeKey(name) !== shownRoute) renderPage(name);
}

function renderPage(name) {
  const key = routeKey(name), moved = key !== shownRoute;
  if (moved && shownRoute) scrollPos[shownRoute] = window.scrollY;
  shownRoute = key;
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.page === name));
  need(...(PAGE_DATA[name] || []));
  if (name === 'detail') { renderDetail(); renderReviews(); }
  if (name === 'pesanan') renderMyOrders();
  if (name === 'donasi') renderPayment();
  if (name === 'order') initOrderPage();
  if (name === 'admin') renderAdminGate(moved);
  if (moved) window.scrollTo(0, scrollPos[key] || 0);
}

function renderAdminGate(refill) {
  $('admin-need-login').style.display = authReady && !currentUser ? 'block' : 'none';
  $('admin-login-wrap').style.display = currentUser && !isAdmin ? 'block' : 'none';
  $('admin-panel-wrap').style.display = isAdmin ? 'block' : 'none';
  $('admin-login-name').textContent = userProfile?.displayName || '';
  if (isAdmin && (refill || !adminFormsReady)) fillAdminForms();
  if (isAdmin && $('tab-pengaturan').classList.contains('active')) initStoreMap();
}

// ── PRODUK ───────────────────────────────
// rata-rata bintang
function rating(id) {
  const l = reviews.filter(v => v.productId === id);
  return l.length ? { avg: l.reduce((s, v) => s + v.rating, 0) / l.length, count: l.length } : null;
}
const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));

function renderProducts() {
  if (!loaded.products) return;
  const cats = [...new Set(allProducts.map(p => (p.category || '').trim()).filter(Boolean))].sort();
  const select = $('filter-category'), chosen = select.value;
  select.innerHTML = '<option value="">Semua kategori</option>' + cats.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('');
  select.value = cats.includes(chosen) ? chosen : '';
  $('category-options').innerHTML = cats.map(k => `<option value="${esc(k)}"></option>`).join('');
  const q = val('search-product').toLowerCase();
  const list = allProducts.filter(p => (!select.value || (p.category || '').trim() === select.value)
    && (!q || [p.name, p.brand, p.code, p.category].join(' ').toLowerCase().includes(q)));
  $('product-list').innerHTML = list.length ? list.map(p => {
    const habis = (p.stockQty || 0) <= 0, rt = rating(p.id);
    return `<div class="product-card${habis ? ' card-out' : ''}" data-act="detail" data-id="${esc(p.id)}">
      <div class="product-img">
        ${safeImg(p.img) ? `<img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy"/>` : '<span class="no-img">Belum ada foto</span>'}
      </div>
      <div class="product-body">
        <div class="product-code">${esc([p.brand, p.category].filter(Boolean).join(' · ') || p.code)}</div>
        <button class="product-name link-button">${esc(p.name)}</button>
        <div class="stars">${rt ? `${stars(rt.avg)} <small>(${rt.count})</small>` : `<small>${loaded.reviews ? 'Belum ada ulasan' : '&nbsp;'}</small>`}</div>
        <div class="product-footer">
          <div class="product-price">${formatRp(p.price)}</div>
          <span class="product-stock ${habis ? 'stock-empty' : 'stock-available'}">${habis ? 'HABIS' : 'STOK ' + Number(p.stockQty)}</span>
        </div>
        ${habis ? '' : button('cart-add', p.id, '+ Keranjang', 'btn-primary add-cart')}
      </div></div>`;
  }).join('') : `<div class="empty-state">${allProducts.length ? 'Barang tidak ditemukan.' : 'Admin belum menambahkan produk.'}</div>`;
  renderDetail();
}

// ── DETAIL BARANG ────────────────────────
function openDetail(id) {
  loadDetail(id);
  showPage('detail');
}
async function loadDetail(id) {
  detailId = id; detailPhotos = [];
  $('detail-qty').value = 1;
  renderDetail(true); renderReviews();
  const snap = await getDocs(collection(db, 'products', id, 'photos')).catch(() => null);
  if (!snap || detailId !== id) return;
  detailPhotos = rows(snap).sort((x, y) => x.n - y.n).map(x => x.img).filter(safeImg);
  renderDetail(true);
}
let shownPhotos = '';
function renderDetail(force) {
  if (!detailId) return;
  const p = product(detailId);
  $('detail-content').hidden = !p;
  $('detail-missing').hidden = !!p;
  $('detail-missing').textContent = loaded.products ? 'Barang tidak ditemukan.' : 'Memuat...';
  if (!p) return;
  const photos = [p.img, ...detailPhotos].filter(safeImg);
  const key = detailId + photos.join('|');
  // galeri tidak digambar ulang kalau fotonya sama, supaya posisi geser tidak hilang
  if (force || key !== shownPhotos) {
    shownPhotos = key;
    $('detail-gallery').innerHTML = photos.length
      ? photos.map((src, i) => `<img src="${esc(src)}" alt="${esc(p.name)} foto ${i + 1}"/>`).join('')
      : '<span class="no-img">Belum ada foto</span>';
    $('detail-thumbs').innerHTML = photos.length > 1
      ? photos.map((src, i) => `<img src="${esc(src)}" alt="Foto ${i + 1}" data-act="thumb" data-id="${i}"/>`).join('') : '';
  }
  const stock = Number(p.stockQty) || 0, rt = rating(p.id);
  $('detail-name').textContent = p.name;
  $('detail-price').textContent = formatRp(p.price);
  $('detail-rating').textContent = rt ? `${stars(rt.avg)} ${rt.avg.toFixed(1)} dari ${rt.count} ulasan` : loaded.reviews ? 'Belum ada ulasan' : '';
  $('detail-specs').innerHTML = [['Kode', p.code], ['Merek', p.brand], ['Kategori', p.category], ['Kondisi', p.condition],
    ['Stok', stock > 0 ? stock : 'Habis'],
    ['Pengiriman', p.noShip ? 'Tanpa pengiriman' : 'Diantar (area Lawang)'],
    ['Ongkir', p.noShip ? '' : rateOf(p) ? `Gratis sampai ${FREE_KM} km, selebihnya ${formatRp(rateOf(p))} per km` : 'Gratis']].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
  $('detail-desc').textContent = p.desc || 'Belum ada deskripsi.';
  $('detail-buy').hidden = stock <= 0;
  $('detail-qty').max = stock;
}
function detailQty() {
  const stock = Number(product(detailId)?.stockQty) || 0;
  return Math.max(1, Math.min(parseInt($('detail-qty').value) || 1, stock));
}
function detailAddCart() {
  for (let i = detailQty(); i > 0; i--) if (!addToCart(detailId)) break;
}
// Tombol Bagikan: menu bagikan di HP, salin tautan di tempat lain
async function shareProduct() {
  const p = product(detailId); if (!p) return;
  const url = `${location.origin}/barang?id=${encodeURIComponent(p.id)}`;
  try {
    if (navigator.share) { await navigator.share({ title: p.name, text: `${p.name} - ${formatRp(p.price)} di HZTM`, url }); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); notify('✓ Tautan produk disalin.'); }
  catch { prompt('Salin tautan ini:', url); }
}
function buyNowDetail() {
  if (!currentUser) return openModal('modal-login');
  buyNow = { id: detailId, qty: detailQty() };
  showPage('order');
}
// barang yang sedang dipesan: dari "Beli Sekarang" atau dari keranjang
const orderItems = () => itemsFrom(buyNow ? { [buyNow.id]: buyNow.qty } : cart);

// ── ULASAN ───────────────────────────────
function renderReviews() {
  if (!detailId || !loaded.reviews) return;
  const list = reviews.filter(v => v.productId === detailId).sort(byTime);
  $('review-list').innerHTML = list.length ? list.map(v => `
    <div class="qa-item"><div class="stars">${stars(v.rating)}</div><div class="qa-q">${esc(v.name)}<small class="qa-author">${dateStr(v.time)}</small></div>
      ${v.text ? `<p>${esc(v.text)}</p>` : ''}</div>`).join('') : '<div class="qa-empty">Belum ada ulasan.</div>';
}
// pesanan selesai yang memuat barang ini
function finishedOrder(productId) {
  for (const o of myOrders.filter(o => o.status === 'selesai')) {
    const index = (o.items || []).findIndex(i => i?.productId === productId);
    if (index >= 0) return { orderId: o.id, itemIndex: index };
  }
  return null;
}
function openReview(productId) {
  const old = myReviews.find(v => v.productId === productId);
  $('review-product').value = productId;
  $('review-rating').value = old?.rating || 5;
  $('review-text').value = old?.text || '';
  $('review-title').textContent = product(productId)?.name || 'Barang';
  openModal('modal-review');
}
async function submitReview() {
  if (!userProfile?.displayName) return openModal('modal-setname');
  const productId = $('review-product').value, found = finishedOrder(productId);
  const data = { rating: parseInt($('review-rating').value), text: val('review-text') };
  const ref = doc(db, 'reviews', `${productId}_${currentUser.uid}`);
  if (!found) return notify('⚠ Ulasan hanya untuk pesanan yang sudah selesai.');
  await attempt(async () => {
    if (myReviews.some(v => v.productId === productId)) await updateDoc(ref, data);
    else await setDoc(ref, { ...data, ...found, productId, uid: currentUser.uid,
      name: userProfile.displayName, hidden: false, time: serverTimestamp() });
    closeModal('modal-review');
  }, 'Terima kasih atas ulasannya!', 'Gagal mengirim ulasan.');
}
function renderAdminReviews() {
  $('reviews-admin-list').innerHTML = allReviews.length ? allReviews.map(v => `
    <div class="qa-item"><div class="stars">${stars(v.rating)}</div>
      <div class="qa-q">${esc(product(v.productId)?.name || 'Barang sudah dihapus')}<small class="qa-author">— ${esc(v.name)}${v.hidden ? ' · DISEMBUNYIKAN' : ''}</small></div>
      <p>${esc(v.text)}</p>
      <div class="action-btns">${button('review-hide', v.id, v.hidden ? 'Tampilkan' : 'Sembunyikan')}${button('review-delete', v.id, 'Hapus', 'btn-cancel-order')}</div>
    </div>`).join('') : '<p class="td-empty">Belum ada ulasan</p>';
}
const toggleReview = id => attempt(() => updateDoc(doc(db, 'reviews', id),
  { hidden: !allReviews.find(v => v.id === id)?.hidden }), 'Tampilan diperbarui.');
const deleteReview = id => confirm('Hapus ulasan ini?') && attempt(() => deleteDoc(doc(db, 'reviews', id)), 'Ulasan dihapus.');

// ── DOKUMENTASI (VIDEO YOUTUBE) ──────────
function youtubeId(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/);
  return m ? m[1] : '';
}
let shownPosts = '';
function renderPosts() {
  $('post-form').hidden = !isOwner;
  if (!loaded.posts) return;
  const key = JSON.stringify([isOwner, posts.map(p => [p.id, p.title, p.desc, p.videoId])]);
  if (key === shownPosts) return; // video yang sedang diputar tidak dimuat ulang
  shownPosts = key;
  $('post-list').innerHTML = posts.length ? posts.map(p => `
    <article class="post">
      ${/^[\w-]{11}$/.test(p.videoId) ? `<iframe src="https://www.youtube-nocookie.com/embed/${p.videoId}" title="${esc(p.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>` : ''}
      <div class="post-body"><h3>${esc(p.title)}</h3><div class="pesanan-time">${dateStr(p.time)}</div><p class="pre">${esc(p.desc)}</p>
        ${isOwner ? button('post-delete', p.id, 'Hapus', 'btn-cancel-order') : ''}</div>
    </article>`).join('') : '<div class="empty-state">Belum ada dokumentasi.</div>';
}
async function submitPost() {
  const title = val('post-title'), desc = val('post-desc'), videoId = youtubeId(val('post-url'));
  if (!title) return notify('⚠ Judul wajib diisi.');
  if (!videoId) return notify('⚠ Link YouTube tidak dikenali.');
  await attempt(async () => {
    await addDoc(collection(db, 'posts'), { title, desc, videoId, time: serverTimestamp() });
    ['post-title', 'post-desc', 'post-url'].forEach(id => { $(id).value = ''; });
  }, 'Dokumentasi diterbitkan.', 'Gagal menerbitkan.');
}
const deletePost = id => confirm('Hapus dokumentasi ini?') && attempt(() => deleteDoc(doc(db, 'posts', id)), 'Dokumentasi dihapus.');

// ── KERANJANG ────────────────────────────
function readCart() {
  try { return JSON.parse(localStorage.getItem('hztm_cart')) || {}; } catch { return {}; }
}
function saveCart() {
  try { localStorage.setItem('hztm_cart', JSON.stringify(cart)); } catch { /* penyimpanan diblokir */ }
  renderCart();
}
const product = id => allProducts.find(p => p.id === id);
function itemsFrom(source) {
  return Object.entries(source).map(([id, qty]) => {
    const p = product(id);
    return p && (p.stockQty || 0) > 0
      ? { productId: id, code: p.code, name: p.name, price: p.price, qty: Math.max(1, Math.min(qty, p.stockQty)), stock: p.stockQty }
      : null;
  }).filter(Boolean);
}
const cartItems = () => itemsFrom(cart);
const cartTotal = items => items.reduce((s, i) => s + i.price * i.qty, 0);

function renderCart() {
  const items = cartItems();
  const count = loaded.products ? items.reduce((s, i) => s + i.qty, 0)
    : Object.values(cart).reduce((s, q) => s + (Number(q) || 0), 0);
  $('cart-count').textContent = count;
  $('cart-count').hidden = !count;
  $('cart-list').innerHTML = items.length ? items.map(i => `
    <div class="cart-row">
      <div><strong>${esc(i.name)}</strong><small>${esc(i.code)} · ${formatRp(i.price)}</small></div>
      <div class="qty">${button('cart-minus', i.productId, '−')}<span>${i.qty}</span>${button('cart-add', i.productId, '+')}</div>
      <div class="subtotal-price">${formatRp(i.price * i.qty)}</div>
      ${button('cart-remove', i.productId, 'Hapus', 'btn-cancel-order')}
    </div>`).join('') + `<div class="cart-total"><span>Total</span><span class="subtotal-price">${formatRp(cartTotal(items))}</span></div>`
    : !loaded.products && count ? loadingHtml(2) : '<div class="empty-state">Keranjang masih kosong.</div>';
  $('btn-checkout').hidden = !items.length;
  renderSummary();
}
function renderSummary() {
  const items = orderItems();
  $('order-items').innerHTML = items.map(i =>
    `<div class="pesanan-item-row"><span>${esc(i.name)} ×${i.qty}</span><span>${formatRp(i.price * i.qty)}</span></div>`).join('');
  $('order-summary').innerHTML = summaryEnd(items);
  syncOrderForm(items);
}
// Biaya layanan: Rp1–25 acak, dibuat sekali per pesanan. Membuat nominal tiap pesanan berbeda
// supaya pembayaran bisa dicocokkan otomatis.
const newFee = () => 10 + Math.floor(Math.random() * 41);
let feeNow = newFee();
const feeRow = fee => fee ? `<div class="pesanan-item-row"><span>Biaya layanan</span><span>${formatRp(fee)}</span></div>` : '';
const markNote = () => $('note-fold').classList.toggle('filled', !!$('order-note').value.trim());
function summaryEnd(items) {
  const ship = needsShip(items), rate = orderRate(items), { km, ongkir } = shipping(ship, point, rate);
  const unknown = ship && rate > 0 && (!point || !storeSpot());
  let row = '';
  if (ship) {
    const text = !rate ? 'GRATIS' : !loaded.settings ? 'memuat...' : !storeSpot() ? 'belum bisa dihitung'
      : !point ? 'tandai titik di peta' : ongkir ? formatRp(ongkir) : 'GRATIS';
    row = `<div class="pesanan-item-row"><span>Ongkir${km ? ` (±${kmText(km)})` : ''}</span><span>${text}</span></div>`;
  }
  return row + feeRow(feeNow) + `<div class="pesanan-total-row"><span>TOTAL${unknown ? ' <small>(belum termasuk ongkir)</small>' : ''}</span><span class="pesanan-total-price">${formatRp(cartTotal(items) + ongkir + feeNow)}</span></div>`;
}
// Barang tanpa pengiriman: kolom alamat dan peta disembunyikan
function syncOrderForm(items) {
  const ship = needsShip(items), box = $('ship-fields');
  const shown = box.hidden && ship;
  box.hidden = !ship;
  $('order-note').placeholder = ship ? 'Opsional' : 'Opsional. Jangan pernah menulis password atau kode OTP.';
  renderBuyerFields(items);
  $('order-email').textContent = currentUser?.email || 'emailmu';
  if (shown && map) setTimeout(() => map.invalidateSize(), 50);
}

// ── ONGKIR ───────────────────────────────
// Gratis sampai 2 km. Lewat 2 km: tarif barang dikali setiap km berikutnya yang sudah terlewati sebagian.
// Tarif diisi admin per barang (kosong = gratis). Satu pesanan memakai tarif tertinggi.
const FREE_KM = 2;
const rateOf = p => p && !p.noShip ? Math.max(0, parseInt(p.ongkirRate) || 0) : 0;
const orderRate = items => Math.max(0, ...(items || []).map(i => rateOf(product(i?.productId))));
const needsShip = items => !items.length || items.some(i => !product(i.productId)?.noShip);
const shipFee = (km, rate) => {
  const tenths = Math.round(km * 10);
  return tenths <= FREE_KM * 10 ? 0 : Math.ceil((tenths - FREE_KM * 10) / 10) * rate;
};
// jarak garis lurus (haversine)
function distanceKm(a, b) {
  const rad = x => x * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const storeSpot = () => Number.isFinite(SETTINGS.storeLat) && Number.isFinite(SETTINGS.storeLng)
  ? { lat: SETTINGS.storeLat, lng: SETTINGS.storeLng } : null;
function shipping(ship, to, rate) {
  const from = storeSpot();
  if (!ship || !from || !Number.isFinite(to?.lat) || !Number.isFinite(to?.lng)) return { km: 0, ongkir: 0 };
  // minimal 0,1 km, supaya 0 selalu berarti "belum dihitung"
  const km = Math.max(1, Math.round(distanceKm(from, to) * 10)) / 10;
  return { km, ongkir: shipFee(km, rate) };
}
const kmText = km => Number(km).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' km';
// baris ongkir pada kartu pesanan (pesanan lama tidak punya data ongkir)
const ongkirRow = o => o.ship === false || o.ongkir === undefined ? ''
  : `<div class="pesanan-item-row"><span>Ongkir${o.km ? ` (±${kmText(o.km)})` : ''}</span><span>${o.ongkir ? formatRp(o.ongkir) : o.km || !orderRate(o.items) ? 'GRATIS' : 'belum dihitung'}</span></div>`;

// ── DATA WAJIB DARI PEMBELI ──────────────
// mis. "User ID, Zone ID" yang diisi admin pada produk
const SECRET_WORDS = /password|passwd|sandi|\botp\b|\bpin\b|cvv/i;
const fieldList = text => [...new Set(String(text || '').split(',').map(t => t.trim().slice(0, 30)).filter(Boolean))].slice(0, 5);
const buyerLabels = items => [...new Set((items || []).flatMap(i => fieldList(product(i.productId)?.buyerFields)))]
  .filter(label => !SECRET_WORDS.test(label));
const buyerInputs = () => [...$('buyer-fields').querySelectorAll('input')];
let shownFields = '';
function renderBuyerFields(items) {
  const labels = buyerLabels(items), isMail = l => /e-?mail/i.test(l);
  const key = JSON.stringify([labels, currentUser?.uid]);
  if (key === shownFields) return;
  shownFields = key;
  const typed = Object.fromEntries(buyerInputs().map(i => [i.dataset.label, i.value]));
  $('buyer-fields').innerHTML = labels.map(l => `<div class="form-group"><label class="form-label">${esc(l.toUpperCase())} <span>*</span></label>
    <input type="${isMail(l) ? 'email' : 'text'}" class="form-input" maxlength="60" data-label="${esc(l)}"
      value="${esc(typed[l] || (isMail(l) ? currentUser?.email || '' : ''))}"/></div>`).join('')
    + (labels.length ? '<p class="note field-note">Periksa lagi sebelum mengirim. Kesalahan penulisan ID BUKAN TANGGUNG JAWAB ADMIN. Penjual tidak pernah meminta password atau kode OTP.</p>' : '');
}

function addToCart(id) {
  const p = product(id);
  if (!p) return;
  const next = (cart[id] || 0) + 1;
  if (next > (p.stockQty || 0)) { notify('⚠ Stok tidak cukup.'); return false; }
  if (!cart[id] && cartItems().length >= 10) { notify('⚠ Maksimal 10 jenis produk per pesanan.'); return false; }
  cart[id] = next;
  saveCart();
  notify('✓ Keranjang diperbarui.', 1800);
  return true;
}
function minusCart(id) { if ((cart[id] || 0) > 1) cart[id]--; else delete cart[id]; saveCart(); }
function removeCart(id) { delete cart[id]; saveCart(); }

// ── PETA ─────────────────────────────────
function setPoint(lat, lng, move) {
  point = { lat, lng };
  if (marker) marker.setLatLng([lat, lng]);
  else marker = newDot(map, lat, lng);
  if (move) map.setView([lat, lng], 17);
  $('map-status').textContent = `Titik ditandai (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
  renderSummary();
}
const newDot = (target, lat, lng) =>
  window.L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#f27676', fillOpacity: 1 }).addTo(target);
function newMap(id, center, zoom, onClick) {
  const m = window.L.map(id).setView(center, zoom);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; OpenStreetMap'
  }).addTo(m);
  m.on('click', e => onClick(e.latlng.lat, e.latlng.lng));
  return m;
}
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = Object.assign(document.createElement('script'), { src, onload: resolve });
    script.onerror = () => { script.remove(); reject(new Error('Gagal memuat ' + src)); };
    document.head.append(script);
  });
}
let leafletLoading = null;
function loadLeaflet() {
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.';
  if (!leafletLoading) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: base + 'css' }));
    leafletLoading = loadScript(base + 'js').catch(e => { leafletLoading = null; throw e; });
  }
  return leafletLoading;
}
async function initOrderPage() {
  renderSummary();
  if (!window.L) {
    $('map-status').textContent = 'Memuat peta...';
    try { await loadLeaflet(); } catch { $('map-status').textContent = 'Peta gagal dimuat. Muat ulang halaman.'; return; }
    if (!point) $('map-status').textContent = 'Belum ada titik.';
  }
  if (!map) map = newMap('order-map', LAWANG, 14, setPoint);
  setTimeout(() => map.invalidateSize(), 50);
}
function useMyLocation() {
  if (!navigator.geolocation || !map) return notify('⚠ GPS tidak tersedia.');
  navigator.geolocation.getCurrentPosition(
    p => setPoint(p.coords.latitude, p.coords.longitude, true),
    () => notify('⚠ Lokasi tidak bisa diambil. Ketuk peta secara manual.'),
    { enableHighAccuracy: true, timeout: 15000 });
}

// ── KIRIM PESANAN ────────────────────────
async function submitOrder() {
  if (!currentUser) return openModal('modal-login');
  const wa = val('order-wa'), address = val('order-address');
  const items = orderItems();
  if (!items.length) return notify('⚠ Tidak ada barang untuk dipesan.');
  if (items.length > 10) return notify('⚠ Maksimal 10 jenis produk per pesanan.');
  if (!/^(\+62|62|0)\d{8,13}$/.test(wa)) return notify('⚠ Isi nomor WhatsApp yang benar.');
  if (!loaded.products) return notify('⚠ Daftar barang masih dimuat, tunggu sebentar.');
  const ship = needsShip(items);
  if (ship) {
    if (!address) return notify('⚠ Alamat wajib diisi.');
    if (!point) return notify('⚠ Tandai titik rumah di peta.');
    if (!loaded.settings) return notify('⚠ Ongkir masih dimuat, tunggu sebentar.');
  }
  const { km, ongkir } = shipping(ship, point, orderRate(items));
  renderBuyerFields(items);
  const filled = buyerInputs().map(i => [i.dataset.label, i.value.trim()]);
  const empty = filled.find(([, v]) => !v);
  if (empty) return notify(`⚠ ${empty[0]} wajib diisi.`);
  const note = [...filled.map(([label, v]) => `${label}: ${v}`), val('order-note')].filter(Boolean).join('\n');
  if (note.length > 500) return notify('⚠ Catatan terlalu panjang, persingkat sedikit.');
  await attempt(async () => {
    await addDoc(collection(db, 'orders'), {
      uid: currentUser.uid, email: currentUser.email, userName: userProfile?.displayName || 'User',
      wa, address: ship ? [address, val('order-rtrw'), val('order-patokan'), AREA].filter(Boolean).join(', ') : '',
      note, lat: ship ? point.lat : null, lng: ship ? point.lng : null,
      ship, km, ongkir, fee: feeNow,
      items: items.map(({ stock, ...i }) => i), total: cartTotal(items) + ongkir + feeNow, status: 'baru',
      time: serverTimestamp(), ...buyerStamp(),
      userDeleted: false, cancelRequest: false, userConfirmDone: false, stockDeducted: false
    });
    if (buyNow) buyNow = null; // keranjang tidak diubah oleh "Beli Sekarang"
    else { cart = {}; saveCart(); }
    ['order-wa', 'order-address', 'order-rtrw', 'order-patokan', 'order-note'].forEach(id => { $(id).value = ''; });
    markNote();
    $('buyer-fields').innerHTML = ''; shownFields = '';
    marker?.remove(); marker = null; point = null;
    $('map-status').textContent = 'Belum ada titik.';
    feeNow = newFee();
    renderSummary();
    showPage('pesanan', { replace: true });
    pingNotif();
  }, 'Pesanan terkirim. Silakan bayar lewat QRIS. Cek juga email (folder Spam).', 'Gagal mengirim pesanan. Coba lagi.');
}

// ── PESANAN SAYA ─────────────────────────
// Tidak ada pembatalan otomatis: admin mengecek pembayaran secara manual.
const payHours = () => Number(SETTINGS.payHours) || 48;
const payDeadline = o => millis(o.time) + payHours() * 3600000;
const expired = o => o.status === 'baru' && millis(o.time) > 0 && Date.now() > payDeadline(o);
// Satu kalimat: apa yang sedang terjadi / apa yang perlu dilakukan pembeli
function nextStep(o) {
  if (o.status === 'baru') return o.cancelRequest ? 'Menunggu konfirmasi pembatalan dari admin.'
    : expired(o) ? 'Batas waktu bayar sudah lewat.' : 'Silakan bayar lewat QRIS di bawah.';
  if (o.status === 'dikonfirmasi') return o.ship === false ? 'Pembayaran diterima. Pesanan sedang diproses.' : 'Pembayaran diterima. Menunggu dikirim.';
  if (o.status === 'dikirim') return 'Barang dalam pengiriman. Tekan "Pesanan Selesai" setelah diterima.';
  if (o.status === 'selesai') return 'Pesanan selesai. Terima kasih!';
  return o.status === 'dibatalkan' ? 'Pesanan dibatalkan.' : '';
}
function renderMyOrders() {
  const box = $('pesanan-list');
  if (!myOrders.length) {
    box.innerHTML = !authReady || (currentUser && !loaded.myOrders) ? loadingHtml() : '<div class="empty-state">Belum ada pesanan.</div>';
    return;
  }
  // simpan teks alamat yang sedang diketik
  const typing = {}, opened = new Set([...box.querySelectorAll('details[open][data-oid]')].map(d => d.dataset.oid));
  box.querySelectorAll('input[id^="edit-addr-"]').forEach(i => { if (i.value !== i.defaultValue) typing[i.id] = i.value; });
  box.innerHTML = myOrders.map(o => {
    const canEdit = o.ship !== false && o.status === 'baru' && Date.now() - millis(o.time) < 3600000;
    const approved = ['dikonfirmasi', 'dikirim'].includes(o.status);
    return `<div class="pesanan-card">
      <div class="pesanan-header"><div><div class="pesanan-time">${dateStr(o.time)}</div><div class="pesanan-id">${code(o.id)}</div></div>${badge(o.status)}</div>
      <div class="pesanan-next">${nextStep(o)}</div>
      <div class="pesanan-items">
        <div class="pesanan-total-row"><span>TOTAL</span><span class="pesanan-total-price">${formatRp(o.total)}</span></div>
      </div>
      ${o.status === 'baru' && !o.cancelRequest ? (expired(o)
        ? '<div class="pay-box expired"><strong>Batas waktu bayar sudah lewat</strong><p class="note">Jangan membayar lagi. Jika sudah membayar, hubungi kontak resmi di beranda.</p></div>'
        : `<div class="pay-box"><strong>Pembayaran QRIS — ${formatRp(o.total)}</strong>
        <p class="note">Bayar sesuai total sebelum <b>${new Date(payDeadline(o)).toLocaleString('id-ID')}</b>.</p>${qrisHtml(o)}</div>`) : ''}
      <details class="pesanan-more" data-oid="${esc(o.id)}"${opened.has(o.id) ? ' open' : ''}><summary>Detail pesanan</summary>
        <div class="pesanan-items">
          ${(o.items || []).map(i => `<div class="pesanan-item-row"><span>${esc(i?.name)} ×${Number(i?.qty) || 0}</span><span>${formatRp(i?.price * i?.qty)}</span></div>`).join('')}
          ${ongkirRow(o)}${feeRow(o.fee)}
        </div>
        <div class="pesanan-detail"><div>${o.ship === false ? 'Tanpa pengiriman' : esc(o.address)}</div><div>WA: ${esc(o.wa)}</div>${o.note ? `<div class="pre">Catatan: ${esc(o.note)}</div>` : ''}<div>${mapLink(o)}</div></div>
        ${canEdit ? `<div class="pesanan-edit-addr"><label class="form-label">Edit Alamat (dalam 1 jam)</label>
        <input type="text" class="form-input" maxlength="300" id="edit-addr-${esc(o.id)}" value="${esc(String(o.address).replace(', ' + AREA, ''))}"/>
        ${button('save-address', o.id, 'Simpan Alamat')}</div>` : ''}
      </details>
      ${approved && o.adminWa ? `<div class="pesanan-admin-contact"><div class="contact-label">HUBUNGI ADMIN</div>
        <a class="contact-wa" target="_blank" rel="noopener" href="${waLink(o.adminWa)}">WhatsApp ${esc(o.adminWa)}</a></div>` : ''}
      ${o.cancelRequest && o.status === 'baru' ? `<div class="pesanan-info-warn">Pembatalan menunggu konfirmasi admin</div>` : ''}
      ${o.userConfirmDone && o.status === 'dikirim' ? '<div class="pesanan-info-ok">Konfirmasi selesai terkirim — menunggu admin</div>' : ''}
      <div class="action-btns">
        ${o.status === 'baru' && !o.cancelRequest ? button('ask-cancel', o.id, 'Ajukan Pembatalan', 'btn-cancel-order') : ''}
        ${o.status === 'dikirim' && !o.userConfirmDone ? button('buyer-done', o.id, 'Pesanan Selesai', 'btn-done-order') : ''}
        ${o.status === 'selesai' ? (o.items || []).map(i => product(i?.productId)
          ? button('review-open', i.productId, `★ ${myReviews.some(v => v.productId === i.productId) ? 'Ubah ulasan' : 'Beri ulasan'}: ${esc(i.name)}`) : '').join('') : ''}
      </div></div>`;
  }).join('');
  Object.entries(typing).forEach(([id, v]) => { if ($(id)) $(id).value = v; });
}

async function saveEditAddress(id) {
  const text = val('edit-addr-' + id);
  if (!text) return notify('⚠ Alamat wajib diisi.');
  if (await attempt(() => updateDoc(doc(db, 'orders', id), { address: `${text}, ${AREA}`, ...buyerStamp() }), 'Alamat diperbarui.', 'Gagal memperbarui alamat.')) pingNotif();
}
function askCancel(id) {
  $('cancel-order-id').value = id;
  $('cancel-reason').value = '';
  openModal('modal-cancel-order');
}
async function submitCancelRequest() {
  const reason = val('cancel-reason');
  if (!reason) return notify('⚠ Tulis alasan pembatalan.');
  await attempt(async () => {
    await updateDoc(doc(db, 'orders', $('cancel-order-id').value), { cancelRequest: true, cancelReason: reason, ...buyerStamp() });
    closeModal('modal-cancel-order');
    pingNotif();
  }, 'Permintaan pembatalan dikirim.', 'Gagal mengajukan pembatalan.');
}
const buyerDone = id => attempt(async () => {
  await updateDoc(doc(db, 'orders', id), { userConfirmDone: true, ...buyerStamp() });
  pingNotif();
}, 'Konfirmasi terkirim.');

// ── BANTUAN ──────────────────────────────
async function submitQuestion() {
  if (!currentUser) return openModal('modal-login');
  if (!userProfile?.displayName) return openModal('modal-setname');
  const question = val('qa-question');
  if (!question) return notify('⚠ Pertanyaan tidak boleh kosong.');
  await attempt(async () => {
    await addDoc(collection(db, 'questions'), {
      uid: currentUser.uid, name: userProfile.displayName, question,
      answer: null, adminName: null, published: false, time: serverTimestamp()
    });
    $('qa-question').value = '';
    pingNotif();
  }, 'Pertanyaan terkirim!', 'Gagal mengirim pertanyaan.');
}
function renderMyQuestions() {
  $('my-questions').innerHTML = myQuestions.map(q => `
    <div class="qa-item"><div class="qa-q">${esc(q.question)}</div>
      ${q.answer ? `<div class="qa-a"><span class="qa-admin-label">Admin · ${esc(q.adminName || 'HZTM')}</span>${esc(q.answer)}</div>` : '<p class="note">Menunggu jawaban admin.</p>'}
    </div>`).join('');
}

// ── ADMIN: MASUK ─────────────────────────
// Password diperiksa oleh Firestore Rules, bukan oleh browser.
async function checkAdminSession() {
  try { await getDoc(doc(db, 'adminCheck', 'me')); startAdmin(); }
  catch { isAdmin = false; }
}
async function adminLogin() {
  if (!currentUser) return openModal('modal-login');
  const key = $('admin-pass').value;
  if (!key) return notify('⚠ Isi password.');
  try {
    await setDoc(doc(db, 'adminSessions', currentUser.uid), { uid: currentUser.uid, key });
    startAdmin();
    showPage('admin');
    notify('✓ Selamat datang, Admin ' + (userProfile?.displayName || '') + '!');
  } catch (e) {
    notify(e.code === 'permission-denied' ? '✗ Password salah.' : '✗ Gagal masuk. Periksa koneksi.');
  }
  $('admin-pass').value = '';
}
function startAdmin() {
  stopAdmin();
  isAdmin = true;
  adminSubs = [
    onSnapshot(query(collection(db, 'orders'), orderBy('time', 'desc')), s => {
      adminOrders = rows(s); renderAdminOrders(); buildNotifications('adminOrders');
    }, e => console.error(e)),
    onSnapshot(query(collection(db, 'questions'), orderBy('time', 'desc')), s => {
      adminQuestions = rows(s);
      // data lama: pertanyaan yang sudah dijawab tetap ditampilkan
      adminQuestions.filter(q => q.published === undefined).forEach(q =>
        updateDoc(doc(db, 'questions', q.id), { published: !!q.answer }).catch(() => {}));
      renderAdminQA(); buildNotifications('adminQuestions');
    }, e => console.error(e)),
    onSnapshot(query(collection(db, 'reviews'), orderBy('time', 'desc')),
      s => { allReviews = rows(s); renderAdminReviews(); }, e => console.error(e))
  ];
  renderAdminProducts();
  if (shownRoute === 'admin') renderAdminGate();
}
function stopAdmin() {
  isAdmin = false; adminFormsReady = false;
  adminSubs.forEach(u => u()); adminSubs = [];
  adminOrders = []; adminQuestions = []; allReviews = [];
  loadedFeeds.delete('adminOrders'); loadedFeeds.delete('adminQuestions');
  $('admin-panel-wrap').style.display = 'none';
}
async function adminLogout() {
  if (currentUser) await deleteDoc(doc(db, 'adminSessions', currentUser.uid)).catch(() => {});
  stopAdmin();
  buildNotifications('myOrders');
  showPage('admin');
  renderAdminGate();
  notify('✓ Keluar dari mode admin.');
}
function switchAdminTab(name) {
  document.querySelectorAll('.admin-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.admin-section').forEach(s => s.classList.toggle('active', s.id === 'tab-' + name));
  if (name === 'pengaturan') initStoreMap();
  if (name === 'tambah-produk') generateNextCode();
}

// ── ADMIN: PESANAN ───────────────────────
// Data pesanan dikirim dari HP pembeli, jadi harga dan ongkir dicocokkan lagi di sini
function orderWarnings(o) {
  if (o.status !== 'baru' || !allProducts.length) return [];
  const items = o.items || [], list = [];
  let sum = 0, same = true;
  for (const i of items) {
    const p = product(i?.productId);
    if (!p || p.price !== i.price || !Number.isInteger(i.qty) || i.qty < 1) same = false;
    else sum += p.price * i.qty;
  }
  if (o.fee !== undefined && !(Number.isInteger(o.fee) && o.fee >= 10 && o.fee <= 50)) list.push('Biaya layanan di luar 10–50');
  if (!same || sum + (Number(o.ongkir) || 0) + (Number(o.fee) || 0) !== o.total) list.push('Harga/total tidak sama dengan data produk');
  if (o.ship === false) {
    if (items.some(i => product(i?.productId) && !product(i.productId).noShip)) list.push('Ada barang yang seharusnya dikirim, tetapi pesanan tanpa alamat');
  } else if (o.ongkir !== undefined) {
    if (!orderRate(items)) {
      if (o.ongkir) list.push(`Ongkir tidak sesuai: tercatat ${formatRp(o.ongkir)}, seharusnya gratis`);
    } else if (!storeSpot()) list.push('Titik toko belum diatur, ongkir belum dihitung');
    else {
      const { ongkir } = shipping(true, o, orderRate(items));
      if (ongkir !== o.ongkir) list.push(`Ongkir tidak sesuai: tercatat ${formatRp(o.ongkir)}, hitungan sekarang ${formatRp(ongkir)}`);
    }
  }
  return list;
}

function renderAdminOrders() {
  if (!isAdmin) return;
  const noStore = loaded.settings && !storeSpot() && allProducts.some(rateOf)
    ? '<div class="info-box">Titik toko belum diatur, jadi ongkir belum dihitung. Atur di tab <b>Pengaturan</b>.</div>' : '';
  $('orders-list').innerHTML = noStore + (adminOrders.length ? adminOrders.map(o => {
    const open = ACTIVE.includes(o.status);
    const showWa = o.status !== 'baru';
    return `<div class="pesanan-card">
      <div class="pesanan-header"><div><div class="pesanan-time">${dateStr(o.time)}</div><div class="pesanan-id">${code(o.id)} · ${esc(o.userName || '?')}</div></div>${badge(o.status)}</div>
      <div class="pesanan-items">
        ${(o.items || []).map(i => `<div>${esc(i?.code)} ${esc(i?.name)} ×${Number(i?.qty) || 0}</div>`).join('')}
        ${ongkirRow(o)}${feeRow(o.fee)}
        <div class="pesanan-total-row"><span>TOTAL</span><span class="pesanan-total-price">${formatRp(o.total)}</span></div>
      </div>
      <div class="pesanan-detail"><div>${o.ship === false ? 'Tanpa pengiriman' : esc(o.address)}</div>${o.note ? `<div class="pre">Catatan: ${esc(o.note)}</div>` : ''}
        <div>${showWa ? `<a class="link-wa" target="_blank" rel="noopener" href="${waLink(o.wa)}">WhatsApp ${esc(o.wa)}</a>` : 'Nomor pembeli tampil setelah disetujui'}</div>
        <div>${mapLink(o)}</div></div>
      ${o.cancelRequest && open ? `<div class="flag-warn">Minta batal: "${esc(o.cancelReason || '')}"</div>` : ''}
      ${o.autoPaid ? `<div class="flag-ok">✓ Pembayaran terdeteksi otomatis (${formatRp(o.autoPaid)})</div>` : ''}
      ${o.userConfirmDone && o.status === 'dikirim' ? '<div class="flag-ok">Pembeli mengonfirmasi selesai</div>' : ''}
      ${o.userDeleted ? '<div class="flag-err">Akun dihapus</div>' : ''}
      ${expired(o) ? `<div class="flag-warn">Lewat batas bayar ${payHours()} jam. Cek mutasi DANA Bisnis sebelum membatalkan.</div>` : ''}
      ${orderWarnings(o).map(w => `<div class="flag-err">${w}</div>`).join('')}
      <div class="action-btns">
        ${o.status === 'baru' ? button('approve', o.id, 'Setujui', 'btn-primary') : ''}
        ${o.status === 'dikonfirmasi' && o.ship !== false ? button('ship', o.id, 'Tandai Dikirim', 'btn-primary') : ''}
        ${o.status === 'dikirim' || (o.status === 'dikonfirmasi' && o.ship === false) ? button('finish', o.id, 'Selesai', 'btn-done-order') : ''}
        ${open ? button('cancel', o.id, 'Batalkan', 'btn-cancel-order') : button('delete-order', o.id, 'Hapus')}
      </div></div>`;
  }).join('') : '<div class="empty-state">Belum ada pesanan.</div>');
}

// Ubah status dan stok sekaligus (semua berhasil atau semua batal)
async function changeOrder(id, status, extra = {}) {
  await runTransaction(db, async tx => {
    const ref = doc(db, 'orders', id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Pesanan tidak ditemukan');
    const o = snap.data();
    const deducted = o.stockDeducted !== false; // pesanan web lama: stok sudah dikurangi
    const take = status === 'dikonfirmasi' && !deducted;
    const give = status === 'dibatalkan' && deducted && o.status !== 'dibatalkan';
    const qty = {};
    if (take || give) for (const i of (o.items || [])) {
      if (!Number.isInteger(i.qty) || i.qty < 1) throw new Error('Jumlah barang tidak valid');
      qty[i.productId] = (qty[i.productId] || 0) + i.qty;
    }
    const stocks = [];
    for (const [pid, n] of Object.entries(qty)) {
      const pRef = doc(db, 'products', pid);
      const p = await tx.get(pRef);
      if (!p.exists()) { if (take) throw new Error('Produk sudah dihapus'); continue; }
      const next = (p.data().stockQty || 0) + (take ? -n : n);
      if (next < 0) throw new Error('Stok tidak cukup');
      stocks.push([pRef, next]);
    }
    stocks.forEach(([r, stockQty]) => tx.update(r, { stockQty }));
    tx.update(ref, { status, ...extra, updatedAt: serverTimestamp(), lastBy: 'admin',
      ...(take ? { stockDeducted: true } : {}), ...(give ? { stockDeducted: false } : {}) });
  });
}
async function orderAction(id, status, message, extra) {
  try { await changeOrder(id, status, extra); pingNotif(); notify('✓ ' + message); }
  catch (e) { console.error(e); notify('✗ ' + (e.message || 'Gagal memperbarui pesanan.')); }
}
async function approveOrder(id) {
  const snap = await getDoc(doc(db, 'private', 'config'));
  const adminWa = snap.exists() ? snap.data().adminWa : SETTINGS.adminWa;
  if (!adminWa) return notify('⚠ Isi dulu nomor WhatsApp admin di Pengaturan.');
  if (!confirm('Pembayaran sudah masuk? Setujui pesanan ini?')) return;
  await orderAction(id, 'dikonfirmasi', 'Pesanan disetujui.', { adminWa });
}
const cancelOrder = id => confirm('Batalkan pesanan ini? Jika sudah dibayar, kembalikan uang secara manual.')
  && orderAction(id, 'dibatalkan', 'Pesanan dibatalkan.', { cancelRequest: false });
const deleteOrder = id => confirm('Hapus pesanan ini?') && attempt(() => deleteDoc(doc(db, 'orders', id)), 'Pesanan dihapus.');

// ── ADMIN: PRODUK ────────────────────────
function renderAdminProducts() {
  if (!isAdmin) return;
  $('products-tbody').innerHTML = allProducts.length ? allProducts.map(p => `
    <tr><td class="td-mono">${esc(p.code)}</td><td>${esc(p.name)}<small class="qa-author">${p.noShip ? 'tanpa pengiriman' : rateOf(p) ? `ongkir ${formatRp(rateOf(p))}/km` : 'ongkir gratis'}</small></td><td class="td-price">${formatRp(p.price)}</td>
      <td><input type="number" min="0" value="${Number(p.stockQty) || 0}" class="stock-input" data-stock="${esc(p.id)}"/></td>
      <td><div class="action-btns">${button('edit-product', p.id, 'Edit')}${button('delete-product', p.id, 'Hapus', 'btn-cancel-order')}</div></td></tr>`).join('')
    : '<tr><td colspan="5" class="table-empty">Belum ada produk</td></tr>';
}
function generateNextCode() {
  if ($('edit-product-id').value) return;
  const used = new Set(allProducts.map(p => p.codeNum || 0));
  let next = 1;
  while (used.has(next)) next++;
  $('p-code').value = 'HZTM-' + String(next).padStart(3, '0');
  $('p-code').dataset.codeNum = next;
}
async function saveProduct() {
  const id = $('edit-product-id').value;
  const name = val('p-name'), price = parseInt($('p-price').value) || 0;
  const stockQty = parseInt($('p-stock-qty').value) || 0, desc = val('p-desc'), img = $('p-img-data').value;
  const buyerData = $('p-need-data').checked ? val('p-fields') : '';
  const info = { brand: val('p-brand'), category: val('p-category'), condition: $('p-condition').value, noShip: !$('p-ship').checked,
    ongkirRate: $('p-ship').checked ? Math.max(0, parseInt($('p-rate').value) || 0) : 0, buyerFields: fieldList(buyerData).join(', ') };
  if (!loaded.products) return notify('⚠ Daftar produk masih dimuat, tunggu sebentar.');
  if (!name) return notify('⚠ Nama produk wajib diisi.');
  if (price <= 0) return notify('⚠ Harga wajib diisi.');
  if (stockQty < 0) return notify('⚠ Stok tidak boleh minus.');
  if ($('p-need-data').checked && !fieldList(buyerData).length) return notify('⚠ Isi nama datanya, atau matikan "Data wajib tambahan".');
  if (SECRET_WORDS.test(buyerData)) return notify('⚠ Jangan meminta password, PIN, atau OTP dari pembeli.', 7000);
  if (photosLoading) return notify('⚠ Foto masih dimuat, tunggu sebentar.');
  await attempt(async () => {
    let pid = id;
    if (id) await updateDoc(doc(db, 'products', id), { name, price, stockQty, desc, ...info, ...(img ? { img } : {}) });
    else pid = (await addDoc(collection(db, 'products'), {
      code: $('p-code').value, codeNum: parseInt($('p-code').dataset.codeNum) || 0,
      name, price, stockQty, desc, img, ...info, time: serverTimestamp() })).id;
    // kalau foto gagal tersimpan, tombol simpan berikutnya mengubah produk yang sama (tidak dobel)
    $('edit-product-id').value = pid;
    const photos = collection(db, 'products', pid, 'photos');
    const old = await getDocs(photos);
    for (const [n, photo] of extraPhotos.entries()) await setDoc(doc(db, 'products', pid, 'photos', String(n)), { img: photo, n });
    for (const d of old.docs) if (Number(d.id) >= extraPhotos.length || String(Number(d.id)) !== d.id) await deleteDoc(doc(db, 'products', pid, 'photos', d.id));
    cancelEdit();
  }, 'Produk disimpan.', 'Gagal menyimpan produk.');
}
let photosLoading = false;
function renderExtraPhotos() {
  $('extra-photos').innerHTML = extraPhotos.map((src, n) =>
    `<figure><img src="${esc(src)}" alt="Foto tambahan ${n + 1}"/>${button('photo-remove', n, 'Hapus', 'btn-cancel-order')}</figure>`).join('');
}
async function pickExtraPhotos(input) {
  const files = [...input.files];
  input.value = '';
  if (extraPhotos.length + files.length > 4) notify('⚠ Maksimal 4 foto tambahan.');
  for (const file of files.slice(0, 4 - extraPhotos.length)) {
    await attempt(async () => { extraPhotos.push(await readImage(file)); renderExtraPhotos(); }, '', 'Foto tidak bisa dipakai.');
  }
}
const removeExtraPhoto = n => { extraPhotos.splice(Number(n), 1); renderExtraPhotos(); };
async function editProduct(id) {
  const p = product(id);
  if (!p) return;
  cancelEdit();
  $('edit-product-id').value = id;
  switchAdminTab('tambah-produk');
  $('add-product-title').textContent = 'EDIT PRODUK';
  $('p-code').value = p.code || ''; $('p-code').dataset.codeNum = p.codeNum || 0;
  $('p-name').value = p.name || ''; $('p-price').value = p.price || '';
  $('p-stock-qty').value = p.stockQty || 0; $('p-desc').value = p.desc || '';
  $('p-brand').value = p.brand || ''; $('p-category').value = p.category || '';
  $('p-condition').value = p.condition || '';
  $('p-ship').checked = !p.noShip;
  $('p-rate').value = p.ongkirRate || ''; $('p-fields').value = p.buyerFields || '';
  $('p-need-data').checked = !!p.buyerFields; $('fields-box').hidden = !p.buyerFields;
  $('rate-box').hidden = !!p.noShip;
  showPreview('img-preview', p.img);
  photosLoading = true;
  try {
    const snap = await getDocs(collection(db, 'products', id, 'photos'));
    if ($('edit-product-id').value !== id) return;
    extraPhotos = rows(snap).sort((x, y) => x.n - y.n).map(x => x.img);
    renderExtraPhotos();
    photosLoading = false;
  } catch (e) { notify('✗ Foto tambahan gagal dimuat. Buka Edit lagi.'); }
}
function cancelEdit() {
  $('add-product-title').textContent = 'TAMBAH PRODUK BARU';
  ['edit-product-id', 'p-name', 'p-price', 'p-desc', 'p-img-data', 'p-img-input', 'p-brand', 'p-category', 'p-condition']
    .forEach(id => { $(id).value = ''; });
  $('p-stock-qty').value = '0';
  $('p-ship').checked = true;
  $('p-rate').value = ''; $('p-fields').value = '';
  $('p-need-data').checked = false; $('fields-box').hidden = true;
  $('rate-box').hidden = false;
  extraPhotos = []; photosLoading = false;
  renderExtraPhotos();
  showPreview('img-preview', '');
  generateNextCode();
}
async function deleteProduct(id) {
  if (!confirm('Hapus produk ini?')) return;
  await attempt(async () => {
    const snap = await getDocs(collection(db, 'products', id, 'photos'));
    for (const d of snap.docs) await deleteDoc(doc(db, 'products', id, 'photos', d.id));
    await deleteDoc(doc(db, 'products', id));
  }, 'Produk dihapus.');
}

// ── ADMIN: Q&A ───────────────────────────
function renderAdminQA() {
  $('qa-admin-list').innerHTML = adminQuestions.length ? adminQuestions.map(q => `
    <div class="qa-item">
      <div class="qa-admin-header"><div><div class="qa-q">${esc(q.question)}</div><div class="qa-meta">— ${esc(q.name || 'Anonim')} · ${dateStr(q.time)}</div></div>
        <span class="status-badge ${q.answer ? 'status-answered' : 'status-new'}">${q.answer ? (q.published ? 'TAMPIL' : 'DISEMBUNYIKAN') : 'BARU'}</span></div>
      ${q.answer ? `<div class="qa-a"><span class="qa-admin-label">Admin · ${esc(q.adminName || 'HZTM')}</span>${esc(q.answer)}</div>` : ''}
      <div class="action-btns">
        ${button('answer', q.id, q.answer ? 'Edit Jawaban' : 'Jawab', 'btn-primary')}
        ${q.answer ? button('publish', q.id, q.published ? 'Sembunyikan' : 'Tampilkan di Beranda') : ''}
        ${button('delete-question', q.id, 'Hapus', 'btn-cancel-order')}
      </div></div>`).join('') : '<p class="td-empty">Belum ada pertanyaan</p>';
}
function openAnswerModal(id) {
  const q = adminQuestions.find(q => q.id === id);
  if (!q) return;
  $('modal-qa-id').value = id;
  $('modal-question').textContent = q.question;
  $('modal-answer').value = q.answer || '';
  openModal('modal-overlay');
}
async function submitAnswer() {
  const id = $('modal-qa-id').value, answer = val('modal-answer');
  if (!answer) return notify('⚠ Jawaban tidak boleh kosong.');
  const old = adminQuestions.find(q => q.id === id);
  await attempt(async () => {
    await updateDoc(doc(db, 'questions', id), {
      answer, adminName: userProfile?.displayName || 'Admin', answeredAt: serverTimestamp(),
      published: old?.answer ? !!old.published : true
    });
    closeModal('modal-overlay');
    pingNotif();
  }, 'Jawaban disimpan.');
}
const togglePublish = id => attempt(() => updateDoc(doc(db, 'questions', id),
  { published: !adminQuestions.find(q => q.id === id)?.published }), 'Tampilan diperbarui.');
const deleteQuestion = id => confirm('Hapus pertanyaan ini?') && attempt(() => deleteDoc(doc(db, 'questions', id)), 'Pertanyaan dihapus.');

// ── ADMIN: ISI BERANDA & PENGATURAN ──────
const HOME_FIELDS = ['title', 'highlight', 'subtitle', 'desc', 'tags', 'founderName', 'founderBio'];
const LISTS = { infos: ['Judul', 'Isi informasi'], contacts: ['Nama (mis. WhatsApp)', 'Nomor, email, atau link'], links: ['Nama link', 'https://...'] };

function addRow(list, a = '', b = '') {
  const [pa, pb] = LISTS[list];
  const row = document.createElement('div');
  row.className = 'edit-row';
  row.innerHTML = `<input class="form-input" placeholder="${pa}" maxlength="100" value="${esc(a)}"/>
    <textarea class="form-textarea" placeholder="${pb}" maxlength="1000" rows="${list === 'infos' ? 3 : 1}">${esc(b)}</textarea>
    <button class="btn btn-sm btn-cancel-order" data-act="remove-row">Hapus</button>`;
  $('rows-' + list).appendChild(row);
}
const readRows = list => [...$('rows-' + list).children]
  .map(r => ({ a: r.querySelector('input').value.trim(), b: r.querySelector('textarea').value.trim() }))
  .filter(r => r.a || r.b);

function showPreview(id, src) {
  const img = $(id);
  if (safeImg(src)) img.src = src; else img.removeAttribute('src');
  img.style.display = safeImg(src) ? 'block' : 'none';
}

// Titik toko untuk menghitung ongkir
function setStorePoint(lat, lng, move) {
  storePoint = { lat, lng };
  if (storeMap) {
    if (storeMarker) storeMarker.setLatLng([lat, lng]);
    else storeMarker = newDot(storeMap, lat, lng);
    if (move) storeMap.setView([lat, lng], 17);
  }
  $('store-status').textContent = `Titik dipilih (${lat.toFixed(5)}, ${lng.toFixed(5)}). Tekan "Simpan Titik Toko".`;
}
async function initStoreMap() {
  try { await loadLeaflet(); } catch { $('store-status').textContent = 'Peta gagal dimuat. Muat ulang halaman.'; return; }
  const saved = storeSpot();
  if (!storeMap) {
    storeMap = newMap('store-map', saved ? [saved.lat, saved.lng] : LAWANG, saved ? 16 : 14, setStorePoint);
    const at = storePoint || saved;
    if (at) storeMarker = newDot(storeMap, at.lat, at.lng);
  }
  if (!storePoint) $('store-status').textContent = saved
    ? `Titik toko tersimpan (${saved.lat.toFixed(5)}, ${saved.lng.toFixed(5)})` : 'Titik toko belum diatur.';
  setTimeout(() => storeMap.invalidateSize(), 50);
}
function storeMyLocation() {
  if (!navigator.geolocation || !storeMap) return notify('⚠ GPS tidak tersedia.');
  navigator.geolocation.getCurrentPosition(
    p => setStorePoint(p.coords.latitude, p.coords.longitude, true),
    () => notify('⚠ Lokasi tidak bisa diambil. Ketuk peta secara manual.'),
    { enableHighAccuracy: true, timeout: 15000 });
}
async function saveStorePoint() {
  if (!storePoint) return notify('⚠ Ketuk peta dulu untuk memilih titik.');
  const { lat, lng } = storePoint;
  if (await attempt(() => setDoc(doc(db, 'settings', 'main'), { storeLat: lat, storeLng: lng }, { merge: true }), 'Titik toko disimpan.')) {
    $('store-status').textContent = `Titik toko tersimpan (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
  }
}

// Diisi saat panel dibuka; tidak menimpa ketikan saat data lain berubah
async function fillAdminForms() {
  adminFormsReady = false;
  if (!homeLoaded) return;
  let qris, donate, main;
  try {
    [qris, donate, main] = (await Promise.all(['qris', 'donate', 'main'].map(n => getDoc(doc(db, 'settings', n)))))
      .map(s => s.exists() ? s.data() : {});
  } catch { return notify('✗ Pengaturan gagal dimuat. Buka halaman Admin lagi.'); }
  HOME_FIELDS.forEach(f => { $('home-f-' + f).value = HOME[f] || ''; });
  Object.keys(LISTS).forEach(list => {
    $('rows-' + list).innerHTML = '';
    (HOME[list] || []).forEach(r => addRow(list, r.a || r.label, r.b || r.value));
  });
  $('home-f-founderPhoto').value = HOME.founderPhoto || '';
  showPreview('founder-preview', HOME.founderPhoto);
  $('bg-url').value = main.bgUrl || '';
  $('notif-url').value = main.notifUrl || '';
  $('pay-hours').value = Number(main.payHours) || 48;
  $('auto-pay').checked = main.autoPay !== false;
  $('qris-link').value = qris.link || '';
  $('qris-img').value = qris.img || '';
  showPreview('qris-preview', qris.img);
  showQrisState(qris.payload, qris.img);
  $('donate-link-input').value = donate.link ?? main.donateUrl ?? '';
  $('donate-img').value = donate.img || '';
  showPreview('donate-preview', donate.img);
  const snap = await getDoc(doc(db, 'private', 'config')).catch(() => null);
  const cfg = snap?.exists() ? snap.data() : {};
  $('admin-wa-input').value = cfg.adminWa ?? SETTINGS.adminWa ?? '';
  $('admin-email-input').value = cfg.adminEmail ?? 'hztm2243@gmail.com';
  adminFormsReady = true;
}

async function saveHome() {
  if (!adminFormsReady) return formsNotReady();
  const data = {};
  HOME_FIELDS.forEach(f => { data[f] = val('home-f-' + f); });
  Object.keys(LISTS).forEach(list => { data[list] = readRows(list); });
  data.founderPhoto = $('home-f-founderPhoto').value;
  await attempt(() => setDoc(doc(db, 'settings', 'home'), data), 'Isi beranda disimpan.');
}
async function changePassword() {
  const np = $('new-pass').value, cp = $('confirm-pass').value;
  if (np.length < 12) return notify('⚠ Password minimal 12 karakter.');
  if (np !== cp) return notify('⚠ Konfirmasi password tidak cocok.');
  if (!await attempt(() => updateDoc(doc(db, 'secrets', 'admin'), { password: np }), '', 'Gagal mengubah password.')) return;
  $('new-pass').value = ''; $('confirm-pass').value = '';
  await deleteDoc(doc(db, 'adminSessions', currentUser.uid)).catch(() => {});
  stopAdmin();
  showPage('home');
  notify('✓ Password diubah. Semua admin telah di-logout.');
}
async function saveAdminContact() {
  if (!adminFormsReady) return formsNotReady();
  const adminWa = val('admin-wa-input'), adminEmail = val('admin-email-input');
  await attempt(async () => {
    await setDoc(doc(db, 'private', 'config'), { adminWa, adminEmail });
    // pindahkan nomor lama dari data publik
    if (SETTINGS.adminWa !== undefined) await updateDoc(doc(db, 'settings', 'main'), { adminWa: deleteField() });
  }, 'Kontak admin disimpan.');
}
async function savePayHours() {
  const payHours = parseInt($('pay-hours').value);
  if (!(payHours >= 1 && payHours <= 720)) return notify('⚠ Isi antara 1 sampai 720 jam.');
  await attempt(() => setDoc(doc(db, 'settings', 'main'), { payHours }, { merge: true }), 'Batas bayar disimpan.');
}
const saveBgUrl = () => attempt(() => setDoc(doc(db, 'settings', 'main'), { bgUrl: val('bg-url') }, { merge: true }), 'Background diperbarui.');
const formsNotReady = () => notify('⚠ Formulir masih dimuat, tunggu sebentar.');
async function saveAutoPay() {
  if (!adminFormsReady) return formsNotReady();
  const autoPay = $('auto-pay').checked;
  await attempt(() => setDoc(doc(db, 'settings', 'main'), { autoPay }, { merge: true }), autoPay ? 'Persetujuan otomatis dinyalakan.' : 'Persetujuan otomatis dimatikan.');
}
async function saveNotifUrl() {
  const notifUrl = val('notif-url');
  if (!adminFormsReady) return formsNotReady();
  if (notifUrl && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(notifUrl)) return notify('⚠ Alamat harus dari script.google.com dan berakhiran /exec.');
  await attempt(() => setDoc(doc(db, 'settings', 'main'), { notifUrl }, { merge: true }), 'Alamat skrip disimpan.');
}
async function saveQris() {
  if (!adminFormsReady) return formsNotReady();
  const img = $('qris-img').value;
  let payload = '', problem = '';
  if (img) {
    try {
      payload = await readQris(img);
      if (!payload) problem = 'kode QRIS di gambar tidak terbaca';
    } catch (e) { console.error(e); problem = 'pembaca QR gagal dimuat'; }
  }
  const saved = await attempt(() => setDoc(doc(db, 'settings', 'qris'), { img, link: val('qris-link'), payload }), '');
  if (!saved) return;
  showQrisState(payload, img);
  notify(problem ? `⚠ QRIS disimpan, tetapi ${problem}. Nominal otomatis belum aktif.`
    : payload ? '✓ QRIS disimpan. Nominal otomatis aktif.' : '✓ QRIS disimpan.', 7000);
}
const saveDonate = () => !adminFormsReady ? formsNotReady() : attempt(() => setDoc(doc(db, 'settings', 'donate'), { img: $('donate-img').value, link: val('donate-link-input') }), 'Donasi disimpan.');

async function pickImage(input) {
  const file = input.files[0];
  if (!file) return;
  const [target, preview] = input.dataset.image.split(',');
  await attempt(async () => {
    const data = await readImage(file, target === 'qris-img' || target === 'donate-img' ? 1200 : 800,
      target === 'qris-img' || target === 'donate-img');
    $(target).value = data;
    showPreview(preview, data);
  }, '', 'Gambar tidak bisa dipakai.');
}
function clearImage(id) {
  const [target, preview] = id.split(',');
  $(target).value = '';
  showPreview(preview, '');
  notify('Gambar dikosongkan. Tekan Simpan.');
}

// ── AKSI ─────────────────────────────────
const ACTIONS = {
  detail: openDetail, thumb: i => $('detail-gallery').children[i]?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' }),
  'review-open': openReview, 'review-hide': toggleReview, 'review-delete': deleteReview,
  'post-delete': deletePost, 'photo-remove': removeExtraPhoto,
  'cart-add': addToCart, 'cart-minus': minusCart, 'cart-remove': removeCart,
  'save-address': saveEditAddress, 'ask-cancel': askCancel, 'buyer-done': buyerDone,
  approve: approveOrder, ship: id => orderAction(id, 'dikirim', 'Pesanan ditandai dikirim.'),
  finish: id => orderAction(id, 'selesai', 'Pesanan selesai.'), cancel: cancelOrder, 'delete-order': deleteOrder,
  'edit-product': editProduct, 'delete-product': deleteProduct,
  answer: openAnswerModal, publish: togglePublish, 'delete-question': deleteQuestion,
  'remove-row': (_, el) => el.closest('.edit-row').remove(),
  'add-row': list => addRow(list), 'clear-image': clearImage, goto: page => showPage(page)
};
const BUSY = {
  'save-address': 'Menyimpan...', 'buyer-done': 'Mengirim...', approve: 'Memproses...', ship: 'Memproses...',
  finish: 'Memproses...', cancel: 'Membatalkan...', 'delete-order': 'Menghapus...', 'delete-product': 'Menghapus...',
  'delete-question': 'Menghapus...', 'review-delete': 'Menghapus...', 'post-delete': 'Menghapus...',
  'review-hide': 'Menyimpan...', publish: 'Menyimpan...'
};
function runAction(el) {
  const { act, id } = el.dataset;
  if (!BUSY[act]) return ACTIONS[act]?.(id, el);
  if (el.disabled) return;
  const old = el.innerHTML, result = ACTIONS[act]?.(id, el);
  if (!result?.then) return;
  el.disabled = true;
  el.textContent = BUSY[act];
  result.finally(() => { el.disabled = false; el.innerHTML = old; });
}
document.addEventListener('change', e => {
  if (e.target.dataset.image) pickImage(e.target);
  if (e.target.id === 'p-extra-input') pickExtraPhotos(e.target);
  if (e.target.id === 'filter-category') renderProducts();
  if (e.target.id === 'p-ship') $('rate-box').hidden = !e.target.checked;
  if (e.target.id === 'p-need-data') $('fields-box').hidden = !e.target.checked;
  if (e.target.dataset.stock) attempt(() => updateDoc(doc(db, 'products', e.target.dataset.stock),
    { stockQty: Math.max(0, parseInt(e.target.value) || 0) }), 'Stok diperbarui.');
});

document.addEventListener('input', e => { if (e.target.id === 'search-product') renderProducts(); });

Object.assign(window, {
  detailAddCart, buyNowDetail, shareProduct,
  checkoutCart: () => { buyNow = null; showPage('order'); },
  backFromOrder: () => (history.state?.n ? history.back() : showPage(buyNow ? 'detail' : 'keranjang')),
  showPage, openModal, closeModal, confirmDeleteAccount,
  toggleDropdown: () => toggle('user-dropdown'), openNotifications,
  useMyLocation, storeMyLocation, switchAdminTab, cancelEdit,
  loginGoogle: withBusy(loginGoogle, 'Membuka...'),
  logoutUser: withBusy(logoutUser, 'Keluar...'),
  deleteAccount: withBusy(deleteAccount, 'Menghapus...'),
  adminLogin: withBusy(adminLogin, 'Memeriksa...'),
  adminLogout: withBusy(adminLogout, 'Keluar...'),
  ...Object.fromEntries(Object.entries({ submitOrder, submitQuestion, submitReview, submitAnswer, submitCancelRequest, submitPost })
    .map(([name, fn]) => [name, withBusy(fn, 'Mengirim...')])),
  ...Object.fromEntries(Object.entries({ saveDisplayName, saveProduct, saveHome, changePassword, saveAdminContact,
    saveNotifUrl, saveAutoPay, savePayHours, saveBgUrl, saveQris, saveDonate, saveStorePoint })
    .map(([name, fn]) => [name, withBusy(fn, 'Menyimpan...')]))
});
init();
