'use strict';

/* DecorMatch — сервер приложения.
 * Отдаёт статический интерфейс, хранит проекты/пользователей/плагины,
 * подключает каталог Лемана ПРО через официальный B2B API (если есть токен)
 * и работает в демо-режиме без токена.
 */

var http = require('http');
var https = require('https');
var fs = require('fs');
var path = require('path');
var url = require('url');
var crypto = require('crypto');
var vm = require('vm');

var ROOT = __dirname;
var PUBLIC_DIR = path.join(ROOT, 'public');
var Product3D = require(path.join(PUBLIC_DIR, 'js', 'product-3d.js'));
var RoomPlacement = require(path.join(PUBLIC_DIR, 'js', 'room-placement.js'));
var SceneContracts = require(path.join(PUBLIC_DIR, 'js', 'scene-contracts.js'));
var Lux3D = require(path.join(ROOT, 'lux3d.js'));
var DATA_DIR = path.join(ROOT, 'data');
var DB_FILE = path.join(DATA_DIR, 'db.json');
var CACHE_FILE = path.join(DATA_DIR, 'lemanapro-cache.json');
var DEMO_FILE = path.join(PUBLIC_DIR, 'js', 'demo-catalog.js');
var PORT = Number(process.env.PORT) || 3000;

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary'
};

var COLOR_NAMES = {
  'белый': '#f4f4f1', 'белая': '#f4f4f1', 'белое': '#f4f4f1',
  'чёрный': '#303030', 'черный': '#303030', 'чёрная': '#303030', 'черная': '#303030',
  'серый': '#909398', 'серая': '#909398', 'графит': '#5d6268', 'серое': '#909398',
  'бежевый': '#ded3c1', 'бежевая': '#ded3c1', 'кремовый': '#e9dfcc', 'кремовая': '#e9dfcc',
  'молочный': '#e9e3d5', 'молочная': '#e9e3d5',
  'коричневый': '#8b6747', 'коричневая': '#8b6747', 'дуб': '#c2a37b', 'орех': '#7a5c43',
  'терракота': '#b76b4a', 'терракотовый': '#b76b4a', 'янтарь': '#c08d5f',
  'зелёный': '#6f8f68', 'зеленый': '#6f8f68', 'зелёная': '#6f8f68', 'зеленая': '#6f8f68',
  'шалфей': '#a8b5a0', 'салатовый': '#a8bd82',
  'голубой': '#a9c8d6', 'голубая': '#a9c8d6', 'синий': '#3f5d80', 'синяя': '#3f5d80',
  'тёмно-синий': '#33465e', 'темно-синий': '#33465e',
  'розовый': '#dbb5b5', 'розовая': '#dbb5b5', 'пудровый': '#d6b8a5',
  'красный': '#b64c42', 'красная': '#b64c42', 'жёлтый': '#dfc05c', 'желтый': '#dfc05c',
  'латунь': '#c5a059', 'золото': '#c5a059', 'металл': '#8d9094',
  'песочный': '#d8c9b2', 'лён': '#e2d6c3', 'льняной': '#e2d6c3', 'рогоз': '#b08d5f'
};

var config = {
  token: process.env.LEMANAPRO_B2B_TOKEN || '',
  base: (process.env.LEMANAPRO_B2B_BASE || 'https://api.lemanapro.ru').replace(/\/+$/, ''),
  regionId: process.env.LEMANAPRO_REGION_ID || '',
  pageSize: Math.min(1500, Math.max(1, Number(process.env.LEMANAPRO_PAGE_SIZE) || 150)),
  pages: Math.min(20, Math.max(1, Number(process.env.LEMANAPRO_PAGES) || 2)),
  cacheTtl: 15 * 60 * 1000
};

var state = null;
var catalogCache = null;
var refreshing = false;
var refreshQueue = [];
var sceneJobs = Object.create(null);

/* ---------- Утилиты ---------- */

function loadEnvFile() {
  var envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  var lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  lines.forEach(function (line) {
    var trimmed = line.trim();
    if (!trimmed || trimmed.charAt(0) === '#') return;
    var pos = trimmed.indexOf('=');
    if (pos < 0) return;
    var key = trimmed.slice(0, pos).trim();
    var value = trimmed.slice(pos + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = value;
  });
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir);
}

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
}

function hashPassword(password, salt) {
  return crypto.createHash('sha256').update(salt + ':decormatch:' + password).digest('hex');
}

function makePassword(password) {
  var salt = crypto.randomBytes(8).toString('hex');
  return { salt: salt, hash: hashPassword(password, salt) };
}

function checkPassword(user, password) {
  return !!user && user.hash === hashPassword(password, user.salt || '');
}

function defaults() {
  var admin = makePassword('admin123');
  var user = makePassword('user123');
  var developer = makePassword('dev123');
  var now = new Date().toISOString();
  return {
    users: [
      {
        id: 'u-admin',
        email: 'admin@decormatch.ru',
        name: 'Администратор',
        role: 'admin',
        salt: admin.salt,
        hash: admin.hash,
        createdAt: now
      },
      {
        id: 'u-user',
        email: 'user@decormatch.ru',
        name: 'Пользователь',
        role: 'user',
        salt: user.salt,
        hash: user.hash,
        createdAt: now
      },
      {
        id: 'u-developer',
        email: 'developer@decormatch.ru',
        name: 'Разработчик',
        role: 'developer',
        salt: developer.salt,
        hash: developer.hash,
        createdAt: now
      }
    ],
    sessions: {},
    projects: [],
    customProducts: [],
    deletedProductIds: [],
    plugins: [],
    supportMessages: [],
    counters: {}
  };
}

/* Демо-аккаунты должны существовать и в уже созданном data/db.json */
function ensureDemoAccounts() {
  var seeds = [
    { id: 'u-admin', email: 'admin@decormatch.ru', name: 'Администратор', role: 'admin', password: 'admin123' },
    { id: 'u-user', email: 'user@decormatch.ru', name: 'Пользователь', role: 'user', password: 'user123' },
    { id: 'u-developer', email: 'developer@decormatch.ru', name: 'Разработчик', role: 'developer', password: 'dev123' }
  ];
  seeds.forEach(function (seed) {
    var exists = state.users.some(function (u) { return u.email === seed.email; });
    if (exists) return;
    var pw = makePassword(seed.password);
    state.users.push({
      id: seed.id, email: seed.email, name: seed.name, role: seed.role,
      salt: pw.salt, hash: pw.hash, createdAt: new Date().toISOString()
    });
  });
  if (!Array.isArray(state.supportMessages)) state.supportMessages = [];
}

function loadState() {
  ensureDir(DATA_DIR);
  if (fs.existsSync(DB_FILE)) {
    try {
      state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch (e) {
      state = defaults();
    }
  } else {
    state = defaults();
  }
  ['users', 'sessions', 'projects', 'customProducts', 'deletedProductIds', 'plugins'].forEach(function (key) {
    if (!Array.isArray(state[key]) && key !== 'sessions') state[key] = [];
  });
  if (!state.sessions || typeof state.sessions !== 'object') state.sessions = {};
  if (!state.counters) state.counters = {};
  ensureDemoAccounts();
  saveState();
}

function saveState() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (e) {
    console.error('Не удалось сохранить данные:', e.message);
  }
}

function loadCache() {
  if (!fs.existsSync(CACHE_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch (e) {
    return null;
  }
}

function saveCache(data) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error('Не удалось сохранить кэш каталога:', e.message);
  }
}

function sendJson(res, code, obj) {
  var body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function sendText(res, code, text, type) {
  var body = String(text);
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req, callback) {
  var chunks = [];
  var size = 0;
  req.on('data', function (chunk) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) {
      callback(new Error('Слишком большой запрос'));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', function () {
    var raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) return callback(null, {});
    if ((req.headers['content-type'] || '').indexOf('application/json') >= 0) {
      try {
        callback(null, JSON.parse(raw));
      } catch (e) {
        callback(new Error('Некорректный JSON'));
      }
    } else {
      var result = {};
      raw.split('&').forEach(function (pair) {
        if (!pair) return;
        var p = pair.split('=');
        try {
          result[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
        } catch (e) { /* игнорируем */ }
      });
      callback(null, result);
    }
  });
  req.on('error', function (err) { callback(err); });
}

