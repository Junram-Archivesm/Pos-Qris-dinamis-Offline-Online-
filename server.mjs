/**
 * Server lokal Kasir Pro untuk mode multi-perangkat di satu jaringan Wi-Fi.
 * Tanpa SQL: data toko disimpan sebagai JSON biasa (data/kasir-sync.json) dan
 * dicerminkan live ke semua perangkat yang terpairing. Chat tetap live saja
 * (tidak disimpan), sedangkan data toko tetap ada di localStorage tiap perangkat.
 *
 * Jalankan di komputer kasir:  npm run lan
 * Lalu buka alamat Wi-Fi yang tercetak di terminal dari perangkat lain.
 */
import http from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import bcrypt from 'bcryptjs';

const PORT = Number(process.env.PORT ?? 3000);
const ROOT = path.resolve(process.env.DIST_DIR ?? 'dist');
const rooms = new Map();

/* ---------- Penyimpanan backend (JSON, tanpa SQL) ---------- */
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
const DB_FILE = path.join(DATA_DIR, 'kasir-backend.json');
const db = { revision: 0, updatedAt: 0, state: null, orders: [] };
let dbLoaded = false;
let saveChain = Promise.resolve();

/* ---------- Sinkronisasi data toko antar perangkat (JSON, tanpa SQL) ---------- */
const SYNC_FILE = path.join(DATA_DIR, 'kasir-sync.json');
const SYNC_KEYS_MAX = 40;
const sync = { revision: 0, updatedAt: 0, keys: {} };
let syncLoaded = false;
let syncChain = Promise.resolve();
const syncClients = new Map();

