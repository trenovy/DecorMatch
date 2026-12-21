'use strict';

/* DecorMatch — серверный адаптер Lux3D OpenAPI.
 * Каждый товар, попавший в 3D-комнату, получает настоящий GLB-ассет,
 * сгенерированный Lux3D из фотографии карточки Лемана ПРО. Ключ остаётся
 * только на сервере; в браузер уходит локальный URL готового файла.
 * Модуль написан без внешних зависимостей и работает на Node.js 6+.
 */

var http = require('http');
var https = require('https');
var fs = require('fs');
var path = require('path');
var url = require('url');
var crypto = require('crypto');

var assetsDir = null;
var cacheFile = null;
var state = Object.create(null);
var refs = Object.create(null);
var waiters = Object.create(null);
var queue = [];
var running = Object.create(null);
var active = 0;
var initialised = false;

var TERMINAL = { ready: true, error: true, skipped: true };

function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

function config() {
  var env = process.env;
  var region = String(env.LUX3D_REGION || 'intl').toLowerCase();
  if (region !== 'cn') region = 'intl';

  var key = String(env.LUX3D_API_KEY || '').trim();
  if (!key && region === 'intl') key = String(env.LUX3D_API_KEY_INTL || '').trim();
  if (!key && region === 'cn') key = String(env.LUX3D_API_KEY_CN || '').trim();
  if (!key) key = String(env.LUX3D_API_KEY_INTL || env.LUX3D_API_KEY_CN || '').trim();

  var base = String(env.LUX3D_BASE_URL || (region === 'intl' ? 'https://api.aholo.ai' : 'https://api.aholo.cn')).trim();
  base = base.replace(/\/+$/, '');
  if (region === 'intl' && base.slice(-7) !== '/global') base += '/global';

  var faceCount = Number(env.LUX3D_FACE_COUNT) || 12000;
  faceCount = clamp(Math.round(faceCount), 10000, 300000);

  var pollInterval = Number(env.LUX3D_POLL_INTERVAL) || 8;
  pollInterval = clamp(pollInterval, 1, 60);

  var maxAttempts = Number(env.LUX3D_MAX_POLL_ATTEMPTS) || 90;
  maxAttempts = clamp(Math.round(maxAttempts), 1, 240);

  var timeout = Number(env.LUX3D_TIMEOUT) || 30;
  timeout = clamp(Math.round(timeout), 5, 120);

  return {
    key: key,
    region: region,
    baseUrl: base,
    version: env.LUX3D_VERSION === 'G1' ? 'G1' : 'G1-Turbo',
    faceCount: faceCount,
    pollInterval: pollInterval,
    maxAttempts: maxAttempts,
    timeout: timeout,
    concurrency: clamp(Number(env.LUX3D_CONCURRENCY) || 1, 1, 4),
    textFallback: String(env.LUX3D_TEXT_FALLBACK || 'true').toLowerCase() !== 'false',
    pbr: String(env.LUX3D_ENABLE_PBR || env.LUX3D_PBR || 'true').toLowerCase() !== 'false',
    aiPredictSize: String(env.LUX3D_AI_PREDICT_SIZE || 'true').toLowerCase() !== 'false',
    publicBase: String(env.LUX3D_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '')
  };
}

function enabled() { return !!config().key; }

function safeError(value) {
  var message = value && value.message ? String(value.message) : String(value || '');
  var key = config().key;
  if (key) message = message.split(key).join('[REDACTED]');
  return message.slice(0, 600);
}

/* Минимальный разбор GLB на сервере: только то, что нужно для манифеста
 * (полигоны, габариты) и для пост-масштабирования под каталог. */
function decodeGlbText(bytes) { return new Buffer(bytes).toString('utf8'); }