function parseCookies(req) {
  var result = {};
  (req.headers.cookie || '').split(';').forEach(function (part) {
    var idx = part.indexOf('=');
    if (idx < 0) return;
    try {
      result[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch (e) { /* игнорируем */ }
  });
  return result;
}

function currentUser(req) {
  var token = parseCookies(req).dm_session;
  var userId = token && state.sessions[token];
  if (!userId) return null;
  return state.users.filter(function (u) { return u.id === userId; })[0] || null;
}

function requireUser(req, res) {
  var user = currentUser(req);
  if (!user) {
    sendJson(res, 401, { ok: false, error: 'Требуется авторизация' });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  var user = requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendJson(res, 403, { ok: false, error: 'Доступ только для администратора' });
    return null;
  }
  return user;
}

function requireDeveloper(req, res) {
  var user = requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'developer' && user.role !== 'admin') {
    sendJson(res, 403, { ok: false, error: 'Доступ только для разработчика или администратора' });
    return null;
  }
  return user;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ---------- Каталог ---------- */

function loadDemoProducts() {
  if (!fs.existsSync(DEMO_FILE)) return [];
  try {
    var code = fs.readFileSync(DEMO_FILE, 'utf8');
    var sandbox = { window: {} };
    vm.runInNewContext(code, sandbox, { filename: 'demo-catalog.js' });
    return (sandbox.window.DEMO_CATALOG || []).map(function (product) {
      product.source = 'demo';
      return Lux3D.decorateProduct(Product3D.decorateOne(product));
    });
  } catch (e) {
    console.error('Не удалось загрузить демо-каталог:', e.message);
    return [];
  }
}

function hexFromColorName(name) {
  if (!name) return '#d8c9b2';
  var lower = String(name).toLowerCase().trim();
  if (COLOR_NAMES[lower]) return COLOR_NAMES[lower];
  if (/^#[0-9a-f]{6}$/i.test(lower)) return lower;
  var keys = Object.keys(COLOR_NAMES);
  for (var i = 0; i < keys.length; i++) {
    if (lower.indexOf(keys[i]) >= 0) return COLOR_NAMES[keys[i]];
  }
  return '#d8c9b2';
}

function guessStyles(text) {
  var lower = String(text || '').toLowerCase();
  var styles = [];
  if (/скандинав|nordic|scandi|светл|бел|дуб|лен|пастел/.test(lower)) styles.push('scandinavian');
  if (/лофт|loft|бетон|металл|индустри|чёрн|черн|графит|кирпич/.test(lower)) styles.push('loft');
  if (/минимал|minimal|монохром|прост|современ/.test(lower)) styles.push('minimalism');
  if (!styles.length) styles.push('minimalism');
  return styles.slice(0, 3);
}

function guessCategory(text) {
  var lower = String(text || '').toLowerCase();
  if (/диван|кресло|стул|стол|кровать|комод|шкаф|тумб|стеллаж|пуф|кроват/.test(lower)) return 'furniture';
  if (/ваз|картин|постер|ламп|светильник|люстр|бра|ковер|ковёр|подушк|часы|свеч|декор|плед|растени/.test(lower)) return 'decor';
  return 'materials';
}

function paramValue(product, paramName) {
  var params = (product && product.productParams) || [];
  for (var i = 0; i < params.length; i++) {
    if (String(params[i].paramName || '').toLowerCase().indexOf(String(paramName).toLowerCase()) >= 0) {
      return params[i].paramValue || '';
    }
  }
  return '';
}

function normalizeLemanaproProduct(raw, prices) {
  var name = raw.productName || raw.name || 'Товар Лемана ПРО';
  var categoryName = (raw.categories && raw.categories.categoryName) || paramValue(raw, 'Категория') || 'Каталог Лемана ПРО';
  var colorName = paramValue(raw, 'Цвет') || paramValue(raw, 'Оттенок') || '';
  var material = paramValue(raw, 'Материал') || paramValue(raw, 'Материал изделия') || categoryName;
  var item = String(raw.productItem || raw.productId || '');
  var description = raw.productDescription || '';
  var searchText = name + ' ' + categoryName + ' ' + description;
  var price = 0;
  if (prices && item && prices[item] != null) price = Number(prices[item]) || 0;
  var photos = (raw.productPhoto && raw.productPhoto.value) || [];
  return {
    id: 'lm-' + (item || uid('lm')),
    name: name,
    category: guessCategory(searchText),
    categoryName: categoryName,
    styles: guessStyles(searchText),
    color: hexFromColorName(colorName),
    colorName: colorName || 'Не указан',
    material: material || 'Материал уточняется',
    price: price,
    tags: [categoryName, guessCategory(searchText)],
    url: raw.productUrl || 'https://lemanapro.ru/',
    image: photos[0] || '',
    description: description,
    article: item,
    source: 'lemanapro',
    available: raw.productAvailible !== false
  };
}

function requestJson(options, body, callback) {
  var called = false;
  function done(err, data, status) {
    if (called) return;
    called = true;
    callback(err, data, status);
  }
  var req = (options.protocol === 'http:' ? http : https).request(options, function (res) {
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () {
      var raw = Buffer.concat(chunks).toString('utf8');
      var parsed = null;
      try { parsed = raw ? JSON.parse(raw) : {}; } catch (e) { parsed = null; }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return done(new Error((parsed && parsed.message) || ('HTTP ' + res.statusCode)), parsed, res.statusCode);
      }
      done(null, parsed, res.statusCode);
    });
  });
  req.setTimeout(20000, function () {
    req.abort();
    done(new Error('Превышено время ожидания API'));
  });
  req.on('error', function (err) { done(err); });
  if (body) req.write(JSON.stringify(body));
  req.end();
}

function apiHeaders() {
  return {
    'Authorization': 'Bearer ' + config.token,
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': 'DecorMatch/1.0 (catalog integration)'
  };
}

function fetchPrices(items, callback) {
  if (!items.length || !config.regionId) return callback(null, {});
  var body = {
    regionId: Number(config.regionId),
    productItem: items.slice(0, 200),
    retailPrice: true,
    limit: 200,
    offset: 0
  };
  requestJson({
    protocol: 'https:',
    host: config.base.replace(/^https?:\/\//, '').split('/')[0],
    path: '/b2bintegration/sale-prices/v1/sale-prices:search',
    method: 'POST',
    headers: apiHeaders()
  }, body, function (err, data) {
    if (err || !data) return callback(null, {});
    var prices = {};
    var list = data.productPrice || [];
    list.forEach(function (entry) {
      var item = String(entry.productItem || '');
      var variants = entry.salesPrices || [];
      for (var i = 0; i < variants.length; i++) {
        var value = variants[i].retailPrice;
        if (value == null) value = variants[i].salesPrice;
        if (value != null) {
          prices[item] = value;
          break;
        }
      }
    });
    callback(null, prices);
  });
}

function refreshCatalog(callback) {
  if (!config.token) {
    return callback(null, {
      source: 'demo',
      products: loadDemoProducts(),
      fetchedAt: new Date().toISOString(),
      message: 'Демо-режим: токен Лемана ПРО не задан'
    });
  }
  if (refreshing) {
    refreshQueue.push(callback);
    return;
  }
  refreshing = true;
  var host = config.base.replace(/^https?:\/\//, '').split('/')[0];
  var all = [];
  var page = 1;
  var pages = config.pages;

  function next() {
    var query = '?page=' + page + '&perPage=' + config.pageSize +
      (config.regionId ? '&regionId=' + encodeURIComponent(config.regionId) : '');
    requestJson({
      protocol: 'https:',
      host: host,
      path: '/b2bintegration-products/v1/products' + query,
      method: 'GET',
      headers: apiHeaders()
    }, null, function (err, data) {
      if (err) {
        refreshing = false;
        var queued = refreshQueue.splice(0);
        if (catalogCache) {
          var stale = JSON.parse(JSON.stringify(catalogCache));
          stale.message = 'API недоступен, показан кэш: ' + err.message;
          callback(null, stale);
          queued.forEach(function (cb) { cb(null, stale); });
        } else {
          var demo = {
            source: 'demo',
            products: loadDemoProducts(),
            fetchedAt: new Date().toISOString(),
            message: 'Не удалось подключиться к API: ' + err.message + '. Показан демо-каталог.'
          };
          callback(null, demo);
          queued.forEach(function (cb) { cb(null, demo); });
        }
        return;
      }
      var products = (data && data.products) || [];
      all = all.concat(products);
      var paging = data && data.paging;
      if (paging && paging.totalCount && all.length >= paging.totalCount) pages = page;
      if (page >= pages || products.length < config.pageSize) {
        var pagingInfo = paging || { page: page, totalCount: all.length };
        fetchPrices(all.map(function (p) { return String(p.productItem || p.productId || ''); }).filter(Boolean), function (priceErr, prices) {
          var normalized = all.map(function (p) { return normalizeLemanaproProduct(p, prices); });
          var result = {
            source: 'lemanapro',
            products: normalized,
            paging: pagingInfo,
            fetchedAt: new Date().toISOString(),
            message: 'Каталог загружен через B2B API Лемана ПРО'
          };
          catalogCache = result;
          saveCache(result);
          refreshing = false;
          callback(null, result);
          refreshQueue.splice(0).forEach(function (cb) { cb(null, result); });
        });
        return;
      }
      page++;
      next();
    });
  }
  next();
}

function getActiveCatalog(callback) {
  if (config.token && (!catalogCache || Date.now() - new Date(catalogCache.fetchedAt).getTime() > config.cacheTtl)) {
    return refreshCatalog(function (err, data) {
      if (err && catalogCache) return callback(null, catalogCache);
      callback(null, data || { source: 'demo', products: loadDemoProducts(), message: 'Каталог временно недоступен' });
    });
  }
  if (catalogCache && config.token) return callback(null, catalogCache);
  callback(null, {
    source: 'demo',
    products: loadDemoProducts(),
    fetchedAt: null,
    message: 'Демо-режим: токен Лемана ПРО не задан'
  });
}

function pluginProducts() {
  var result = [];
  state.plugins.forEach(function (plugin) {
    if (!plugin.enabled) return;
    var manifest = plugin.manifest || {};
    (manifest.products || []).forEach(function (product, index) {
      result.push({
        id: product.id || (plugin.id + '-p' + index),
        name: product.name || 'Товар плагина',
        category: product.category || 'decor',
        categoryName: product.categoryName || 'Коллекция плагина',
        styles: product.styles || ['minimalism'],
        color: product.color || '#d8c9b2',
        colorName: product.colorName || 'Не указан',
        material: product.material || 'Не указан',
        price: Number(product.price) || 0,
        tags: product.tags || [],
        description: product.description || '',
        url: product.url || '#',
        image: product.image || '',
        source: 'plugin:' + (manifest.name || plugin.id),
        available: true
      });
    });
  });
  return result;
}

function allProducts(base) {
  var removed = state.deletedProductIds || [];
  var products = (base || []).concat(state.customProducts || []).concat(pluginProducts());
  products = products.filter(function (p) { return removed.indexOf(p.id) < 0; });
  var seen = {};
  return products.filter(function (p) {
    if (seen[p.id]) return false;
    seen[p.id] = true;
    return true;
  }).map(function (product) {
    return Lux3D.decorateProduct(Product3D.decorateOne(product));
  });
}

function withProducts(req, res, callback) {
  getActiveCatalog(function (err, catalog) {
    if (err) return sendJson(res, 500, { ok: false, error: err.message });
    callback(catalog, allProducts(catalog.products));
  });
}

var ROOM_WORDS = { living: 'гостиная', bedroom: 'спальня', kitchen: 'кухня', office: 'кабинет', bathroom: 'ванная' };

/* Помещение берём из явных метаданных товара. Для старых карточек без rooms
 * используем теги и название — так фильтр не зависит от случайных совпадений. */
function productRooms(product) {
  if (Array.isArray(product.rooms) && product.rooms.length) return product.rooms;
  var haystack = ((product.tags || []).join(' ') + ' ' + product.name + ' ' + (product.categoryName || '')).toLowerCase();
  if (product.category === 'materials') return ['living', 'bedroom', 'kitchen', 'office', 'bathroom'];
  var rooms = Object.keys(ROOM_WORDS).filter(function (room) {
    return haystack.indexOf(ROOM_WORDS[room]) >= 0;
  });
  if (rooms.length) return rooms;
  var hints = {
    living: ['диван', 'кресло', 'пуф', 'консоль', 'ковер', 'ковёр', 'картин', 'часы', 'торшер', 'люстр', 'ваз', 'свеч'],
    bedroom: ['кровать', 'комод', 'тумб', 'шкаф', 'подушк', 'плед', 'покрывал', 'зеркал', 'настольная лампа'],
    kitchen: ['кухн', 'стул', 'подвесн', 'кувшин', 'поднос', 'миск', 'корзин', 'табурет'],
    office: ['компьютерн', 'кабинет', 'письменн', 'стол', 'полк', 'настольная лампа'],
    bathroom: ['ванн', 'душ', 'дозатор', 'полотенц', 'раковин', 'смесител']
  };
  return Object.keys(hints).filter(function (room) {
    return hints[room].some(function (word) { return haystack.indexOf(word) >= 0; });
  });
}

/* Декор-украшения: вазы, светильники, часы, картины, зеркала, свечи.
 * Текстиль, ковры, посуда и мебель сюда не попадают. */
function isDecorAccent(product) {
  if (product.decorType) return product.decorType === 'accent';
  if (product.category !== 'decor') return false;
  var text = (product.name + ' ' + (product.tags || []).join(' ')).toLowerCase();
  return /ваз|ламп|светильник|люстр|торшер|часы|картин|рамк|зеркал|свеч|фигур|цвет|декор/.test(text) &&
    !/ковер|ковёр|подушк|плед|покрывал|штор|полк|поднос|миск|кувшин|корзин|дозатор/.test(text);
}

function filterProducts(products, query) {
  var category = query.category || '';
  var style = query.style || '';
  var q = String(query.q || '').toLowerCase().trim();
  var room = query.room || '';
  return products.filter(function (p) {
    if (category && category !== 'all' && p.category !== category) return false;
    if (style && style !== 'all' && (p.styles || []).indexOf(style) < 0) return false;
    if (query.decorOnly && !isDecorAccent(p)) return false;
    if (q) {
      var haystack = [p.name, p.categoryName, p.material, p.colorName, p.description,
        (p.tags || []).join(' ')].join(' ').toLowerCase();
      if (haystack.indexOf(q) < 0) return false;
    }
    if (room && room !== 'all' && productRooms(p).indexOf(room) < 0) return false;
    return p.available !== false;
  });
}

/* ---------- Рекомендации ---------- */

function hexToRgb(hex) {
  var value = String(hex || '').replace('#', '');
  if (value.length === 3) value = value.split('').map(function (c) { return c + c; }).join('');
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16)
  };
}

function colorDistance(a, b) {
  var ar = hexToRgb(a), br = hexToRgb(b);
  if (!ar || !br) return 150;
  var dr = ar.r - br.r, dg = ar.g - br.g, db = ar.b - br.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function paletteScore(product, palette) {
  if (!palette || !palette.length) return 40;
  var best = 999;
  palette.forEach(function (color) {
    var d = colorDistance(product.color, color);
    if (d < best) best = d;
  });
  return Math.max(0, 100 - Math.round(best / 1.8));
}

function recommend(products, options) {
  var palette = options.palette || [];
  var style = options.style || '';
  var room = options.room || '';
  var category = options.category || 'all';
  var candidates = filterProducts(products, {
    category: category, style: 'all', room: room,
    decorOnly: !!options.decorOnly
  });

  var scored = candidates.map(function (p) {
    var score = 0;
    if (style && (p.styles || []).indexOf(style) >= 0) score += 55;
    else if (style) score += 4;
    score += paletteScore(p, palette) * 0.45;
    if (room && room !== 'all' && productRooms(p).indexOf(room) >= 0) score += 18;
    if (options.onlyNew) {
      var chosen = (options.chosenIds || []);
      if (chosen.indexOf(p.id) >= 0) score -= 200;
    }
    return { product: p, score: Math.min(100, Math.round(score)) };
  });

  scored.sort(function (a, b) { return b.score - a.score; });
  return scored;
}

/* ---------- Проекты ---------- */

function findProject(id) {
  return state.projects.filter(function (p) { return p.id === id; })[0] || null;
}

function canAccessProject(user, project) {
  return !!project && (user.role === 'admin' || project.userId === user.id);
}

function projectItems(project, products) {
  var map = {};
  products.forEach(function (p) { map[p.id] = p; });
  return (project.items || []).map(function (item) {
    var product = map[item.productId];
    if (!product) return null;
    return {
      productId: item.productId,
      quantity: item.quantity || 1,
      product: product,
      lineTotal: (Number(product.price) || 0) * (item.quantity || 1)
    };
  }).filter(Boolean);
}

function projectTotal(items) {
  return items.reduce(function (sum, item) { return sum + item.lineTotal; }, 0);
}

/* ---------- Экспорт ---------- */

function exportHtml(project, products) {
  var items = projectItems(project, products);
  var total = projectTotal(items);
  var roomLabels = { living: 'Гостиная', bedroom: 'Спальня', kitchen: 'Кухня', office: 'Кабинет', bathroom: 'Ванная' };
  var styleLabels = { scandinavian: 'Скандинавский', loft: 'Лофт', minimalism: 'Минимализм' };
  var swatches = (project.palette || []).map(function (c) {
    return '<span class="swatch" style="background:' + escapeHtml(c) + '"></span>';
  }).join('');
  var rows = items.map(function (item) {
    return '<tr><td><img src="' + escapeHtml(item.product.image) + '" alt=""></td>' +
      '<td>' + escapeHtml(item.product.name) + '<div class="muted">' + escapeHtml(item.product.material || '') + '</div></td>' +
      '<td>' + item.quantity + '</td><td>' + item.lineTotal.toLocaleString('ru-RU') + ' ₽</td></tr>';
  }).join('');

  return '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<title>' + escapeHtml(project.name) + ' — DecorMatch</title><style>' +
    'body{font-family:Arial,sans-serif;color:#222;margin:40px}h1{margin:0 0 6px;font-size:28px}' +
    '.muted{color:#777;font-size:12px}table{width:100%;border-collapse:collapse;margin-top:24px}' +
    'td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left;font-size:13px}img{width:56px;height:56px;object-fit:cover;border-radius:8px}' +
    '.swatch{display:inline-block;width:32px;height:32px;border-radius:50%;margin:12px 8px 0 0;border:1px solid #ddd}' +
    '.meta{color:#555;margin-top:8px}.total{text-align:right;font-size:20px;font-weight:bold;margin-top:20px}' +
    '@media print{body{margin:15mm}button{display:none}}button{padding:10px 18px;margin-bottom:20px;cursor:pointer}' +
    '</style></head><body><button onclick="window.print()">Печать / сохранить как PDF</button>' +
    '<h1>' + escapeHtml(project.name) + '</h1>' +
    '<div class="meta">Помещение: ' + escapeHtml(roomLabels[project.room] || project.room || '—') +
    ' &nbsp;·&nbsp; Стиль: ' + escapeHtml(styleLabels[project.style] || project.style || '—') + '</div>' +
    '<div>' + swatches + '</div>' +
    '<table><thead><tr><th>Фото</th><th>Товар</th><th>Кол-во</th><th>Сумма</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="4">Проект пуст</td></tr>') + '</tbody></table>' +
    '<div class="total">Итого: ' + total.toLocaleString('ru-RU') + ' ₽</div>' +
    '</body></html>';
}

/* ---------- HTTP API ---------- */

function handleAuth(req, res, pathname, body) {
  if (pathname === '/api/auth/register' && req.method === 'POST') {
    var email = String(body.email || '').trim().toLowerCase();
    var password = String(body.password || '');
    var confirm = String(body.confirm || '');
    if (!email || !password) return sendJson(res, 400, { ok: false, error: 'Заполните обязательные поля' });
    if (password !== confirm) return sendJson(res, 400, { ok: false, error: 'Пароли не совпадают' });
    if (state.users.some(function (u) { return u.email === email; })) {
      return sendJson(res, 400, { ok: false, error: 'Пользователь с таким email уже существует' });
    }
    var pw = makePassword(password);
    var user = {
      id: uid('u'), email: email, name: body.name || email.split('@')[0], role: 'user',
      salt: pw.salt, hash: pw.hash, createdAt: new Date().toISOString()
    };
    state.users.push(user);
    var token = crypto.randomBytes(24).toString('hex');
    state.sessions[token] = user.id;
    saveState();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': 'dm_session=' + token + '; Path=/; HttpOnly; SameSite=Lax'
    });
    return res.end(JSON.stringify({ ok: true, user: publicUser(user) }));
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    var loginEmail = String(body.email || '').trim().toLowerCase();
    var loginPassword = String(body.password || '');
    if (!loginEmail || !loginPassword) return sendJson(res, 400, { ok: false, error: 'Заполните обязательные поля' });
    var found = state.users.filter(function (u) { return u.email === loginEmail; })[0];
    if (!checkPassword(found, loginPassword)) {
      return sendJson(res, 401, { ok: false, error: 'Неверный логин или пароль' });
    }
    var sessionToken = crypto.randomBytes(24).toString('hex');
    state.sessions[sessionToken] = found.id;
    saveState();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': 'dm_session=' + sessionToken + '; Path=/; HttpOnly; SameSite=Lax'
    });
    return res.end(JSON.stringify({ ok: true, user: publicUser(found) }));
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    var cookie = parseCookies(req).dm_session;
    if (cookie) delete state.sessions[cookie];
    saveState();
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/auth/me' && req.method === 'GET') {
    var user = currentUser(req);
    return sendJson(res, 200, { ok: true, user: user ? publicUser(user) : null });
  }
  return null;
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