async function loadSync() {
  if (syncLoaded) return;
  syncLoaded = true;
  try {
    const parsed = JSON.parse(await readFile(SYNC_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      sync.revision = Number(parsed.revision) || 0;
      sync.updatedAt = Number(parsed.updatedAt) || 0;
      sync.keys = parsed.keys && typeof parsed.keys === 'object' ? parsed.keys : {};
    }
  } catch {
    /* file sinkronisasi belum ada */
  }
}

function persistFile(file, value) {
  return mkdir(DATA_DIR, { recursive: true })
    .then(() => writeFile(file, JSON.stringify(value)))
    .catch((error) => console.error(`Gagal menyimpan ${path.basename(file)}:`, error.message));
}

function persistSync() {
  syncChain = syncChain.then(() => persistFile(SYNC_FILE, sync));
  return syncChain;
}

/** Kirim perubahan ke semua perangkat lain yang sedang mendengarkan (SSE). */
function broadcastSync(payload) {
  const message = `event: state\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [client, device] of syncClients) {
    if (device && device === payload.from) continue;
    try {
      client.write(message);
    } catch {
      /* client sudah terputus */
    }
  }
}

/* ---------- Akun login (JSON, tanpa SQL) ---------- */
const AUTH_FILE = path.join(DATA_DIR, 'kasir-auth.json');
const AUTH_ITERATIONS = 12000;
const BCRYPT_COST = 10;
const BCRYPT_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const DEFAULT_AUTH = { username: 'userme1', password: 'passme1234' };
const auth = { record: null, loaded: false };

/** Validasi ketat supaya berkas akun tidak bisa diisi data sembarangan. */
function normalizeAuthRecord(input) {
  if (!input || typeof input !== 'object') return null;
  const username = String(input.username ?? '').trim();
  const salt = String(input.salt ?? '').toLowerCase();
  // Hash bcrypt peka huruf besar/kecil; jangan diubah ke huruf kecil.
  const rawHash = String(input.hash ?? '').trim();
  const bcryptHash = BCRYPT_RE.test(rawHash);
  const hash = bcryptHash ? rawHash : rawHash.toLowerCase();
  const iterations = Number(input.iterations);
  const updatedAt = Number(input.updatedAt);
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) return null;
  if (!/^[0-9a-f]{16,128}$/.test(salt)) return null;
  if (!bcryptHash && !/^[0-9a-f]{64}$/.test(hash)) return null;
  if (bcryptHash) {
    if (!Number.isFinite(iterations) || iterations < 4 || iterations > 31) return null;
  } else if (!Number.isFinite(iterations) || iterations < 1000 || iterations > 500000) {
    return null;
  }
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return null;
  const totp = normalizeAuthTotp(input.totp);
  return {
    username,
    salt,
    hash,
    iterations,
    updatedAt,
    isDefault: Boolean(input.isDefault),
    ...(totp ? { totp } : {}),
  };
}

/** Secret TOTP (Base32) hanya diteruskan bila bentuknya valid. */
function normalizeAuthTotp(input) {
  if (!input || typeof input !== 'object') return undefined;
  const secret = String(input.secret ?? '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  const enabledAt = Number(input.enabledAt);
  const lastStep = Number(input.lastStep);
  if (!/^[A-Z2-7]{16,64}$/.test(secret)) return undefined;
  if (!Number.isFinite(enabledAt) || enabledAt <= 0) return undefined;
  const out = { secret, enabledAt };
  if (Number.isFinite(lastStep) && lastStep > 0) out.lastStep = lastStep;
  return out;
}

/** Hash berlapis SHA-256 + bcrypt + salt, sama seperti di sisi browser. */
function bcryptHashPassword(password, salt) {
  const mixed = crypto.createHash('sha256').update(`${salt}:${password}`).digest('hex');
  const encoded = bcrypt.encodeBase64(new Uint8Array(Buffer.from(salt, 'hex')).subarray(0, 16), 16);
  const bcryptSalt = `$2b$${String(BCRYPT_COST).padStart(2, '0')}$${encoded}`;
  return bcrypt.hashSync(mixed, bcryptSalt);
}

/** Akun bawaan dibuat sekali saat server pertama kali dijalankan. */
function defaultAuthRecord() {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    username: DEFAULT_AUTH.username,
    salt,
    hash: bcryptHashPassword(DEFAULT_AUTH.password, salt),
    iterations: BCRYPT_COST,
    updatedAt: Date.now(),
    isDefault: true,
  };
}

async function loadAuth() {
  if (auth.loaded) return;
  auth.loaded = true;
  try {
    const parsed = JSON.parse(await readFile(AUTH_FILE, 'utf8'));
    auth.record = normalizeAuthRecord(parsed?.record ?? parsed);
  } catch {
    /* berkas akun belum ada */
  }
  if (!auth.record) {
    auth.record = defaultAuthRecord();
    await persistAuth();
  }
}

function persistAuth() {
  return persistFile(AUTH_FILE, { record: auth.record });
}

async function loadDb() {
  if (dbLoaded) return;
  dbLoaded = true;
  try {
    const parsed = JSON.parse(await readFile(DB_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      db.revision = Number(parsed.revision) || 0;
      db.updatedAt = Number(parsed.updatedAt) || 0;
      db.state = parsed.state ?? null;
      db.orders = Array.isArray(parsed.orders) ? parsed.orders : [];
    }
  } catch {
    /* file database belum ada */
  }
}

function persistDb() {
  saveChain = saveChain
    .then(async () => {
      await mkdir(DATA_DIR, { recursive: true });
      await writeFile(DB_FILE, JSON.stringify(db));
    })
    .catch((error) => console.error('Gagal menyimpan data backend:', error.message));
  return saveChain;
}

/* ---------- Analitik ter-cache: laporan dihitung sekali di server ---------- */
const analyticsCache = new Map();
const ANALYTICS_CACHE_MAX = 12;

function transactionProfit(tx) {
  const gross =
    Number(
      tx.grossProfit ?? Number(tx.subtotal ?? 0) - Number(tx.discount ?? 0) - Number(tx.costTotal ?? 0),
    ) || 0;
  // Biaya platform marketplace ditanggung penjual sehingga mengurangi laba.
  return gross - Math.max(0, Number(tx.platformFee ?? 0) || 0);
}

function localDayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Data sinkron (paling baru) dipakai lebih dulu, cadangan sebagai fallback. */
function analyticsSource() {
  const syncedTx = Array.isArray(sync.keys?.transactions?.value) ? sync.keys.transactions.value : null;
  const syncedProducts = Array.isArray(sync.keys?.products?.value) ? sync.keys.products.value : null;
  const backup = db.state?.data;
  const backupTx = Array.isArray(backup?.transactions) ? backup.transactions : [];
  const backupProducts = Array.isArray(backup?.products) ? backup.products : [];

  if (syncedTx && syncedTx.length >= backupTx.length) {
    return {
      transactions: syncedTx,
      products: syncedProducts ?? backupProducts,
      source: 'sinkron',
      revision: `sinkron-${sync.revision}`,
    };
  }
  return {
    transactions: backupTx,
    products: backupProducts,
    source: backupTx.length > 0 ? 'cadangan' : 'kosong',
    revision: `cadangan-${db.revision}`,
  };
}

function buildAnalytics(days, lowStockLimit = 5) {
  const startedAt = Date.now();
  const { transactions, products, source, revision } = analyticsSource();
  const dayMs = 86400000;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cutoff = today.getTime() - (days - 1) * dayMs;

  const daily = [];
  const buckets = new Map();
  for (let index = days - 1; index >= 0; index -= 1) {
    const date = new Date(today.getTime() - index * dayMs);
    const key = localDayKey(date);
    const bucket = { date: key, revenue: 0, profit: 0, count: 0 };
    buckets.set(key, bucket);
    daily.push(bucket);
  }

  const perProduct = new Map();
  let revenue = 0;
  let profit = 0;
  let itemsSold = 0;
  let count = 0;
  let qris = 0;
  let cash = 0;
  let allRevenue = 0;
  let allProfit = 0;

  const monthKey = (value) => localDayKey(value).slice(0, 7);
  const currentMonth = monthKey(today);
  const previousMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const previousMonth = monthKey(previousMonthDate);
  const monthly = {
    current: { month: currentMonth, revenue: 0, profit: 0 },
    previous: { month: previousMonth, revenue: 0, profit: 0 },
  };

  transactions.forEach((tx) => {
    const amount = Number(tx.total) || 0;
    const gain = transactionProfit(tx);
    allRevenue += amount;
    allProfit += gain;

    const month = monthKey(tx.createdAt);
    if (month === currentMonth) {
      monthly.current.revenue += amount;
      monthly.current.profit += gain;
    } else if (month === previousMonth) {
      monthly.previous.revenue += amount;
      monthly.previous.profit += gain;
    }

    const at = new Date(tx.createdAt).getTime();
    if (Number.isNaN(at) || at < cutoff) return;

    count += 1;
    revenue += amount;
    profit += gain;
    if (tx.method === 'qris') qris += 1;
    else cash += 1;

    const bucket = buckets.get(localDayKey(tx.createdAt));
    if (bucket) {
      bucket.revenue += amount;
      bucket.profit += gain;
      bucket.count += 1;
    }

    (tx.items ?? []).forEach((item) => {
      const qty = Number(item.qty) || 0;
      itemsSold += qty;
      const entry = perProduct.get(item.productId) ?? { name: item.name, qty: 0, revenue: 0 };
      entry.qty += qty;
      entry.revenue += qty * (Number(item.price) || 0);
      perProduct.set(item.productId, entry);
    });
  });

  const activeDays = daily.filter((day) => day.count > 0);
  const sortedDays = [...activeDays].sort((a, b) => b.revenue - a.revenue);
  const lowStockItems = products
    .filter((product) => product && product.active !== false && Number(product.stock) <= lowStockLimit)
    .map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku ?? '',
      stock: Number(product.stock) || 0,
    }))
    .sort((a, b) => a.stock - b.stock)
    .slice(0, 12);

  return {
    days,
    generatedAt: Date.now(),
    computeMs: Date.now() - startedAt,
    source,
    revision,
    totals: {
      transactions: count,
      revenue,
      profit,
      itemsSold,
      average: count > 0 ? revenue / count : 0,
    },
    allTime: { transactions: transactions.length, revenue: allRevenue, profit: allProfit },
    method: { qris, cash },
    daily,
    topProducts: [...perProduct.values()].sort((a, b) => b.qty - a.qty).slice(0, 10),
    lowStock: { threshold: lowStockLimit, count: lowStockItems.length, items: lowStockItems },
    monthly: {
      ...monthly,
      deltaPercent:
        monthly.previous.revenue > 0
          ? ((monthly.current.revenue - monthly.previous.revenue) / monthly.previous.revenue) * 100
          : null,
    },
    bestDay: sortedDays[0] ?? null,
    worstDay: sortedDays[sortedDays.length - 1] ?? null,
  };
}

/** Cache dibatasi 12 entri dan otomatis tidak terpakai saat revisi data berubah. */
function getAnalytics(days, fresh = false) {
  const key = `${analyticsSource().revision}:${days}`;
  if (!fresh) {
    const hit = analyticsCache.get(key);
    if (hit) return { ...hit, cached: true };
  }
  const payload = buildAnalytics(days);
  analyticsCache.set(key, payload);
  if (analyticsCache.size > ANALYTICS_CACHE_MAX) {
    const oldest = analyticsCache.keys().next().value;
    if (oldest) analyticsCache.delete(oldest);
  }
  return { ...payload, cached: false };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function acceptsGzip(req) {
  return /\bgzip\b/.test(req?.headers?.['accept-encoding'] ?? '');
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  };
  // Balasan besar (sinkronisasi, analitik) dikompresi agar cepat di Wi-Fi yang sama.
  if (body.length > 1024 && acceptsGzip(res.req)) {
    const compressed = gzipSync(body);
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    res.end(compressed);
    return;
  }
  res.writeHead(status, headers);
  res.end(body);
}

function readBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('payload-too-large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function lanUrls() {
  const urls = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const net of entries ?? []) {
      if (net.family === 'IPv4' && !net.internal) urls.push(`http://${net.address}:${PORT}`);
    }
  }
  return urls;
}

