/* DecorMatch room-placement: размещение 3D-объектов по ограничениям.
 * Двухуровневая проверка: AABB (быстрый фильтр) + OBB/SAT (точный поворот).
 * Итеративное размещение: зоны -> якоря -> зависимые объекты -> коррекция/отказ.
 * Работает в браузере и Node.js.
 */
(function (root, factory) {
  var api = factory();
  root.RoomPlacement = api;
  if (root.window && root.window !== root) root.window.RoomPlacement = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var WALLS = ['north', 'south', 'west', 'east'];

  function n(value, fallback) { value = Number(value); return isFinite(value) ? value : fallback; }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  /* Детерминированный генератор: один seed на сцену даёт разную раскладку
   * между генерациями, но одинаковый результат при повторном просмотре задачи. */
  function makeRandom(seed) {
    var text = String(seed == null ? '' : seed);
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = (hash * 16777619) >>> 0;
    }
    return function () {
      hash = (hash + 0x6d2b79f5) >>> 0;
      var t = hash;
      t = (t * (t ^ 15)) >>> 0;
      t ^= t + (((t ^ 7) * 61) >>> 0);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(list, rand) {
    var out = list.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }
  function wallRotation(wall) {
    if (wall === 'south') return Math.PI;
    if (wall === 'west') return -Math.PI / 2;
    if (wall === 'east') return Math.PI / 2;
    return 0;
  }

  function roomBox(spec) {
    var L = n(spec && spec.length, 5);
    var W = n(spec && spec.width, 4);
    var H = n(spec && spec.height, 2.7);
    return { L: L, W: W, H: H, minX: -L / 2, maxX: L / 2, minZ: -W / 2, maxZ: W / 2 };
  }

  function wallLength(spec, wall) {
    var box = roomBox(spec);
    return (wall === 'north' || wall === 'south') ? box.L : box.W;
  }

  function isWallSlot(slot) {
    if (!slot || !slot.wall) return false;
    if (slot.mount === 'wall') return true;
    var k = slot.kind || '';
    return /artwork|mirror|clock|frame|curtain|surface-wall|shelf/.test(k);
  }
  function isCeilingSlot(slot) {
    if (!slot) return false;
    if (slot.mount === 'ceiling') return true;
    var k = slot.kind || '';
    return /lamp-pendant|lamp-chandelier|lamp-ceiling/.test(k);
  }
  function isFloorSample(slot) { return slot && (slot.kind === 'surface-floor' || slot.kind === 'rug'); }
  function isFloorFinish(slot) {
    if (!slot) return false;
    if (String(slot.kind || '').toLowerCase() === 'surface-floor') return true;
    return String((slot.model3d && slot.model3d.kind) || '').toLowerCase() === 'surface-floor';
  }
  function isWallFurniture(slot) {
    return !!slot && /sofa|bed|wardrobe|dresser|console|nightstand/.test(String(slot.kind || ''));
  }

  /* Мягкие текстильные товары (ковёр, плед) могут лежать на мебели или полу:
   * это не твёрдое пересечение габаритов, а естественный слой. */
  function isSoftLayer(slot) {
    if (!slot) return false;
    var kind = String(slot.kind || '').toLowerCase();
    var modelKind = String((slot.model3d && slot.model3d.kind) || '').toLowerCase();
    return /surface-floor|rug|throw|pillow/.test(kind) || /surface-floor|rug|throw/.test(modelKind);
  }
  function isDrape(slot) {
    if (!slot) return false;
    return String(slot.kind || '').toLowerCase() === 'pillow' ||
      String((slot.model3d && slot.model3d.kind) || '').toLowerCase() === 'throw';
  }

  function slotSize(slot) {
    if (isWallSlot(slot) && !isCeilingSlot(slot)) {
      return {
        w: n(slot.width, n(slot.w, 0.6)),
        d: n(slot.depth, n(slot.d, 0.08)),
        h: n(slot.height, n(slot.h, 0.6))
      };
    }
    return { w: n(slot.w, 0.5), d: n(slot.d, 0.5), h: n(slot.h, 0.5) };
  }

  function slotCenter(slot) {
    var size = slotSize(slot);
    if (isCeilingSlot(slot)) return { x: n(slot.x, 0), y: n(slot.y, 2.4), z: n(slot.z, 0) };
    if (isWallSlot(slot)) return { x: n(slot.x, 0), y: n(slot.y, 1.5), z: n(slot.z, 0) };
    if (isFloorSample(slot)) return { x: n(slot.x, 0), y: n(slot.y, 0) + size.h / 2, z: n(slot.z, 0) };
    return { x: n(slot.x, 0), y: n(slot.y, 0) + size.h / 2, z: n(slot.z, 0) };
  }

  function rotatedHalfExtents(slot) {
    var size = slotSize(slot);
    var rot = n(slot.rot, 0);
    var cos = Math.abs(Math.cos(rot));
    var sin = Math.abs(Math.sin(rot));
    // For wall slots axis-aligned by wall plane
    if (isWallSlot(slot) && !isCeilingSlot(slot)) {
      if (slot.wall === 'north' || slot.wall === 'south') return { hx: size.w / 2, hz: Math.max(size.d, 0.06) / 2 };
      return { hx: Math.max(size.d, 0.06) / 2, hz: size.w / 2 };
    }
    return { hx: (size.w * cos + size.d * sin) / 2, hz: (size.w * sin + size.d * cos) / 2 };
  }

  function aabb(slot, padding) {
    padding = n(padding, 0);
    var size = slotSize(slot);
    var c = slotCenter(slot);
    var he = rotatedHalfExtents(slot);
    var minY = isWallSlot(slot) && !isCeilingSlot(slot) ? (n(slot.y, 1.5) - size.h / 2) : n(slot.y, 0);
    var maxY = isWallSlot(slot) && !isCeilingSlot(slot) ? (n(slot.y, 1.5) + size.h / 2) : (n(slot.y, 0) + size.h);
    if (isCeilingSlot(slot)) { minY = n(slot.y, 2.4) - size.h / 2; maxY = n(slot.y, 2.4) + size.h / 2; }
    return {
      minX: c.x - he.hx - padding, maxX: c.x + he.hx + padding,
      minZ: c.z - he.hz - padding, maxZ: c.z + he.hz + padding,
      minY: minY - padding, maxY: maxY + padding
    };
  }

  function aabbOverlap(a, b) {
    return a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ && a.minY < b.maxY && b.minY < a.maxY;
  }

  function obbCorners(slot) {
    var size = slotSize(slot);
    var c = slotCenter(slot);
    var rot = n(slot.rot, 0);
    if (isWallSlot(slot) && !isCeilingSlot(slot)) {
      var hw = size.w / 2;
      var hd = Math.max(size.d, 0.06) / 2;
      if (slot.wall === 'north' || slot.wall === 'south') {
        return [{ x: c.x - hw, z: c.z - hd }, { x: c.x + hw, z: c.z - hd }, { x: c.x + hw, z: c.z + hd }, { x: c.x - hw, z: c.z + hd }];
      }
      return [{ x: c.x - hd, z: c.z - hw }, { x: c.x + hd, z: c.z - hw }, { x: c.x + hd, z: c.z + hw }, { x: c.x - hd, z: c.z + hw }];
    }
    var cos = Math.cos(rot), sin = Math.sin(rot);
    var hw2 = size.w / 2, hd2 = size.d / 2;
    var local = [[-hw2, -hd2], [hw2, -hd2], [hw2, hd2], [-hw2, hd2]];
    return local.map(function (p) { return { x: c.x + p[0] * cos - p[1] * sin, z: c.z + p[0] * sin + p[1] * cos }; });
  }

  function projectAxis(corners, axis) {
    var min = Infinity, max = -Infinity;
    for (var i = 0; i < corners.length; i++) {
      var p = corners[i].x * axis.x + corners[i].z * axis.z;
      if (p < min) min = p;
      if (p > max) max = p;
    }
    return { min: min, max: max };
  }

  function satOverlap(aCorners, bCorners, padding) {
    padding = n(padding, 0);
    function axes(corners) {
      var out = [];
      for (var i = 0; i < corners.length; i++) {
        var p1 = corners[i], p2 = corners[(i + 1) % corners.length];
        var edge = { x: p2.x - p1.x, z: p2.z - p1.z };
        var len = Math.sqrt(edge.x * edge.x + edge.z * edge.z) || 1;
        out.push({ x: -edge.z / len, z: edge.x / len });
      }
      return out;
    }
    var allAxes = axes(aCorners).concat(axes(bCorners));
    for (var i = 0; i < allAxes.length; i++) {
      var axis = allAxes[i];
      var pa = projectAxis(aCorners, axis);
      var pb = projectAxis(bCorners, axis);
      if (pa.max + padding <= pb.min || pb.max + padding <= pa.min) return false;
    }
    return true;
  }
  function insideRoom(slot, spec) {
    var box = roomBox(spec);
    var b = aabb(slot, 0);
    var eps = 0.03;
    if (b.minX < box.minX - eps || b.maxX > box.maxX + eps) return false;
    if (b.minZ < box.minZ - eps || b.maxZ > box.maxZ + eps) return false;
    if (b.minY < -eps || b.maxY > box.H + eps) return false;
    return true;
  }

  function openingInterval(spec, wall) {
    var list = [];
    if (spec && spec.door && spec.door.wall === wall) {
      list.push({ type: 'door', start: n(spec.door.offset, 0) - 0.12, end: n(spec.door.offset, 0) + n(spec.door.width, 0.9) + 0.12, bottom: 0, top: n(spec.door.height, 2.1) });
    }
    if (spec && spec.window && spec.window.enabled && spec.window.wall === wall) {
      list.push({ type: 'window', start: n(spec.window.offset, 0) - 0.06, end: n(spec.window.offset, 0) + n(spec.window.width, 1.2) + 0.06, bottom: n(spec.window.sill, 0.8), top: n(spec.window.sill, 0.8) + n(spec.window.height, 1.4) });
    }
    return list;
  }

  function blocksOpening(slot, spec) {
    if (isCeilingSlot(slot)) return false;
    var box = roomBox(spec);
    if (isWallSlot(slot)) {
      var wall = slot.wall;
      if (!wall) return false;
      var size = slotSize(slot);
      var s = n(slot.s, 0);
      var start = s;
      var end = s + size.w;
      var y0 = n(slot.y, 1.5) - size.h / 2;
      var y1 = n(slot.y, 1.5) + size.h / 2;
      var intervals = openingInterval(spec, wall);
      for (var i = 0; i < intervals.length; i++) {
        var op = intervals[i];
        if (start < op.end && op.start < end && y0 < op.top && op.bottom < y1) return { type: op.type, wall: wall };
      }
      return false;
    }
    // floor object: keep door clearance zone (decorative flat items don't block passage)
    if (spec && spec.door && !isFloorSample(slot)) {
      var d = spec.door;
      var b = aabb(slot, 0.04);
      var cx = -wallLength(spec, d.wall) / 2 + n(d.offset, 0) + n(d.width, 0.9) / 2;
      var clear = 0.85;
      var half = n(d.width, 0.9) / 2 + 0.18;
      if (d.wall === 'south' && b.maxZ > box.maxZ - clear && b.minX < cx + half && b.maxX > cx - half) return { type: 'door-clearance', wall: d.wall };
      if (d.wall === 'north' && b.minZ < box.minZ + clear && b.minX < cx + half && b.maxX > cx - half) return { type: 'door-clearance', wall: d.wall };
      if (d.wall === 'west' && b.minX < box.minX + clear && b.minZ < cx + half && b.maxZ > cx - half) return { type: 'door-clearance', wall: d.wall };
      if (d.wall === 'east' && b.maxX > box.maxX - clear && b.minZ < cx + half && b.maxZ > cx - half) return { type: 'door-clearance', wall: d.wall };
    }
    // tall objects should not block window area
    if (spec && spec.window && spec.window.enabled) {
      var w = spec.window;
      var b2 = aabb(slot, 0.02);
      var wcx = -wallLength(spec, w.wall) / 2 + n(w.offset, 0) + n(w.width, 1.2) / 2;
      var whalf = n(w.width, 1.2) / 2 + 0.1;
      var near = 0.28;
      var tall = slotSize(slot).h > n(w.sill, 0.8) - 0.05;
      if (tall) {
        if (w.wall === 'north' && b2.minZ < box.minZ + near && b2.minX < wcx + whalf && b2.maxX > wcx - whalf) return { type: 'window-block', wall: w.wall };
        if (w.wall === 'south' && b2.maxZ > box.maxZ - near && b2.minX < wcx + whalf && b2.maxX > wcx - whalf) return { type: 'window-block', wall: w.wall };
        if (w.wall === 'west' && b2.minX < box.minX + near && b2.minZ < wcx + whalf && b2.maxZ > wcx - whalf) return { type: 'window-block', wall: w.wall };
        if (w.wall === 'east' && b2.maxX > box.maxX - near && b2.minZ < wcx + whalf && b2.maxZ > wcx - whalf) return { type: 'window-block', wall: w.wall };
      }
    }
    return false;
  }

  function collides(slot, others, spec, padding) {
    padding = n(padding, 0.06);
    if (!slot) return null;
    /* Отделка пола рисуется покрытием всей комнаты, поэтому её небольшой
     * габарит в слоте не должен участвовать в проверке пересечений. */
    if (isFloorFinish(slot)) return null;
    if (isCeilingSlot(slot)) {
      var cb = aabb(slot, padding);
      if (cb.maxY > roomBox(spec).H + 0.03 || cb.minY < 1.8) return { type: 'bounds' };
      for (var i = 0; i < others.length; i++) {
        var other = others[i];
        if (!other || other === slot || !isCeilingSlot(other)) continue;
        if (aabbOverlap(cb, aabb(other, padding))) return { type: 'intersection', with: other.id || other.kind };
      }
      return null;
    }
    if (!insideRoom(slot, spec)) return { type: 'bounds' };
    var opening = blocksOpening(slot, spec);
    if (opening) return opening;

    var aBox = aabb(slot, padding);
    var aCorners = null;
    for (var j = 0; j < others.length; j++) {
      var o = others[j];
      if (!o || o === slot) continue;
      if (isCeilingSlot(o) || isFloorFinish(o)) continue;
      if (isWallSlot(slot) && isWallSlot(o)) { if (slot.wall !== o.wall) continue; }
      if (isWallSlot(slot) !== isWallSlot(o)) continue;
      /* Ковёр, отделка пола и плед — слои: они могут лежать под/на мебели.
       * Два таких же слоя между собой всё ещё проверяются на пересечение. */
      if (isSoftLayer(slot) !== isSoftLayer(o)) continue;

      var bBox = aabb(o, padding);
      if (!aabbOverlap(aBox, bBox)) continue;
      if (!aCorners) aCorners = obbCorners(slot);
      if (satOverlap(aCorners, obbCorners(o), 0)) return { type: 'intersection', with: o.id || o.kind };
    }
    return null;
  }
  function zoneFor(slot) {
    if (slot && slot.zone) return slot.zone;
    var k = (slot && slot.kind) || '';
    if (/bed|nightstand/.test(k)) return 'sleep';
    if (/sofa|armchair|pouf|tv/.test(k)) return 'living';
    if (/table|chair|stool/.test(k)) return 'dining';
    if (/desk/.test(k)) return 'work';
    if (/wardrobe|dresser|console/.test(k)) return 'storage';
    if (/rug|surface-floor/.test(k)) return 'floor';
    if (/artwork|mirror|clock|frame|curtain|surface-wall|shelf/.test(k)) return 'wall';
    if (/lamp|vase|plant|bowl|basket|jug|tray|candle|figure|dispenser|pillow|throw/.test(k)) return 'decor';
    return 'general';
  }

  function priorityFor(slot) {
    if (isCeilingSlot(slot)) return 90;
    if (isWallSlot(slot)) return 80;
    var k = (slot && slot.kind) || '';
    if (/surface-floor/.test(k)) return 10;
    if (/rug/.test(k)) return 15;
    if (/bed|sofa|wardrobe|table|desk/.test(k)) return 20;
    if (/chair|stool|nightstand|dresser|console|shelf/.test(k)) return 30;
    if (/lamp|plant/.test(k)) return 40;
    return 50;
  }

  function snapWallSlot(slot, spec, rand) {
    if (!isWallSlot(slot) || isCeilingSlot(slot)) return slot;
    var wall = WALLS.indexOf(slot.wall) >= 0 ? slot.wall : 'north';
    slot.wall = wall;
    var len = wallLength(spec, wall);
    var size = slotSize(slot);
    var along = clamp(n(slot.width, size.w), 0.1, Math.max(0.1, len - 0.1));
    var s = n(slot.s, len / 2 - along / 2);
    s = clamp(s, 0.05, Math.max(0.05, len - along - 0.05));
    var intervals = openingInterval(spec, wall);
    function blocked(v) {
      var a0 = v, a1 = v + along;
      var y0 = n(slot.y, 1.5) - size.h / 2;
      var y1 = n(slot.y, 1.5) + size.h / 2;
      for (var i = 0; i < intervals.length; i++) {
        var op = intervals[i];
        if (a0 < op.end && op.start < a1 && y0 < op.top && op.bottom < y1) return true;
      }
      return false;
    }
    if (blocked(s)) {
      var reverse = rand && rand() < 0.5;
      var last = Math.max(0.05, len - along - 0.05);
      for (var step = 0.05; step <= last; step += 0.08) {
        var probe = reverse ? last - (step - 0.05) : step;
        if (!blocked(probe)) { s = probe; break; }
      }
    }
    slot.s = s;
    slot.width = along;
    slot.height = size.h;
    slot.depth = clamp(n(slot.depth, n(slot.d, 0.08)), 0.03, 0.35);
    slot.d = slot.depth;
    var depth = slot.d;
    var box = roomBox(spec);
    if (wall === 'north') { slot.x = -box.L / 2 + s + along / 2; slot.z = -box.W / 2 + depth / 2 + 0.01; slot.rot = 0; }
    if (wall === 'south') { slot.x = -box.L / 2 + s + along / 2; slot.z = box.W / 2 - depth / 2 - 0.01; slot.rot = Math.PI; }
    if (wall === 'west') { slot.x = -box.L / 2 + depth / 2 + 0.01; slot.z = -box.W / 2 + s + along / 2; slot.rot = wallRotation('west'); }
    if (wall === 'east') { slot.x = box.L / 2 - depth / 2 - 0.01; slot.z = -box.W / 2 + s + along / 2; slot.rot = wallRotation('east'); }
    // don't hang over window
    if (spec.window && spec.window.enabled && spec.window.wall === wall) {
      var winTop = n(spec.window.sill, 0.8) + n(spec.window.height, 1.4);
      if (n(slot.y, 1.5) - size.h / 2 < winTop + 0.05) slot.y = winTop + size.h / 2 + 0.08;
    }
    slot.y = clamp(n(slot.y, 1.5), size.h / 2 + 0.1, box.H - size.h / 2 - 0.05);
    return slot;
  }

  function clampFloorSlot(slot, spec) {
    var box = roomBox(spec);
    var he = rotatedHalfExtents(slot);
    var margin = isFloorSample(slot) ? 0.04 : 0.06;
    var minX = box.minX + he.hx + margin;
    var maxX = box.maxX - he.hx - margin;
    var minZ = box.minZ + he.hz + margin;
    var maxZ = box.maxZ - he.hz - margin;
    slot.x = clamp(n(slot.x, 0), Math.min(minX, maxX), Math.max(minX, maxX));
    slot.z = clamp(n(slot.z, 0), Math.min(minZ, maxZ), Math.max(minZ, maxZ));
    slot.y = isFloorSample(slot) ? n(slot.y, 0) : n(slot.y, 0);
    return slot;
  }

  function anchorPosition(slot, spec) {
    var box = roomBox(spec);
    var k = slot.kind || '';
    if (k === 'bed') return { x: 0, z: -box.W * 0.18, rot: 0 };
    if (k === 'sofa') return { x: 0, z: box.W * 0.22, rot: Math.PI };
    if (k === 'wardrobe') return { x: box.L * 0.28, z: -box.W * 0.18, rot: 0 };
    if (k === 'table' || k === 'desk') return { x: 0, z: 0.02, rot: 0 };
    if (k === 'rug' || k === 'surface-floor') return { x: 0, z: 0.06, rot: 0 };
    if (k === 'plant') return { x: box.L * 0.28, z: box.W * 0.28, rot: 0 };
    return { x: n(slot.x, 0), z: n(slot.z, 0), rot: n(slot.rot, 0) };
  }
  function floorWallPoint(spec, wall, s, width, depth) {
    var box = roomBox(spec);
    var center = s + width / 2;
    if (wall === 'south') return { x: -box.L / 2 + center, z: box.W / 2 - depth, rot: wallRotation(wall) };
    if (wall === 'west') return { x: -box.L / 2 + depth, z: -box.W / 2 + center, rot: wallRotation(wall) };
    if (wall === 'east') return { x: box.L / 2 - depth, z: -box.W / 2 + center, rot: wallRotation(wall) };
    return { x: -box.L / 2 + center, z: -box.W / 2 + depth, rot: wallRotation(wall) };
  }

  function alongWallValue(slot, spec, wall) {
    var box = roomBox(spec);
    var size = slotSize(slot);
    var center = (wall === 'north' || wall === 'south')
      ? n(slot.x, 0) + box.L / 2
      : n(slot.z, 0) + box.W / 2;
    return clamp(center - size.w / 2, 0.04, Math.max(0.04, wallLength(spec, wall) - size.w - 0.04));
  }

  /* Ставит крупную мебель вплотную к стене: локальная задняя грань (-Z)
   * после поворота оказывается у выбранной стены. */
  function placeFloorFurnitureAtWall(slot, spec, wall, s) {
    var size = slotSize(slot);
    var len = wallLength(spec, wall);
    var along = clamp(n(s, alongWallValue(slot, spec, wall)), 0.04,
      Math.max(0.04, len - size.w - 0.04));
    var point = floorWallPoint(spec, wall, along, size.w, size.d / 2 + 0.06);
    slot.wall = wall;
    slot.s = along;
    slot.x = point.x;
    slot.z = point.z;
    slot.rot = wallRotation(wall);
    clampFloorSlot(slot, spec);
    return slot;
  }

  /* Плед/подушка раскладываются на ближайшей мебели: товар остаётся в сцене
   * и не превращается в огромную плиту посреди комнаты. */
  function drapeOnSupport(slot, placed, spec) {
    if (!isDrape(slot)) return slot;
    var supportKinds = /sofa|bed|armchair|table|desk|console|dresser/;
    var support = null;
    var best = Infinity;
    placed.forEach(function (item) {
      if (!item || isSoftLayer(item) || isWallSlot(item) || isCeilingSlot(item)) return;
      if (!supportKinds.test(String(item.kind || ''))) return;
      var dx = n(item.x, 0) - n(slot.x, 0);
      var dz = n(item.z, 0) - n(slot.z, 0);
      var dist = dx * dx + dz * dz;
      if (dist < best) { best = dist; support = item; }
    });
    if (!support) return slot;
    var height = n(support.h, 0.5);
    var seat = /sofa|bed|armchair/.test(String(support.kind || '')) ? 0.48 : 1;
    slot.x = n(support.x, 0);
    slot.z = n(support.z, 0);
    slot.rot = n(support.rot, 0);
    slot.y = n(support.y, 0) + height * seat;
    slot.wall = null;
    slot.s = null;
    clampFloorSlot(slot, spec);
    return slot;
  }

  function candidatesFor(slot, spec, placed, rand) {
    var box = roomBox(spec);
    var size = slotSize(slot);
    var out = [];
    var base = { x: n(slot.x, 0), z: n(slot.z, 0), rot: n(slot.rot, 0), wall: slot.wall, s: slot.s, y: slot.y };
    rand = rand || makeRandom('candidates');

    if (isCeilingSlot(slot)) {
      var cy = box.H - size.h / 2 - 0.05;
      out.push({ x: base.x, z: base.z, y: cy, rot: base.rot });
      out.push({ x: 0, z: 0, y: cy, rot: 0 });
      return out;
    }
    if (isWallSlot(slot)) {
      var walls = shuffle(slot.wall ? [slot.wall].concat(WALLS.filter(function (w) { return w !== slot.wall; })) : WALLS, rand);
      walls.forEach(function (wall) {
        var len = wallLength(spec, wall);
        var w = n(slot.width, size.w);
        var along = n(slot.s, len / 2 - w / 2);
        [along, len * 0.12, len * 0.32, len * 0.5 - w / 2, len * 0.68 - w, len * 0.88 - w]
          .forEach(function (s) { out.push({ wall: wall, s: s, y: base.y }); });
      });
      return shuffle(out, rand);
    }

    var anchor = anchorPosition(slot, spec);
    out.push(base);
    out.push({ x: anchor.x, z: anchor.z, rot: base.rot });

    /* Плотная сетка по всей комнате: простые 5×5 точек не находили свободное
     * место и приводили к наложению предметов. */
    var usableX = Math.max(0.1, box.L - size.w - 0.18);
    var usableZ = Math.max(0.1, box.W - size.d - 0.18);
    var stepX = clamp(usableX / 12, 0.28, 0.55);
    var stepZ = clamp(usableZ / 10, 0.28, 0.55);
    for (var gx = -usableX / 2; gx <= usableX / 2 + 0.01; gx += stepX) {
      for (var gz = -usableZ / 2; gz <= usableZ / 2 + 0.01; gz += stepZ) {
        out.push({
          x: gx + (rand() - 0.5) * stepX * 0.35,
          z: gz + (rand() - 0.5) * stepZ * 0.35,
          rot: base.rot
        });
      }
    }

    /* Крупная мебель сначала пробует стать вплотную к стене — тогда спинка
     * дивана и задняя сторона шкафа оказываются у стены, а не в центре. */
    if (/sofa|bed|wardrobe|dresser|console|nightstand/.test(String(slot.kind || ''))) {
      var preferred = slot.wall ? [slot.wall].concat(WALLS.filter(function (w) { return w !== slot.wall; })) : WALLS;
      shuffle(preferred, rand).forEach(function (wall) {
        var len = wallLength(spec, wall);
        var current = (wall === 'north' || wall === 'south') ? base.x + box.L / 2 : base.z + box.W / 2;
        [current, len * 0.14, len * 0.34, len * 0.5, len * 0.66, len * 0.86].forEach(function (center) {
          var s = clamp(center - size.w / 2, 0.04, Math.max(0.04, len - size.w - 0.04));
          var point = floorWallPoint(spec, wall, s, size.w, size.d / 2 + 0.035);
          out.push({ x: point.x, z: point.z, rot: point.rot, wall: wall, s: s, y: base.y });
        });
      });
    }

    placed.forEach(function (p) {
      if (!p || isWallSlot(p) || isCeilingSlot(p)) return;
      var sameZone = zoneFor(p) === zoneFor(slot);
      if (!sameZone && !(slot.dependsOn && slot.dependsOn === p.id)) return;
      var dx = (n(p.w, 0.5) + n(slot.w, 0.5)) / 2 + 0.18;
      var dz = (n(p.d, 0.5) + n(slot.d, 0.5)) / 2 + 0.18;
      [[dx, 0], [-dx, 0], [0, dz], [0, -dz], [dx, dz], [-dx, dz], [dx, -dz], [-dx, -dz]].forEach(function (d) {
        out.push({ x: n(p.x, 0) + d[0], z: n(p.z, 0) + d[1], rot: base.rot });
      });
    });

    var cardinals = shuffle([0, Math.PI / 2, Math.PI, -Math.PI / 2], rand);
    var expanded = [];
    out.forEach(function (c) {
      expanded.push(c);
      cardinals.forEach(function (r) {
        if (Math.abs(r - n(c.rot, 0)) > 0.001) expanded.push(Object.assign({}, c, { rot: r }));
      });
    });
    return shuffle(expanded, rand);
  }

  function applyCandidate(slot, cand) {
    if (!cand) return slot;
    if (cand.wall != null) slot.wall = cand.wall;
    if (cand.s != null) slot.s = cand.s;
    if (cand.x != null) slot.x = cand.x;
    if (cand.z != null) slot.z = cand.z;
    if (cand.y != null) slot.y = cand.y;
    if (cand.rot != null) slot.rot = cand.rot;
    return slot;
  }

  function placementScore(slot, spec, placed, rand) {
    var score = rand ? rand() * 0.65 : 0;
    var box = roomBox(spec);
    var c = slotCenter(slot);
    score -= Math.abs(n(slot.x, 0)) * 0.01;
    score -= Math.abs(n(slot.z, 0)) * 0.01;
    if (!isWallSlot(slot) && !isCeilingSlot(slot) && slot.kind !== 'rug' && slot.kind !== 'table') {
      score += (Math.abs(c.x) + Math.abs(c.z)) * 0.01;
    }
    if (spec && spec.door) {
      var d = spec.door;
      var dcx = -wallLength(spec, d.wall) / 2 + n(d.offset, 0) + n(d.width, 0.9) / 2;
      if (d.wall === 'south' || d.wall === 'north') score += Math.abs(c.x - dcx) * 0.08;
      else score += Math.abs(c.z - dcx) * 0.08;
    }
    placed.forEach(function (p) {
      if (!p || p === slot) return;
      if ((slot.kind === 'chair' || slot.kind === 'stool') && (p.kind === 'table' || p.kind === 'desk')) {
        var dist = Math.sqrt(Math.pow(n(slot.x,0)-n(p.x,0),2) + Math.pow(n(slot.z,0)-n(p.z,0),2));
        score += Math.max(0, 1.5 - Math.abs(dist - 0.75)) * 2;
      }
      if (slot.kind === 'nightstand' && p.kind === 'bed') {
        var d2 = Math.sqrt(Math.pow(n(slot.x,0)-n(p.x,0),2) + Math.pow(n(slot.z,0)-n(p.z,0),2));
        score += Math.max(0, 1.2 - Math.abs(d2 - 1.0)) * 2;
      }
    });
    if (!isWallSlot(slot) && !isCeilingSlot(slot) && !/wardrobe|sofa|bed|shelf|console|dresser|surface-floor|rug/.test(slot.kind || '')) {
      var wallDist = Math.min(c.x - box.minX, box.maxX - c.x, c.z - box.minZ, box.maxZ - c.z);
      if (wallDist < 0.25) score -= (0.25 - wallDist) * 2;
    }
    /* Крупная мебель должна быть у стены; это также фиксирует спинку дивана. */
    if (!isWallSlot(slot) && !isCeilingSlot(slot) &&
        /sofa|bed|wardrobe|dresser|console|nightstand/.test(String(slot.kind || ''))) {
      var distances = {
        north: c.z - box.minZ, south: box.maxZ - c.z,
        west: c.x - box.minX, east: box.maxX - c.x
      };
      var nearest = WALLS.reduce(function (bestWall, wall) {
        return distances[wall] < distances[bestWall] ? wall : bestWall;
      }, 'north');
      score += Math.max(0, 0.5 - distances[nearest]) * 5;
      if (slot.wall === nearest) score += 0.9;
    }
    return score;
  }
  function placeScene(slots, spec, options) {
    options = options || {};
    var rand = options.rand || makeRandom(options.seed || Date.now());
    var list = Array.isArray(slots) ? slots.map(function (s) { return Object.assign({}, s); }) : [];
    var placed = [];
    var unplaced = [];
    var issues = [];

    list.forEach(function (s) { s._order = rand(); });
    list.sort(function (a, b) {
      return (priorityFor(a) - priorityFor(b)) || (n(a._order, 0) - n(b._order, 0));
    });

    list.forEach(function (slot) {
      slot.zone = zoneFor(slot);
      slot._placement = { ok: false, reason: null };
      slot._wallLocked = false;
      var size = slotSize(slot);
      if (size.w <= 0 || size.d <= 0 || size.h <= 0) {
        slot._placement = { ok: false, reason: { type: 'invalid-size' } };
        unplaced.push(slot);
        issues.push({ id: slot.id, type: 'invalid-size', kind: slot.kind });
        return;
      }

      var candidates = candidatesFor(slot, spec, placed, rand);
      var best = null;
      var bestScore = -Infinity;
      var bestReason = null;

      for (var i = 0; i < candidates.length; i++) {
        var cand = candidates[i];
        var trial = Object.assign({}, slot);
        applyCandidate(trial, cand);
        if (isWallSlot(trial) && !isCeilingSlot(trial)) snapWallSlot(trial, spec, rand);
        else if (!isCeilingSlot(trial)) clampFloorSlot(trial, spec);
        else {
          trial.y = roomBox(spec).H - slotSize(trial).h / 2 - 0.05;
          trial.x = clamp(n(trial.x, 0), roomBox(spec).minX + 0.2, roomBox(spec).maxX - 0.2);
          trial.z = clamp(n(trial.z, 0), roomBox(spec).minZ + 0.2, roomBox(spec).maxZ - 0.2);
        }

        var reason = collides(trial, placed, spec, 0.06);
        if (reason) { bestReason = reason; continue; }
        var score = placementScore(trial, spec, placed, rand) + (i === 0 ? 0.3 : 0);
        if (score > bestScore) { bestScore = score; best = trial; }
      }

      if (best) {
        Object.keys(best).forEach(function (k) { slot[k] = best[k]; });
        slot._placement = { ok: true, reason: null, score: bestScore };
        placed.push(slot);
      } else {
        // keep clamped original for diagnostics but mark as unplaced (do not force into scene)
        if (isWallSlot(slot) && !isCeilingSlot(slot)) snapWallSlot(slot, spec, rand);
        else if (!isCeilingSlot(slot)) clampFloorSlot(slot, spec);
        slot._placement = { ok: false, reason: bestReason || { type: 'no-free-space' } };
        unplaced.push(slot);
        issues.push({
          id: slot.id || slot.kind,
          type: (slot._placement.reason && slot._placement.reason.type) || 'no-free-space',
          kind: slot.kind,
          reason: slot._placement.reason || { type: 'no-free-space' }
        });
      }
    });

    // Second pass for unplaced: satisfy hard constraints (bounds/openings/intersections) if any free spot exists.
    var stillUnplaced = [];
    unplaced.forEach(function (slot) {
      var candidates = candidatesFor(slot, spec, placed, rand);
      var best = null;
      var bestScore = -Infinity;
      [0.05, 0.03].forEach(function (padding) {
        if (best) return;
        for (var i = 0; i < candidates.length; i++) {
          var cand = candidates[i];
          var trial = Object.assign({}, slot);
          applyCandidate(trial, cand);
          if (isWallSlot(trial) && !isCeilingSlot(trial)) snapWallSlot(trial, spec, rand);
          else if (!isCeilingSlot(trial)) clampFloorSlot(trial, spec);
          else {
            trial.y = roomBox(spec).H - slotSize(trial).h / 2 - 0.05;
            trial.x = clamp(n(trial.x, 0), roomBox(spec).minX + 0.2, roomBox(spec).maxX - 0.2);
            trial.z = clamp(n(trial.z, 0), roomBox(spec).minZ + 0.2, roomBox(spec).maxZ - 0.2);
          }
          if (collides(trial, placed, spec, padding)) continue;
          var score = placementScore(trial, spec, placed, rand);
          if (score > bestScore) { bestScore = score; best = trial; }
        }
      });
      if (best) {
        Object.keys(best).forEach(function (k) { slot[k] = best[k]; });
        slot._placement = { ok: true, reason: null, recovered: true, score: bestScore };
        placed.push(slot);
        issues = issues.filter(function (it) { return !(it.id === (slot.id || slot.kind) && it.kind === slot.kind); });
      } else {
        if (isWallSlot(slot) && !isCeilingSlot(slot)) snapWallSlot(slot, spec, rand);
        else if (!isCeilingSlot(slot)) clampFloorSlot(slot, spec);
        stillUnplaced.push(slot);
      }
    });
    unplaced = stillUnplaced;

    // orientation pass (semantic) — only apply if it doesn't break constraints
    placed.forEach(function (slot) {
      if (isWallSlot(slot) || isCeilingSlot(slot)) return;
      var prevRot = n(slot.rot, 0);
      var prevWall = slot.wall;
      var prevX = n(slot.x, 0);
      var prevZ = n(slot.z, 0);
      var prevS = n(slot.s, 0);
      var nextRot = prevRot;
      var wallFurniture = isWallFurniture(slot);

      if (slot.kind === 'chair' || slot.kind === 'stool' || slot.kind === 'armchair') {
        var target = placed.find(function (p) { return p.kind === 'table' || p.kind === 'desk' || p.kind === 'sofa'; });
        if (target) nextRot = Math.atan2(n(target.z,0) - n(slot.z,0), n(target.x,0) - n(slot.x,0)) - Math.PI / 2;
      } else if (wallFurniture) {
        var box = roomBox(spec);
        var distances = { north: n(slot.z,0) - box.minZ, south: box.maxZ - n(slot.z,0),
          west: n(slot.x,0) - box.minX, east: box.maxX - n(slot.x,0) };
        var nearest = WALLS.reduce(function (best, item) {
          return distances[item] < distances[best] ? item : best;
        }, 'north');
        var walls = [nearest];
        if (prevWall && walls.indexOf(prevWall) < 0) walls.push(prevWall);
        WALLS.forEach(function (wall) { if (walls.indexOf(wall) < 0) walls.push(wall); });

        /* Сначала пробуем ту же точку у стены, затем несколько других мест.
         * Порядок стен меняется по seed, но спинка всегда смотрит на стену. */
        var found = false;
        var others = placed.filter(function (p) { return p !== slot; });
        /* Если у стены мешают только мелкие предметы, ставим мебель и
         * переносим эти предметы в correction pass ниже. */
        var searchSets = [others, others.filter(function (p) { return priorityFor(p) < 40; })];
        for (var si = 0; si < searchSets.length && !found; si++) {
          for (var wi = 0; wi < walls.length && !found; wi++) {
            var wall = walls[wi];
            var len = wallLength(spec, wall);
            var baseAlong = slot.wall === wall ? alongWallValue(slot, spec, wall) : len / 2 - slotSize(slot).w / 2;
            var sizeW = slotSize(slot).w;
            var variants = [baseAlong, 0.08, len * 0.12, len * 0.32, len * 0.5 - sizeW / 2,
              len * 0.68 - sizeW, len * 0.88 - sizeW, len - sizeW - 0.08];
            for (var vi = 0; vi < variants.length && !found; vi++) {
              placeFloorFurnitureAtWall(slot, spec, wall, variants[vi]);
              if (!collides(slot, searchSets[si], spec, 0.04)) {
                nextRot = n(slot.rot, prevRot);
                found = true;
              }
            }
          }
        }
        if (found) {
          /* Не даём финальному safety pass оторвать мебель от стены: мелкие
           * предметы будут отодвинуты на своих итерациях ниже. */
          slot._wallLocked = true;
        } else {
          slot.wall = prevWall;
          slot.x = prevX;
          slot.z = prevZ;
          slot.s = prevS;
          slot.rot = prevRot;
          slot._wallLocked = false;
          clampFloorSlot(slot, spec);
        }
        return;
      } else {
        return;
      }

      slot.rot = nextRot;
      clampFloorSlot(slot, spec);
      var others = placed.filter(function (p) { return p !== slot; });
      if (collides(slot, others, spec, 0.04)) {
        var variants = wallFurniture
          ? WALLS.map(function (wall) { return { wall: wall, rot: wallRotation(wall) }; })
          : [0, Math.PI / 2, Math.PI, -Math.PI / 2].map(function (rot) { return { wall: slot.wall, rot: rot }; });
        var ok = false;
        for (var i = 0; i < variants.length; i++) {
          slot.rot = variants[i].rot;
          slot.wall = variants[i].wall;
          clampFloorSlot(slot, spec);
          if (!collides(slot, others, spec, 0.04)) { ok = true; break; }
        }
        if (!ok) { slot.rot = prevRot; slot.wall = prevWall; clampFloorSlot(slot, spec); }
      }
    });

    // мягкий текстиль раскладывается на ближайшей мебели
    placed.forEach(function (slot) {
      if (!isDrape(slot)) return;
      drapeOnSupport(slot, placed.filter(function (p) { return p !== slot; }), spec);
    });

    // post-orientation safety pass: fix any remaining collisions/bounds by nudging
    placed.forEach(function (slot) {
      if (slot._wallLocked) return;
      if (isWallSlot(slot)) { snapWallSlot(slot, spec, rand); return; }
      if (isCeilingSlot(slot)) return;
      clampFloorSlot(slot, spec);
      var others = placed.filter(function (p) { return p !== slot; });
      if (!collides(slot, others, spec, 0.04)) return;
      var base = { x: slot.x, z: slot.z, rot: slot.rot };
      var fixed = false;
      var dirs = shuffle([[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]], rand);
      for (var r = 0.08; r <= 1.2 && !fixed; r += 0.08) {
        for (var di = 0; di < dirs.length; di++) {
          slot.x = base.x + dirs[di][0] * r;
          slot.z = base.z + dirs[di][1] * r;
          slot.rot = base.rot;
          clampFloorSlot(slot, spec);
          if (!collides(slot, others, spec, 0.04)) { fixed = true; break; }
        }
      }
      if (!fixed) { slot.x = base.x; slot.z = base.z; slot.rot = base.rot; clampFloorSlot(slot, spec); }
    });

    var validation = validateLayout(placed, spec);
    /* Отказы размещения должны быть видны в отчёте, а не исчезать вместе
     * с неразмещённым товаром. */
    issues.forEach(function (issue) {
      var duplicate = validation.issues.some(function (item) {
        return item.type === issue.type && item.id === issue.id && item.kind === issue.kind;
      });
      if (!duplicate) validation.issues.push(issue);
    });
    var result = {
      slots: list,
      placed: placed,
      unplaced: unplaced,
      issues: validation.issues,
      ok: unplaced.length === 0 && validation.ok
    };
    result.validation = validation;
    result.validation.unplacedCount = unplaced.length;
    result.validation.placedCount = placed.length;
    result.validation.ok = validation.ok && unplaced.length === 0;
    return result;
  }

  function validateLayout(slots, spec) {
    var list = Array.isArray(slots) ? slots : [];
    var issues = [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (isFloorFinish(a)) continue;
      if (!isCeilingSlot(a) && !insideRoom(a, spec)) issues.push({ type: 'bounds', index: i, kind: a.kind, id: a.id });
      var opening = blocksOpening(a, spec);
      if (opening) issues.push({ type: opening.type, index: i, kind: a.kind, wall: opening.wall, id: a.id });
      for (var j = i + 1; j < list.length; j++) {
        var b = list[j];
        if (isFloorFinish(b)) continue;
        if (isCeilingSlot(a) && isCeilingSlot(b)) {
          if (aabbOverlap(aabb(a, 0.03), aabb(b, 0.03))) issues.push({ type: 'intersection', a: a.kind, b: b.kind });
          continue;
        }
        if (isCeilingSlot(a) || isCeilingSlot(b)) continue;
        if (isWallSlot(a) !== isWallSlot(b)) continue;
        if (isWallSlot(a) && isWallSlot(b) && a.wall !== b.wall) continue;
        if (isSoftLayer(a) !== isSoftLayer(b)) continue;
        if (aabbOverlap(aabb(a, 0.02), aabb(b, 0.02))) {
          if (satOverlap(obbCorners(a), obbCorners(b), 0)) issues.push({ type: 'intersection', a: a.kind || a.id, b: b.kind || b.id });
        }
      }
    }
    return { ok: issues.length === 0, issues: issues, count: list.length };
  }

  return {
    placeScene: placeScene,
    validateLayout: validateLayout,
    collides: collides,
    insideRoom: insideRoom,
    blocksOpening: blocksOpening,
    aabb: aabb,
    aabbOverlap: aabbOverlap,
    obbCorners: obbCorners,
    satOverlap: satOverlap,
    zoneFor: zoneFor,
    priorityFor: priorityFor
  };
});