function handleProjects(req, res, pathname, body, query) {
  if (pathname.indexOf('/api/projects') !== 0) return null;
  var user = requireUser(req, res);
  if (!user) return true;

  if (pathname === '/api/projects' && req.method === 'GET') {
    var list = state.projects.filter(function (p) { return canAccessProject(user, p); }).map(function (p) {
      var copy = JSON.parse(JSON.stringify(p));
      var items = projectItems(p, allProducts(loadDemoProducts()));
      copy.total = projectTotal(items);
      copy.itemCount = items.length;
      return copy;
    });
    list.sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });
    return sendJson(res, 200, { ok: true, projects: list });
  }

  if (pathname === '/api/projects' && req.method === 'POST') {
    if (!body.name || !body.room || !body.style) {
      return sendJson(res, 400, { ok: false, error: 'Укажите название, помещение и стиль' });
    }
    var project = {
      id: uid('prj'),
      userId: user.id,
      name: String(body.name),
      room: String(body.room),
      style: String(body.style),
      palette: Array.isArray(body.palette) ? body.palette : [],
      photoColors: Array.isArray(body.photoColors) ? body.photoColors : [],
      photoName: body.photoName || '',
      aiIdea: body.aiIdea || '',
      aiPrompt: body.aiPrompt || '',
      scene: body.scene || null,
      items: Array.isArray(body.items) ? body.items.map(function (item) {
        return { productId: String(item.productId || ''), quantity: Number(item.quantity) || 1 };
      }).filter(function (item) { return !!item.productId; }) : [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.projects.push(project);
    saveState();
    return sendJson(res, 201, { ok: true, project: project });
  }

  var match = pathname.match(/^\/api\/projects\/([^/]+)$/);
  if (match) {
    var project = findProject(decodeURIComponent(match[1]));
    if (!canAccessProject(user, project)) return sendJson(res, 404, { ok: false, error: 'Проект не найден' });
    if (req.method === 'GET') {
      return withProducts(req, res, function (catalog, products) {
        var items = projectItems(project, products);
        var result = JSON.parse(JSON.stringify(project));
        result.items = items;
        result.total = projectTotal(items);
        return sendJson(res, 200, { ok: true, project: result, source: catalog.source });
      });
    }
    if (req.method === 'PUT') {
      ['name', 'room', 'style'].forEach(function (key) {
        if (body[key] != null) project[key] = body[key];
      });
      if (Array.isArray(body.palette)) project.palette = body.palette;
      if (Array.isArray(body.photoColors)) project.photoColors = body.photoColors;
      if (body.photoName != null) project.photoName = body.photoName;
      if (body.aiIdea != null) project.aiIdea = body.aiIdea;
      if (body.aiPrompt != null) project.aiPrompt = body.aiPrompt;
      if (body.scene != null) project.scene = body.scene;
      project.updatedAt = new Date().toISOString();
      saveState();
      return sendJson(res, 200, { ok: true, project: project });
    }
    if (req.method === 'DELETE') {
      state.projects = state.projects.filter(function (p) { return p.id !== project.id; });
      saveState();
      return sendJson(res, 200, { ok: true });
    }
  }

  var itemMatch = pathname.match(/^\/api\/projects\/([^/]+)\/items(?:\/([^/]+))?$/);
  if (itemMatch) {
    var target = findProject(decodeURIComponent(itemMatch[1]));
    if (!canAccessProject(user, target)) return sendJson(res, 404, { ok: false, error: 'Проект не найден' });
    var productId = decodeURIComponent(itemMatch[2] || '');
    if (req.method === 'POST') {
      if (!body.productId) return sendJson(res, 400, { ok: false, error: 'Не выбран товар' });
      var existing = (target.items || []).filter(function (i) { return i.productId === body.productId; })[0];
      if (existing) existing.quantity = (existing.quantity || 1) + (Number(body.quantity) || 1);
      else target.items.push({ productId: String(body.productId), quantity: Number(body.quantity) || 1 });
      target.updatedAt = new Date().toISOString();
      saveState();
      return sendJson(res, 200, { ok: true, project: target });
    }
    if (req.method === 'DELETE' && productId) {
      target.items = (target.items || []).filter(function (i) { return i.productId !== productId; });
      target.updatedAt = new Date().toISOString();
      saveState();
      return sendJson(res, 200, { ok: true, project: target });
    }
  }
  return null;
}

function handleCatalog(req, res, pathname, body, query) {
  if (pathname === '/api/catalog/status' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      mode: config.token ? 'lemanapro' : 'demo',
      source: catalogCache && config.token ? 'lemanapro' : 'demo',
      configured: !!config.token,
      lastFetch: catalogCache ? catalogCache.fetchedAt : null,
      message: catalogCache ? catalogCache.message : (config.token ? 'Подключение к API Лемана ПРО настроено' : 'Демо-режим: добавьте LEMANAPRO_B2B_TOKEN в .env')
    });
  }

  if (pathname === '/api/catalog/refresh' && req.method === 'POST') {
    if (!requireAdmin(req, res)) return true;
    return refreshCatalog(function (err, catalog) {
      if (err) return sendJson(res, 500, { ok: false, error: err.message });
      return sendJson(res, 200, { ok: true, source: catalog.source, count: catalog.products.length, message: catalog.message });
    });
  }

  if (pathname === '/api/catalog/stats' && req.method === 'GET') {
    if (!requireAdmin(req, res)) return true;
    return withProducts(req, res, function (catalog, products) {
      var stats = { all: products.length, materials: 0, furniture: 0, decor: 0, plugins: 0, lemanapro: 0, sources: {} };
      products.forEach(function (p) {
        if (stats[p.category] != null) stats[p.category]++;
        if (String(p.source || '').indexOf('plugin:') === 0) stats.plugins++;
        if (p.source === 'lemanapro') stats.lemanapro++;
        stats.sources[p.source] = (stats.sources[p.source] || 0) + 1;
      });
      return sendJson(res, 200, { ok: true, stats: stats, source: catalog.source });
    });
  }

  if (pathname === '/api/catalog' && req.method === 'GET') {
    return withProducts(req, res, function (catalog, products) {
      var filtered = filterProducts(products, query);
      return sendJson(res, 200, { ok: true, source: catalog.source, message: catalog.message, products: filtered, total: filtered.length });
    });
  }

  if (pathname === '/api/catalog' && req.method === 'POST') {
    var admin = requireAdmin(req, res);
    if (!admin) return true;
    if (!body.name || !body.category || !body.color || !Array.isArray(body.styles) || !body.styles.length) {
      return sendJson(res, 400, { ok: false, error: 'Заполните название, категорию, цвет и хотя бы один стиль' });
    }
    var product = {
      id: uid('p'),
      name: String(body.name),
      category: String(body.category),
      categoryName: body.categoryName || 'Ручное добавление',
      styles: body.styles,
      color: body.color,
      colorName: body.colorName || 'Не указан',
      material: body.material || 'Не указан',
      price: Number(body.price) || 0,
      tags: Array.isArray(body.tags) ? body.tags : [],
      url: body.url || '#',
      image: body.image || '',
      source: 'admin',
      available: true
    };
    state.customProducts.push(product);
    saveState();
    return sendJson(res, 201, { ok: true, product: product });
  }

  if (pathname === '/api/catalog/models' && req.method === 'GET') {
    return withProducts(req, res, function (catalog, products) {
      var filtered = filterProducts(products, { category: query.category || '', style: 'all', room: query.room || '' });
      return sendJson(res, 200, {
        ok: true,
        source: catalog.source,
        total: filtered.length,
        models: filtered.map(function (product) {
          return {
            id: product.id,
            name: product.name,
            category: product.category,
            image: product.image,
            price: product.price,
            url: product.url,
            model3d: product.model3d
          };
        })
      });
    });
  }

  var match = pathname.match(/^\/api\/catalog\/([^/]+)$/);
  if (match) {
    var id = decodeURIComponent(match[1]);
    withProducts(req, res, function (catalog, products) {
      var product = products.filter(function (p) { return p.id === id; })[0];
      if (!product) return sendJson(res, 404, { ok: false, error: 'Товар не найден' });
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, product: product });
      if (req.method === 'PUT') {
        if (!requireAdmin(req, res)) return true;
        var custom = state.customProducts.filter(function (p) { return p.id === id; })[0];
        if (!custom) return sendJson(res, 400, { ok: false, error: 'Можно редактировать только товары, добавленные вручную' });
        ['name', 'category', 'categoryName', 'color', 'colorName', 'material', 'url', 'image'].forEach(function (key) {
          if (body[key] != null) custom[key] = body[key];
        });
        if (Array.isArray(body.styles)) custom.styles = body.styles;
        if (Array.isArray(body.tags)) custom.tags = body.tags;
        if (body.price != null) custom.price = Number(body.price) || 0;
        saveState();
        return sendJson(res, 200, { ok: true, product: custom });
      }
      if (req.method === 'DELETE') {
        if (!requireAdmin(req, res)) return true;
        state.customProducts = state.customProducts.filter(function (p) { return p.id !== id; });
        if (state.deletedProductIds.indexOf(id) < 0) state.deletedProductIds.push(id);
        saveState();
        return sendJson(res, 200, { ok: true });
      }
      return null;
    });
    return true;
  }
  return null;
}