function glbChunks(buffer) {
  if (!buffer || buffer.byteLength < 20) return null;
  var view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67) return null;
  var total = Math.min(view.getUint32(8, true), buffer.byteLength);
  var offset = 12;
  var result = { json: null, bin: null };
  while (offset + 8 <= total) {
    var length = view.getUint32(offset, true);
    var type = view.getUint32(offset + 4, true);
    var start = offset + 8;
    if (start + length > total) break;
    if (type === 0x4e4f534a) {
      try { result.json = JSON.parse(decodeGlbText(new Uint8Array(buffer, start, length))); }
      catch (e) { return null; }
    } else if (type === 0x004e4942) {
      result.bin = { offset: start, length: length };
    }
    offset = start + length;
  }
  return result.json && result.bin ? result : null;
}

function accessorCount(gltf, index) {
  var accessor = gltf.accessors && gltf.accessors[index];
  return accessor ? Math.max(0, Number(accessor.count) || 0) : 0;
}

function glbTriangleCount(gltf) {
  var count = 0;
  (gltf.meshes || []).forEach(function (mesh) {
    (mesh.primitives || []).forEach(function (primitive) {
      if (primitive.mode != null && primitive.mode !== 4) return;
      var indexed = accessorCount(gltf, primitive.indices);
      var positions = accessorCount(gltf, primitive.attributes && primitive.attributes.POSITION);
      count += Math.floor((indexed || positions) / 3);
    });
  });
  return count;
}

function glbBounds(gltf) {
  var min = { x: Infinity, y: Infinity, z: Infinity };
  var max = { x: -Infinity, y: -Infinity, z: -Infinity };
  (gltf.meshes || []).forEach(function (mesh) {
    (mesh.primitives || []).forEach(function (primitive) {
      var accessor = gltf.accessors && gltf.accessors[primitive.attributes && primitive.attributes.POSITION];
      if (!accessor || !accessor.min || !accessor.max || accessor.min.length < 3 || accessor.max.length < 3) return;
      for (var axis = 0; axis < 3; axis++) {
        min[['x', 'y', 'z'][axis]] = Math.min(min[['x', 'y', 'z'][axis]], Number(accessor.min[axis]));
        max[['x', 'y', 'z'][axis]] = Math.max(max[['x', 'y', 'z'][axis]], Number(accessor.max[axis]));
      }
    });
  });
  if (!isFinite(min.x) || !isFinite(min.y) || !isFinite(min.z) ||
      !isFinite(max.x) || !isFinite(max.y) || !isFinite(max.z)) return null;
  return { min: min, max: max };
}

/* Добавляем корневой узел с масштабом и центрированием — исходные VERTEX-
 * данные не трогаем, поэтому PBR-атрибуты и индексы остаются валидными. */