function randomToken() {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function ensureRoom(token) {
  let room = rooms.get(token);
  if (!room) {
    room = { token, createdAt: Date.now(), clients: new Map() };
    rooms.set(token, room);
  }
  return room;
}

function broadcast(room, event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of room.clients.keys()) {
    try {
      client.write(payload);
    } catch {
      /* client already gone */
    }
  }
}

function pushPresence(room) {
  broadcast(room, 'presence', { devices: [...room.clients.values()], count: room.clients.size });
}

function openEventStream(req, res, url) {
  const token = (url.searchParams.get('room') ?? '').trim().toUpperCase().slice(0, 12);
  const name = (url.searchParams.get('name') ?? 'Perangkat').trim().slice(0, 40) || 'Perangkat';
  if (!/^[A-Z0-9]{4,12}$/.test(token)) {
    sendJson(res, 400, { error: 'Kode pairing tidak valid.' });
    return;
  }

  const room = ensureRoom(token);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'Access-Control-Allow-Origin': '*',
  });
  res.write('retry: 2000\n\n');
  room.clients.set(res, name);
  res.write(`event: ready\ndata: ${JSON.stringify({ room: token })}\n\n`);
  pushPresence(room);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      /* ignore */
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    room.clients.delete(res);
    pushPresence(room);
    if (room.clients.size === 0) {
      setTimeout(() => {
        const current = rooms.get(token);
        if (current && current.clients.size === 0) rooms.delete(token);
      }, 30 * 60 * 1000).unref?.();
    }
  });
}