function handlePlugins(req, res, pathname, body) {
  if (pathname === '/api/plugins' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      plugins: state.plugins.map(function (p) {
        return { id: p.id, enabled: p.enabled, installedAt: p.installedAt, manifest: p.manifest };
      })
    });
  }

  if (pathname === '/api/plugins/install' && req.method === 'POST') {
    if (!requireDeveloper(req, res)) return true;
    var manifest = body.manifest || body;
    if (!manifest || !manifest.name || !manifest.version) {
      return sendJson(res, 400, { ok: false, error: 'Некорректный манифест: нужны name и version' });
    }
    var products = manifest.products || [];
    for (var i = 0; i < products.length; i++) {
      var p = products[i];
      if (!p.name || !p.category || !p.color || !p.styles || !p.styles.length) {
        return sendJson(res, 400, { ok: false, error: 'Товар плагина ' + (i + 1) + ' имеет неполные метаданные' });
      }
    }
    var plugin = {
      id: uid('plg'),
      name: manifest.name,
      version: manifest.version,
      enabled: true,
      installedAt: new Date().toISOString(),
      manifest: manifest
    };
    state.plugins.push(plugin);
    saveState();
    return sendJson(res, 201, { ok: true, plugin: plugin });
  }

  var match = pathname.match(/^\/api\/plugins\/([^/]+)$/);
  if (match) {
    if (!requireDeveloper(req, res)) return true;
    var id = decodeURIComponent(match[1]);
    var plugin = state.plugins.filter(function (p) { return p.id === id; })[0];
    if (!plugin) return sendJson(res, 404, { ok: false, error: 'Плагин не найден' });
    if (req.method === 'DELETE') {
      state.plugins = state.plugins.filter(function (p) { return p.id !== id; });
      saveState();
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'PUT') {
      plugin.enabled = !plugin.enabled;
      saveState();
      return sendJson(res, 200, { ok: true, plugin: plugin });
    }
  }

  if (pathname === '/api/plugin-docs' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      endpoints: [
        { method: 'GET', path: '/api/plugins', description: 'Список установленных плагинов' },
        { method: 'POST', path: '/api/plugins/install', description: 'Установить плагин по манифесту' },
        { method: 'PUT', path: '/api/plugins/:id', description: 'Включить/выключить плагин' },
        { method: 'DELETE', path: '/api/plugins/:id', description: 'Удалить плагин' },
        { method: 'GET', path: '/api/catalog', description: 'Каталог (включая товары плагинов)' },
        { method: 'GET', path: '/api/catalog/models', description: '3D-описания всех карточек каталога' },
        { method: 'POST', path: '/api/recommendations', description: 'Рекомендации по стилю и палитре' }
      ],
      manifestExample: {
        name: 'Мои коллекции', version: '1.0.0', description: 'Контентный плагин',
        products: [{
          id: 'my-collection-vase', name: 'Ваза из коллекции', category: 'decor',
          styles: ['scandinavian'], color: '#b76b4a', colorName: 'Терракота',
          material: 'Керамика', price: 1990, image: '', url: '#'
        }]
      },
      rules: [
        'Плагин не может изменять ядро напрямую — только через API.',
        'Все товары плагина проходят валидацию метаданных.',
        'При отключении плагина система продолжает работать с базовым каталогом.'
      ]
    });
  }
  return null;
}

function handleRecommendations(req, res, pathname, body, query) {
  if (pathname !== '/api/recommendations') return null;
  if (req.method === 'POST') {
    var palette = Array.isArray(body.palette) ? body.palette : [];
    if (body.photo && !palette.length) {
      return sendJson(res, 400, { ok: false, error: 'Сначала загрузите фото комнаты' });
    }
    var options = {
      palette: palette,
      style: body.style || '',
      room: body.room || '',
      category: body.category || (body.decorOnly ? 'decor' : 'all'),
      decorOnly: !!body.decorOnly,
      onlyNew: !!body.onlyNew,
      chosenIds: Array.isArray(body.chosenIds) ? body.chosenIds : []
    };
    return withProducts(req, res, function (catalog, products) {
      var scored = recommend(products, options);
      return sendJson(res, 200, {
        ok: true,
        source: catalog.source,
        total: scored.length,
        products: scored.slice(0, 20).map(function (s) {
          var p = JSON.parse(JSON.stringify(s.product));
          p.matchScore = s.score;
          return p;
        })
      });
    });
  }
  if (req.method === 'GET') {
    var projectId = query.projectId;
    if (!projectId) return sendJson(res, 400, { ok: false, error: 'Укажите projectId' });
    var user = requireUser(req, res);
    if (!user) return true;
    var project = findProject(projectId);
    if (!canAccessProject(user, project)) return sendJson(res, 404, { ok: false, error: 'Проект не найден' });
    return withProducts(req, res, function (catalog, products) {
      var palette = (project.palette || []).concat(project.photoColors || []);
      var scored = recommend(products, {
        palette: palette, style: project.style, room: project.room,
        category: 'all', onlyNew: true,
        chosenIds: (project.items || []).map(function (i) { return i.productId; })
      });
      return sendJson(res, 200, {
        ok: true,
        source: catalog.source,
        total: scored.length,
        products: scored.slice(0, 20).map(function (s) {
          var p = JSON.parse(JSON.stringify(s.product));
          p.matchScore = s.score;
          return p;
        })
      });
    });
  }
  return null;
}

function handleSupport(req, res, pathname, body) {
  if (pathname !== '/api/support' || req.method !== 'POST') return null;
  var user = requireUser(req, res);
  if (!user) return true;
  var message = String(body.message || '').trim();
  var subject = String(body.subject || 'Общий вопрос').trim();
  if (!message) {
    sendJson(res, 400, { ok: false, error: 'Напишите сообщение' });
    return true;
  }
  var ticket = {
    id: uid('msg'),
    userId: user.id,
    email: user.email,
    subject: subject,
    message: message,
    createdAt: new Date().toISOString()
  };
  state.supportMessages.push(ticket);
  saveState();
  sendJson(res, 201, { ok: true, ticket: ticket.id, message: 'Сообщение отправлено' });
  return true;
}

/* ---------- Арт-дирекшн и 3D-визуализация по чертежу комнаты ---------- */

var SCENE_STYLES = [
  {
    key: 'neon', catalogStyle: 'loft', name: 'Неоновая кинематографичная гостиная',
    keys: ['неон', 'подсвет', 'вечер', 'кибер', 'synthwave', 'night'],
    materials: 'тёмная матовая штукатурка, глянцевый ламинат, стекло, металл',
    light: 'розовый и циановый LED-свет, мягкие отражения, низкий вечерний ключевой свет',
    mood: ' драматичный современный кибер-ноар, атмосфера позднего города',
    accents: 'подсветка ниш, светящиеся линии, стеклянный журнальный стол'
  },
  {
    key: 'hermitage', catalogStyle: 'loft', name: 'Музейная классика в духе Эрмитажа',
    keys: ['эрмитаж', 'классик', 'музей', 'золот', 'бордо', 'антик'],
    materials: 'бордовый бархат, золочёный декор, паркет, античная бронза',
    light: 'тёплый свет люстры, мягкие тени, золотые блики',
    mood: 'торжественная музейная сцена, историческая глубина',
    accents: 'картины в золочёных рамах, симметрия, парчовые шторы'
  },
  {
    key: 'dopamine', catalogStyle: 'loft', name: 'Дофаминовая кинематографичная сцена',
    keys: ['дофамин', 'ярк', 'весёл', 'коралл', 'цветн', 'радост'],
    materials: 'коралловый велюр, лимонный текстиль, мятная отделка, светлое дерево',
    light: 'солнечный день, тёплый ключевой свет, мягкие цветные рефлексы',
    mood: 'жизнерадостное интерьерное кино, смелая палитра',
    accents: 'цветные подушки, графический постер, крупные растения'
  },
  {
    key: 'scandinavian', catalogStyle: 'scandinavian', name: 'Тёплый скандинавский минимализм',
    keys: ['скандин', 'тёпл', 'светл', 'минимал', 'зелён', 'уют'],
    materials: 'белёный дуб, лён, керамика, шерсть, матовая краска',
    light: 'мягкий рассеянный дневной свет, тёплые 3000K акценты',
    mood: 'спокойный уютный фильм о доме, воздух и тишина',
    accents: 'растения, керамика, плед, деревянная мебель простой формы'
  }
];

function normaliseSceneStyle(description) {
  var text = String(description || '').toLowerCase();
  for (var i = 0; i < SCENE_STYLES.length; i++) {
    for (var j = 0; j < SCENE_STYLES[i].keys.length; j++) {
      if (text.indexOf(SCENE_STYLES[i].keys[j]) !== -1) return SCENE_STYLES[i];
    }
  }
  return {
    key: 'cinematic', catalogStyle: 'loft', name: 'Кинематографичный интерьер',
    materials: 'натуральные текстуры, матовые поверхности, выразительный текстиль',
    light: 'сбалансированный ключевой свет, мягкий fill light, тёплые акценты',
    mood: 'атмосфера интерактивного кино, глубокая светотень',
    accents: 'авторский декор, живые растения, ткани и керамика'
  };
}

var SCENE_ROOM_LABELS = {
  living: 'Гостиная', bedroom: 'Спальня', kitchen: 'Кухня',
  office: 'Кабинет', bathroom: 'Ванная'
};
var SCENE_WALL_LABELS = {
  north: 'северной', east: 'восточной', south: 'южной', west: 'западной'
};
var SCENE_WALL_KEYS = ['north', 'east', 'south', 'west'];
var SCENE_PALETTE = {
  neon: ['#20264a', '#ff4fa3', '#4fe3ff', '#2a1f42'],
  hermitage: ['#efe4d2', '#8c3b3f', '#d8b065', '#9c7046'],
  dopamine: ['#fff0dc', '#ff9f68', '#69c6b3', '#ffd45c'],
  scandinavian: ['#f1ebdf', '#c8a06c', '#a8b5a0', '#ded5c7'],
  cinematic: ['#e9e3d5', '#b4684a', '#a8b5a0', '#c8a06c']
};