function normalizeGlbSize(buffer, dims, info) {
  if (!info || !info.json || !info.bin || !dims) return null;
  var bounds = glbBounds(info.json);
  if (!bounds) return null;
  var size = {
    x: bounds.max.x - bounds.min.x,
    y: bounds.max.y - bounds.min.y,
    z: bounds.max.z - bounds.min.z
  };
  var target = {
    x: Number(dims.width), y: Number(dims.height), z: Number(dims.depth)
  };
  if (!isFinite(size.x) || !isFinite(size.y) || !isFinite(size.z) ||
      size.x <= 0 || size.y <= 0 || size.z <= 0 ||
      !isFinite(target.x) || !isFinite(target.y) || !isFinite(target.z) ||
      target.x <= 0 || target.y <= 0 || target.z <= 0) return null;

  var scale = {
    x: target.x / size.x, y: target.y / size.y, z: target.z / size.z
  };
  var gltf = JSON.parse(JSON.stringify(info.json));
  gltf.nodes = gltf.nodes || [];
  gltf.scenes = gltf.scenes || [{ nodes: [] }];
  var sceneIndex = Number(gltf.scene) || 0;
  var scene = gltf.scenes[sceneIndex] || gltf.scenes[0];
  var roots = (scene.nodes || []).slice();
  if (!roots.length) return null;
  var rootIndex = gltf.nodes.length;
  gltf.nodes.push({
    name: 'DecorMatch catalog dimensions',
    children: roots,
    translation: [
      -((bounds.min.x + bounds.max.x) / 2) * scale.x,
      -bounds.min.y * scale.y,
      -((bounds.min.z + bounds.max.z) / 2) * scale.z
    ],
    scale: [scale.x, scale.y, scale.z]
  });
  scene.nodes = [rootIndex];

  var text = JSON.stringify(gltf);
  while (text.length % 4) text += ' ';
  var jsonBuffer = new Buffer(text, 'utf8');
  var binBuffer = new Buffer(buffer.slice(info.bin.offset, info.bin.offset + info.bin.length));
  var total = 12 + 8 + jsonBuffer.length + 8 + binBuffer.length;
  var out = new Buffer(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBuffer.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuffer.copy(out, 20);
  var binHeader = 20 + jsonBuffer.length;
  out.writeUInt32LE(binBuffer.length, binHeader);
  out.writeUInt32LE(0x004e4942, binHeader + 4);
  binBuffer.copy(out, binHeader + 8);
  return out;
}

function ensureDir(dir) {
  if (fs.existsSync(dir)) return;
  var parent = path.dirname(dir);
  if (parent && parent !== dir) ensureDir(parent);
  fs.mkdirSync(dir);
}

function init(options) {
  options = options || {};
  var dataDir = options.dataDir || path.join(__dirname, 'data');
  assetsDir = options.assetsDir || path.join(dataDir, 'lux3d-assets');
  cacheFile = options.cacheFile || path.join(dataDir, 'lux3d-assets.json');
  ensureDir(assetsDir);
  load();
  initialised = true;
}

function load() {
  state = Object.create(null);
  if (!cacheFile || !fs.existsSync(cacheFile)) return;
  try {
    var parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    var items = parsed && parsed.items ? parsed.items : {};
    Object.keys(items).forEach(function (key) {
      if (!/^[a-f0-9]{40}$/.test(key)) return;
      var entry = items[key] || {};
      entry.key = key;
      if (entry.status === 'ready') {
        var file = entry.asset && entry.asset.file ? entry.asset.file : (key + '.glb');
        if (!fs.existsSync(path.join(assetsDir, path.basename(file)))) {
          entry.status = 'error';
          entry.error = 'GLB-файл отсутствует';
          delete entry.asset;
        } else {
          entry.asset.file = path.basename(file);
          entry.asset.url = '/api/assets/lux3d/' + entry.asset.file;
        }
      } else if (entry.status === 'queued' || entry.status === 'running') {
        entry.status = 'error';
        entry.error = 'Генерация прервана перезапуском сервера';
      }
      state[key] = entry;
    });
  } catch (e) {
    console.error('[lux3d] не удалось прочитать кэш ассетов: ' + e.message);
  }
}

function save() {
  if (!cacheFile) return;
  var items = Object.create(null);
  Object.keys(state).forEach(function (key) {
    var copy = {};
    Object.keys(state[key]).forEach(function (name) {
      if (name.charAt(0) !== '_') copy[name] = state[key][name];
    });
    items[key] = copy;
  });
  try {
    fs.writeFileSync(cacheFile, JSON.stringify({ version: 1, items: items }, null, 2));
  } catch (e) {
    console.error('[lux3d] не удалось сохранить кэш ассетов: ' + e.message);
  }
}

function publicImageUrl(image) {
  var value = String(image || '').trim();
  if (/^https?:\/\//i.test(value)) return value;
  var cfg = config();
  if (cfg.publicBase && value.charAt(0) === '/') return cfg.publicBase + value;
  return '';
}

function keyFor(product) {
  if (!product || !product.id) return '';
  var seed = JSON.stringify([
    String(product.id || ''),
    publicImageUrl(product.image) || String(product.image || ''),
    String(product.name || '')
  ]);
  return crypto.createHash('sha1').update(seed).digest('hex');
}

function assetInfo(entry) {
  if (!entry) return null;
  var info = {
    provider: 'lux3d',
    status: entry.status,
    taskId: entry.taskId || '',
    sourceMode: entry.sourceMode || 'image',
    sourceImage: entry.image || '',
    version: entry.version || '',
    faceCount: entry.faceCount || 0,
    pbr: entry.pbr !== false,
    aiPredictSize: entry.aiPredictSize !== false,
    polygons: entry.polygons || 0,
    dimensions_m: entry.dimensions_m || null,
    normalized: !!entry.normalized,
    generatedAt: entry.generatedAt || '',
    error: entry.error || '',
    reason: entry.reason || ''
  };
  if (entry.asset) {
    info.url = entry.asset.url || '';
    info.size = entry.asset.size || 0;
    info.mimeType = 'model/gltf-binary';
  }
  return info;
}

function syncRefs(entry) {
  var list = refs[entry.key] || [];
  var info = assetInfo(entry);
  list.forEach(function (model) {
    if (model) model.asset = JSON.parse(JSON.stringify(info));
  });
}

function notify(entry) {
  syncRefs(entry);
  var list = (waiters[entry.key] || []).slice();
  delete waiters[entry.key];
  list.forEach(function (callback) {
    try { callback(); } catch (e) { console.error('[lux3d] callback: ' + e.message); }
  });
}

function decorateModel(model, product) {
  if (!model) return model;
  var key = keyFor(product);
  if (!key) return model;
  if (!refs[key]) refs[key] = [];
  if (refs[key].indexOf(model) < 0) refs[key].push(model);
  var entry = state[key];
  if (!entry) return model;
  model.asset = JSON.parse(JSON.stringify(assetInfo(entry)));
  return model;
}

function decorateProduct(product) {
  if (!product) return product;
  if (product.model3d) decorateModel(product.model3d, product);
  return product;
}

function isSurface(product) {
  var kind = ((product && product.model3d && product.model3d.kind) || '').toLowerCase();
  return kind === 'surface-wall' || kind === 'surface-floor';
}

function enqueue(product, callback) {
  var done = function () { if (callback) callback(); };
  if (!enabled() || !product) return done();

  var cfg = config();
  var image = publicImageUrl(product.image);
  var kind = ((product.model3d && product.model3d.kind) || '').toLowerCase();

  if (kind === 'surface-wall' || kind === 'surface-floor') {
    return done();
  }

  var key = keyFor(product);
  if (!key || key.length !== 40) return done();

  var entry = state[key];
  if (entry && TERMINAL[entry.status]) {
    decorateModel(product.model3d, product);
    return done();
  }

  if (!entry) {
    entry = {
      key: key,
      productId: String(product.id || ''),
      name: String(product.name || ''),
      description: String(product.description || ''),
      image: image,
      sourceMode: image || !cfg.textFallback ? 'image' : 'text',
      status: 'queued',
      taskId: '',
      error: '',
      generatedAt: '',
      updatedAt: new Date().toISOString(),
      pbr: cfg.pbr,
      aiPredictSize: cfg.aiPredictSize,
      polygons: 0,
      normalized: false,
      dimensions_m: product.model3d ? {
        width: Number(product.model3d.w) || 0,
        depth: Number(product.model3d.d) || 0,
        height: Number(product.model3d.h) || 0
      } : null
    };
    state[key] = entry;
    queue.push(key);
    save();
  }

  if (callback) {
    if (!waiters[key]) waiters[key] = [];
    waiters[key].push(callback);
  }
  decorateModel(product.model3d, product);
  pump();
}

function enqueueProducts(products, callback) {
  var list = Array.isArray(products) ? products : [];
  var unique = [];
  var seen = Object.create(null);
  list.forEach(function (product) {
    var key = keyFor(product);
    if (!key || seen[key]) return;
    seen[key] = true;
    unique.push(product);
  });

  if (!unique.length || !enabled()) { if (callback) callback(); return; }

  var remaining = unique.length;
  var finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    if (callback) callback();
  }
  unique.forEach(function (product) {
    enqueue(product, function () {
      remaining--;
      if (remaining <= 0) finish();
    });
  });
}

function parseTaskId(value) {
  if (value == null) return '';
  if (typeof value === 'object') return value.taskId || value.taskid || value.id || '';
  return String(value);
}

function requestUrl(target, method, headers, body, callback, redirects) {
  var parsed = url.parse(target);
  var transport = parsed.protocol === 'http:' ? http : https;
  var options = {
    hostname: parsed.hostname,
    port: parsed.port || undefined,
    path: parsed.path || '/',
    method: method,
    headers: headers || {}
  };
  var timeout = config().timeout * 1000;
  var finished = false;
  var chunks = [];
  var size = 0;

  var req = transport.request(options, function (res) {
    var status = res.statusCode || 0;
    var location = res.headers && res.headers.location;
    if (status >= 300 && status < 400 && location && (redirects || 0) < 4) {
      res.resume();
      var next = url.resolve(target, location);
      return requestUrl(next, method, headers, body, callback, (redirects || 0) + 1);
    }
    res.on('data', function (chunk) {
      size += chunk.length;
      if (size > 100 * 1024 * 1024) {
        res.destroy();
        if (!finished) { finished = true; callback(new Error('Ответ Lux3D слишком большой')); }
        return;
      }
      chunks.push(chunk);
    });
    res.on('end', function () {
      if (finished) return;
      finished = true;
      callback(null, { status: status, headers: res.headers || {}, body: Buffer.concat(chunks) });
    });
  });
  req.setTimeout(timeout, function () {
    if (finished) return;
    finished = true;
    req.abort();
    callback(new Error('Таймаут запроса к Lux3D'));
  });
  req.on('error', function (error) {
    if (finished) return;
    finished = true;
    callback(error);
  });
  if (body) req.write(body);
  req.end();
}

function apiRequest(method, requestPath, payload, callback) {
  var cfg = config();
  var target = requestPath.indexOf('http') === 0 ? requestPath : (cfg.baseUrl + requestPath);
  var body = payload == null ? null : JSON.stringify(payload);
  var headers = {
    Accept: 'application/json',
    Authorization: cfg.key
  };
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  requestUrl(target, method, headers, body, function (error, response) {
    if (error) return callback(error);
    var text = response.body.toString('utf8');
    var data = null;
    try { data = JSON.parse(text); } catch (e) {
      return callback(new Error('Lux3D вернул некорректный JSON (HTTP ' + response.status + ')'));
    }
    if (response.status < 200 || response.status >= 300) {
      return callback(new Error('Lux3D HTTP ' + response.status + ': ' + (data.m || '')));
    }
    if (data.c != null && String(data.c) !== '0') {
      return callback(new Error('Lux3D: ' + (data.m || ('код ' + data.c))));
    }
    return callback(null, data);
  });
}

function buildPayload(entry) {
  var cfg = config();
  var payload = {
    version: cfg.version,
    faceCount: cfg.faceCount,
    outputFormat: ['glb'],
    enablePbr: cfg.pbr,
    aiPredictSize: cfg.aiPredictSize
  };
  if (entry.sourceMode === 'text') {
    payload.prompt = ('3D model of ' + String(entry.name || 'interior décor item') +
      '. ' + String(entry.description || '')).slice(0, 800);
    payload.style = 'photorealistic';
  } else {
    payload.imgs = [entry.image];
  }
  return payload;
}

function pump() {
  if (!initialised || !enabled()) return;
  var cfg = config();
  while (active < cfg.concurrency && queue.length) {
    var key = queue.shift();
    var entry = state[key];
    if (!entry || TERMINAL[entry.status] || running[key]) continue;
    running[key] = true;
    active++;
    entry.status = 'running';
    entry.updatedAt = new Date().toISOString();
    save();
    syncRefs(entry);
    startTask(entry);
  }
}

function release(entry) {
  if (!running[entry.key]) return;
  delete running[entry.key];
  active = Math.max(0, active - 1);
  pump();
}

function finishEntry(entry, status, error) {
  entry.status = status;
  if (error) entry.error = safeError(error);
  entry.updatedAt = new Date().toISOString();
  save();
  notify(entry);
  release(entry);
}

function startTask(entry) {
  var requestPath = entry.sourceMode === 'text'
    ? '/lux3d/v1/generate/text-to-3d/task/create'
    : '/lux3d/v1/generate/img-to-3d/task/create';
  console.log('[lux3d] создаём задачу для «' + entry.name + '» (' + entry.sourceMode + ')');
  apiRequest('POST', requestPath, buildPayload(entry), function (error, response) {
    if (error) return finishEntry(entry, 'error', error);
    var taskId = parseTaskId(response && response.d);
    if (!taskId) return finishEntry(entry, 'error', 'Lux3D не вернул taskId');
    var cfg = config();
    entry.taskId = String(taskId);
    entry.version = cfg.version;
    entry.faceCount = cfg.faceCount;
    entry.pbr = cfg.pbr;
    entry.aiPredictSize = cfg.aiPredictSize;
    save();
    syncRefs(entry);
    pollTask(entry, 0);
  });
}

function pollTask(entry, attempt) {
  var cfg = config();
  if (attempt >= cfg.maxAttempts) {
    return finishEntry(entry, 'error', 'Lux3D не завершил задачу за отведённое время');
  }
  var requestPath = '/lux3d/v1/generate/task/get?taskid=' + encodeURIComponent(entry.taskId);
  apiRequest('GET', requestPath, null, function (error, response) {
    if (error) {
      entry.error = safeError(error);
      entry.updatedAt = new Date().toISOString();
      save();
      return retryPoll(entry, attempt);
    }
    var data = (response && response.d) || {};
    var status = Number(data.status);
    if (status === 3) return completeTask(entry, data);
    if (status === 4 || status === 6) {
      var detail = data.message || data.errorMessage || data.m || '';
      return finishEntry(entry, 'error', 'Lux3D task ' + status + (detail ? ': ' + detail : ''));
    }
    if (status !== 0 && status !== 1) {
      return finishEntry(entry, 'error', 'Неизвестный статус Lux3D: ' + status);
    }
    retryPoll(entry, attempt);
  });
}

function retryPoll(entry, attempt) {
  var delay = config().pollInterval * 1000;
  setTimeout(function () { pollTask(entry, attempt + 1); }, delay);
}

function outputUrls(data) {
  var urls = [];
  var outputs = Array.isArray(data.outputs) ? data.outputs : [];
  outputs.forEach(function (output) {
    var content = output && output.content;
    if (typeof content !== 'string') return;
    var value = content.trim();
    if (value.charAt(0) === '[') {
      try {
        var nested = JSON.parse(value);
        if (Array.isArray(nested)) {
          nested.forEach(function (item) { if (typeof item === 'string') urls.push(item); });
          return;
        }
      } catch (e) { /* обычная строка с URL */ }
    }
    urls.push(value);
  });
  return urls;
}

function isGlbUrl(value) {
  try {
    var pathname = url.parse(String(value)).pathname || '';
    return pathname.toLowerCase().slice(-4) === '.glb';
  } catch (e) { return false; }
}

function downloadBinary(target, callback, redirects) {
  var parsed = url.parse(target);
  var transport = parsed.protocol === 'http:' ? http : https;
  var cfg = config();
  var headers = { Accept: 'model/gltf-binary,application/octet-stream' };
  if (parsed.hostname === url.parse(cfg.baseUrl).hostname) headers.Authorization = cfg.key;
  var options = {
    hostname: parsed.hostname,
    port: parsed.port || undefined,
    path: parsed.path || '/',
    method: 'GET',
    headers: headers
  };
  var timeout = cfg.timeout * 1000;
  var finished = false;
  var chunks = [];
  var size = 0;
  var req = transport.request(options, function (res) {
    var status = res.statusCode || 0;
    var location = res.headers && res.headers.location;
    if (status >= 300 && status < 400 && location && (redirects || 0) < 5) {
      res.resume();
      return downloadBinary(url.resolve(target, location), callback, (redirects || 0) + 1);
    }
    if (status < 200 || status >= 300) {
      res.resume();
      if (!finished) { finished = true; callback(new Error('Загрузка GLB: HTTP ' + status)); }
      return;
    }
    res.on('data', function (chunk) {
      size += chunk.length;
      if (size > 100 * 1024 * 1024) {
        res.destroy();
        if (!finished) { finished = true; callback(new Error('GLB-файл слишком большой')); }
        return;
      }
      chunks.push(chunk);
    });
    res.on('end', function () {
      if (finished) return;
      finished = true;
      callback(null, Buffer.concat(chunks));
    });
  });
  req.setTimeout(timeout, function () {
    if (finished) return;
    finished = true;
    req.abort();
    callback(new Error('Таймаут загрузки GLB'));
  });
  req.on('error', function (error) {
    if (finished) return;
    finished = true;
    callback(error);
  });
  req.end();
}

function completeTask(entry, data) {
  var glbUrl = outputUrls(data).filter(isGlbUrl)[0] || '';
  if (!glbUrl) return finishEntry(entry, 'error', 'Lux3D не вернул GLB-файл');
  downloadBinary(glbUrl, function (error, buffer) {
    if (error) return finishEntry(entry, 'error', error);
    if (!buffer || buffer.length < 20 || buffer.readUInt32LE(0) !== 0x46546c67) {
      return finishEntry(entry, 'error', 'Lux3D вернул файл не в формате GLB');
    }
    var arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    var info = glbChunks(arrayBuffer);
    entry.polygons = info ? glbTriangleCount(info.json) : 0;
    entry.normalized = false;
    if (info && entry.dimensions_m) {
      var fitted = normalizeGlbSize(arrayBuffer, entry.dimensions_m, info);
      if (fitted) {
        buffer = fitted;
        entry.normalized = true;
      }
    }
    var file = entry.key + '.glb';
    try {
      fs.writeFileSync(path.join(assetsDir, file), buffer);
    } catch (e) {
      return finishEntry(entry, 'error', 'Не удалось сохранить GLB: ' + e.message);
    }
    entry.status = 'ready';
    entry.error = '';
    entry.generatedAt = new Date().toISOString();
    entry.asset = {
      file: file,
      url: '/api/assets/lux3d/' + file,
      size: buffer.length
    };
    console.log('[lux3d] готов ассет «' + entry.name + '» (' + Math.round(buffer.length / 1024) + ' КБ)');
    finishEntry(entry, 'ready', '');
  });
}

function status() {
  var cfg = config();
  var counts = { queued: 0, running: 0, ready: 0, error: 0, skipped: 0 };
  var assets = [];
  Object.keys(state).forEach(function (key) {
    var entry = state[key];
    if (counts[entry.status] == null) counts[entry.status] = 0;
    counts[entry.status]++;
    assets.push({
      productId: entry.productId,
      name: entry.name,
      status: entry.status,
      taskId: entry.taskId || '',
      url: entry.asset ? entry.asset.url : '',
      polygons: entry.polygons || 0,
      pbr: entry.pbr !== false,
      aiPredictSize: entry.aiPredictSize !== false,
      normalized: !!entry.normalized,
      error: entry.error || ''
    });
  });
  return {
    enabled: enabled(),
    initialised: initialised,
    region: cfg.region,
    baseUrl: cfg.baseUrl,
    version: cfg.version,
    faceCount: cfg.faceCount,
    pbr: cfg.pbr,
    aiPredictSize: cfg.aiPredictSize,
    concurrency: cfg.concurrency,
    queue: queue.length,
    active: active,
    total: assets.length,
    counts: counts,
    assets: assets
  };
}

function serveAsset(res, filename) {
  var name = path.basename(String(filename || ''));
  if (!/^[a-f0-9]{40}\.glb$/.test(name)) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ ok: false, error: 'Некорректный адрес ассета' }));
  }
  var file = path.join(assetsDir, name);
  if (!fs.existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ ok: false, error: 'Ассет не найден' }));
  }
  var stat = fs.statSync(file);
  res.writeHead(200, {
    'Content-Type': 'model/gltf-binary',
    'Content-Length': stat.size,
    'Cache-Control': 'public, max-age=86400'
  });
  return fs.createReadStream(file).pipe(res);
}

module.exports = {
  init: init,
  enabled: enabled,
  status: status,
  decorateProduct: decorateProduct,
  decorateModel: decorateModel,
  enqueueProducts: enqueueProducts,
  serveAsset: serveAsset
};
