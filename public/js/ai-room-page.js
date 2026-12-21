(function () {
  'use strict';

  window.__activeNav = 'ai-room';
  window.loadCurrentUser().then(function (user) {
    if (!user) {
      window.location.replace('/login.html?next=' + encodeURIComponent('/ai-room.html'));
    }
  });

  var sceneError = document.getElementById('scene-error');
  var roomError = document.getElementById('room-error');
  var roomType = document.getElementById('room-type');
  var promptInput = document.getElementById('ai-prompt');
  var analysisBox = document.getElementById('ai-analysis');
  var sceneBrief = document.getElementById('scene-brief');
  var scenePrompts = document.getElementById('scene-prompts');
  var sceneValidation = document.getElementById('scene-validation');
  var productsBox = document.getElementById('ai-products');
  var pending = document.getElementById('ai-pending');
  var resultBox = document.getElementById('ai-result');
  var immersive = document.getElementById('ai-immersive');
  var layer = document.getElementById('immersive-layer');
  var video = document.getElementById('happy-video');
  var immersiveBadge = document.getElementById('immersive-badge');
  var immersiveHint = document.getElementById('immersive-hint');
  var generateButton = document.getElementById('ai-generate');
  var blueprintCanvas = document.getElementById('blueprint-canvas');
  var previewContainer = document.getElementById('room-preview');
  var immersiveContainer = document.getElementById('room3d-container');

  var roomFields = ['room-type', 'room-length', 'room-width', 'room-height',
    'door-wall', 'door-offset', 'door-width', 'door-height',
    'window-wall', 'window-offset', 'window-width', 'window-height', 'window-sill'];

  var selectedIds = {};
  var lastProducts = {};
  var lastResult = null;
  var roomSpec = null;
  var artDirection = null;
  var slots = [];
  var currentJob = null;
  var pollTimer = 0;
  var previewViewer = null;
  var immersiveViewer = null;
  var happyTravel = null;
  var happyUnsubscribers = [];
  var generating = false;

  function escape(value) { return window.escapeHtml(value); }
  function showError(element, message) {
    element.textContent = message;
    element.classList.remove('hidden');
  }
  function hideError(element) { element.classList.add('hidden'); }

  function setStage(name, state, message) {
    var order = ['blueprint', 'analysis', 'generation', 'review', 'ready'];
    Array.prototype.forEach.call(document.querySelectorAll('#scene-stages .scene-stage'), function (chip) {
      chip.classList.remove('active', 'done', 'error');
      var stageName = chip.getAttribute('data-stage');
      if (order.indexOf(stageName) <= order.indexOf(name) && state !== 'error' && state !== 'active') {
        chip.classList.add('done');
      }
    });
    var current = document.querySelector('#scene-stages [data-stage="' + name + '"]');
    if (current) {
      current.classList.remove('done');
      current.classList.add(state === 'error' ? 'error' : state === 'active' ? 'active' : 'done');
    }
    if (message) document.getElementById('scene-status').textContent = message;
  }

  function resetStages() {
    Array.prototype.forEach.call(document.querySelectorAll('#scene-stages .scene-stage'), function (chip) {
      chip.classList.remove('active', 'done', 'error');
    });
  }

  /* ---------- Чертёж по параметрам комнаты ---------- */

  function readRoomSpec() {
    return {
      roomType: roomType.value,
      length: document.getElementById('room-length').value,
      width: document.getElementById('room-width').value,
      height: document.getElementById('room-height').value,
      door: {
        wall: document.getElementById('door-wall').value,
        offset: document.getElementById('door-offset').value,
        width: document.getElementById('door-width').value,
        height: document.getElementById('door-height').value
      },
      window: {
        enabled: document.getElementById('window-enabled').checked,
        wall: document.getElementById('window-wall').value,
        offset: document.getElementById('window-offset').value,
        width: document.getElementById('window-width').value,
        height: document.getElementById('window-height').value,
        sill: document.getElementById('window-sill').value
      }
    };
  }

  function refreshBlueprint() {
    roomSpec = window.RoomBlueprint.normalise(readRoomSpec());
    var error = window.RoomBlueprint.validate(roomSpec);
    document.getElementById('window-fields').style.opacity = roomSpec.window.enabled ? '1' : '0.5';
    Array.prototype.forEach.call(document.querySelectorAll('#window-fields input, #window-fields select'), function (field) {
      field.disabled = !roomSpec.window.enabled;
    });
    if (error) showError(roomError, error);
    else hideError(roomError);
    window.RoomBlueprint.draw(blueprintCanvas, roomSpec);
    return !error;
  }

  roomFields.forEach(function (id) {
    document.getElementById(id).addEventListener('input', refreshBlueprint);
    document.getElementById(id).addEventListener('change', refreshBlueprint);
  });
  document.getElementById('window-enabled').addEventListener('change', refreshBlueprint);
  window.addEventListener('resize', function () { if (roomSpec) window.RoomBlueprint.draw(blueprintCanvas, roomSpec); });

  Array.prototype.forEach.call(document.querySelectorAll('#ai-examples .chip-btn'), function (button) {
    button.addEventListener('click', function () { promptInput.value = button.textContent; });
  });

  /* ---------- Отчёт ---------- */

  function renderArtDirection(art) {
    artDirection = art;
    var bullets = (art.brief || []).map(function (line) {
      return '<li>' + escape(line) + '</li>';
    }).join('');
    analysisBox.innerHTML = '<div class="card panel"><span class="badge badge-blue">Арт-дирекшн</span>' +
      '<h3 class="mt-16">' + escape(art.styleName) + '</h3>' +
      '<ol class="brief-list">' + bullets + '</ol>' +
      '<div class="swatches mt-16">' + (art.palette || []).map(function (color) {
        return '<span class="swatch swatch-lg" style="background:' + escape(color) + '" title="' + escape(color) + '"></span>';
      }).join('') + '</div></div>';
    sceneBrief.innerHTML = '<strong class="small">5 правил арт-директора</strong><ol class="brief-list">' + bullets + '</ol>';
    scenePrompts.innerHTML =
      '<div class="prompt-block"><strong class="small">Positive prompt</strong><p>' + escape(art.positivePrompt) + '</p></div>' +
      '<div class="prompt-block"><strong class="small">Negative prompt</strong><p>' + escape(art.negativePrompt) + '</p></div>' +
      '<div class="prompt-block"><strong class="small">Не меняем без вашей просьбы</strong><ul>' +
      (art.unchangedElements || []).map(function (item) { return '<li>' + escape(item) + '</li>'; }).join('') + '</ul></div>';
  }

  function renderValidation(validation, provider) {
    var happy = provider === 'happyoyster';
    var spec = roomSpec || {};
    sceneValidation.innerHTML = '<strong class="small">Проверка результата</strong>' +
      '<div class="validation-grid mt-8">' +
      '<span class="badge ' + (happy ? 'badge-blue' : 'badge-green') + '">' +
      (happy ? 'HappyOyster · 3D' : 'Локальная 3D по чертежу') + '</span>' +
      '<span class="badge badge-green">' + (spec.length || 0).toFixed(2) + ' × ' + (spec.width || 0).toFixed(2) +
      ' × ' + (spec.height || 0).toFixed(2) + ' м</span>' +
      '<span class="badge ' + (validation.openingsOk === false ? 'badge-accent' : 'badge-green') + '">Проёмы сохранены</span>' +
      '<span class="badge ' + (validation.objects ? 'badge-green' : 'badge-accent') + '">Товаров в сцене: ' +
      (validation.objects || 0) + '</span>' +
      '</div>';
  }

  /* ---------- Подбор товаров и расстановка ---------- */

  function productText(product) {
    return [product.name, product.categoryName, product.material, product.colorName,
      product.description, (product.tags || []).join(' ')].join(' ').toLowerCase();
  }

  /* Все товары и генератор используют одинаковые 3D-описания из product-3d.js. */
  function modelFor(product) {
    if (!product) return {};
    if (!product.model3d && window.Product3D) return window.Product3D.classify(product);
    return product.model3d || {};
  }

  function compatibleKinds(kind) {
    return window.Product3D ? window.Product3D.compatibleKinds(kind) : [kind];
  }

  function fitSlotToProduct(slot, product) {
    var model = slot.model3d || modelFor(product);
    if (window.Product3D) return window.Product3D.fitSlot(slot, model, roomSpec);
    slot.model3d = Object.assign({}, model);
    return slot;
  }

  function placeSlotsSafely(slots, spec) {
    var L = spec.length;
    var W = spec.width;
    var placed = [];
    function wallLength(wall) { return wall === 'north' || wall === 'south' ? L : W; }
    function intervals(wall) {
      var list = [];
      if (spec.door && spec.door.wall === wall) list.push({ start: spec.door.offset - 0.15, end: spec.door.offset + spec.door.width + 0.15 });
      if (spec.window && spec.window.enabled && spec.window.wall === wall) list.push({ start: spec.window.offset - 0.08, end: spec.window.offset + spec.window.width + 0.08 });
      return list;
    }
    function blockedByOpening(wall, start, width) {
      return intervals(wall).some(function (o) { return start < o.end && o.start < start + width; });
    }
    function overlaps(a, b) {
      var pad = 0.1;
      return Math.abs(a.x - b.x) < (a.w / 2 + b.w / 2 + pad) && Math.abs(a.z - b.z) < (a.d / 2 + b.d / 2 + pad);
    }
    function inside(slot) {
      slot.x = Math.min(L / 2 - slot.w / 2 - 0.05, Math.max(-L / 2 + slot.w / 2 + 0.05, slot.x));
      slot.z = Math.min(W / 2 - slot.d / 2 - 0.05, Math.max(-W / 2 + slot.d / 2 + 0.05, slot.z));
    }
    function snapToWall(slot) {
      if (!slot.wall) return;
      var len = wallLength(slot.wall);
      var along = Math.min(slot.w, len - 0.1);
      if (slot.w > len - 0.1) slot.w = len - 0.1;
      var s = Number(slot.s);
      if (!isFinite(s)) s = len / 2 - along / 2;
      s = Math.min(len - along - 0.05, Math.max(0.05, s));
      if (blockedByOpening(slot.wall, s, along)) {
        for (var i = 0.05; i <= len - along - 0.05; i += 0.1) {
          if (!blockedByOpening(slot.wall, i, along)) { s = i; break; }
        }
      }
      slot.s = s;
      if (slot.wall === 'north') { slot.x = -L / 2 + s + along / 2; slot.z = -W / 2 + slot.d / 2; slot.rot = 0; }
      if (slot.wall === 'south') { slot.x = -L / 2 + s + along / 2; slot.z = W / 2 - slot.d / 2; slot.rot = Math.PI; }
      if (slot.wall === 'west') { slot.x = -L / 2 + slot.d / 2; slot.z = -W / 2 + s + along / 2; slot.rot = -Math.PI / 2; }
      if (slot.wall === 'east') { slot.x = L / 2 - slot.d / 2; slot.z = -W / 2 + s + along / 2; slot.rot = Math.PI / 2; }
      inside(slot);
    }
    function doorwayClear(slot) {
      if (!spec.door) return;
      var d = spec.door;
      var clear = 0.8;
      var cx = -wallLength(d.wall) / 2 + d.offset + d.width / 2;
      if (d.wall === 'south' && Math.abs(slot.x - cx) < d.width / 2 + slot.w / 2 + 0.1) slot.z = Math.min(slot.z, W / 2 - clear - slot.d / 2);
      if (d.wall === 'north' && Math.abs(slot.x - cx) < d.width / 2 + slot.w / 2 + 0.1) slot.z = Math.max(slot.z, -W / 2 + clear + slot.d / 2);
      if (d.wall === 'west' && Math.abs(slot.z - cx) < d.width / 2 + slot.d / 2 + 0.1) slot.x = Math.max(slot.x, -L / 2 + clear + slot.w / 2);
      if (d.wall === 'east' && Math.abs(slot.z - cx) < d.width / 2 + slot.d / 2 + 0.1) slot.x = Math.min(slot.x, L / 2 - clear - slot.w / 2);
    }

    slots.forEach(function (slot) {
      if (slot.mount === 'ceiling') {
        placed.push(slot);
        return;
      }
      if (slot.wall && slot.x == null) {
        if (slot.wall) {
          var len = wallLength(slot.wall);
          var width = Math.min(slot.width || 0.9, len - 0.2);
          slot.width = width;
          var s = Number(slot.s);
          if (!isFinite(s)) s = len / 2 - width / 2;
          s = Math.min(len - width - 0.05, Math.max(0.05, s));
          if (blockedByOpening(slot.wall, s, width)) {
            for (var i = 0.05; i <= len - width - 0.05; i += 0.1) {
              if (!blockedByOpening(slot.wall, i, width)) { s = i; break; }
            }
          }
          slot.s = s;
          if (spec.window && spec.window.enabled && spec.window.wall === slot.wall) {
            var winTop = spec.window.sill + spec.window.height;
            if ((slot.y - (slot.height || 0.7) / 2) < winTop + 0.08) slot.y = winTop + (slot.height || 0.7) / 2 + 0.1;
          }
          slot.y = Math.min(spec.height - (slot.height || 0.7) / 2 - 0.08, Math.max((slot.height || 0.7) / 2 + 0.2, slot.y || 1.55));
        }
        return;
      }

      if (slot.wall) snapToWall(slot);
      inside(slot);
      doorwayClear(slot);
      inside(slot);

      for (var attempt = 0; attempt < 22; attempt++) {
        var hit = placed.find(function (p) { return overlaps(slot, p); });
        if (!hit) break;
        var dx = slot.x - hit.x;
        var dz = slot.z - hit.z;
        if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) { dx = (attempt % 2 ? 1 : -1); dz = (attempt % 3 ? 1 : -1); }
        if (slot.wall) {
          // move along the wall
          if (slot.wall === 'north' || slot.wall === 'south') slot.x += dx > 0 ? 0.2 : -0.2;
          else slot.z += dz > 0 ? 0.2 : -0.2;
          snapToWall(slot);
        } else {
          if (Math.abs(dx) > Math.abs(dz)) slot.x += dx > 0 ? 0.22 : -0.22;
          else slot.z += dz > 0 ? 0.22 : -0.22;
        }
        inside(slot);
        doorwayClear(slot);
        inside(slot);
      }
      placed.push(slot);
    });
    return slots;
  }

  function assignProducts(sceneSlots, products) {
    var used = Object.create(null);
    sceneSlots.forEach(function (slot) {
      if (slot.product && slot.model3d) {
        var assigned = products.filter(function (p) { return p.id === slot.product.id; })[0];
        if (assigned) slot.product = assigned;
        used[slot.product.id] = true;
        fitSlotToProduct(slot, slot.product);
        return;
      }
      var best = null;
      var bestScore = -Infinity;
      var allowed = compatibleKinds(slot.kind);
      products.forEach(function (product) {
        if (used[product.id]) return;
        var haystack = productText(product);
        var model = modelFor(product);
        var score = 0;
        (slot.keywords || []).forEach(function (word) {
          if (haystack.indexOf(word) >= 0) score += 20;
        });
        if (allowed.indexOf(model.kind) >= 0) score += 35;
        else if (model.kind && model.kind !== 'box') score -= 18;
        if (slot.mount === 'ceiling' && model.mount === 'ceiling') score += 10;
        if (slot.mount === 'ceiling' && model.mount !== 'ceiling') score -= 25;
        if (slot.wall && model.mount === 'wall') score += 8;
        var furniture = ['sofa', 'bed', 'table', 'chair', 'wardrobe'].indexOf(slot.kind) >= 0;
        var decor = ['lamp', 'vase', 'artwork', 'mirror', 'plant', 'rug'].indexOf(slot.kind) >= 0;
        if (furniture && product.category === 'furniture') score += 6;
        if (decor && product.category === 'decor') score += 6;
        if (score > bestScore) { best = product; bestScore = score; }
      });
      if (best) {
        used[best.id] = true;
        slot.product = best;
        slot.model3d = null;
        fitSlotToProduct(slot, best);
      }
    });
    var spec = roomSpec || { length: 5, width: 4, height: 2.7, door: { wall: 'south', offset: 0, width: 0.9 }, window: { enabled: false } };
    /* Клиент использует тот же модуль расстановки, что и сервер: иначе
     * упрощённый резервный solver возвращал наложение и поворачивал диван
     * не к той стене. Seed берём из арт-дирекшна задачи — расстановка
     * воспроизводима при повторном открытии проекта. */
    if (window.RoomPlacement && window.RoomPlacement.placeScene) {
      var result = window.RoomPlacement.placeScene(sceneSlots, spec, {
        seed: String((artDirection && artDirection.seed) || '') + ':placement'
      });
      placeSlotsSafely.lastResult = result;
      return result.slots || sceneSlots;
    }
    placeSlotsSafely.lastResult = null;
    return placeSlotsSafely(sceneSlots, spec);
  }

  function loadProducts(art) {
    return window.apiPost('/api/recommendations', {
      style: (art && art.catalogStyle) || 'loft',
      room: (art && art.roomType) || (roomSpec && roomSpec.roomType) || 'living',
      palette: (art && art.palette) || [],
      category: 'all',
      decorOnly: false,
      photo: false,
      onlyNew: false,
      chosenIds: []
    }).then(function (data) {
      var products = (data.products || []).slice();
      var seen = Object.create(null);
      products.forEach(function (product) { seen[product.id] = true; });
      /* Товары, уже подобранные сервером для слотов, должны попасть в сцену
       * именно теми же моделями, которые ушли в prompt нейросети. */
      ((art && art.layout) || []).forEach(function (slot) {
        if (slot.product && !seen[slot.product.id]) {
          seen[slot.product.id] = true;
          products.push(slot.product);
        }
      });
      return products;
    }).catch(function () { return []; });
  }

  function renderProducts(items, placement) {
    selectedIds = {};
    lastProducts = {};
    items.forEach(function (product) {
      lastProducts[product.id] = product;
      selectedIds[product.id] = true;
    });
    var unplaced = placement && Array.isArray(placement.unplaced) ? placement.unplaced : [];
    var note = '';
    if (placement && placement.validation) {
      var v = placement.validation;
      var issues = Array.isArray(v.issues) ? v.issues : [];
      if (!v.ok || issues.length || unplaced.length) {
        note = '<div class="alert alert-danger mt-12"><strong>Проверка размещения:</strong> '
          + (issues.length ? ('ограничения/конфликты: ' + escape(issues.slice(0,4).map(function(i){return i.type + (i.kind ? ' ('+i.kind+')' : (i.a&&i.b ? ' ('+i.a+'×'+i.b+')' : ''));}).join(', '))) : 'ограничения проверены')
          + (unplaced.length ? ('. Не размещены: ' + escape(unplaced.slice(0,5).map(function(u){ return (u.product || u.kind || u.id); }).join(', ')) + (unplaced.length>5 ? '…' : '')) : '')
          + '.</div>';
      } else {
        note = '<div class="alert alert-success mt-12"><strong>Проверка размещения:</strong> пересечений и нарушений границ/проёмов не обнаружено.</div>';
      }
    }
    productsBox.innerHTML = (items.length
      ? '<h4>Реальные товары Лемана ПРО в сцене</h4>' + note + '<div class="grid grid-2">' + items.map(function (product) {
        return '<div class="line-item"><img ' + window.imageAttrs(product.image, product.name, product.color) + ' alt="">' +
          '<div class="grow"><div class="name">' + escape(product.name) + '</div>' +
          '<div class="meta">' + window.formatPrice(product.price) + '</div>' +
          (product.description ? '<div class="small muted">' + escape(product.description) + '</div>' : '') +
          '<button class="btn btn-primary btn-sm" data-select="' + escape(product.id) + '">✓</button></div></div>';
      }).join('') + '</div>'
      : '<p class="muted">Подходящих товаров пока не найдено. Сцена будет показана без лишних пустот.</p>' + note);
  }

  productsBox.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-select]') : null;
    if (!button) return;
    var id = button.getAttribute('data-select');
    if (selectedIds[id]) {
      delete selectedIds[id];
      button.classList.remove('btn-primary');
      button.classList.add('btn-outline');
      button.textContent = 'Выбрать';
    } else {
      selectedIds[id] = true;
      button.classList.remove('btn-outline');
      button.classList.add('btn-primary');
      button.textContent = '✓';
    }
  });

  /* ---------- 3D-просмотр ---------- */

  function destroyPreview() {
    if (previewViewer) { previewViewer.destroy(); previewViewer = null; }
  }
  function destroyImmersiveViewer() {
    if (immersiveViewer) { immersiveViewer.destroy(); immersiveViewer = null; }
  }
  function destroyHappy() {
    happyUnsubscribers.forEach(function (unsubscribe) { unsubscribe(); });
    happyUnsubscribers = [];
    if (happyTravel) {
      var travel = happyTravel;
      happyTravel = null;
      travel.end().catch(function () {});
    }
  }

  function mountPreview() {
    destroyPreview();
    if (!lastResult || !roomSpec) return;
    previewViewer = window.Room3D.mount(previewContainer, {
      roomSpec: roomSpec, artDirection: artDirection,
      slots: slots, products: lastResult.products || []
    });
    document.getElementById('preview-mode').textContent = 'Вид изнутри';
  }

  function openImmersive() {
    if (!lastResult) return;
    immersive.classList.remove('hidden');
    document.body.classList.add('immersive-open');
    destroyHappy();
    destroyImmersiveViewer();
    if (lastResult.kind === 'happyoyster') startHappyViewer();
    else {
      video.classList.add('hidden');
      video.pause && video.pause();
      layer.classList.add('hidden');
      immersiveContainer.classList.remove('hidden');
      immersiveViewer = window.Room3D.mount(immersiveContainer, {
        roomSpec: roomSpec, artDirection: artDirection,
        slots: slots, products: lastResult.products || [],
        mode: previewViewer ? previewViewer.getMode() : 'orbit'
      });
      immersiveBadge.textContent = '3D · ' +
        (window.Room3D.rendererName && window.Room3D.rendererName() === 'webgl' ? 'WebGL/PBR' : 'чертёж комнаты');
      var lightButton = document.getElementById('immersive-light');
      if (lightButton) {
        var lighting = immersiveViewer && immersiveViewer.getLighting ? immersiveViewer.getLighting() : 'day';
        lightButton.textContent = 'Свет: ' + LIGHTING_LABELS[lighting];
      }
      immersiveHint.textContent = 'Перетащите, чтобы повернуть модель · колесо мыши — приближение';
      setControlState(true);
      document.getElementById('immersive-mode').textContent =
        immersiveViewer.getMode() === 'orbit' ? 'Вид изнутри' : 'Вид снаружи';
    }
  }

  function closeImmersive() {
    immersive.classList.add('hidden');
    document.body.classList.remove('immersive-open');
    destroyImmersiveViewer();
    destroyHappy();
  }

  function setControlState(enabled) {
    ['immersive-left', 'immersive-right', 'immersive-zoom-in', 'immersive-zoom-out', 'immersive-mode'].forEach(function (id) {
      var button = document.getElementById(id);
      if (button) button.disabled = !enabled;
    });
    var light = document.getElementById('immersive-light');
    if (light) light.disabled = !enabled || !(immersiveViewer && immersiveViewer.setLighting);
  }

  var LIGHTING_LABELS = { day: 'день', evening: 'вечер', accent: 'акцент' };
  function toggleLighting(viewer) {
    if (!viewer || !viewer.setLighting) return;
    var order = ['day', 'evening', 'accent'];
    var current = viewer.getLighting ? viewer.getLighting() : 'day';
    var next = order[(order.indexOf(current) + 1) % order.length];
    viewer.setLighting(next);
    document.getElementById('immersive-light').textContent = 'Свет: ' + LIGHTING_LABELS[next];
  }

  function startHappyViewer() {
    immersiveContainer.classList.add('hidden');
    layer.classList.remove('hidden');
    setControlState(false);
    immersiveHint.textContent = 'Подключаем HappyOyster…';
    window.apiPost('/api/scene/jobs/' + encodeURIComponent(lastResult.jobId) + '/session', {}).then(function (data) {
      var session = data.session;
      var loadModule = new Function('url', 'return import(url);');
      return loadModule('https://cdn.jsdelivr.net/npm/@happy-oyster/js-sdk@0.1.5/+esm').then(function (sdk) {
        destroyHappy();
        video.classList.remove('hidden');
        video.playsInline = true;
        video.muted = true;
        var engine = new sdk.HappyOysterEngine({
          APIHost: session.apiHost,
          model: session.model,
          token: session.token,
          logLevel: 'warn'
        });
        happyTravel = engine.createTravel({ ticket: session.ticket, videoElement: video });
        happyUnsubscribers.push(happyTravel.on('statusChanged', function (status) {
          immersiveHint.textContent = 'HappyOyster: ' + status;
        }));
        happyUnsubscribers.push(happyTravel.onError(function (error) {
          immersiveHint.textContent = 'HappyOyster: ' + (error && error.message ? error.message : 'ошибка соединения');
        }));
        return happyTravel.start().then(function () {
          immersiveHint.textContent = 'HappyOyster · 3D-сцена в реальном времени';
        });
      });
    }).catch(function (error) {
      video.classList.add('hidden');
      layer.classList.remove('hidden');
      immersiveHint.textContent = '3D-сцена HappyOyster готова; SDK недоступен — показан кадр сцены';
      window.toast(error.message || 'Не удалось открыть 3D-сессию HappyOyster');
    });
  }

  function activeViewer() {
    return !immersive.classList.contains('hidden') && immersiveViewer ? immersiveViewer : previewViewer;
  }

  function toggleMode(viewer) {
    if (!viewer) return;
    var next = viewer.getMode() === 'orbit' ? 'inside' : 'orbit';
    viewer.setMode(next);
    var label = next === 'orbit' ? 'Вид изнутри' : 'Вид снаружи';
    document.getElementById('immersive-mode').textContent = label;
    document.getElementById('preview-mode').textContent = label;
  }

  document.getElementById('immersive-close').addEventListener('click', closeImmersive);
  document.getElementById('ai-immersive-open').addEventListener('click', openImmersive);
  document.getElementById('ai-save-open').addEventListener('click', openSaveModal);
  document.getElementById('immersive-save').addEventListener('click', function () {
    closeImmersive();
    openSaveModal();
  });
  document.getElementById('immersive-left').addEventListener('click', function () {
    if (activeViewer()) activeViewer().rotate(70, 0);
  });
  document.getElementById('immersive-right').addEventListener('click', function () {
    if (activeViewer()) activeViewer().rotate(-70, 0);
  });
  document.getElementById('immersive-zoom-in').addEventListener('click', function () {
    if (activeViewer()) activeViewer().zoom(-8);
  });
  document.getElementById('immersive-zoom-out').addEventListener('click', function () {
    if (activeViewer()) activeViewer().zoom(8);
  });
  document.getElementById('immersive-mode').addEventListener('click', function () { toggleMode(immersiveViewer); });
  document.getElementById('immersive-light').addEventListener('click', function () { toggleLighting(immersiveViewer); });
  document.getElementById('preview-mode').addEventListener('click', function () { toggleMode(previewViewer); });

  document.addEventListener('keydown', function (event) {
    if (immersive.classList.contains('hidden')) return;
    if (event.key === 'Escape') closeImmersive();
    var viewer = immersiveViewer;
    if (!viewer) return;
    if (event.key === 'ArrowLeft') viewer.rotate(35, 0);
    if (event.key === 'ArrowRight') viewer.rotate(-35, 0);
    if (event.key === 'ArrowUp') viewer.rotate(0, -25);
    if (event.key === 'ArrowDown') viewer.rotate(0, 25);
  });

  /* ---------- Генерация ---------- */

  function clearPoll() {
    if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; }
  }
  function schedulePoll(jobId, delay) {
    clearPoll();
    pollTimer = window.setTimeout(function () { pollJob(jobId); }, delay || 1800);
  }

  function pollJob(jobId) {
    window.apiGet('/api/scene/jobs/' + encodeURIComponent(jobId)).then(function (data) {
      var job = data.job;
      currentJob = job;
      if (job.artDirection) renderArtDirection(job.artDirection);
      (job.logs || []).slice(-4).forEach(function (entry) {
        if (entry.stage === 'queued' || entry.stage === 'viewer') return;
        document.getElementById('scene-status').textContent = entry.message;
      });
      if (job.provider === 'happyoyster') {
        if (job.providerStatus === 'generating') {
          setStage('generation', 'active', 'HappyOyster строит 3D-мир по чертежу…');
          return schedulePoll(jobId, 2200);
        }
        if (job.providerStatus === 'ready') {
          setStage('review', 'done', 'HappyOyster сформировал 3D-сцену');
          return finishJob(job, { kind: 'happyoyster', image: job.firstFrame || '' });
        }
        if (job.providerStatus === 'failed') {
          setStage('generation', 'active', 'HappyOyster не справился — строим локальную 3D-сцену');
          return buildLocalScene(job);
        }
      }
      if (job.status === 'ready') return finishJob(job, { kind: 'local3d' });
      if (job.status === 'error') {
        throw new Error(job.logs && job.logs.length ? job.logs[job.logs.length - 1].message : 'Генерация завершилась ошибкой');
      }
      return buildLocalScene(job);
    }).catch(function (error) {
      failGeneration(error);
    });
  }

  function failGeneration(error) {
    clearPoll();
    generating = false;
    generateButton.disabled = false;
    generateButton.textContent = 'Сгенерировать 3D-идею';
    pending.classList.add('hidden');
    setStage('generation', 'error', 'Генерация не выполнена');
    showError(sceneError, error.message || 'Ошибка генерации');
  }

  function buildLocalScene(job) {
    setStage('generation', 'active', 'Строим 3D-модель по чертёжу…');
    var art = job.artDirection || artDirection || {};
    if (art.roomSpec) roomSpec = window.RoomBlueprint.normalise(art.roomSpec);
    renderArtDirection(art);
    return loadProducts(art).then(function (products) {
      var assigned = assignProducts((art.layout || []).map(function (slot) { return Object.assign({}, slot); }), products);
      var placement = placeSlotsSafely.lastResult || { placed: assigned.filter(function(s){return !s._skip;}), unplaced: assigned.filter(function(s){return s._skip;}), validation: { ok: true, issues: [] } };
      var unplaced = assigned.filter(function (slot) {
        return slot.product && ((slot._placement && slot._placement.ok === false) || slot._skip);
      });
      // Все подобранные нейросетью/подбором объекты должны быть видны в 3D.
      // Конфликты не "впихиваются": solver размещает по ограничениям; если места нет,
      // объект остаётся в сцене в безопасной позиции и помечается в отчёте валидации.
      slots = assigned.filter(function (slot) { return slot.product; });
      var visible = slots.map(function (slot) { return slot.product; });
      // Валидация по фактически отрисованным объектам. Отказы размещения
      // из placeScene уже добавлены в отчёт — сохраняем их и здесь.
      if (window.RoomPlacement && window.RoomPlacement.validateLayout) {
        var realValidation = window.RoomPlacement.validateLayout(slots, roomSpec);
        var issues = (realValidation.issues || []).slice();
        ((placement.validation && placement.validation.issues) || []).forEach(function (issue) {
          var duplicate = issues.some(function (item) {
            return item.type === issue.type && item.id === issue.id && item.kind === issue.kind &&
              (item.with === issue.with || (!item.with && !issue.with));
          });
          if (!duplicate) issues.push(issue);
        });
        realValidation.issues = issues;
        realValidation.ok = realValidation.ok && unplaced.length === 0;
        realValidation.unplacedCount = unplaced.length;
        realValidation.placedCount = slots.length - unplaced.length;
        placement.validation = realValidation;
      }
      var seen = Object.create(null);
      visible = visible.filter(function (product) {
        if (seen[product.id]) return false;
        seen[product.id] = true;
        return true;
      });
      lastProducts = {};
      selectedIds = {};
      visible.forEach(function (product) {
        lastProducts[product.id] = product;
        selectedIds[product.id] = true;
      });
      art.placement = {
        placedCount: visible.length,
        unplaced: unplaced.map(function (s) {
          return { kind: s.kind, id: s.id, reason: (s._placementIssue && s._placementIssue.type) || 'no-free-space', product: s.product && s.product.name };
        }),
        validation: placement.validation || null
      };
      renderProducts(visible, art.placement);

      setStage('review', 'active', 'Проверяем геометрию, проёмы, пересечения и расстановку');
      var validation = Object.assign({
        geometryOk: true,
        openingsOk: !window.RoomBlueprint.validate(roomSpec),
        objects: visible.length,
        width: roomSpec.length,
        height: roomSpec.width,
        depth: roomSpec.height
      }, (placement.validation || {}));
      validation.unplaced = art.placement.unplaced;
      validation.objects = visible.length;
      validation.placementOk = !!(placement.validation ? placement.validation.ok : (unplaced.length === 0));
      // Сцена собрана; конфликты размещения показываем как предупреждение, не как фатальную ошибку.
      validation.ok = true;
      art.roomSpec = art.roomSpec || roomSpec;
      /* Единый контракт сцены: 5-DoF для рендерера и манифест GLB/PBR. */
      var contracts = window.SceneContracts
        ? window.SceneContracts.build(art, { slots: slots, products: visible })
        : null;
      var result = {
        kind: 'local3d',
        validation: validation,
        products: visible,
        contracts: contracts,
        image: window.RoomBlueprint.toDataURL(roomSpec)
      };
      // Завершение job — best-effort: локальная 3D-сцена уже собрана.
      return window.apiPost('/api/scene/jobs/' + encodeURIComponent(job.id) + '/complete', {
        status: 'ok', validation: validation,
        result: {
          kind: 'local3d', source: 'client-room-3d', objects: visible.length,
          unplaced: unplaced.length,
          layout_scene_graph: contracts ? contracts.layout_scene_graph : null,
          asset_manifest: contracts ? contracts.asset_manifest : null
        }
      }).then(function (complete) {
        return finishJob((complete && complete.job) || job, result);
      }).catch(function () {
        return finishJob(job, result);
      });
    }).catch(function (error) {
      window.apiPost('/api/scene/jobs/' + encodeURIComponent(job.id) + '/complete', {
        status: 'error', validation: {}, error: error.message
      }).catch(function () {});
      throw error;
    });
  }

  function finishJob(job, result) {
    clearPoll();
    generating = false;
    generateButton.disabled = false;
    generateButton.textContent = 'Сгенерировать 3D-идею';
    var art = job.artDirection || artDirection || {};
    var validation = result.validation || job.validation || {};
    renderValidation(validation, result.kind);
    setStage('ready', 'done', 'Результат готов — можно осмотреться и сохранить проект');

    lastResult = {
      kind: result.kind,
      name: art.styleName || 'Ваша комната',
      style: art.catalogStyle || 'loft',
      colors: (art.palette || []).slice(0, 6),
      image: result.image || '',
      jobId: job.id,
      provider: job.provider || 'local',
      validation: validation,
      artDirection: art,
      roomSpec: roomSpec,
      slots: slots,
      products: result.products || [],
      contracts: result.contracts || (art && art.sceneContracts) || null
    };
    document.getElementById('immersive-title').textContent = lastResult.name;
    if (lastResult.kind === 'happyoyster') {
      immersiveBadge.textContent = 'HappyOyster · 3D';
      layer.style.backgroundImage = lastResult.image ? 'url("' + lastResult.image + '")' : '';
    } else {
      immersiveBadge.textContent = '3D · ' +
        (window.Room3D.rendererName && window.Room3D.rendererName() === 'webgl' ? 'WebGL/PBR' : 'чертёж комнаты');
      layer.style.backgroundImage = '';
    }
    document.getElementById('save-room').value = (art.roomType || roomSpec.roomType || 'living');
    document.getElementById('save-style').value = lastResult.style;

    pending.classList.add('hidden');
    resultBox.classList.remove('hidden');
    mountPreview();
    renderProducts(lastResult.products);
    openImmersive();
  }

  generateButton.addEventListener('click', function () {
    if (generating) return;
    hideError(sceneError);
    var description = promptInput.value.trim();
    if (!description) {
      showError(sceneError, 'Напишите пожелания для генерации');
      return;
    }
    if (!refreshBlueprint()) {
      showError(sceneError, roomError.textContent || 'Проверьте параметры комнаты');
      return;
    }

    generating = true;
    currentJob = null;
    selectedIds = {};
    lastProducts = {};
    lastResult = null;
    slots = [];
    destroyPreview();
    clearPoll();
    closeImmersive();
    resultBox.classList.add('hidden');
    pending.classList.remove('hidden');
    pending.innerHTML = '<div class="ai-pending-ring"></div><strong>Анализируем чертёж…</strong>' +
      '<span class="small muted">Формируем арт-дирекшн и план расстановки</span>';
    generateButton.disabled = true;
    generateButton.textContent = 'Готовим сцену…';
    resetStages();
    setStage('blueprint', 'done', 'Чертёж ' + roomSpec.length.toFixed(2) + '×' + roomSpec.width.toFixed(2) +
      '×' + roomSpec.height.toFixed(2) + ' м принят');
    setStage('analysis', 'active', 'Анализируем размеры и пожелания');

    window.apiPost('/api/scene/brief', {
      description: description,
      roomSpec: roomSpec,
      roomType: roomType.value
    }).then(function (briefData) {
      renderArtDirection(briefData.artDirection);
      setStage('analysis', 'done', 'Арт-дирекшн готов');
      setStage('generation', 'active', 'Создаём 3D-идею…');
      pending.innerHTML = '<div class="ai-pending-ring"></div><strong>Генерируем интерьер…</strong>' +
        '<span class="small muted">Строим комнату строго по вашему чертежу</span>';
      return window.apiPost('/api/scene/jobs', {
        description: description,
        roomSpec: roomSpec,
        roomType: roomType.value,
        seed: briefData.artDirection && briefData.artDirection.seed
      });
    }).then(function (jobData) {
      currentJob = jobData;
      if (jobData.provider === 'happyoyster') {
        setStage('generation', 'active', 'HappyOyster строит 3D-мир по чертежу…');
        schedulePoll(jobData.jobId, 1200);
      } else {
        return buildLocalScene({ id: jobData.jobId, artDirection: jobData.artDirection, provider: 'local' });
      }
    }).catch(failGeneration);
  });

  /* ---------- Сохранение проекта ---------- */

  function openSaveModal() {
    if (!lastResult) {
      window.toast('Сначала сгенерируйте идею');
      return;
    }
    var ids = Object.keys(selectedIds);
    window.getGuestItems().forEach(function (item) { ids.push(item.productId); });
    ids = ids.filter(function (id, index) { return ids.indexOf(id) === index; });

    var container = document.getElementById('save-items');
    container.innerHTML = ids.length ? ids.map(function (id) {
      var product = lastProducts[id];
      var name = product ? product.name : id;
      var price = product ? window.formatPrice(product.price) : '';
      return '<label class="save-item"><input type="checkbox" checked value="' + escape(id) + '">' +
        '<span>' + escape(name) + '</span><span class="muted">' + price + '</span></label>';
    }).join('') : '<p class="small muted">Товары не выбраны — проект будет сохранён без списка покупок.</p>';

    document.getElementById('save-name').value = 'Ремонт: ' + lastResult.name;
    document.getElementById('save-style').value = lastResult.style;
    document.getElementById('save-room').value = (artDirection && artDirection.roomType) ||
      (roomSpec && roomSpec.roomType) || 'living';
    document.getElementById('save-error').classList.add('hidden');
    window.openModal('save-modal');
  }

  document.getElementById('save-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var errorElement = document.getElementById('save-error');
    hideError(errorElement);
    var checked = Array.prototype.map.call(document.querySelectorAll('#save-items input:checked'), function (input) {
      return input.value;
    });
    var items = checked.map(function (id) {
      var guest = window.getGuestItems().filter(function (item) { return item.productId === id; })[0];
      return { productId: id, quantity: guest ? guest.quantity : 1 };
    });

    window.apiPost('/api/projects', {
      name: document.getElementById('save-name').value.trim() || 'Мой ремонт',
      room: document.getElementById('save-room').value,
      style: document.getElementById('save-style').value,
      palette: lastResult ? lastResult.colors : [],
      photoColors: [],
      photoName: '',
      aiIdea: lastResult ? lastResult.name : '',
      aiPrompt: promptInput.value.trim(),
      items: items,
      scene: lastResult ? {
        kind: lastResult.kind,
        provider: lastResult.provider,
        jobId: lastResult.jobId,
        image: lastResult.kind === 'local3d' ? lastResult.image : '',
        roomSpec: roomSpec,
        artDirection: lastResult.artDirection,
        productIds: (lastResult.products || []).map(function (product) { return product.id; }),
        models: slots.filter(function (slot) { return !!slot.model3d; }).map(function (slot) {
          return slot.model3d;
        }),
        slots: slots.map(function (slot) {
          return {
            kind: slot.kind, label: slot.label, productId: slot.product && slot.product.id,
            model3d: slot.model3d, w: slot.w, d: slot.d, h: slot.h,
            width: slot.width, height: slot.height, y: slot.y,
            x: slot.x, z: slot.z, rot: slot.rot, wall: slot.wall, s: slot.s,
            mount: slot.mount
          };
        }),
        validation: lastResult.validation,
        layout_scene_graph: lastResult.contracts ? lastResult.contracts.layout_scene_graph : null,
        asset_manifest: lastResult.contracts ? lastResult.contracts.asset_manifest : null
      } : null
    }).then(function (data) {
      var keep = window.getGuestItems().filter(function (item) { return checked.indexOf(item.productId) === -1; });
      window.setGuestItems(keep);
      window.setActiveProjectId(data.project.id);
      window.closeModal('save-modal');
      window.toast('Проект сохранён');
      window.location.href = '/cart.html';
    }).catch(function (error) {
      showError(errorElement, error.message);
    });
  });

  window.addEventListener('beforeunload', function () {
    clearPoll();
    destroyHappy();
  });

  refreshBlueprint();
})();