function sceneNumber(value, fallback, min, max) {
  var parsed = Number(String(value == null ? '' : value).replace(',', '.'));
  if (!isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/* Один сид на генерацию: раскладка меняется между запросами, но остаётся
 * воспроизводимой внутри задачи (seed сохраняется в арт-дирекшне). */
function makeSceneRandom(seed) {
  var text = String(seed == null ? '' : seed);
  var hash = 2166136261;
  for (var i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return function () {
    hash = (hash + 0x6d2b79f5) >>> 0;
    var t = hash;
    t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
    t ^= (t + Math.imul(t ^ (t >>> 7), t | 61)) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleScene(list, rand) {
  var out = list.slice();
  for (var i = out.length - 1; i > 0; i--) {
    var j = Math.floor(rand() * (i + 1));
    var tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function sceneWallLength(spec, wall) {
  return wall === 'north' || wall === 'south' ? spec.length : spec.width;
}

function normaliseSceneRoom(raw) {
  raw = raw || {};
  var spec = {
    roomType: SCENE_ROOM_LABELS[raw.roomType] ? raw.roomType : 'living',
    length: sceneNumber(raw.length, 5, 1.5, 20),
    width: sceneNumber(raw.width, 4, 1.5, 20),
    height: sceneNumber(raw.height, 2.7, 2, 6),
    door: {},
    window: {}
  };
  var doorWall = SCENE_WALL_LABELS[raw.door && raw.door.wall] ? raw.door.wall : 'south';
  var doorLen = sceneWallLength(spec, doorWall);
  var doorWidth = sceneNumber(raw.door && raw.door.width, 0.9, 0.6, Math.min(1.5, doorLen - 0.2));
  spec.door = {
    wall: doorWall,
    offset: sceneNumber(raw.door && raw.door.offset, Math.max(0, (doorLen - doorWidth) / 2), 0, doorLen - doorWidth),
    width: doorWidth,
    height: sceneNumber(raw.door && raw.door.height, 2.1, 1.8, Math.min(2.4, spec.height - 0.05)),
    bottom: 0
  };
  var windowWall = SCENE_WALL_LABELS[raw.window && raw.window.wall] ? raw.window.wall : 'north';
  var windowLen = sceneWallLength(spec, windowWall);
  var windowWidth = sceneNumber(raw.window && raw.window.width, 1.8, 0.5, Math.min(3.5, windowLen - 0.2));
  var windowHeight = sceneNumber(raw.window && raw.window.height, 1.4, 0.6, Math.min(2.4, spec.height - 0.5));
  spec.window = {
    enabled: raw.window ? raw.window.enabled !== false : true,
    wall: windowWall,
    offset: sceneNumber(raw.window && raw.window.offset, Math.max(0, (windowLen - windowWidth) / 2), 0, windowLen - windowWidth),
    width: windowWidth,
    height: windowHeight,
    sill: sceneNumber(raw.window && raw.window.sill, 0.8, 0.2, Math.max(0.2, spec.height - windowHeight - 0.1))
  };
  spec.area = Math.round(spec.length * spec.width * 10) / 10;
  spec.volume = Math.round(spec.length * spec.width * spec.height * 10) / 10;
  return spec;
}

function validateSceneRoom(spec) {
  if (!spec) return 'Заполните параметры комнаты';
  if (spec.length < 1.5 || spec.width < 1.5 || spec.height < 2) return 'Размеры комнаты слишком малы';
  if (spec.length > 20 || spec.width > 20 || spec.height > 6) return 'Размеры комнаты слишком велики';
  if (spec.door.offset + spec.door.width > sceneWallLength(spec, spec.door.wall) + 0.001) return 'Дверь выходит за пределы стены';
  if (spec.door.height > spec.height - 0.05) return 'Дверь выше комнаты';
  if (!spec.window.enabled) return '';
  if (spec.window.offset + spec.window.width > sceneWallLength(spec, spec.window.wall) + 0.001) return 'Окно выходит за пределы стены';
  if (spec.window.sill + spec.window.height > spec.height - 0.05) return 'Окно выходит за пределы стены по высоте';
  if (spec.door.wall === spec.window.wall &&
      spec.door.offset < spec.window.offset + spec.window.width &&
      spec.window.offset < spec.door.offset + spec.door.width) {
    return 'Дверь и окно на одной стене пересекаются — измените отступы';
  }
  return '';
}

/* Расстановка предметов считается из размеров комнаты и проёмов: мебель не
 * попадает в дверь/окно, а крупные предметы масштабируются под площадь. */
function buildSceneLayout(spec, roomType, palette, rand) {
  var slots = [];
  var L = spec.length;
  var W = spec.width;
  rand = rand || makeSceneRandom('layout');

  function intervals(wall) {
    var list = [];
    if (spec.door.wall === wall) list.push({ start: spec.door.offset, end: spec.door.offset + spec.door.width });
    if (spec.window.enabled && spec.window.wall === wall) {
      list.push({ start: spec.window.offset, end: spec.window.offset + spec.window.width });
    }
    return list;
  }

  function hasConflict(wall, start, width) {
    return intervals(wall).some(function (opening) {
      return start < opening.end && opening.start < start + width;
    });
  }

  function freePosition(wall, desired, width) {
    var length = sceneWallLength(spec, wall);
    var maxStart = Math.max(0, length - width);
    var preferred = sceneNumber(desired + (rand() - 0.5) * Math.min(0.6, length * 0.1),
      maxStart / 2, 0, maxStart);
    if (!hasConflict(wall, preferred, width)) return { wall: wall, s: preferred };
    var candidates = [0, maxStart];
    intervals(wall).forEach(function (opening) {
      candidates.push(opening.end + 0.05, opening.start - width - 0.05);
    });
    var free = candidates.filter(function (value) {
      return value >= 0 && value <= maxStart && !hasConflict(wall, value, width);
    });
    if (free.length) {
      free.sort(function (a, b) { return Math.abs(a - preferred) - Math.abs(b - preferred); });
      return { wall: wall, s: free[0] };
    }
    return { wall: wall, s: sceneNumber(0, 0, 0, maxStart) };
  }

  function chooseWall(preferredWalls, along, width) {
    var walls = shuffleScene(preferredWalls, rand);
    var fraction = sceneNumber(along + 0.5 + (rand() - 0.5) * 0.5, 0.5, 0.1, 0.9);
    var fallback = null;
    for (var i = 0; i < walls.length; i++) {
      var wall = walls[i];
      if (width > sceneWallLength(spec, wall) - 0.1) continue;
      var position = freePosition(wall, fraction * sceneWallLength(spec, wall), width);
      if (!hasConflict(position.wall, position.s, width)) return position;
      if (!fallback) fallback = position;
    }
    return fallback || freePosition(walls[0], 0, width);
  }

  /* `rot` задаёт поворот в системе RoomPlacement: локальная задняя сторона
   * мебели смотрит в -Z. Тогда спинка дивана действительно у стены. */
  function wallPosition(wall, s, depth) {
    if (wall === 'north') return { x: -L / 2 + s, z: -W / 2 + depth, rot: 0 };
    if (wall === 'south') return { x: -L / 2 + s, z: W / 2 - depth, rot: Math.PI };
    if (wall === 'west') return { x: -L / 2 + depth, z: -W / 2 + s, rot: -Math.PI / 2 };
    return { x: L / 2 - depth, z: -W / 2 + s, rot: Math.PI / 2 };
  }

  function add(slot) {
    if (slot.x != null) {
      slot.x = sceneNumber(slot.x, 0, -L / 2 + slot.w / 2 + 0.05, L / 2 - slot.w / 2 - 0.05);
      slot.z = sceneNumber(slot.z, 0, -W / 2 + slot.d / 2 + 0.05, W / 2 - slot.d / 2 - 0.05);
    }
    slot.color = palette[(slots.length + 1 + Math.floor(rand() * palette.length)) % palette.length];
    slots.push(slot);
  }

  function onWall(kind, label, keywords, walls, width, depth, height, along, y) {
    var position = chooseWall(walls, along, width);
    var point = wallPosition(position.wall, position.s, depth);
    add({
      kind: kind, label: label, keywords: keywords, wall: position.wall, s: position.s,
      x: point.x, z: point.z, rot: point.rot, w: width, d: depth, h: height,
      y: y || 0
    });
  }

  function center(kind, label, keywords, xFrac, zFrac, width, depth, height) {
    var jx = sceneNumber(xFrac + (rand() - 0.5) * 0.16, 0, -0.45, 0.45);
    var jz = sceneNumber(zFrac + (rand() - 0.5) * 0.16, 0, -0.45, 0.45);
    add({
      kind: kind, label: label, keywords: keywords,
      x: jx * L, z: jz * W, rot: 0, w: width, d: depth, h: height
    });
  }

  function panel(kind, label, keywords, walls, width, height, y) {
    var position = chooseWall(walls, 0, width);
    add({
      kind: kind, label: label, keywords: keywords, wall: position.wall, s: position.s,
      width: width, height: height, y: y
    });
  }

  function ceiling(kind, label, keywords, xFrac, zFrac, width, depth, height) {
    var jx = sceneNumber(xFrac + (rand() - 0.5) * 0.3, 0, -0.4, 0.4);
    var jz = sceneNumber(zFrac + (rand() - 0.5) * 0.3, 0, -0.4, 0.4);
    add({
      kind: kind, label: label, keywords: keywords,
      x: jx * L, z: jz * W, rot: 0, w: width, d: depth, h: height,
      y: spec.height - height / 2 - 0.05, mount: 'ceiling'
    });
  }

  var sofaW = Math.min(2.2, Math.max(1.2, L * 0.5));
  var bedW = Math.min(1.7, Math.max(1.2, L * 0.45));
  var tableW = Math.min(1.2, Math.max(0.7, L * 0.3));
  var decorW = Math.min(0.85, Math.max(0.45, L * 0.2));
  var rugW = Math.min(2.6, Math.max(1.2, L * 0.65));
  var rugD = Math.min(1.8, Math.max(0.9, W * 0.5));

  center('surface-floor', 'Отделка пола', ['ламинат', 'плитк', 'керамогранит', 'напольн', 'пол'],
    0.3, -0.3, Math.min(1.6, L * 0.35), Math.min(1.2, W * 0.32), 0.02);
  panel('surface-wall', 'Отделка стен', ['обо', 'краск', 'стен', 'флизелин'],
    ['north', 'west', 'east', 'south'], Math.min(1.2, L * 0.3), 1.8, 1.35);

  if (roomType === 'bedroom') {
    onWall('bed', 'Кровать', ['кровать', 'bed'], ['north', 'west', 'east', 'south'], bedW, 2, 0.55, 0);
    onWall('wardrobe', 'Шкаф или комод', ['шкаф', 'комод', 'тумб'], ['west', 'east', 'north', 'south'],
      Math.min(1.7, Math.max(0.8, W * 0.45)), 0.55, 2.05, 0.25);
    center('table', 'Тумба у кровати', ['тумб', 'стол'], 0.3, -0.2, 0.5, 0.45, 0.55);
    panel('mirror', 'Зеркало', ['зеркал'], ['east', 'west', 'south'], 0.8, 1.2, 1.55);
    center('lamp', 'Настольная лампа', ['лампа', 'светильник'], -0.32, -0.2, 0.32, 0.32, 0.45);
    panel('artwork', 'Картина', ['картин', 'постер', 'рамк'], ['north', 'south', 'west', 'east'], 1.0, 0.7, 1.65);
    center('vase', 'Ваза', ['ваза', 'цвет'], 0.3, -0.2, 0.3, 0.3, 0.35);
    onWall('dresser', 'Комод', ['комод'], ['west', 'east', 'south'], 0.9, 0.45, 0.9, 0.7);
    center('pillow', 'Подушка', ['подушк'], -0.16, 0.12, 0.5, 0.5, 0.16);
    center('throw', 'Плед', ['плед', 'покрывал'], 0.05, 0.32, 1.2, 0.7, 0.08);
    panel('curtain', 'Штора', ['штор'], ['north', 'west', 'east', 'south'], 1.6, 1.9, 1.35);
    onWall('shelf', 'Полка', ['полк'], ['west', 'east', 'south', 'north'], 0.8, 0.25, 0.06, 0.5, 1.7);
    ceiling('lamp-ceiling', 'Потолочный светильник', ['светильник', 'лампа'], 0, 0, 0.5, 0.5, 0.15);
  } else if (roomType === 'kitchen') {
    center('table', 'Обеденный стол', ['стол', 'обеден'], 0, 0.05, Math.min(1.6, L * 0.42), 0.9, 0.76);
    center('chair', 'Стул', ['стул', 'chair'], 0.25, 0.3, 0.46, 0.46, 0.9);
    onWall('wardrobe', 'Кухонный шкаф', ['шкаф', 'тумб', 'комод'], ['north', 'west', 'east', 'south'],
      Math.min(2.0, L * 0.5), 0.55, 1.9, 0);
    center('lamp', 'Подвесной светильник', ['светильник', 'люстр', 'лампа'], 0, 0.05, 0.5, 0.5, 1.9);
    center('vase', 'Ваза на столе', ['ваза', 'цвет'], -0.12, 0.05, 0.3, 0.3, 0.35);
    panel('artwork', 'Картина', ['картин', 'постер'], ['west', 'east', 'south', 'north'], 0.9, 0.65, 1.6);
    center('plant', 'Растение', ['растен', 'цвет'], -0.33, 0.28, 0.42, 0.42, 0.75);
    center('chair', 'Второй стул', ['стул'], -0.25, 0.3, 0.46, 0.46, 0.9);
    center('jug', 'Кувшин', ['кувшин'], -0.15, -0.12, 0.16, 0.16, 0.25);
    center('bowl', 'Миска', ['миск'], 0.15, -0.12, 0.25, 0.25, 0.12);
    center('tray', 'Поднос', ['поднос'], 0, -0.25, 0.24, 0.24, 0.04);
    ceiling('lamp-pendant', 'Подвесной светильник', ['подвесн', 'светильник'], 0, 0, 0.5, 0.5, 0.5);
  } else if (roomType === 'office') {
    onWall('table', 'Письменный стол', ['стол', 'письмен'], ['north', 'west', 'east', 'south'],
      Math.min(1.6, L * 0.45), 0.7, 0.76, 0);
    center('chair', 'Кресло', ['стул', 'кресло'], 0, 0.18, 0.5, 0.5, 1.0);
    onWall('wardrobe', 'Стеллаж', ['полк', 'шкаф', 'стеллаж'], ['west', 'east', 'north', 'south'],
      Math.min(1.5, W * 0.45), 0.4, 2.0, 0.2);
    center('lamp', 'Настольная лампа', ['лампа', 'светильник'], -0.15, -0.05, 0.3, 0.3, 0.45);
    panel('artwork', 'Картина', ['картин', 'постер'], ['north', 'south', 'west', 'east'], 1.0, 0.7, 1.6);
    center('vase', 'Ваза', ['ваза'], 0.12, -0.05, 0.28, 0.28, 0.3);
    center('plant', 'Растение', ['растен', 'цвет'], 0.32, 0.3, 0.42, 0.42, 0.75);
    onWall('shelf', 'Настенная полка', ['полк'], ['west', 'east', 'north', 'south'], 0.9, 0.25, 0.06, 0.4, 1.75);
    panel('clock', 'Настенные часы', ['часы'], ['north', 'south', 'east', 'west'], 0.4, 0.4, 1.85);
    onWall('console', 'Консоль', ['консоль'], ['east', 'west', 'north', 'south'], 0.8, 0.3, 0.8, 0.7);
    center('tray', 'Органайзер', ['поднос', 'органайзер'], 0.2, -0.2, 0.24, 0.24, 0.04);
  } else if (roomType === 'bathroom') {
    onWall('table', 'Тумба с раковиной', ['тумб', 'раковин', 'стол'], ['north', 'east', 'west', 'south'],
      Math.min(1.1, L * 0.4), 0.5, 0.85, 0);
    panel('mirror', 'Зеркало', ['зеркал'], ['north', 'east', 'west', 'south'], 0.75, 1.0, 1.65);
    onWall('wardrobe', 'Полка', ['полк', 'шкаф'], ['west', 'east', 'south', 'north'], 0.7, 0.3, 1.5, 0.3);
    center('lamp', 'Светильник', ['светильник', 'лампа'], 0, -0.1, 0.34, 0.34, 1.8);
    center('vase', 'Декор', ['ваза', 'декор', 'цвет'], 0.1, -0.1, 0.28, 0.28, 0.3);
    center('plant', 'Растение', ['растен', 'цвет'], -0.3, 0.25, 0.36, 0.36, 0.6);
    center('dispenser', 'Дозатор', ['дозатор', 'мыло'], 0.25, -0.15, 0.1, 0.1, 0.2);
    center('basket', 'Корзина', ['корзин'], -0.32, -0.28, 0.28, 0.28, 0.25);
    panel('curtain', 'Штора', ['штор'], ['east', 'west', 'north', 'south'], 1.6, 1.9, 1.35);
    onWall('shelf', 'Полка', ['полк'], ['west', 'east', 'south', 'north'], 0.7, 0.25, 0.06, 0.65, 1.75);
  } else {
    center('rug', 'Ковёр', ['ковер', 'ковёр'], 0, 0.06, rugW, rugD, 0.025);
    onWall('sofa', 'Диван', ['диван', 'sofa'], ['south', 'west', 'east', 'north'], sofaW, 0.95, 0.82, 0);
    center('table', 'Журнальный стол', ['стол', 'журнал'], 0, 0.02, tableW, 0.7, 0.45);
    onWall('wardrobe', 'ТВ-тумба', ['тумб', 'шкаф', 'комод'], ['north', 'west', 'east', 'south'],
      Math.min(1.9, L * 0.5), 0.45, 0.55, 0);
    center('lamp', 'Торшер', ['торшер', 'лампа', 'светильник'], 0.34, 0.24, 0.36, 0.36, 1.55);
    center('vase', 'Ваза на столе', ['ваза', 'цвет'], -0.1, 0.02, decorW, decorW, 0.35);
    panel('artwork', 'Картина', ['картин', 'постер', 'рамк'], ['north', 'west', 'east', 'south'], 1.1, 0.75, 1.65);
    center('plant', 'Растение', ['растен', 'цвет'], -0.34, 0.26, 0.45, 0.45, 0.8);
    panel('clock', 'Настенные часы', ['часы'], ['north', 'south', 'east', 'west'], 0.4, 0.4, 1.85);
    center('pouf', 'Пуф', ['пуф'], 0.26, -0.28, 0.4, 0.4, 0.46);
    center('pillow', 'Декоративная подушка', ['подушк'], -0.12, 0.2, 0.5, 0.5, 0.16);
    center('candle', 'Свечи', ['свеч'], 0.14, -0.16, 0.12, 0.12, 0.25);
    center('bowl', 'Ваза или миска', ['миск', 'поднос', 'корзин'], 0.18, 0.16, 0.25, 0.25, 0.12);
    onWall('shelf', 'Настенная полка', ['полк'], ['north', 'east', 'west', 'south'], 0.8, 0.25, 0.06, 0.7, 1.75);
    ceiling('lamp-chandelier', 'Люстра', ['люстр', 'подвесн'], 0, 0, 0.7, 0.7, 0.5);
  }
  return slots;
}

function buildSceneArtDirection(body) {
  var description = String(body.description || '').trim();
  var roomSpec = normaliseSceneRoom(body.roomSpec || body.room || {});
  var roomType = SCENE_ROOM_LABELS[body.roomType] ? body.roomType : roomSpec.roomType;
  roomSpec.roomType = roomType;
  var profile = normaliseSceneStyle(description);
  var palette = Array.isArray(body.palette) && body.palette.length
    ? body.palette.slice(0, 6) : SCENE_PALETTE[profile.key].slice();
  var seed = String(body.seed || crypto.randomBytes(5).toString('hex'));
  var rand = makeSceneRandom(seed);
  var layout = buildSceneLayout(roomSpec, roomType, palette, rand);
  var fmt = function (value) { return Number(value).toFixed(2); };

  var unchanged = [
    'длина, ширина и высота комнаты: ' + fmt(roomSpec.length) + ' × ' + fmt(roomSpec.width) + ' × ' + fmt(roomSpec.height) + ' м',
    'положение двери: ' + SCENE_WALL_LABELS[roomSpec.door.wall] + ' стена, отступ ' + fmt(roomSpec.door.offset) + ' м',
    roomSpec.window.enabled
      ? 'положение окна: ' + SCENE_WALL_LABELS[roomSpec.window.wall] + ' стена, отступ ' + fmt(roomSpec.window.offset) + ' м'
      : 'окно отсутствует по заданию пользователя',
    'геометрически корректный план: площадь ' + fmt(roomSpec.area) + ' м², объём ' + fmt(roomSpec.volume) + ' м³',
    'тип помещения: ' + SCENE_ROOM_LABELS[roomType]
  ];

  var brief = [
    'Чертёж: ' + SCENE_ROOM_LABELS[roomType] + ' ' + fmt(roomSpec.length) + ' × ' + fmt(roomSpec.width) +
      ' × ' + fmt(roomSpec.height) + ' м, площадь ' + fmt(roomSpec.area) + ' м². Стены и потолок строятся строго по этим размерам.',
    'Дверь: ' + SCENE_WALL_LABELS[roomSpec.door.wall] + ' стена, отступ ' + fmt(roomSpec.door.offset) +
      ' м, проём ' + fmt(roomSpec.door.width) + ' × ' + fmt(roomSpec.door.height) + ' м; подход к двери остаётся свободным.',
    roomSpec.window.enabled
      ? 'Окно: ' + SCENE_WALL_LABELS[roomSpec.window.wall] + ' стена, отступ ' + fmt(roomSpec.window.offset) +
        ' м, ' + fmt(roomSpec.window.width) + ' × ' + fmt(roomSpec.window.height) + ' м, подоконник ' + fmt(roomSpec.window.sill) + ' м; свет падает из окна.'
      : 'Окно не задано: сцена строится на искусственном и тёплом акцентном освещении.',
    'Материалы и палитра: ' + profile.materials + (palette.length ? '; опорные цвета ' + palette.join(', ') : '') + '.',
    'Идея и атмосфера: ' + profile.light + '; ' + profile.mood + '; ' + profile.accents +
      (description ? '. Пожелание пользователя: «' + description + '»' : '') + '.'
  ];

  var positivePrompt = [
    'Create a physically correct 3D architectural visualization and walkthrough of one rectangular room.',
    'Exact room dimensions: ' + fmt(roomSpec.length) + ' m length x ' + fmt(roomSpec.width) + ' m width x ' + fmt(roomSpec.height) + ' m height. Keep all walls, floor and ceiling proportions.',
    'Door: ' + SCENE_WALL_LABELS[roomSpec.door.wall] + ' wall, offset ' + fmt(roomSpec.door.offset) + ' m, size ' +
      fmt(roomSpec.door.width) + ' x ' + fmt(roomSpec.door.height) + ' m.',
    roomSpec.window.enabled
      ? 'Window: ' + SCENE_WALL_LABELS[roomSpec.window.wall] + ' wall, offset ' + fmt(roomSpec.window.offset) + ' m, size ' +
        fmt(roomSpec.window.width) + ' x ' + fmt(roomSpec.window.height) + ' m, sill ' + fmt(roomSpec.window.sill) + ' m.'
      : 'No window in this room.',
    'Room type: ' + SCENE_ROOM_LABELS[roomType] + '. User vision: ' + (description || 'functional comfortable interior') + '.',
    'Art direction: ' + profile.name + '. Materials: ' + profile.materials + '. Lighting: ' + profile.light + '. Accents: ' + profile.accents + '.',
    'Realistic PBR materials, soft shadows, believable scale, furniture placed according to the blueprint, no people.'
  ].join(' ');

  var negativePrompt = [
    'changed room dimensions, moved walls, changed ceiling height',
    'moved door or window, missing door, missing window, blocked doorway',
    'flat image, 2D plan instead of 3D, wrong proportions, impossible perspective',
    'cartoon, illustration, blurry, noisy, distorted furniture, watermark, text, UI, people'
  ].join(', ');

  return {
    brief: brief,
    positivePrompt: positivePrompt,
    negativePrompt: negativePrompt,
    unchangedElements: unchanged,
    styleKey: profile.key,
    styleName: profile.name,
    catalogStyle: profile.catalogStyle,
    palette: palette,
    description: description,
    roomSpec: roomSpec,
    roomType: roomType,
    seed: seed,
    layout: layout,
    generationMode: happyEnabled() ? 'happyoyster-text-to-world' : 'local-blueprint-3d',
    providerAvailable: happyEnabled() || !!process.env.SCENE_PROVIDER_URL
  };
}

/* Арт-дирекшн получает конкретные товары Лемана ПРО вместе с их 3D-описаниями.
 * Эти же описания уходят в prompt нейросети и в локальный 3D-просмотр. */
function attachSceneModels(art, callback) {
  getActiveCatalog(function (error, catalog) {
    if (error || !catalog) return callback(null, art);
    var products = allProducts(catalog.products);
    var rand = makeSceneRandom(String(art.seed || '') + ':products');
    /* Релевантность остаётся главной, но равнозначные товары выбираются
     * по-разному для каждой генерации. */
    var scored = shuffleScene(recommend(products, {
      palette: art.palette || [],
      style: art.catalogStyle || '',
      room: art.roomType || '',
      category: 'all',
      decorOnly: false,
      onlyNew: false,
      chosenIds: []
    }).slice(0, 48), rand);
    var used = Object.create(null);
    var assigned = [];

    (art.layout || []).forEach(function (slot) {
      var allowed = Product3D.compatibleKinds(slot.kind);
      /* Настенный товар можно ставить только в настенный слот. У мебели
       * `wall` означает лишь положение у стены, пол всё равно остаётся опорой. */
      var wallMount = slot.mount === 'wall' ||
        (!!slot.wall && /artwork|mirror|clock|frame|curtain|surface-wall|shelf/i.test(String(slot.kind || '')));
      var best = null;
      var bestScore = -Infinity;
      scored.forEach(function (item) {
        if (used[item.product.id]) return;
        var model = item.product.model3d || Product3D.classify(item.product);
        var score = item.score * 0.2 + rand() * 4;
        if (allowed.indexOf(model.kind) >= 0) score += 35;
        else if (model.kind && model.kind !== 'box') score -= 18;
        if (slot.mount === 'ceiling' && model.mount === 'ceiling') score += 10;
        if (slot.mount === 'ceiling' && model.mount !== 'ceiling') score -= 25;
        if (wallMount && model.mount === 'wall') score += 8;
        if (wallMount && model.mount !== 'wall') score -= 20;
        if (!wallMount && model.mount === 'wall') score -= 30;
        if (score > bestScore) { best = item.product; bestScore = score; }
      });
      if (!best) return;

      used[best.id] = true;
      var model3d = best.model3d || Product3D.classify(best);
      slot.product = {
        id: best.id, name: best.name, image: best.image, price: best.price,
        url: best.url, category: best.category, source: best.source,
        description: best.description, model3d: model3d
      };
      if (allowed.indexOf(model3d.kind) >= 0) {
        Product3D.fitSlot(slot, model3d, art.roomSpec);
      } else {
        /* В демо-каталоге нет всех категорий: не даём чужому товару
         * перезаписать габариты и опору слота (иначе мебель «парит»). */
        var shape = Object.assign({}, model3d, {
          kind: slot.kind || model3d.kind,
          w: slot.w || model3d.w, d: slot.d || model3d.d, h: slot.h || model3d.h,
          mount: slot.mount || (model3d.mount === 'wall' && wallMount ? 'wall' : 'floor')
        });
        Product3D.fitSlot(slot, shape, art.roomSpec);
        if (slot.model3d) {
          slot.model3d.catalogKind = model3d.kind;
          slot.model3d.asset = model3d.asset;
          slot.model3d.image = model3d.image;
          slot.model3d.color = slot.color || model3d.color;
        }
      }
      assigned.push(slot);
    });

    // Серверная проверка размещения (ограничения/пересечения/проёмы) — отдельный модуль.
    var placement = RoomPlacement && RoomPlacement.placeScene
      ? RoomPlacement.placeScene(assigned,
          art.roomSpec || { length: 5, width: 4, height: 2.7, door: { wall: 'south', offset: 0.4, width: 0.9 }, window: { enabled: false } },
          { seed: String(art.seed || '') + ':placement' })
      : { slots: assigned, placed: assigned, unplaced: [], validation: { ok: true, issues: [] } };
    art.layout = (placement.slots || assigned).map(function (slot) {
      // не отдаём внутренние поля
      var clean = Object.assign({}, slot);
      delete clean._placement;
      delete clean._order;
      delete clean._wallLocked;
      return clean;
    });
    art.placement = {
      placedCount: (placement.placed || []).length,
      unplacedCount: (placement.unplaced || []).length,
      unplaced: (placement.unplaced || []).map(function (s) { return { id: s.id, kind: s.kind, reason: s._placement && s._placement.reason }; }),
      validation: placement.validation || null
    };
    var placedAssigned = (placement.slots || assigned).filter(function (s) { return s.product && (!s._placement || s._placement.ok !== false); });
    /* Каждый товар, который реально попадает в комнату, получает отдельный
     * GLB от Lux3D. Задачи ставятся в фон, ответ генерации сцены не ждёт. */
    placedAssigned.forEach(function (slot) {
      Lux3D.decorateModel(slot.model3d, slot.product);
      Lux3D.decorateModel(slot.product.model3d, slot.product);
    });
    art.productIds = placedAssigned.map(function (slot) { return slot.product.id; });
    art.models = placedAssigned.map(function (slot) { return slot.model3d; });
    /* Контракты 3D-сцены: позиции/повороты/масштабы и манифест GLB/PBR.
     * Клиент может пересобрать сцену без повторного подбора товаров. */
    art.roomSpec = art.roomSpec || { length: 5, width: 4, height: 2.7 };
    art.sceneContracts = SceneContracts.build(art, {
      slots: art.layout,
      products: placedAssigned.map(function (slot) { return slot.product; })
    });
    Lux3D.enqueueProducts(placedAssigned.map(function (slot) { return slot.product; }));
    if (assigned.length) {
      var objects = assigned.slice(0, 14).map(function (slot) {
        var model = slot.model3d || {};
        var width = Number(model.w || slot.w || slot.width || 0.5).toFixed(2);
        var depth = Number(model.kind === 'surface-wall' || model.kind === 'artwork' ||
          model.kind === 'mirror' ? model.h || slot.height || 0.7 : model.d || slot.d || 0.5).toFixed(2);
        return Product3D.label(model.kind) + ' ' + width + 'x' + depth + 'm «' +
          String(slot.product.name).slice(0, 48) + '»';
      });
      art.positivePrompt += ' Use these exact real Лемана ПРО catalog 3D objects with real dimensions: ' +
        objects.join('; ') + '.';
    }
    return callback(null, art);
  });
}

function sceneJobLog(job, stage, message, level) {
  var entry = {
    stage: stage,
    message: message,
    level: level || 'info',
    time: new Date().toISOString()
  };
  job.logs.push(entry);
  job.stages.push(entry);
  console.log('[scene] ' + job.id + ' [' + stage + '] ' + message);
}

/* ---------- HappyOyster: серверная часть 3D/360-сцены ----------
 * Первичный ключ остаётся на сервере. Браузер получает только короткоживущий
 * temporary API key и одноразовый ticket для входа в уже готовый world.
 */

function happyConfig() {
  var workspace = process.env.HAPPYOYSTER_WORKSPACE_ID || '';
  var region = process.env.HAPPYOYSTER_REGION || 'ap-southeast-1';
  return {
    key: process.env.DASHSCOPE_API_KEY || process.env.HAPPYOYSTER_API_KEY || '',
    workspace: workspace,
    host: process.env.HAPPYOYSTER_API_HOST || (workspace ? workspace + '.' + region + '.maas.aliyuncs.com' : ''),
    model: process.env.HAPPYOYSTER_MODEL || 'happyoyster-1.0-directing',
    resolution: process.env.HAPPYOYSTER_RESOLUTION || '720p',
    layout: process.env.HAPPYOYSTER_LAYOUT || 'Stable',
    narrative: process.env.HAPPYOYSTER_NARRATIVE || 'Calm'
  };
}

function happyEnabled() {
  var config = happyConfig();
  return !!(config.key && config.host && /^sk-/.test(config.key));
}

function happyApiPath(suffix) {
  return '/api/v2/apps/happyoyster-1.0-directing/openapi/v1/' + suffix;
}

function happyRequest(method, requestPath, payload, callback) {
  var config = happyConfig();
  if (!config.key || !config.host) {
    return callback(new Error('HappyOyster не настроен: нужны DASHSCOPE_API_KEY и HAPPYOYSTER_WORKSPACE_ID'));
  }
  var body = payload == null ? null : JSON.stringify(payload);
  var headers = {
    'Authorization': 'Bearer ' + config.key,
    'Accept': 'application/json'
  };
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(body, 'utf8');
  }
  var options = {
    hostname: config.host,
    port: 443,
    path: requestPath,
    method: method,
    headers: headers,
    timeout: 30000
  };
  var request = https.request(options, function (response) {
    var chunks = '';
    response.setEncoding('utf8');
    response.on('data', function (chunk) { chunks += chunk; });
    response.on('end', function () {
      var parsed = null;
      try { parsed = JSON.parse(chunks); } catch (e) {
        return callback(new Error('HappyOyster вернул некорректный JSON: ' + chunks.slice(0, 160)));
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        return callback(new Error('HappyOyster HTTP ' + response.statusCode + ': ' + (parsed.message || parsed.error || '')));
      }
      return callback(null, parsed);
    });
  });
  request.on('timeout', function () { request.destroy(new Error('Таймаут запроса к HappyOyster')); });
  request.on('error', callback);
  if (body) request.write(body, 'utf8');
  request.end();
}

function happyData(response) {
  if (!response || response.code !== 0 || !response.data) {
    return { error: new Error((response && response.message) || 'HappyOyster отклонил запрос') };
  }
  return { data: response.data };
}

function buildHappyPrompt(artDirection) {
  var prompt = String(artDirection && artDirection.positivePrompt || '').trim();
  var layout = (artDirection && artDirection.layout) || [];
  if (layout.length) {
    var items = layout.slice(0, 14).map(function (slot) {
      var model = slot.model3d || {};
      var width = Number(model.w || slot.w || slot.width || 0.6) || 0.6;
      var depth = Number(model.d || slot.d || slot.height || 0.5) || 0.5;
      return (model.label || Product3D.label(slot.kind)) + ' ' + width.toFixed(2) + 'x' + depth.toFixed(2) + 'm';
    });
    prompt += ' Place real catalog 3D objects with these footprints: ' + items.join('; ') + '.';
  }
  var negative = String(artDirection && artDirection.negativePrompt || '').trim();
  if (negative) prompt += ' Avoid: ' + negative;
  return prompt.slice(0, 2000);
}

function parseHappyImage(dataUrl) {
  var match = /^data:image\/(jpe?g|png|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ''));
  if (!match) return null;
  var buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length >= 6 * 1024 * 1024) return null;
  return dataUrl;
}

function startHappyJob(job, callback) {
  if (!happyEnabled()) {
    job.provider = 'local';
    job.providerStatus = 'unavailable';
    sceneJobLog(job, 'generation', 'HappyOyster не настроен — строим локальную 3D-сцену по чертежу');
    return callback(null, false);
  }
  var config = happyConfig();
  var payload = {
    async: true,
    creationModel: 'simple',
    eventStyle: 'normal',
    prompt: buildHappyPrompt(job.artDirection),
    resolution: config.resolution,
    layout: config.layout,
    narrative: config.narrative
  };
  happyRequest('POST', happyApiPath('worlds'), payload, function (error, response) {
    var result = error ? { error: error } : happyData(response);
    if (result.error) {
      job.provider = 'local';
      job.providerStatus = 'unavailable';
      job.fallbackReason = result.error.message;
      sceneJobLog(job, 'generation', 'HappyOyster недоступен: ' + result.error.message + ' — локальная 3D-сцена', 'warn');
      return callback(null, false);
    }
    job.provider = 'happyoyster';
    job.worldId = result.data.encryptedWorldId;
    job.providerStatus = result.data.status || 'generating';
    job.firstFrame = result.data.firstFrame || null;
    job.status = job.providerStatus === 'ready' ? 'ready' : 'generating';
    job.result = job.status === 'ready' ? {
      kind: 'happyoyster', worldId: job.worldId, firstFrame: job.firstFrame
    } : null;
    sceneJobLog(job, 'generation', 'HappyOyster создал world ' + job.worldId + ', статус ' + job.providerStatus +
      '; использован текст чертежа без фото');
    if (job.status === 'ready') sceneJobLog(job, 'ready', '3D-мир HappyOyster готов');
    return callback(null, true);
  });
}

function refreshHappyJob(job, callback) {
  if (job.provider !== 'happyoyster' || !job.worldId || job.providerStatus !== 'generating') return callback();
  if (Date.now() - new Date(job.lastProviderPoll || 0).getTime() < 3000) return callback();
  job.lastProviderPoll = new Date().toISOString();
  var requestPath = happyApiPath('worlds/build-status') + '?encryptedWorldId=' + encodeURIComponent(job.worldId);
  happyRequest('GET', requestPath, null, function (error, response) {
    var result = error ? { error: error } : happyData(response);
    if (result.error) {
      sceneJobLog(job, 'generation', 'Опрос HappyOyster: ' + result.error.message, 'warn');
      return callback();
    }
    var previous = job.providerStatus;
    job.providerStatus = result.data.status || previous;
    job.firstFrame = result.data.firstFrame || job.firstFrame;
    job.updatedAt = new Date().toISOString();
    if (job.providerStatus !== previous) {
      sceneJobLog(job, 'generation', 'HappyOyster: ' + previous + ' → ' + job.providerStatus);
    }
    if (job.providerStatus === 'ready') {
      job.status = 'ready';
      job.result = {
        kind: 'happyoyster',
        worldId: job.worldId,
        firstFrame: job.firstFrame,
        name: result.data.name || ''
      };
      sceneJobLog(job, 'ready', '3D-мир HappyOyster готов, можно открывать 3D-просмотр');
    } else if (job.providerStatus === 'failed') {
      job.status = 'error';
      sceneJobLog(job, 'error', 'HappyOyster не смог построить сцену', 'error');
    }
    return callback();
  });
}

function issueHappySession(job, callback) {
  if (job.provider !== 'happyoyster' || job.providerStatus !== 'ready' || !job.worldId) {
    return callback(new Error('3D-мир HappyOyster ещё не готов'));
  }
  var config = happyConfig();
  var credentialPath = happyApiPath('worlds/get-travel-credential');
  var tokenPath = '/api/v1/tokens?expire_in_seconds=1800';
  happyRequest('POST', credentialPath, { encryptedWorldId: job.worldId }, function (credentialError, credentialResponse) {
    var credentialResult = credentialError ? { error: credentialError } : happyData(credentialResponse);
    if (credentialResult.error) return callback(credentialResult.error);
    happyRequest('POST', tokenPath, null, function (tokenError, tokenResponse) {
      if (tokenError) return callback(tokenError);
      if (!tokenResponse || !tokenResponse.token) return callback(new Error('HappyOyster не выдал temporary API key'));
      return callback(null, {
        ticket: credentialResult.data.ticket,
        token: tokenResponse.token,
        apiHost: config.host,
        model: config.model,
        expiresIn: credentialResult.data.expiresIn || 1800,
        encryptedWorldId: job.worldId,
        firstFrame: job.firstFrame || null
      });
    });
  });
}

function handleScene(req, res, pathname, body) {
  if (pathname === '/api/scene/brief' && req.method === 'POST') {
    var user = requireUser(req, res);
    if (!user) return true;
    var description = String(body.description || '').trim();
    var roomSpec = normaliseSceneRoom(body.roomSpec);
    var roomError = validateSceneRoom(roomSpec);
    if (!description) {
      sendJson(res, 400, { ok: false, error: 'Добавьте текстовое описание желаемого результата' });
      return true;
    }
    if (roomError) {
      sendJson(res, 400, { ok: false, error: roomError });
      return true;
    }
    var art = buildSceneArtDirection({
      description: description, roomSpec: roomSpec,
      roomType: body.roomType, palette: body.palette, seed: body.seed
    });
    attachSceneModels(art, function (error, enriched) {
      var result = error ? art : enriched;
      console.log('[scene] art-direction для пользователя ' + user.id + ': ' + result.styleName +
        ', 3D-моделей: ' + ((result.models || []).length));
      return sendJson(res, 200, { ok: true, artDirection: result });
    });
    return true;
  }

  if (pathname === '/api/scene/jobs' && req.method === 'POST') {
    var jobUser = requireUser(req, res);
    if (!jobUser) return true;
    var jobDescription = String(body.description || '').trim();
    var jobRoom = normaliseSceneRoom(body.roomSpec);
    var jobRoomError = validateSceneRoom(jobRoom);
    if (!jobDescription) {
      return sendJson(res, 400, { ok: false, error: 'Добавьте текстовое описание желаемого результата' });
    }
    if (jobRoomError) {
      return sendJson(res, 400, { ok: false, error: jobRoomError });
    }
    var jobArt = buildSceneArtDirection({
      description: jobDescription, roomSpec: jobRoom,
      roomType: body.roomType, palette: body.palette, seed: body.seed
    });
    attachSceneModels(jobArt, function (error, enrichedArt) {
      var art = error ? jobArt : enrichedArt;
      var job = {
        id: uid('scene'),
        userId: jobUser.id,
        status: 'queued',
        provider: 'local',
        providerStatus: 'unavailable',
        description: jobDescription,
        roomSpec: jobRoom,
        artDirection: art,
        logs: [],
        stages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      sceneJobs[job.id] = job;
      sceneJobLog(job, 'queued', 'Чертёж принят: ' + jobRoom.length.toFixed(2) + '×' +
        jobRoom.width.toFixed(2) + '×' + jobRoom.height.toFixed(2) + ' м, арт-дирекшн сформирован; товаров в сцене: ' +
        ((art.models || []).length));
      return startHappyJob(job, function () {
        sendJson(res, 201, {
          ok: true,
          jobId: job.id,
          artDirection: art,
          provider: job.provider,
          providerStatus: job.providerStatus
        });
      });
    });
    return true;
  }

  var jobMatch = pathname.match(/^\/api\/scene\/jobs\/([^/]+)$/);
  if (jobMatch && req.method === 'GET') {
    var readUser = requireUser(req, res);
    if (!readUser) return true;
    var existing = sceneJobs[decodeURIComponent(jobMatch[1])];
    if (!existing || existing.userId !== readUser.id) {
      return sendJson(res, 404, { ok: false, error: 'Задача не найдена' });
    }
    refreshHappyJob(existing, function () {
      sendJson(res, 200, { ok: true, job: existing });
    });
    return true;
  }

  var contractMatch = pathname.match(/^\/api\/scene\/contracts\/([^/]+)$/);
  if (contractMatch && req.method === 'GET') {
    var contractUser = requireUser(req, res);
    if (!contractUser) return true;
    var contractJob = sceneJobs[decodeURIComponent(contractMatch[1])];
    if (!contractJob || contractJob.userId !== contractUser.id) {
      return sendJson(res, 404, { ok: false, error: 'Задача не найдена' });
    }
    var contracts = contractJob.artDirection && contractJob.artDirection.sceneContracts
      ? contractJob.artDirection.sceneContracts
      : SceneContracts.build(contractJob.artDirection || {}, {});
    return sendJson(res, 200, {
      ok: true,
      jobId: contractJob.id,
      layout_scene_graph: contracts.layout_scene_graph || null,
      asset_manifest: contracts.asset_manifest || null,
      scene: contracts.scene || null
    });
  }

  var sessionMatch = pathname.match(/^\/api\/scene\/jobs\/([^/]+)\/session$/);
  if (sessionMatch && req.method === 'POST') {
    var sessionUser = requireUser(req, res);
    if (!sessionUser) return true;
    var sessionJob = sceneJobs[decodeURIComponent(sessionMatch[1])];
    if (!sessionJob || sessionJob.userId !== sessionUser.id) {
      return sendJson(res, 404, { ok: false, error: 'Задача не найдена' });
    }
    issueHappySession(sessionJob, function (error, session) {
      if (error) return sendJson(res, 400, { ok: false, error: error.message });
      sceneJobLog(sessionJob, 'viewer', 'Выданы временные учётные данные HappyOyster для 3D-просмотра');
      return sendJson(res, 200, { ok: true, session: session });
    });
    return true;
  }

  var completeMatch = pathname.match(/^\/api\/scene\/jobs\/([^/]+)\/complete$/);
  if (completeMatch && req.method === 'POST') {
    var completeUser = requireUser(req, res);
    if (!completeUser) return true;
    var completeJob = sceneJobs[decodeURIComponent(completeMatch[1])];
    if (!completeJob || completeJob.userId !== completeUser.id) {
      return sendJson(res, 404, { ok: false, error: 'Задача не найдена' });
    }
    var validation = body.validation || {};
    completeJob.validation = validation;
    completeJob.result = body.result || null;
    completeJob.updatedAt = new Date().toISOString();
    var fatal = body.status === 'error' || validation.fatal === true;
    if (fatal) {
      completeJob.status = 'error';
      sceneJobLog(completeJob, 'error', body.error || 'Результат не прошёл валидацию: ' + (validation.reason || 'неизвестная ошибка'), 'error');
    } else {
      completeJob.status = 'ready';
      var warn = (validation.unplaced && validation.unplaced.length) ? (', не размещено=' + validation.unplaced.length) : '';
      sceneJobLog(completeJob, 'ready', '3D-сцена принята: геометрия=' + validation.geometryOk +
        ', проёмы=' + validation.openingsOk + ', предметов=' + (validation.objects || 0) + warn);
    }
    // ok:true — предупреждения размещения не считаем фатальной ошибкой генерации.
    return sendJson(res, 200, { ok: true, job: completeJob });
  }

  if (pathname.indexOf('/api/scene/') === 0) {
    return sendJson(res, 404, { ok: false, error: 'Scene API метод не найден' });
  }
  return null;
}

function handleApi(req, res, pathname, body, query) {
  var authResult = handleAuth(req, res, pathname, body);
  if (authResult !== null) return;

  if (handleProjects(req, res, pathname, body, query) !== null) return;
  if (handleCatalog(req, res, pathname, body, query) !== null) return;
  if (handlePlugins(req, res, pathname, body) !== null) return;
  if (handleSupport(req, res, pathname, body) !== null) return;
  if (handleRecommendations(req, res, pathname, body, query) !== null) return;
  if (handleScene(req, res, pathname, body) !== null) return;
  if (pathname === '/api/lux3d/status' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, lux3d: Lux3D.status() });
  }
  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
  }
  sendJson(res, 404, { ok: false, error: 'Метод API не найден' });
}

/* ---------- Статика и экспорт ---------- */

function serveStatic(res, pathname) {
  var relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  var filePath = path.resolve(PUBLIC_DIR, relative);
  if (filePath.indexOf(PUBLIC_DIR) !== 0) return sendText(res, 403, 'Forbidden');
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, '404.html');
    if (!fs.existsSync(filePath)) return sendText(res, 404, 'Страница не найдена');
  }
  var ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

function handleExport(req, res, pathname) {
  var match = pathname.match(/^\/export\/([^/]+)$/);
  if (!match) return false;
  var user = requireUser(req, res);
  if (!user) return true;
  var project = findProject(decodeURIComponent(match[1]));
  if (!canAccessProject(user, project)) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<h1>Проект не найден</h1>');
  }
  withProducts(req, res, function (catalog, products) {
    return sendText(res, 200, exportHtml(project, products), 'text/html; charset=utf-8');
  });
  return true;
}