/* ---------- Cache berkas statis (dibaca sekali dari disk) ---------- */
const staticCache = new Map();
const STATIC_CACHE_MAX = 96;
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.map']);

function rememberStatic(filePath, info, body) {
  if (staticCache.size >= STATIC_CACHE_MAX) {
    const oldest = staticCache.keys().next().value;
    if (oldest) staticCache.delete(oldest);
  }
  staticCache.set(filePath, { mtimeMs: info.mtimeMs, body, gzip: null });
}

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    sendJson(res, 400, { error: 'Path tidak valid.' });
    return;
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';

  const filePath = path.join(ROOT, pathname);
  if (!filePath.startsWith(ROOT)) {
    sendJson(res, 403, { error: 'Akses ditolak.' });
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('not-file');

    const ext = path.extname(filePath).toLowerCase();
    const cacheControl = pathname === '/index.html' ? 'no-cache' : 'public, max-age=3600';
    const etag = `W/"${info.size}-${Math.round(info.mtimeMs)}"`;

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl });
      res.end();
      return;
    }

    let cached = staticCache.get(filePath);
    if (!cached || cached.mtimeMs !== info.mtimeMs) {
      cached = { mtimeMs: info.mtimeMs, body: await readFile(filePath), gzip: null };
      rememberStatic(filePath, info, cached.body);
    }

    let payload = cached.body;
    const headers = {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': cacheControl,
      ETag: etag,
    };
    if (COMPRESSIBLE.has(ext) && payload.length > 1024 && acceptsGzip(req)) {
      if (!cached.gzip) cached.gzip = gzipSync(payload);
      payload = cached.gzip;
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
    }
    res.writeHead(200, headers);
    res.end(payload);
    return;
  } catch {
    /* fall through to SPA fallback */
  }

  if (path.extname(pathname)) {
    sendJson(res, 404, { error: 'Tidak ditemukan.' });
    return;
  }

  try {
    const body = await readFile(path.join(ROOT, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    sendJson(res, 500, {
      error: 'Build belum ada. Jalankan "npm run build" lalu "npm run lan".',
    });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  if (url.pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      rooms: rooms.size,
      port: PORT,
      uptimeSec: Math.round(process.uptime()),
      cache: { static: staticCache.size, analytics: analyticsCache.size },
    });
    return;
  }

  if (url.pathname === '/api/analytics' && req.method === 'GET') {
    await loadDb();
    await loadSync();
    const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') ?? 30) || 30));
    const fresh = url.searchParams.get('fresh') === '1';
    sendJson(res, 200, getAnalytics(days, fresh));
    return;
  }

  if (url.pathname === '/api/transactions' && req.method === 'GET') {
    await loadDb();
    await loadSync();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? 25) || 25));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0);
    const query = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const { transactions } = analyticsSource();
    const filtered = query
      ? transactions.filter((tx) =>
          `${tx.orderNo ?? ''} ${tx.customer ?? ''}`.toLowerCase().includes(query),
        )
      : transactions;
    const sorted = [...filtered].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    sendJson(res, 200, {
      total: sorted.length,
      limit,
      offset,
      items: sorted.slice(offset, offset + limit),
    });
    return;
  }

  if (url.pathname === '/api/info') {
    sendJson(res, 200, { ok: true, port: PORT, lanUrls: lanUrls() });
    return;
  }

  if (url.pathname === '/api/rooms' && req.method === 'POST') {
    let token = randomToken();
    while (rooms.has(token)) token = randomToken();
    ensureRoom(token);
    sendJson(res, 200, { token });
    return;
  }

  if (url.pathname === '/api/events' && req.method === 'GET') {
    openEventStream(req, res, url);
    return;
  }

  if (url.pathname === '/api/chat' && req.method === 'POST') {
    let payload;
    try {
      // Voice note dikirim sebagai data URL, jadi batas body lebih besar dari chat teks.
      payload = JSON.parse(await readBody(req, 2 * 1024 * 1024));
    } catch {
      sendJson(res, 400, { error: 'Format pesan tidak valid atau terlalu besar.' });
      return;
    }
    const token = String(payload.room ?? '').trim().toUpperCase();
    const name = String(payload.name ?? 'Perangkat').trim().slice(0, 40) || 'Perangkat';
    const kind = ['text', 'sticker', 'voice'].includes(payload.kind) ? payload.kind : 'text';
    const sticker = kind === 'sticker' ? String(payload.sticker ?? '').slice(0, 8) : undefined;
    const audio = kind === 'voice' ? String(payload.audio ?? '') : undefined;
    const duration = kind === 'voice' ? Math.min(120, Math.max(0, Math.round(Number(payload.duration) || 0))) : undefined;
    const text =
      String(payload.text ?? '').trim().slice(0, 500) ||
      (kind === 'sticker' ? 'Stiker' : kind === 'voice' ? 'Voice note' : '');
    if (!/^[A-Z0-9]{4,12}$/.test(token) || !text || (kind === 'sticker' && !sticker)) {
      sendJson(res, 400, { error: 'Pesan atau kode pairing tidak valid.' });
      return;
    }
    if (audio && (!audio.startsWith('data:audio/') || audio.length > 1500000)) {
      sendJson(res, 400, { error: 'Voice note tidak valid atau terlalu besar (maks ±60 detik).' });
      return;
    }
    if (kind === 'voice' && !audio) {
      sendJson(res, 400, { error: 'Voice note kosong.' });
      return;
    }
    const room = rooms.get(token);
    if (!room) {
      sendJson(res, 404, { error: 'Sesi pairing tidak ditemukan. Minta QR baru dari perangkat kasir.' });
      return;
    }
    const message = {
      id: crypto.randomBytes(6).toString('hex'),
      name,
      text,
      kind,
      sticker,
      audio,
      duration,
      at: Date.now(),
    };
    broadcast(room, 'chat', message);
    sendJson(res, 200, { ok: true, id: message.id });
    return;
  }

  if (url.pathname === '/api/typing' && req.method === 'POST') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req, 16 * 1024));
    } catch {
      sendJson(res, 400, { error: 'Status mengetik tidak valid.' });
      return;
    }
    const token = String(payload.room ?? '').trim().toUpperCase();
    const name = String(payload.name ?? 'Perangkat').trim().slice(0, 40) || 'Perangkat';
    if (!/^[A-Z0-9]{4,12}$/.test(token)) {
      sendJson(res, 400, { error: 'Kode pairing tidak valid.' });
      return;
    }
    const room = rooms.get(token);
    if (!room) {
      sendJson(res, 404, { error: 'Sesi pairing tidak ditemukan.' });
      return;
    }
    broadcast(room, 'typing', { name, typing: Boolean(payload.typing), at: Date.now() });
    sendJson(res, 200, { ok: true });
    return;
  }

  if (url.pathname === '/api/chat/delete' && req.method === 'POST') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req, 32 * 1024));
    } catch {
      sendJson(res, 400, { error: 'Permintaan hapus pesan tidak valid.' });
      return;
    }
    const token = String(payload.room ?? '').trim().toUpperCase();
    const name = String(payload.name ?? 'Perangkat').trim().slice(0, 40) || 'Perangkat';
    const ids = Array.isArray(payload.ids)
      ? [...new Set(payload.ids.map((id) => String(id ?? '').trim()).filter(Boolean))].slice(0, 100)
      : [];
    if (!/^[A-Z0-9]{4,12}$/.test(token) || !ids.length) {
      sendJson(res, 400, { error: 'Kode pairing atau daftar pesan tidak valid.' });
      return;
    }
    const room = rooms.get(token);
    if (!room) {
      sendJson(res, 404, { error: 'Sesi pairing tidak ditemukan.' });
      return;
    }
    broadcast(room, 'chat-delete', { ids, by: name, at: Date.now() });
    sendJson(res, 200, { ok: true, ids });
    return;
  }

  if (url.pathname === '/api/signal' && req.method === 'POST') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req, 64 * 1024));
    } catch {
      sendJson(res, 400, { error: 'Sinyal panggilan tidak valid atau terlalu besar.' });
      return;
    }
    const token = String(payload.room ?? '').trim().toUpperCase();
    const name = String(payload.name ?? 'Perangkat').trim().slice(0, 40) || 'Perangkat';
    const kind = ['offer', 'answer', 'ice', 'hangup', 'reject'].includes(payload.kind)
      ? payload.kind
      : '';
    const callType = payload.callType === 'video' ? 'video' : 'audio';
    const deviceId = String(payload.deviceId ?? '').slice(0, 40) || undefined;
    const sdp = typeof payload.sdp === 'string' ? payload.sdp.slice(0, 20000) : undefined;
    const candidate =
      payload.candidate && typeof payload.candidate === 'object'
        ? {
            candidate: String(payload.candidate.candidate ?? '').slice(0, 1000),
            sdpMid:
              payload.candidate.sdpMid == null ? null : String(payload.candidate.sdpMid).slice(0, 32),
            sdpMLineIndex: Number.isFinite(Number(payload.candidate.sdpMLineIndex))
              ? Number(payload.candidate.sdpMLineIndex)
              : null,
          }
        : undefined;
    if (!/^[A-Z0-9]{4,12}$/.test(token) || !kind) {
      sendJson(res, 400, { error: 'Sinyal panggilan tidak valid.' });
      return;
    }
    const room = rooms.get(token);
    if (!room) {
      sendJson(res, 404, { error: 'Sesi pairing tidak ditemukan. Minta QR baru dari perangkat kasir.' });
      return;
    }
    const signal = {
      id: crypto.randomBytes(6).toString('hex'),
      from: name,
      deviceId,
      kind,
      callType,
      sdp,
      candidate,
      at: Date.now(),
    };
    broadcast(room, 'signal', signal);
    sendJson(res, 200, { ok: true, id: signal.id });
    return;
  }

  if (url.pathname === '/api/auth' && req.method === 'GET') {
    await loadAuth();
    sendJson(res, 200, { ok: true, record: auth.record });
    return;
  }

  if (url.pathname === '/api/auth' && req.method === 'POST') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req));
    } catch {
      sendJson(res, 400, { error: 'Format akun tidak valid.' });
      return;
    }
    const record = normalizeAuthRecord(payload?.record);
    if (!record) {
      sendJson(res, 400, { error: 'Data akun tidak valid.' });
      return;
    }
    await loadAuth();
    // Perubahan terbaru menang, sama seperti sinkronisasi data toko.
    if (auth.record && auth.record.updatedAt > record.updatedAt) {
      sendJson(res, 200, { ok: true, stale: true, record: auth.record });
      return;
    }
    auth.record = record;
    await persistAuth();
    sendJson(res, 200, { ok: true, record: auth.record });
    return;
  }

  if (url.pathname === '/api/state' && req.method === 'GET') {
    await loadDb();
    sendJson(res, 200, {
      revision: db.revision,
      updatedAt: db.updatedAt,
      hasState: Boolean(db.state),
      state: db.state,
      orders: db.orders.length,
    });
    return;
  }

  if (url.pathname === '/api/state' && req.method === 'POST') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req, 8 * 1024 * 1024));
    } catch {
      sendJson(res, 400, { error: 'Data cadangan tidak valid atau terlalu besar (maks. 8 MB).' });
      return;
    }
    if (!payload?.data || typeof payload.data !== 'object') {
      sendJson(res, 400, { error: 'Field "data" wajib diisi.' });
      return;
    }
    await loadDb();
    db.state = { app: 'kasir-pro', version: 1, savedAt: new Date().toISOString(), data: payload.data };
    db.revision += 1;
    db.updatedAt = Date.now();
    await persistDb();
    sendJson(res, 200, { ok: true, revision: db.revision, updatedAt: db.updatedAt });
    return;
  }

  if (url.pathname === '/api/reports/summary') {
    await loadDb();
    await loadSync();
    const source = analyticsSource();
    if (source.transactions.length === 0) {
      sendJson(res, 404, { error: 'Belum ada data di server. Cadangkan dari perangkat dulu.' });
      return;
    }
    const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') ?? 30) || 30));
    const analytics = getAnalytics(days);
    sendJson(res, 200, {
      days,
      generatedAt: analytics.generatedAt,
      transactions: analytics.totals.transactions,
      revenue: analytics.totals.revenue,
      profit: analytics.totals.profit,
      average: analytics.totals.average,
      method: analytics.method,
      topProducts: analytics.topProducts,
      cached: analytics.cached,
      computeMs: analytics.computeMs,
    });
    return;
  }

  if (url.pathname === '/api/orders' && req.method === 'GET') {
    await loadDb();
    sendJson(res, 200, { orders: db.orders });
    return;
  }

  if (url.pathname === '/api/orders' && req.method === 'POST') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req));
    } catch {
      sendJson(res, 400, { error: 'Format pesanan tidak valid.' });
      return;
    }
    const items = Array.isArray(payload?.items) ? payload.items.slice(0, 100) : [];
    if (items.length === 0) {
      sendJson(res, 400, { error: 'Pesanan minimal berisi satu item.' });
      return;
    }
    await loadDb();
    const now = Date.now();
    const order = {
      id: crypto.randomBytes(6).toString('hex'),
      no: db.orders.length + 1,
      status: 'queued',
      tableNo: String(payload.tableNo ?? '').slice(0, 12),
      customer: String(payload.customer ?? '').slice(0, 40),
      note: String(payload.note ?? '').slice(0, 200),
      items,
      createdAt: now,
      updatedAt: now,
    };
    db.orders.push(order);
    await persistDb();
    sendJson(res, 200, { ok: true, order });
    return;
  }

  if (url.pathname.startsWith('/api/orders/') && req.method === 'PATCH') {
    const id = url.pathname.slice('/api/orders/'.length);
    let payload;
    try {
      payload = JSON.parse(await readBody(req));
    } catch {
      sendJson(res, 400, { error: 'Format status tidak valid.' });
      return;
    }
    const allowed = new Set(['queued', 'making', 'done']);
    if (!allowed.has(payload?.status)) {
      sendJson(res, 400, { error: 'Status harus queued, making, atau done.' });
      return;
    }
    await loadDb();
    const order = db.orders.find((entry) => entry.id === id);
    if (!order) {
      sendJson(res, 404, { error: 'Pesanan tidak ditemukan.' });
      return;
    }
    order.status = payload.status;
    order.updatedAt = Date.now();
    await persistDb();
    sendJson(res, 200, { ok: true, order });
    return;
  }

  if (url.pathname === '/api/sync' && req.method === 'GET') {
    await loadSync();
    sendJson(res, 200, {
      ok: true,
      revision: sync.revision,
      updatedAt: sync.updatedAt,
      keys: sync.keys,
    });
    return;
  }

  if (url.pathname === '/api/sync' && req.method === 'POST') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req, 8 * 1024 * 1024));
    } catch {
      sendJson(res, 400, { error: 'Data sinkron tidak valid atau terlalu besar (maks. 8 MB).' });
      return;
    }
    const incoming = payload?.keys;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      sendJson(res, 400, { error: 'Field "keys" wajib diisi.' });
      return;
    }
    const deviceId = String(payload?.deviceId ?? '').slice(0, 40) || 'perangkat';
    await loadSync();

    const applied = {};
    Object.entries(incoming)
      .slice(0, SYNC_KEYS_MAX)
      .forEach(([name, entry]) => {
        if (!/^[a-zA-Z0-9._-]{1,40}$/.test(name)) return;
        if (!entry || typeof entry !== 'object' || !('value' in entry)) return;
        const at = Number(entry.at) || 0;
        const current = sync.keys[name];
        // Per kelompok data: yang stempel waktunya lebih baru menang.
        if (current && Number(current.at) > at) return;
        sync.keys[name] = { value: entry.value, at, deviceId, updatedAt: Date.now() };
        applied[name] = sync.keys[name];
      });

    const names = Object.keys(applied);
    if (names.length > 0) {
      sync.revision += 1;
      sync.updatedAt = Date.now();
      await persistSync();
      broadcastSync({
        revision: sync.revision,
        updatedAt: sync.updatedAt,
        from: deviceId,
        keys: applied,
      });
    }
    sendJson(res, 200, { ok: true, revision: sync.revision, updatedAt: sync.updatedAt, applied: names });
    return;
  }

  if (url.pathname === '/api/sync/events' && req.method === 'GET') {
    const device = String(url.searchParams.get('device') ?? '').slice(0, 40) || 'perangkat';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    });
    res.write('retry: 2000\n\n');
    res.write(`event: ready\ndata: ${JSON.stringify({ device })}\n\n`);
    syncClients.set(res, device);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        /* ignore */
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      syncClients.delete(res);
    });
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'Endpoint tidak dikenal.' });
    return;
  }

  await serveStatic(req, res, url);
});

server.listen(PORT, '0.0.0.0', () => {
  const urls = lanUrls();
  console.log('\nKasir Pro — mode jaringan lokal');
  console.log(`  Server  : http://localhost:${PORT}`);
  urls.forEach((entry) => console.log(`  Wi-Fi   : ${entry}`));
  console.log('\nBuka alamat Wi-Fi di perangkat lain (HP/tablet), lalu pindai QR pairing');
  console.log('di menu Bantuan → Multi-Perangkat. Chat hanya live, tidak disimpan.\n');
});