/* ---------- Запуск ---------- */

loadEnvFile();
config.token = process.env.LEMANAPRO_B2B_TOKEN || config.token;
config.base = (process.env.LEMANAPRO_B2B_BASE || config.base).replace(/\/+$/, '');
config.regionId = process.env.LEMANAPRO_REGION_ID || config.regionId;
config.pageSize = Math.min(1500, Math.max(1, Number(process.env.LEMANAPRO_PAGE_SIZE) || config.pageSize));
config.pages = Math.min(20, Math.max(1, Number(process.env.LEMANAPRO_PAGES) || config.pages));

loadState();
Lux3D.init({ dataDir: DATA_DIR });
catalogCache = loadCache();
if (config.token && (!catalogCache || Date.now() - new Date(catalogCache.fetchedAt).getTime() > config.cacheTtl)) {
  refreshCatalog(function (err, catalog) {
    console.log(err ? ('Ошибка подключения к Лемана ПРО: ' + err.message) : ('Каталог Лемана ПРО: ' + catalog.message));
  });
}

var server = http.createServer(function (req, res) {
  var parsed = url.parse(req.url, true);
  var pathname = decodeURIComponent(parsed.pathname || '/');

  var assetMatch = pathname.match(/^\/api\/assets\/lux3d\/([^/]+)$/);
  if (assetMatch) return Lux3D.serveAsset(res, decodeURIComponent(assetMatch[1]));

  if (pathname.indexOf('/api/') === 0) {
    return readBody(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: err.message });
      try {
        handleApi(req, res, pathname, body || {}, parsed.query || {});
      } catch (e) {
        console.error(e);
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Внутренняя ошибка сервера' });
      }
    });
  }

  if (pathname.indexOf('/export/') === 0) {
    return handleExport(req, res, pathname);
  }

  return serveStatic(res, pathname);
});

server.listen(PORT, function () {
  console.log('DecorMatch запущен: http://localhost:' + PORT);
  console.log(config.token ? 'Интеграция с Лемана ПРО B2B API включена' : 'Демо-режим каталога (токен не задан)');
  console.log(happyEnabled()
    ? 'HappyOyster подключён: ' + happyConfig().host
    : 'HappyOyster не настроен — 3D-сцена строится локально по чертежу комнаты');
  console.log(Lux3D.enabled()
    ? 'Lux3D подключён (' + Lux3D.status().region + '): GLB-ассеты товаров генерируются автоматически'
    : 'Lux3D не настроен — в 3D-комнате используется локальная геометрия по габаритам каталога');
  console.log('Демо-аккаунты: пользователь user@decormatch.ru / user123');
  console.log('              администратор admin@decormatch.ru / admin123');
  console.log('              разработчик developer@decormatch.ru / dev123');
});
