/* DecorMatch room 3D viewer: чертёж комнаты → интерактивная 3D-визуализация.
 * Собственный software-рендерер на canvas без внешних библиотек: стены с дверью
 * и окном, мебель и товары каталога вращаются мышью и переключаются в вид изнутри. */
(function () {
  'use strict';

  var PI = Math.PI;
  var NEAR = 0.08;
  var Product3D = window.Product3D || null;

  var STYLE_PALETTES = {
    neon: ['#20264a', '#ff4fa3', '#4fe3ff', '#2a1f42'],
    hermitage: ['#efe4d2', '#8c3b3f', '#d8b065', '#9c7046'],
    dopamine: ['#fff0dc', '#ff9f68', '#69c6b3', '#ffd45c'],
    scandinavian: ['#f1ebdf', '#c8a06c', '#a8b5a0', '#ded5c7'],
    cinematic: ['#e9e3d5', '#b4684a', '#a8b5a0', '#c8a06c']
  };

  var WALL_NORMALS = {
    north: { x: 0, y: 0, z: -1 },
    south: { x: 0, y: 0, z: 1 },
    west: { x: -1, y: 0, z: 0 },
    east: { x: 1, y: 0, z: 0 }
  };

  /* Lux3D-ассеты: минимальный GLB-парсер для software-рендерера.
   * Файлы выдаёт server.js из кэша; фотографии карточек в сцену не попадают. */
  var GLB_CACHE = Object.create(null);
  var GLB_MAX_TRIANGLES = 2500;

  function glbClamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function decodeUtf8(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    var text = '';
    for (var i = 0; i < bytes.length; i += 8192) {
      text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return decodeURIComponent(escape(text));
  }

  function readAccessor(view, gltf, binOffset, accessorIndex) {
    var accessor = gltf.accessors && gltf.accessors[accessorIndex];
    if (!accessor) return null;
    var components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type] || 1;
    var componentBytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
    if (!componentBytes) return null;
    var bufferView = gltf.bufferViews && gltf.bufferViews[accessor.bufferView];
    if (!bufferView) return null;
    var stride = bufferView.byteStride || componentBytes * components;
    if (stride < componentBytes * components) return null;
    var base = binOffset + (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
    var count = Number(accessor.count) || 0;
    if (!count || count > 500000) return null;
    var result = new Float32Array(count * components);
    for (var i = 0; i < count; i++) {
      for (var c = 0; c < components; c++) {
        var pos = base + i * stride + c * componentBytes;
        if (pos < 0 || pos + componentBytes > view.byteLength) return null;
        var value = 0;
        if (accessor.componentType === 5120) value = view.getInt8(pos);
        else if (accessor.componentType === 5121) value = view.getUint8(pos);
        else if (accessor.componentType === 5122) value = view.getInt16(pos, true);
        else if (accessor.componentType === 5123) value = view.getUint16(pos, true);
        else if (accessor.componentType === 5125) value = view.getUint32(pos, true);
        else value = view.getFloat32(pos, true);
        if (accessor.normalized) {
          if (accessor.componentType === 5121) value /= 255;
          else if (accessor.componentType === 5123) value /= 65535;
          else if (accessor.componentType === 5120) value = Math.max(value / 127, -1);
          else if (accessor.componentType === 5122) value = Math.max(value / 32767, -1);
        }
        result[i * components + c] = value;
      }
    }
    return result;
  }

  function mat4Identity() {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  function mat4Multiply(a, b) {
    var out = new Float32Array(16);
    for (var column = 0; column < 4; column++) {
      for (var row = 0; row < 4; row++) {
        out[column * 4 + row] =
          a[row] * b[column * 4] +
          a[4 + row] * b[column * 4 + 1] +
          a[8 + row] * b[column * 4 + 2] +
          a[12 + row] * b[column * 4 + 3];
      }
    }
    return out;
  }

  function mat4FromNode(node) {
    if (node.matrix && node.matrix.length === 16) return new Float32Array(node.matrix);
    var t = node.translation || [0, 0, 0];
    var s = node.scale || [1, 1, 1];
    var r = node.rotation || [0, 0, 0, 1];
    var x = r[0], y = r[1], z = r[2], w = r[3];
    var x2 = x + x, y2 = y + y, z2 = z + z;
    var xx = x * x2, xy = x * y2, xz = x * z2;
    var yy = y * y2, yz = y * z2, zz = z * z2;
    var wx = w * x2, wy = w * y2, wz = w * z2;
    return new Float32Array([
      (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
      (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1
    ]);
  }

  function transformPoint(matrix, x, y, z) {
    return {
      x: matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
      y: matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
      z: matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]
    };
  }

  function glbHex(value) {
    var n = Math.round(glbClamp(Number(value) || 0, 0, 1) * 255);
    return (n < 16 ? '0' : '') + n.toString(16);
  }

  function glbMaterialColor(gltf, primitive, fallback) {
    var material = gltf.materials && gltf.materials[primitive.material];
    var factor = material && material.pbrMetallicRoughness && material.pbrMetallicRoughness.baseColorFactor;
    if (!factor && material && material.diffuse && material.diffuse.length >= 3) {
      factor = [material.diffuse[0], material.diffuse[1], material.diffuse[2], 1];
    }
    if (!factor || factor.length < 3) return { color: fallback || '#d8c9b2', alpha: 1 };
    return {
      color: '#' + glbHex(factor[0]) + glbHex(factor[1]) + glbHex(factor[2]),
      alpha: factor.length > 3 ? glbClamp(Number(factor[3]) || 1, 0.05, 1) : 1
    };
  }

  function parseGlb(buffer) {
    if (!buffer || buffer.byteLength < 20) throw new Error('GLB пуст');
    var view = new DataView(buffer);
    if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Не GLB');
    var total = Math.min(view.getUint32(8, true), buffer.byteLength);
    var offset = 12;
    var json = null;
    var binOffset = 0;
    while (offset + 8 <= total) {
      var length = view.getUint32(offset, true);
      var type = view.getUint32(offset + 4, true);
      var start = offset + 8;
      if (start + length > total) break;
      if (type === 0x4e4f534a) {
        json = JSON.parse(decodeUtf8(new Uint8Array(buffer, start, length)));
      } else if (type === 0x004e4942) {
        binOffset = start;
      }
      offset = start + length;
    }
    if (!json || !binOffset) throw new Error('В GLB нет JSON или геометрии');

    var min = { x: Infinity, y: Infinity, z: Infinity };
    var max = { x: -Infinity, y: -Infinity, z: -Infinity };
    var positions = [];
    var colors = [];
    var alphas = [];

    function addTriangle(points, color, alpha) {
      var ab = { x: points[1].x - points[0].x, y: points[1].y - points[0].y, z: points[1].z - points[0].z };
      var ac = { x: points[2].x - points[0].x, y: points[2].y - points[0].y, z: points[2].z - points[0].z };
      var nx = ab.y * ac.z - ab.z * ac.y;
      var ny = ab.z * ac.x - ab.x * ac.z;
      var nz = ab.x * ac.y - ab.y * ac.x;
      if (nx * nx + ny * ny + nz * nz < 1e-12) return;
      points.forEach(function (point) {
        positions.push(point.x, point.y, point.z);
        min.x = Math.min(min.x, point.x); max.x = Math.max(max.x, point.x);
        min.y = Math.min(min.y, point.y); max.y = Math.max(max.y, point.y);
        min.z = Math.min(min.z, point.z); max.z = Math.max(max.z, point.z);
      });
      colors.push(color);
      alphas.push(alpha);
    }

    function visit(nodeIndex, parentMatrix) {
      var node = json.nodes && json.nodes[nodeIndex];
      if (!node) return;
      var matrix = mat4Multiply(parentMatrix, mat4FromNode(node));
      var mesh = node.mesh != null && json.meshes && json.meshes[node.mesh];
      if (mesh && mesh.primitives) {
        mesh.primitives.forEach(function (primitive) {
          if (primitive.mode != null && primitive.mode !== 4) return;
          var positionAttr = primitive.attributes && primitive.attributes.POSITION;
          var raw = readAccessor(view, json, binOffset, positionAttr);
          if (!raw || raw.length < 9) return;
          var indices = primitive.indices != null ? readAccessor(view, json, binOffset, primitive.indices) : null;
          var total = indices ? Math.floor(indices.length / 3) : Math.floor(raw.length / 9);
          var step = total > GLB_MAX_TRIANGLES ? Math.ceil(total / GLB_MAX_TRIANGLES) : 1;
          var material = glbMaterialColor(json, primitive, '#d8c9b2');
          function vertex(slot) {
            var i = indices ? Math.floor(indices[slot]) : slot;
            if (i * 3 + 2 >= raw.length) return null;
            return transformPoint(matrix, raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]);
          }
          for (var triangle = 0; triangle < total; triangle += step) {
            var a = vertex(triangle * 3);
            var b = vertex(triangle * 3 + 1);
            var c = vertex(triangle * 3 + 2);
            if (a && b && c) addTriangle([a, b, c], material.color, material.alpha);
          }
        });
      }
      (node.children || []).forEach(function (child) { visit(child, matrix); });
    }

    var scene = json.scenes && json.scenes[json.scene || 0];
    var roots = scene && scene.nodes ? scene.nodes : Object.keys(json.nodes || []).map(Number);
    roots.forEach(function (index) { visit(index, mat4Identity()); });
    if (!positions.length) throw new Error('В GLB нет triangles');
    return {
      vertices: new Float32Array(positions),
      colors: colors,
      alphas: alphas,
      bounds: { min: min, max: max },
      triangles: colors.length
    };
  }

  function loadGlb(url) {
    if (!url) return null;
    if (GLB_CACHE[url]) return GLB_CACHE[url];
    var entry = { status: 'loading', data: null, error: '' };
    GLB_CACHE[url] = entry;
    if (typeof XMLHttpRequest === 'undefined') {
      entry.status = 'error';
      entry.error = 'XMLHttpRequest недоступен';
      return entry;
    }
    try {
      var request = new XMLHttpRequest();
      request.open('GET', url, true);
      request.responseType = 'arraybuffer';
      request.onload = function () {
        if (request.status < 200 || request.status >= 300) {
          entry.status = 'error';
          entry.error = 'HTTP ' + request.status;
          return;
        }
        try {
          entry.data = parseGlb(request.response);
          entry.status = 'ready';
        } catch (e) {
          entry.status = 'error';
          entry.error = e.message;
        }
      };
      request.onerror = function () {
        entry.status = 'error';
        entry.error = 'Ассет не загружен';
      };
      request.send();
    } catch (e) {
      entry.status = 'error';
      entry.error = e.message;
    }
    return entry;
  }

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
  function scale(a, k) { return { x: a.x * k, y: a.y * k, z: a.z * k }; }
  function lerp(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function cross(a, b) {
    return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
  }
  function normalise(v) {
    var length = Math.sqrt(dot(v, v)) || 1;
    return scale(v, 1 / length);
  }

  function hexToRgb(color) {
    var match = /^#?([0-9a-f]{6})$/i.exec(String(color || ''));
    if (!match) return [190, 175, 158];
    var n = parseInt(match[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgba(color, alpha, factor) {
    var rgb = hexToRgb(color);
    var k = factor == null ? 1 : factor;
    return 'rgba(' + Math.round(clamp(rgb[0] * k, 0, 255)) + ',' +
      Math.round(clamp(rgb[1] * k, 0, 255)) + ',' +
      Math.round(clamp(rgb[2] * k, 0, 255)) + ',' + (alpha == null ? 1 : alpha) + ')';
  }

  function mount(container, options) {
    options = options || {};
    /* WebGL — основной рендер: PBR-материалы GLB, HDR-окружение и тени.
     * Software canvas остаётся резервом для окружений без WebGL. */
    if (!options.forceCanvas && window.Room3DWebGL && window.Room3DWebGL.available()) {
      try {
        var webgl = window.Room3DWebGL.mount(container, options);
        if (webgl) return webgl;
      } catch (e) {
        if (console && console.warn) console.warn('[room-3d] WebGL недоступен, используется canvas: ' + e.message);
      }
    }
    var spec = window.RoomBlueprint ? window.RoomBlueprint.normalise(options.roomSpec) : options.roomSpec;
    var art = options.artDirection || {};
    var slots = options.slots || art.layout || [];
    var products = (options.products || []).slice();
    var showroom = !!options.showroom;
    slots.forEach(function (slot) {
      if (slot && slot.product && products.indexOf(slot.product) < 0) products.push(slot.product);
    });

    var canvas = document.createElement('canvas');
    canvas.className = 'room3d-canvas';
    canvas.setAttribute('aria-label', 'Интерактивная 3D-визуализация комнаты');
    container.appendChild(canvas);
    var ctx = canvas.getContext('2d');

    var palette = (art.palette && art.palette.length ? art.palette : STYLE_PALETTES[art.styleKey] || STYLE_PALETTES.cinematic).slice();
    while (palette.length < 4) palette.push(STYLE_PALETTES.cinematic[palette.length]);
    var wallColor = palette[0];
    var accent = palette[1];
    var accent2 = palette[2];
    var floorColor = palette[3];

    /* Фото каталога здесь не используются: сцена строится только по
     * model3d — реальным габаритам, типу геометрии и цвету товара. */

    var maxDim = Math.max(spec.length, spec.width, spec.height);
    var state = {
      mode: showroom || options.mode !== 'inside' ? 'orbit' : 'inside',
      showroom: showroom,
      yaw: options.yaw != null ? options.yaw : (showroom ? -0.72 : -0.68),
      pitch: options.pitch != null ? options.pitch : (showroom ? 0.5 : 0.42),
      distance: options.distance || maxDim * (showroom ? 1.65 : 2.05),
      fov: 58,
      drag: null,
      raf: 0,
      destroyed: false
    };

    var camera = null;
    var primitives = [];
    var glows = [];
    var glbStats = { ready: 0, loading: 0, error: 0 };

    function safeDim(value, fallback) {
      var number = Number(value);
      return isFinite(number) && number > 0 ? number : fallback;
    }

    function requestAsset(model) {
      var asset = model && model.asset;
      if (!asset || !asset.url) return null;
      return loadGlb(asset.url);
    }

    function tintedMaterial(materialColor, tint) {
      if (!materialColor) return tint;
      var rgb = hexToRgb(materialColor);
      var base = hexToRgb(tint);
      var brightness = (rgb[0] + rgb[1] + rgb[2]) / 3;
      var spread = Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
      if (brightness > 225 && spread < 30) return tint;
      if (spread < 12 && brightness > 150) {
        return '#' + glbHex((rgb[0] / 255) * (base[0] / 255)) +
          glbHex((rgb[1] / 255) * (base[1] / 255)) +
          glbHex((rgb[2] / 255) * (base[2] / 255));
      }
      return materialColor;
    }

    /* Готовый GLB от Lux3D заменяет процедурную геометрию: это реальная
     * 3D-модель товара, масштабированная по габаритам его карточки. */
    function addGlbObject(slot, color) {
      var model = slot.model3d || {};
      if (String(model.kind || slot.kind || '').toLowerCase() === 'surface-floor') return false;
      var entry = requestAsset(model);
      if (!entry || entry.status !== 'ready' || !entry.data) return false;
      var geometry = entry.data;
      var bounds = geometry.bounds;
      if (!isFinite(bounds.min.x) || !isFinite(bounds.max.x) ||
          !isFinite(bounds.min.y) || !isFinite(bounds.max.y) ||
          !isFinite(bounds.min.z) || !isFinite(bounds.max.z)) return false;

      /* `wall` у мебели означает «у стены», а не настенный монтаж. Явная
       * напольная позиция слота важнее classifications подобранного товара. */
      var mountedKind = /artwork|mirror|clock|frame|curtain|surface-wall|shelf/i;
      var slotKind = String(slot.kind || '').toLowerCase();
      var mounted = slot.mount === 'wall' ||
        (!!slot.wall && mountedKind.test(slotKind)) ||
        (!!slot.wall && (slot.y == null || Number(slot.y) > 0) &&
          (model.mount === 'wall' || mountedKind.test(String(model.kind || ''))));
      var ceiling = slot.mount === 'ceiling' || model.mount === 'ceiling';
      var targetW = safeDim(mounted ? (slot.width || slot.w) : slot.w, safeDim(model.w, 0.5));
      var targetD = safeDim(slot.d, safeDim(model.d, 0.5));
      var targetH = safeDim(mounted ? (slot.height || slot.h) : slot.h, safeDim(model.h, 0.5));
      var baseY = ceiling
        ? safeDim(slot.y, spec.height - targetH / 2 - 0.05) - targetH / 2
        : mounted
          ? (safeDim(slot.y, model.y || 1.5) - targetH / 2)
          : Math.max(0, Number(slot.y) || 0);

      var sizeX = Math.max(0.001, bounds.max.x - bounds.min.x);
      var sizeY = Math.max(0.001, bounds.max.y - bounds.min.y);
      var sizeZ = Math.max(0.001, bounds.max.z - bounds.min.z);
      var sx = targetW / sizeX;
      var sy = targetH / sizeY;
      var sz = targetD / sizeZ;
      var centerX = (bounds.min.x + bounds.max.x) / 2;
      var centerZ = (bounds.min.z + bounds.max.z) / 2;
      var originX = Number(slot.x) || 0;
      var originZ = Number(slot.z) || 0;
      var cos = Math.cos(Number(slot.rot) || 0);
      var sin = Math.sin(Number(slot.rot) || 0);

      function worldPoint(vertices, index) {
        var lx = (vertices[index] - centerX) * sx;
        var ly = (vertices[index + 1] - bounds.min.y) * sy;
        var lz = (vertices[index + 2] - centerZ) * sz;
        return {
          x: originX + lx * cos - lz * sin,
          y: baseY + ly,
          z: originZ + lx * sin + lz * cos
        };
      }

      var vertices = geometry.vertices;
      for (var i = 0; i < geometry.triangles; i++) {
        var offset = i * 9;
        addPolygon([
          worldPoint(vertices, offset),
          worldPoint(vertices, offset + 3),
          worldPoint(vertices, offset + 6)
        ], tintedMaterial(geometry.colors[i], color), {
          alpha: geometry.alphas[i], shade: 1, stroke: ''
        });
      }
      addLabel(labelPoint(slot, baseY + targetH + 0.12), slot.label || slot.product && slot.product.name);
      glbStats.ready++;
      return true;
    }

    function resize() {
      if (!canvas || !container) return;
      var width = Math.max(1, container.clientWidth || 640);
      var height = Math.max(1, container.clientHeight || 420);
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
    }

    function computeCamera() {
      var target = { x: 0, y: spec.height * 0.36, z: 0 };
      var position;
      var forward;
      if (state.mode === 'inside') {
        position = { x: 0, y: 1.6, z: spec.width / 2 - 0.45 };
        forward = normalise({
          x: Math.sin(state.yaw) * Math.cos(state.pitch),
          y: Math.sin(state.pitch),
          z: -Math.cos(state.yaw) * Math.cos(state.pitch)
        });
        target = add(position, forward);
      } else {
        var cp = Math.cos(state.pitch);
        position = {
          x: target.x + Math.sin(state.yaw) * cp * state.distance,
          y: target.y + Math.sin(state.pitch) * state.distance,
          z: target.z + Math.cos(state.yaw) * cp * state.distance
        };
        forward = normalise(sub(target, position));
      }
      var right = normalise(cross(forward, { x: 0, y: 1, z: 0 }));
      var up = normalise(cross(right, forward));
      return { position: position, target: target, forward: forward, right: right, up: up };
    }

    function toCamera(point) {
      var rel = sub(point, camera.position);
      return { x: dot(rel, camera.right), y: dot(rel, camera.up), z: dot(rel, camera.forward) };
    }

    function project(point) {
      var focal = (canvas.height / 2) / Math.tan(state.fov * PI / 360);
      return {
        x: canvas.width / 2 + point.x / point.z * focal,
        y: canvas.height / 2 - point.y / point.z * focal,
        z: point.z
      };
    }

    function clipPolygon(points) {
      var result = [];
      for (var i = 0; i < points.length; i++) {
        var current = points[i];
        var next = points[(i + 1) % points.length];
        var currentIn = current.z >= NEAR;
        var nextIn = next.z >= NEAR;
        if (currentIn && nextIn) result.push(next);
        else if (currentIn && !nextIn) result.push(intersect(current, next));
        else if (!currentIn && nextIn) {
          result.push(intersect(current, next));
          result.push(next);
        }
      }
      return result;
    }

    function intersect(a, b) {
      var t = (NEAR - a.z) / (b.z - a.z);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR };
    }

    function addPolygon(worldPoints, color, settings) {
      settings = settings || {};
      var cameraPoints = worldPoints.map(toCamera);
      var clipped = clipPolygon(cameraPoints);
      if (clipped.length < 3) return;
      var screen = clipped.map(project);
      var depth = clipped.reduce(function (sum, point) { return sum + point.z; }, 0) / clipped.length;
      primitives.push({
        type: 'polygon', points: screen, depth: depth, color: color,
        alpha: settings.alpha == null ? 1 : settings.alpha,
        shade: settings.shade == null ? 1 : settings.shade,
        stroke: settings.stroke || ''
      });
    }

    function addLine(a, b, color, width, alpha) {
      var ca = toCamera(a);
      var cb = toCamera(b);
      if (ca.z < NEAR && cb.z < NEAR) return;
      if (ca.z < NEAR) ca = intersect(ca, cb);
      if (cb.z < NEAR) cb = intersect(ca, cb);
      primitives.push({
        type: 'line', a: project(ca), b: project(cb),
        depth: (ca.z + cb.z) / 2, color: color, width: width || 1, alpha: alpha == null ? 1 : alpha
      });
    }

    function wallLength(wall) {
      return wall === 'north' || wall === 'south' ? spec.length : spec.width;
    }

    function wallPoint(wall, s, y) {
      if (wall === 'north') return { x: -spec.length / 2 + s, y: y, z: -spec.width / 2 };
      if (wall === 'south') return { x: -spec.length / 2 + s, y: y, z: spec.width / 2 };
      if (wall === 'west') return { x: -spec.length / 2, y: y, z: -spec.width / 2 + s };
      return { x: spec.length / 2, y: y, z: -spec.width / 2 + s };
    }

    function inwardNormal(wall) {
      return scale(WALL_NORMALS[wall] || WALL_NORMALS.north, -1);
    }

    function offsetIntoRoom(point, wall, depth) {
      var inward = inwardNormal(wall);
      return { x: point.x + inward.x * depth, y: point.y, z: point.z + inward.z * depth };
    }

    /* Настенные предметы получают толщину: они остаются видны и сбоку,
     * а не превращаются в плоскую карточку при повороте камеры. */
    function wallBox(slot, width, height, depth, color, opts) {
      opts = opts || {};
      var wall = slot.wall || 'north';
      var length = wallLength(wall);
      var center = clamp(Number(slot.s) || length / 2, width / 2 + 0.02, length - width / 2 - 0.02);
      var y = clamp(slot.y || 1.5, height / 2 + 0.05, Math.max(height / 2 + 0.06, spec.height - height / 2 - 0.05));
      var inward = inwardNormal(wall);
      var back = Math.max(0.008, depth * 0.12);
      var front = Math.max(back + 0.012, depth);
      var corners = [
        wallPoint(wall, center - width / 2, y - height / 2),
        wallPoint(wall, center + width / 2, y - height / 2),
        wallPoint(wall, center + width / 2, y + height / 2),
        wallPoint(wall, center - width / 2, y + height / 2)
      ];
      var backPoints = corners.map(function (point) {
        return { x: point.x + inward.x * back, y: point.y, z: point.z + inward.z * back };
      });
      var frontPoints = corners.map(function (point) {
        return { x: point.x + inward.x * front, y: point.y, z: point.z + inward.z * front };
      });
      var faces = [
        { points: frontPoints, shade: 1.1, color: opts.frontColor || color },
        { points: backPoints.slice().reverse(), shade: 0.72, color: color },
        { points: [backPoints[0], backPoints[1], frontPoints[1], frontPoints[0]], shade: 0.94, color: color },
        { points: [backPoints[1], backPoints[2], frontPoints[2], frontPoints[1]], shade: 0.84, color: color },
        { points: [backPoints[2], backPoints[3], frontPoints[3], frontPoints[2]], shade: 0.8, color: color },
        { points: [backPoints[3], backPoints[0], frontPoints[0], frontPoints[3]], shade: 0.88, color: color }
      ];
      faces.forEach(function (face) {
        addPolygon(face.points, face.color, {
          shade: face.shade, alpha: opts.alpha == null ? 1 : opts.alpha,
          stroke: opts.stroke || 'rgba(45,35,25,.18)'
        });
      });
      return { front: frontPoints, back: backPoints, wall: wall, center: center, y: y, depth: front };
    }

    function openingForWall(wall) {
      var result = [];
      if (spec.door.wall === wall) {
        result.push({ type: 'door', start: spec.door.offset, end: spec.door.offset + spec.door.width,
          bottom: 0, top: spec.door.height });
      }
      if (spec.window.enabled && spec.window.wall === wall) {
        result.push({ type: 'window', start: spec.window.offset, end: spec.window.offset + spec.window.width,
          bottom: spec.window.sill, top: spec.window.sill + spec.window.height });
      }
      return result.sort(function (a, b) { return a.start - b.start; });
    }

    function rectOnWall(wall, from, to, bottom, top, color, alpha) {
      if (to - from < 0.01 || top - bottom < 0.01) return;
      addPolygon([
        wallPoint(wall, from, bottom), wallPoint(wall, to, bottom),
        wallPoint(wall, to, top), wallPoint(wall, from, top)
      ], color, { alpha: alpha == null ? 1 : alpha, shade: 1, stroke: 'rgba(0,0,0,.06)' });
    }

    function addWall(wall) {
      var length = wallLength(wall);
      var openings = openingForWall(wall);
      var cursor = 0;
      openings.forEach(function (opening) {
        rectOnWall(wall, cursor, opening.start, 0, spec.height, wallColor);
        rectOnWall(wall, opening.start, opening.end, 0, opening.bottom, wallColor);
        rectOnWall(wall, opening.start, opening.end, opening.top, spec.height, wallColor);
        addOpeningDetails(wall, opening);
        cursor = opening.end;
      });
      rectOnWall(wall, cursor, length, 0, spec.height, wallColor);
    }

    function addOpeningDetails(wall, opening) {
      var frame = opening.type === 'window' ? '#5b7f91' : '#7a5337';
      [
        [wallPoint(wall, opening.start, opening.bottom), wallPoint(wall, opening.end, opening.bottom)],
        [wallPoint(wall, opening.start, opening.top), wallPoint(wall, opening.end, opening.top)],
        [wallPoint(wall, opening.start, opening.bottom), wallPoint(wall, opening.start, opening.top)],
        [wallPoint(wall, opening.end, opening.bottom), wallPoint(wall, opening.end, opening.top)]
      ].forEach(function (edge) { addLine(edge[0], edge[1], frame, 3, 0.95); });

      if (opening.type === 'window') {
        rectOnWall(wall, opening.start, opening.end, opening.bottom, opening.top,
          art.styleKey === 'neon' ? '#27536c' : '#a8cbdd', 0.42);
        addLine(wallPoint(wall, (opening.start + opening.end) / 2, opening.bottom),
          wallPoint(wall, (opening.start + opening.end) / 2, opening.top), frame, 2, 0.75);
        return;
      }

      var outward = WALL_NORMALS[wall];
      var inward = scale(outward, -1);
      var along = wall === 'north' || wall === 'south' ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
      var angle = PI / 5;
      var hingeBottom = wallPoint(wall, opening.start, 0);
      var hingeTop = wallPoint(wall, opening.start, opening.height || (opening.top - opening.bottom));
      var far = add(add(hingeBottom, scale(along, (opening.end - opening.start) * Math.cos(angle))),
        scale(inward, (opening.end - opening.start) * Math.sin(angle)));
      var farTop = { x: far.x, y: hingeTop.y, z: far.z };
      addPolygon([hingeBottom, far, farTop, hingeTop], '#a87954', { alpha: 0.93, shade: 1, stroke: '#6d4a30' });
    }

    function addFloor() {
      addPolygon([
        { x: -spec.length / 2, y: 0, z: -spec.width / 2 },
        { x: spec.length / 2, y: 0, z: -spec.width / 2 },
        { x: spec.length / 2, y: 0, z: spec.width / 2 },
        { x: -spec.length / 2, y: 0, z: spec.width / 2 }
      ], floorColor, { shade: 1 });

      for (var x = -Math.floor(spec.length / 2); x <= Math.floor(spec.length / 2); x++) {
        addLine({ x: x, y: 0.004, z: -spec.width / 2 }, { x: x, y: 0.004, z: spec.width / 2 },
          'rgba(80,60,40,.16)', 1, 0.8);
      }
      for (var z = -Math.floor(spec.width / 2); z <= Math.floor(spec.width / 2); z++) {
        addLine({ x: -spec.length / 2, y: 0.004, z: z }, { x: spec.length / 2, y: 0.004, z: z },
          'rgba(80,60,40,.16)', 1, 0.8);
      }

      if (state.mode === 'inside') {
        addPolygon([
          { x: -spec.length / 2, y: spec.height, z: -spec.width / 2 },
          { x: -spec.length / 2, y: spec.height, z: spec.width / 2 },
          { x: spec.length / 2, y: spec.height, z: spec.width / 2 },
          { x: spec.length / 2, y: spec.height, z: -spec.width / 2 }
        ], wallColor, { alpha: 0.98, shade: 1.08 });
      }
    }

    function rotatedCorner(slot, dx, dz, y) {
      var cos = Math.cos(slot.rot || 0);
      var sin = Math.sin(slot.rot || 0);
      return {
        x: slot.x + dx * cos - dz * sin,
        y: y,
        z: slot.z + dx * sin + dz * cos
      };
    }

    function addBox(slot, color, alpha) {
      var w = slot.w / 2;
      var d = slot.d / 2;
      var h = slot.h || 0.4;
      var bottom = [
        rotatedCorner(slot, -w, -d, 0), rotatedCorner(slot, w, -d, 0),
        rotatedCorner(slot, w, d, 0), rotatedCorner(slot, -w, d, 0)
      ];
      var top = bottom.map(function (point) { return { x: point.x, y: h, z: point.z }; });
      var faces = [
        { points: [top[0], top[1], top[2], top[3]], shade: 1.16 },
        { points: [bottom[0], bottom[1], top[1], top[0]], shade: 1.02 },
        { points: [bottom[1], bottom[2], top[2], top[1]], shade: 0.88 },
        { points: [bottom[2], bottom[3], top[3], top[2]], shade: 0.78 },
        { points: [bottom[3], bottom[0], top[0], top[3]], shade: 0.94 }
      ];
      faces.forEach(function (face) {
        addPolygon(face.points, color, {
          shade: face.shade, alpha: alpha == null ? 1 : alpha,
          stroke: 'rgba(45,35,25,.18)'
        });
      });
    }

    function addWallPanel(slot, color, alpha, opts) {
      opts = opts || {};
      var panelWidth = slot.width || slot.w || 0.9;
      var panelHeight = slot.height || slot.h || 0.7;
      var depth = Math.max(0.025, Math.min(opts.depth || 0.06, 0.2));
      var result = wallBox(slot, panelWidth, panelHeight, depth,
        opts.frameColor || color, {
          frontColor: color, alpha: alpha == null ? 1 : alpha,
          stroke: opts.stroke || '#7a5337'
        });
      /* Рамка и объёмная панель вместо фотографии. */
      var inset = rgba(color, 1, 0.72);
      var front = result.front;
      [[0, 1], [1, 2], [2, 3], [3, 0]].forEach(function (edge) {
        addLine(lerp(front[edge[0]], front[edge[1]], 0.08),
          lerp(front[edge[0]], front[edge[1]], 0.92), inset, 1, 0.7);
      });
      return result;
    }

    function addGlow(position, color, radius) {
      var cam = toCamera(position);
      if (cam.z < NEAR) return;
      var screen = project(cam);
      glows.push({ x: screen.x, y: screen.y, radius: radius || Math.max(28, canvas.width * 0.05), color: color });
    }

    function shorten(text, length) {
      var value = String(text || '');
      return value.length > length ? value.slice(0, length - 1) + '…' : value;
    }

    function addLabel(position, text) {
      if (!state.showroom || !text) return;
      var cam = toCamera(position);
      if (cam.z < NEAR) return;
      var screen = project(cam);
      primitives.push({
        type: 'label', x: screen.x, y: screen.y, depth: cam.z,
        text: shorten(text, 26)
      });
    }

    function boxFaces(centerSlot, w, d, h, y0, color, opts) {
      opts = opts || {};
      var hw = w / 2;
      var hd = d / 2;
      var base = Object.assign({}, centerSlot, { w: w, d: d });
      var bottom = [
        rotatedCorner(base, -hw, -hd, y0), rotatedCorner(base, hw, -hd, y0),
        rotatedCorner(base, hw, hd, y0), rotatedCorner(base, -hw, hd, y0)
      ];
      var top = bottom.map(function (point) { return { x: point.x, y: y0 + h, z: point.z }; });
      var sideColor = opts.faceColor || color;
      var faces = [
        { points: [top[0], top[1], top[2], top[3]], shade: 1.14, color: opts.topColor || sideColor },
        { points: [bottom[0], bottom[1], top[1], top[0]], shade: 1.0, color: opts.frontColor || sideColor },
        { points: [bottom[1], bottom[2], top[2], top[1]], shade: 0.9, color: sideColor },
        { points: [bottom[2], bottom[3], top[3], top[2]], shade: 0.8, color: sideColor },
        { points: [bottom[3], bottom[0], top[0], top[3]], shade: 0.94, color: sideColor },
        { points: [bottom[0], bottom[3], bottom[2], bottom[1]], shade: 0.7, color: sideColor }
      ];
      faces.forEach(function (face) {
        addPolygon(face.points, face.color, {
          shade: face.shade, alpha: opts.alpha == null ? 1 : opts.alpha,
          stroke: opts.stroke || 'rgba(45,35,25,.16)'
        });
      });
    }

    function addCylinder(slot, radius, y0, height, color, segments, opts) {
      opts = opts || {};
      segments = segments || 10;
      var top = [];
      var bottom = [];
      for (var i = 0; i < segments; i++) {
        var a = (i / segments) * Math.PI * 2;
        var p = { x: slot.x + Math.cos(a) * radius, z: slot.z + Math.sin(a) * radius };
        bottom.push({ x: p.x, y: y0, z: p.z });
        top.push({ x: p.x, y: y0 + height, z: p.z });
      }
      addPolygon(top, opts.topColor || color, {
        shade: 1.12, alpha: opts.alpha == null ? 1 : opts.alpha,
        stroke: opts.stroke || 'rgba(45,35,25,.12)'
      });
      addPolygon(bottom.slice().reverse(), color, {
        shade: 0.72, alpha: opts.alpha == null ? 1 : opts.alpha,
        stroke: opts.stroke || 'rgba(45,35,25,.12)'
      });
      for (var j = 0; j < segments; j++) {
        var n = (j + 1) % segments;
        addPolygon([bottom[j], bottom[n], top[n], top[j]], color, { shade: 0.88 + 0.2 * Math.abs(Math.cos((j / segments) * Math.PI * 2)), alpha: opts.alpha == null ? 1 : opts.alpha, stroke: opts.stroke || 'rgba(45,35,25,.1)' });
      }
    }

    function addRug(slot, color) {
      var thickness = Math.max(0.018, slot.h || 0.025);
      boxFaces(slot, slot.w, slot.d, thickness, 0.006, color, {
        topColor: rgba(color, 1, 1.08), alpha: 0.96,
        stroke: 'rgba(70,50,35,.22)'
      });
      var inset = Object.assign({}, slot, { w: slot.w * 0.88, d: slot.d * 0.88 });
      boxFaces(inset, inset.w, inset.d, 0.002, 0.006 + thickness + 0.001,
        rgba(color, 1, 1.18), { alpha: 0.2, stroke: 'rgba(255,255,255,.2)' });
    }

    function addSofa(slot, color) {
      var seatH = Math.max(0.35, slot.h * 0.48);
      var backH = slot.h;
      var armW = Math.min(0.18, slot.w * 0.12);
      var backD = Math.min(0.28, slot.d * 0.28);
      boxFaces(slot, slot.w, slot.d, seatH, 0, color, { frontColor: rgba(color, 1, 1.04) });
      // back
      var backSlot = Object.assign({}, slot, { x: slot.x, z: slot.z });
      var backCenter = rotatedCorner(slot, 0, -slot.d / 2 + backD / 2, 0);
      boxFaces({ x: backCenter.x, z: backCenter.z, rot: slot.rot }, slot.w - armW * 0.4, backD, backH, 0, color, { faceColor: rgba(color, 1, 0.9) });
      // arms
      [-1, 1].forEach(function (side) {
        var armCenter = rotatedCorner(slot, side * (slot.w / 2 - armW / 2), 0.02, 0);
        boxFaces({ x: armCenter.x, z: armCenter.z, rot: slot.rot }, armW, slot.d * 0.92, seatH + 0.14, 0, color, { faceColor: rgba(color, 1, 0.95) });
      });
      // cushions
      [-1, 1].forEach(function (side) {
        var c = rotatedCorner(slot, side * slot.w * 0.2, 0.02, 0);
        boxFaces({ x: c.x, z: c.z, rot: slot.rot }, slot.w * 0.34, slot.d * 0.45, 0.08, seatH, '#f4eee7', { alpha: 0.9 });
      });
    }

    function addBed(slot, color) {
      var baseH = Math.max(0.22, slot.h * 0.45);
      var headH = Math.max(baseH + 0.45, slot.h + 0.5);
      boxFaces(slot, slot.w, slot.d, baseH, 0, '#6b5848', {});
      boxFaces(slot, slot.w * 0.96, slot.d * 0.96, 0.12, baseH, '#f0e8de', { topColor: '#f7f3ee', stroke: 'rgba(70,50,35,.08)' });
      // headboard
      var headCenter = rotatedCorner(slot, 0, -slot.d / 2 + 0.06, 0);
      boxFaces({ x: headCenter.x, z: headCenter.z, rot: slot.rot }, slot.w, 0.12, headH, 0, color, { frontColor: rgba(color, 1, 1.06) });
      // pillows
      [-1, 1].forEach(function (side) {
        var p = rotatedCorner(slot, side * slot.w * 0.2, -slot.d * 0.25, 0);
        boxFaces({ x: p.x, z: p.z, rot: slot.rot }, slot.w * 0.32, 0.45, 0.1, baseH + 0.12, '#faf7f2', { alpha: 0.95 });
      });
      // blanket
      var b = rotatedCorner(slot, 0, slot.d * 0.16, 0);
      boxFaces({ x: b.x, z: b.z, rot: slot.rot }, slot.w * 0.82, slot.d * 0.45, 0.05, baseH + 0.12, accent, { alpha: 0.88 });
    }

    function addTable(slot, color) {
      var topH = 0.05;
      var legH = Math.max(0.3, slot.h - topH);
      boxFaces(slot, slot.w, slot.d, topH, legH, color, { topColor: rgba(color, 1, 1.08) });
      var dx = slot.w / 2 - 0.07;
      var dz = slot.d / 2 - 0.07;
      [[-1,-1],[1,-1],[1,1],[-1,1]].forEach(function (s) {
        var p = rotatedCorner(slot, s[0] * dx, s[1] * dz, 0);
        boxFaces({ x: p.x, z: p.z, rot: slot.rot }, 0.06, 0.06, legH, 0, '#8a7460', {});
      });
    }

    function addChair(slot, color) {
      var seatH = Math.max(0.42, slot.h * 0.48);
      boxFaces(slot, slot.w, slot.d, 0.06, seatH, color, { topColor: rgba(color, 1, 1.08) });
      var backCenter = rotatedCorner(slot, 0, -slot.d / 2 + 0.05, 0);
      boxFaces({ x: backCenter.x, z: backCenter.z, rot: slot.rot }, slot.w, 0.08, slot.h, 0, color, { faceColor: rgba(color,1,0.92) });
      var dx = slot.w / 2 - 0.05;
      var dz = slot.d / 2 - 0.05;
      [[-1,-1],[1,-1],[1,1],[-1,1]].forEach(function (s) {
        var p = rotatedCorner(slot, s[0] * dx, s[1] * dz, 0);
        boxFaces({ x: p.x, z: p.z, rot: slot.rot }, 0.05, 0.05, seatH, 0, '#7f6a57', {});
      });
    }

    function addWardrobe(slot, color) {
      boxFaces(slot, slot.w, slot.d, slot.h, 0, color, { frontColor: rgba(color, 1, 1.04) });
      var handleX = slot.w * 0.08;
      [-handleX, handleX].forEach(function (offset) {
        var p = rotatedCorner(slot, offset, slot.d / 2 + 0.01, 0);
        addLine({ x: p.x, y: slot.h * 0.48, z: p.z }, { x: p.x, y: slot.h * 0.6, z: p.z }, '#d8c8af', 2, 0.9);
      });
      addLine(rotatedCorner(slot, 0, slot.d / 2 + 0.01, slot.h * 0.05), rotatedCorner(slot, 0, slot.d / 2 + 0.01, slot.h * 0.95), 'rgba(50,40,30,.25)', 1, 0.8);
    }

    function addLamp(slot, color) {
      var baseH = 0.04;
      var poleH = Math.max(0.2, slot.h - 0.28);
      var shadeH = Math.max(0.18, slot.h - baseH - poleH);
      addCylinder(slot, Math.max(0.1, slot.w * 0.35), 0, baseH, '#8a7a69', 12, {});
      addCylinder(slot, 0.025, baseH, poleH, '#b9a78f', 10, {});
      addCylinder(slot, Math.max(0.12, slot.w * 0.45), baseH + poleH, shadeH, color, 14, { topColor: '#f8f1df', alpha: 0.92 });
      addGlow({ x: slot.x, y: slot.h + 0.05, z: slot.z }, '#ffe8b0', Math.max(24, canvas.width * 0.04));
    }

    function addVase(slot, color) {
      var r = Math.max(0.08, slot.w * 0.35);
      addCylinder(slot, r * 0.85, 0, slot.h * 0.18, rgba(color, 1, 0.85), 12, {});
      addCylinder(slot, r, slot.h * 0.18, slot.h * 0.62, color, 14, { topColor: rgba(color, 1, 0.92), alpha: 0.96 });
      addCylinder(slot, r * 0.45, slot.h * 0.8, slot.h * 0.2, rgba(color, 1, 0.75), 12, {});
      // simple stems
      [ -0.04, 0, 0.04 ].forEach(function (offset, i) {
        addLine({ x: slot.x + offset, y: slot.h * 0.85, z: slot.z }, { x: slot.x + offset * 0.4, y: slot.h + 0.25 + i * 0.05, z: slot.z + (i - 1) * 0.03 }, '#6b8f5a', 2, 0.9);
        var top = { x: slot.x + offset * 0.4, y: slot.h + 0.25 + i * 0.05, z: slot.z + (i - 1) * 0.03 };
        addPolygon([
          { x: top.x - 0.04, y: top.y - 0.03, z: top.z },
          { x: top.x + 0.04, y: top.y - 0.03, z: top.z },
          { x: top.x + 0.03, y: top.y + 0.05, z: top.z },
          { x: top.x - 0.03, y: top.y + 0.05, z: top.z }
        ], i === 1 ? accent : accent2, { alpha: 0.82, stroke: 'rgba(60,40,30,.08)' });
      });
      /* Габариты и цвет задаются model3d; фото карточки в 3D не выводятся. */
    }

    function addPlant(slot, color) {
      var potH = Math.max(0.18, slot.h * 0.28);
      var r = Math.max(0.12, slot.w * 0.36);
      addCylinder(slot, r * 0.82, 0, potH * 0.25, '#8a644f', 12, {});
      addCylinder(slot, r, potH * 0.25, potH * 0.75, color, 14, { topColor: '#6d5746' });
      for (var i = 0; i < 7; i++) {
        var ang = (i / 7) * Math.PI * 2;
        var leafH = slot.h - potH + (i % 2) * 0.12;
        var tip = { x: slot.x + Math.cos(ang) * r * 0.9, y: potH + leafH, z: slot.z + Math.sin(ang) * r * 0.9 };
        var baseL = { x: slot.x + Math.cos(ang + 0.2) * 0.03, y: potH, z: slot.z + Math.sin(ang + 0.2) * 0.03 };
        var baseR = { x: slot.x + Math.cos(ang - 0.2) * 0.03, y: potH, z: slot.z + Math.sin(ang - 0.2) * 0.03 };
        addPolygon([baseL, baseR, tip], i % 2 ? '#648a57' : '#7ea46d', { alpha: 0.92, stroke: 'rgba(30,50,20,.08)' });
      }
      /* Листья распределены по кругу — растение видно без фото-подложки. */
    }

    function labelPoint(slot, height) {
      if (slot.x != null && slot.z != null) {
        return { x: slot.x, y: height == null ? slot.h || 0 : height, z: slot.z };
      }
      if (slot.wall) return wallPoint(slot.wall, Number(slot.s) || 0, slot.y || 1.4);
      return { x: 0, y: height || 0, z: 0 };
    }

    function addWallSample(slot, color) {
      var material = String((slot.model3d && slot.model3d.material) || '');
      var result = addWallPanel(slot, color, 0.98, {
        frameColor: rgba(color, 1, 0.82), depth: 0.055,
        stroke: 'rgba(60,45,30,.24)'
      });
      var front = result.front;
      var lines = /плитк|керамогранит|tile/i.test(material) ? 3 : 2;
      for (var i = 1; i < lines; i++) {
        var t = i / lines;
        addLine(lerp(front[0], front[1], t), lerp(front[3], front[2], t),
          rgba(color, 1, 0.72), 1, 0.55);
      }
      addLabel(labelPoint(slot, (slot.y || 1.3) + (slot.height || slot.h || 1) / 2 + 0.12), slot.label || slot.product && slot.product.name);
    }

    function addFloorSample(slot, color) {
      /* Материал пола покрывает всю комнату, а не маленький лоскут в центре. */
      var y = 0.003;
      var points = [
        { x: -spec.length / 2, y: y, z: -spec.width / 2 },
        { x: spec.length / 2, y: y, z: -spec.width / 2 },
        { x: spec.length / 2, y: y, z: spec.width / 2 },
        { x: -spec.length / 2, y: y, z: spec.width / 2 }
      ];
      addPolygon(points, color, { shade: 1.02, alpha: 0.72, stroke: 'rgba(70,50,35,.12)' });
      var step = 0.6;
      for (var x = -spec.length / 2 + step; x < spec.length / 2; x += step) {
        addLine({ x: x, y: y + 0.002, z: -spec.width / 2 },
          { x: x, y: y + 0.002, z: spec.width / 2 }, rgba(color, 1, 0.7), 1, 0.45);
      }
      addLabel({ x: 0, y: 0.18, z: -spec.width / 2 + 0.18 },
        slot.label || slot.product && slot.product.name);
    }

    function addWallDisc(slot, radius, color) {
      var wall = slot.wall || 'north';
      var center = clamp(Number(slot.s) || wallLength(wall) / 2, radius, wallLength(wall) - radius);
      var y = clamp(slot.y || 1.7, radius, Math.max(radius + 0.06, spec.height - radius - 0.05));
      var depth = Math.max(0.025, Math.min(0.12, slot.d || 0.05));
      var backPoints = [];
      var frontPoints = [];
      var segments = 14;
      for (var i = 0; i < segments; i++) {
        var angle = (i / segments) * Math.PI * 2;
        var point = wallPoint(wall, center + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
        backPoints.push(offsetIntoRoom(point, wall, depth * 0.12));
        frontPoints.push(offsetIntoRoom(point, wall, depth));
      }
      addPolygon(frontPoints, rgba(color, 1, 1.06), { shade: 1, stroke: '#8a7a69' });
      addPolygon(backPoints.slice().reverse(), color, { shade: 0.7, stroke: '#8a7a69' });
      for (var j = 0; j < segments; j++) {
        var next = (j + 1) % segments;
        addPolygon([backPoints[j], backPoints[next], frontPoints[next], frontPoints[j]],
          rgba(color, 1, 0.82), { shade: 0.84, stroke: 'rgba(70,50,35,.14)' });
      }
      var hub = offsetIntoRoom(wallPoint(wall, center, y), wall, depth + 0.002);
      addLine(hub, offsetIntoRoom(wallPoint(wall, center, y + radius * 0.55), wall, depth + 0.002),
        '#4a3a2c', 2, 0.9);
      addLine(hub, offsetIntoRoom(wallPoint(wall, center + radius * 0.38, y + radius * 0.12), wall, depth + 0.002),
        '#4a3a2c', 2, 0.9);
      addLabel(labelPoint(slot, y + radius + 0.1), slot.label || slot.product && slot.product.name);
    }

    function addPouf(slot, color) {
      var h = slot.h || 0.46;
      addCylinder(slot, Math.max(0.12, slot.w * 0.45), 0, h, color, 16, {
        topColor: rgba(color, 1, 1.12)
      });
      addCylinder(slot, Math.max(0.12, slot.w * 0.45), h * 0.44, 0.025, rgba(color, 1, 0.78), 16, {});
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addDresser(slot, color, drawers) {
      var h = slot.h || 0.85;
      boxFaces(slot, slot.w, slot.d, h, 0, color, { frontColor: rgba(color, 1, 1.05) });
      var count = drawers || 3;
      for (var i = 1; i < count; i++) {
        var y = h * i / count;
        addLine(rotatedCorner(slot, -slot.w / 2 + 0.02, slot.d / 2 + 0.006, y),
          rotatedCorner(slot, slot.w / 2 - 0.02, slot.d / 2 + 0.006, y), 'rgba(60,45,30,.3)', 1, 0.85);
      }
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addNightstand(slot, color) {
      addDresser(slot, color, 2);
    }

    function addDesk(slot, color) {
      addTable(slot, color);
      var back = rotatedCorner(slot, 0, -slot.d / 2 + 0.04, 0);
      boxFaces({ x: back.x, z: back.z, rot: slot.rot }, slot.w * 0.86, 0.04,
        Math.max(0.18, (slot.h || 0.75) * 0.35), 0.08, rgba(color, 1, 0.9), {});
      addLabel(labelPoint(slot, (slot.h || 0.75) + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addConsole(slot, color) {
      var h = slot.h || 0.8;
      boxFaces(slot, slot.w, slot.d, 0.05, h - 0.05, color, { topColor: rgba(color, 1, 1.08) });
      boxFaces(slot, slot.w * 0.9, slot.d * 0.75, 0.035, h * 0.42, rgba(color, 1, 0.9), {});
      [-1, 1].forEach(function (side) {
        var p = rotatedCorner(slot, side * (slot.w / 2 - 0.05), 0, 0);
        boxFaces({ x: p.x, z: p.z, rot: slot.rot }, 0.05, slot.d * 0.8, h - 0.05, 0, rgba(color, 1, 0.82), {});
      });
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addShelf(slot, color) {
      var y = slot.y || 1.6;
      boxFaces(slot, slot.w, slot.d, slot.h || 0.06, y, color, { topColor: rgba(color, 1, 1.08) });
      [-1, 1].forEach(function (side) {
        var p = rotatedCorner(slot, side * (slot.w / 2 - 0.08), 0, 0);
        addLine({ x: p.x, y: y - 0.16, z: p.z }, { x: p.x, y: y, z: p.z }, '#8a7460', 2, 0.8);
      });
      addLabel(labelPoint(slot, y + 0.22), slot.label || slot.product && slot.product.name);
    }

    function addPillow(slot, color) {
      var h = slot.h || 0.16;
      boxFaces(slot, slot.w, slot.d, h, 0.02, color, { topColor: rgba(color, 1, 1.08), alpha: 0.96 });
      addLine(rotatedCorner(slot, -slot.w / 2 + 0.03, 0, h + 0.023),
        rotatedCorner(slot, slot.w / 2 - 0.03, 0, h + 0.023), 'rgba(255,255,255,.55)', 1, 0.8);
      addLabel(labelPoint(slot, h + 0.18), slot.label || slot.product && slot.product.name);
    }

    function addThrow(slot, color) {
      var layers = 3;
      for (var i = 0; i < layers; i++) {
        var p = rotatedCorner(slot, i * 0.02, i * 0.015, 0);
        boxFaces({ x: p.x, z: p.z, rot: slot.rot }, slot.w * (1 - i * 0.04), slot.d * (1 - i * 0.04),
          0.045, 0.015 + i * 0.045, i === layers - 1 ? color : rgba(color, 1, 0.9 - i * 0.08),
          i === layers - 1 ? { topColor: rgba(color, 1, 1.08) } : {});
      }
      addLabel(labelPoint(slot, 0.25), slot.label || slot.product && slot.product.name);
    }

    function addCurtain(slot, color) {
      var wall = slot.wall || 'north';
      var length = wallLength(wall);
      var center = clamp(Number(slot.s) || length / 2, 0.2, length - 0.2);
      var width = slot.width || slot.w || 1.6;
      var height = slot.height || slot.h || 1.9;
      var top = clamp((slot.y || 1.2) + height / 2, 0.8, spec.height - 0.05);
      var bottom = Math.max(0.04, top - height);
      var middle = (top + bottom) / 2;
      var foldWidth = Math.max(0.04, (width - 0.08) / 4);
      [-1, 1].forEach(function (side) {
        [0, 1].forEach(function (fold) {
          var offset = side * (width / 2 - foldWidth * (fold + 0.5) - 0.02);
          var item = Object.assign({}, slot, { wall: wall, s: center + offset, y: middle });
          wallBox(item, foldWidth, top - bottom, 0.075, color, {
            frontColor: rgba(color, 1, fold ? 1.06 : 0.94),
            stroke: 'rgba(50,40,30,.12)'
          });
        });
      });
      addLabel(labelPoint(slot, top + 0.1), slot.label || slot.product && slot.product.name);
    }

    function addBowl(slot, color) {
      var h = slot.h || 0.1;
      var r = Math.max(0.06, slot.w / 2);
      addCylinder(slot, r, 0, h * 0.7, color, 16, { topColor: rgba(color, 1, 0.82) });
      addCylinder(slot, r * 0.86, h * 0.55, h * 0.45, rgba(color, 1, 0.76), 16, { topColor: rgba(color, 1, 0.5), alpha: 0.9 });
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addBasket(slot, color) {
      var h = slot.h || 0.25;
      var r = Math.max(0.08, slot.w / 2);
      addCylinder(slot, r * 0.82, 0, h * 0.22, rgba(color, 1, 0.8), 14, {});
      addCylinder(slot, r, h * 0.22, h * 0.78, color, 16, { topColor: rgba(color, 1, 0.7) });
      [-1, 1].forEach(function (side) {
        addLine({ x: slot.x + side * r * 0.75, y: h * 0.45, z: slot.z },
          { x: slot.x + side * r * 0.55, y: h + 0.12, z: slot.z }, '#8d7a63', 2, 0.85);
      });
      addLabel(labelPoint(slot, h + 0.22), slot.label || slot.product && slot.product.name);
    }

    function addJug(slot, color) {
      var h = slot.h || 0.25;
      var r = Math.max(0.06, slot.w * 0.38);
      addCylinder(slot, r * 0.78, 0, h * 0.2, rgba(color, 1, 0.85), 14, {});
      addCylinder(slot, r, h * 0.2, h * 0.68, color, 16, { topColor: rgba(color, 1, 0.72), alpha: 0.94 });
      addCylinder(slot, r * 0.55, h * 0.88, h * 0.12, rgba(color, 1, 0.8), 12, {});
      addLine({ x: slot.x + r, y: h * 0.7, z: slot.z }, { x: slot.x + r * 1.5, y: h * 0.55, z: slot.z }, color, 3, 0.9);
      addLine({ x: slot.x + r * 1.5, y: h * 0.55, z: slot.z }, { x: slot.x + r, y: h * 0.3, z: slot.z }, color, 3, 0.9);
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addTray(slot, color) {
      var h = slot.h || 0.04;
      boxFaces(slot, slot.w, slot.d, h, 0, color, { topColor: rgba(color, 1, 1.08) });
      [-1, 1].forEach(function (side) {
        addLine(rotatedCorner(slot, -slot.w / 2, side * slot.d / 2, h + 0.01),
          rotatedCorner(slot, slot.w / 2, side * slot.d / 2, h + 0.01), rgba(color, 1, 0.7), 2, 0.85);
      });
      addLabel(labelPoint(slot, h + 0.15), slot.label || slot.product && slot.product.name);
    }

    function addCandle(slot, color) {
      var h = slot.h || 0.25;
      var offsets = [-0.06, 0.02, 0.08];
      offsets.forEach(function (offset, index) {
        var p = rotatedCorner(slot, offset, (index - 1) * 0.03, 0);
        var item = { x: p.x, z: p.z };
        addCylinder(item, 0.035, 0, h * (0.7 + index * 0.1), index === 1 ? '#f4eee2' : color, 10, {});
        addGlow({ x: p.x, y: h * (0.8 + index * 0.1), z: p.z }, '#ffd89a', Math.max(18, canvas.width * 0.025));
      });
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addFigure(slot, color) {
      var h = slot.h || 0.2;
      var r = Math.max(0.04, slot.w * 0.42);
      var top = { x: slot.x, y: h * 1.05, z: slot.z };
      var bottom = { x: slot.x, y: 0, z: slot.z };
      var ring = [];
      for (var i = 0; i < 4; i++) {
        var angle = i * PI / 2;
        ring.push({ x: slot.x + Math.cos(angle) * r, y: h * 0.55, z: slot.z + Math.sin(angle) * r });
      }
      ring.forEach(function (point, index) {
        var next = ring[(index + 1) % ring.length];
        addPolygon([top, point, next], color, {
          shade: 1 + index * 0.03, alpha: 0.94, stroke: 'rgba(255,255,255,.35)'
        });
        addPolygon([bottom, next, point], rgba(color, 1, 0.78), {
          shade: 0.82, alpha: 0.94, stroke: 'rgba(255,255,255,.2)'
        });
      });
      addGlow({ x: slot.x, y: h * 0.7, z: slot.z }, '#ffe6b4', Math.max(26, canvas.width * 0.035));
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addDispenser(slot, color) {
      var h = slot.h || 0.2;
      var r = Math.max(0.035, slot.w * 0.4);
      addCylinder(slot, r, 0, h * 0.82, color, 12, { topColor: rgba(color, 1, 0.78) });
      addCylinder({ x: slot.x, z: slot.z }, r * 0.4, h * 0.82, h * 0.12, '#d8c8af', 10, {});
      addLine({ x: slot.x, y: h * 0.94, z: slot.z },
        { x: slot.x + r * 1.2, y: h * 0.94, z: slot.z }, '#d8c8af', 2, 0.9);
      addLabel(labelPoint(slot, h + 0.16), slot.label || slot.product && slot.product.name);
    }

    function addCeilingLamp(slot, color, subKind) {
      var h = slot.h || (subKind === 'chandelier' ? 0.5 : 0.28);
      var y = slot.y || (spec.height - 0.35);
      var r = Math.max(0.12, slot.w * 0.4);
      addLine({ x: slot.x, y: spec.height, z: slot.z }, { x: slot.x, y: y + h, z: slot.z }, '#8d7b66', 2, 0.85);
      if (subKind === 'chandelier') {
        for (var i = 0; i < 5; i++) {
          var angle = (i / 5) * Math.PI * 2;
          var p = { x: slot.x + Math.cos(angle) * r, z: slot.z + Math.sin(angle) * r };
          addLine({ x: slot.x, y: y + h, z: slot.z }, { x: p.x, y: y + h * 0.5, z: p.z }, '#8d7b66', 1, 0.8);
          addCylinder(p, r * 0.28, y, h * 0.5, color, 10, { topColor: '#f8f1df', alpha: 0.92 });
          addGlow({ x: p.x, y: y - 0.03, z: p.z }, '#ffe8b0', Math.max(20, canvas.width * 0.025));
        }
      } else {
        addCylinder(slot, r, y, h, color, 14, { topColor: '#f8f1df', alpha: 0.92 });
        addGlow({ x: slot.x, y: y - 0.03, z: slot.z }, '#ffe8b0', Math.max(28, canvas.width * 0.04));
      }
      addLabel(labelPoint(slot, y + h + 0.12), slot.label || slot.product && slot.product.name);
    }

    function addLampVariant(slot, color) {
      var subKind = (slot.model3d && slot.model3d.subKind) || '';
      if (subKind === 'pendant' || subKind === 'chandelier' || subKind === 'ceiling' ||
          (slot.model3d && slot.model3d.mount === 'ceiling')) {
        addCeilingLamp(slot, color, subKind);
      } else {
        addLamp(slot, color);
        addLabel(labelPoint(slot, (slot.h || 0.5) + 0.16), slot.label || slot.product && slot.product.name);
      }
    }

    function addObject(slot, color) {
      var model = slot.model3d || {};
      if (addGlbObject(slot, color)) return;
      var kind = model.kind || slot.kind;
      switch (kind) {
        case 'rug': addRug(slot, color); addLabel(labelPoint(slot, 0.16), slot.label || slot.product && slot.product.name); break;
        case 'surface-floor': addFloorSample(slot, color); break;
        case 'surface-wall': addWallSample(slot, color); break;
        case 'sofa': addSofa(slot, color); addLabel(labelPoint(slot, (slot.h || 0.8) + 0.16), slot.label || slot.product && slot.product.name); break;
        case 'bed': addBed(slot, color); addLabel(labelPoint(slot, (slot.h || 0.6) + 0.18), slot.label || slot.product && slot.product.name); break;
        case 'table': addTable(slot, color); addLabel(labelPoint(slot, (slot.h || 0.75) + 0.16), slot.label || slot.product && slot.product.name); break;
        case 'desk': addDesk(slot, color); break;
        case 'armchair': addSofa(slot, color); addLabel(labelPoint(slot, (slot.h || 0.9) + 0.16), slot.label || slot.product && slot.product.name); break;
        case 'chair': addChair(slot, color); addLabel(labelPoint(slot, (slot.h || 0.9) + 0.16), slot.label || slot.product && slot.product.name); break;
        case 'stool': addChair(slot, color); break;
        case 'pouf': addPouf(slot, color); break;
        case 'wardrobe': addWardrobe(slot, color); addLabel(labelPoint(slot, (slot.h || 2) + 0.16), slot.label || slot.product && slot.product.name); break;
        case 'dresser': addDresser(slot, color, 4); break;
        case 'nightstand': addNightstand(slot, color); break;
        case 'console': addConsole(slot, color); break;
        case 'shelf': addShelf(slot, color); break;
        case 'clock': addWallDisc(slot, Math.max(0.12, (slot.width || slot.w || 0.4) / 2), color); break;
        case 'artwork': addWallPanel(slot, color); addLabel(labelPoint(slot, (slot.y || 1.6) + 0.45), slot.label || slot.product && slot.product.name); break;
        case 'mirror': addWallPanel(slot, color, 1, { stroke: '#c5a059', frontColor: rgba(color, 1, 1.3) }); addLabel(labelPoint(slot, (slot.y || 1.5) + 0.45), slot.label || slot.product && slot.product.name); break;
        case 'frame': addWallPanel(slot, color); break;
        case 'curtain': addCurtain(slot, color); break;
        case 'lamp-table':
        case 'lamp-floor':
        case 'lamp-pendant':
        case 'lamp-chandelier':
        case 'lamp-ceiling':
          addLampVariant(slot, color); break;
        case 'lamp': addLamp(slot, color); break;
        case 'vase': addVase(slot, color); addLabel(labelPoint(slot, (slot.h || 0.3) + 0.16), slot.label || slot.product && slot.product.name); break;
        case 'bowl': addBowl(slot, color); break;
        case 'basket': addBasket(slot, color); break;
        case 'jug': addJug(slot, color); break;
        case 'tray': addTray(slot, color); break;
        case 'candle': addCandle(slot, color); break;
        case 'figure': addFigure(slot, color); break;
        case 'dispenser': addDispenser(slot, color); break;
        case 'pillow': addPillow(slot, color); break;
        case 'throw': addThrow(slot, color); break;
        case 'plant': addPlant(slot, color); addLabel(labelPoint(slot, (slot.h || 0.8) + 0.16), slot.label || slot.product && slot.product.name); break;
        default:
          boxFaces(slot, slot.w, slot.d, slot.h, 0, color, { frontColor: rgba(color, 1, 1.08) });
          addLabel(labelPoint(slot, (slot.h || 0.4) + 0.16), slot.label || slot.product && slot.product.name);
      }
    }

    function buildScene() {
      primitives = [];
      glows = [];
      glbStats = { ready: 0, loading: 0, error: 0 };
      camera = computeCamera();
      addFloor();

      ['north', 'east', 'south', 'west'].forEach(function (wall) {
        if (state.mode === 'orbit') {
          var center = wallPoint(wall, wallLength(wall) / 2, spec.height / 2);
          var outward = WALL_NORMALS[wall];
          if (dot(outward, sub(camera.position, center)) > 0) return;
        }
        addWall(wall);
      });

      slots.forEach(function (slot, index) {
        var product = slot.product || null;
        var color = slot.color || product && product.color || palette[(index + 1) % palette.length];
        var asset = requestAsset(slot.model3d);
        if (asset && asset.status === 'loading') glbStats.loading++;
        if (asset && asset.status === 'error') glbStats.error++;
        addObject(slot, color);
      });
    }

    function draw() {
      if (state.destroyed) return;
      buildScene();
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      var gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
      gradient.addColorStop(0, state.mode === 'inside' ? '#e7ded2' : '#f7f3ee');
      gradient.addColorStop(1, '#e6ded4');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      primitives.sort(function (a, b) { return b.depth - a.depth; });
      primitives.forEach(function (primitive) {
        if (primitive.type === 'label') {
          ctx.globalAlpha = 1;
          ctx.font = Math.round(10 * ratio) + 'px system-ui, sans-serif';
          var textWidth = ctx.measureText(primitive.text).width;
          ctx.fillStyle = 'rgba(28,23,18,.72)';
          ctx.fillRect(primitive.x - textWidth / 2 - 5 * ratio, primitive.y - 11 * ratio,
            textWidth + 10 * ratio, 15 * ratio);
          ctx.fillStyle = '#fffaf2';
          ctx.textAlign = 'center';
          ctx.fillText(primitive.text, primitive.x, primitive.y);
          return;
        }
        ctx.globalAlpha = primitive.alpha;
        ctx.beginPath();
        if (primitive.type === 'polygon') {
          primitive.points.forEach(function (point, index) {
            if (index === 0) ctx.moveTo(point.x, point.y);
            else ctx.lineTo(point.x, point.y);
          });
          ctx.closePath();
          ctx.fillStyle = rgba(primitive.color, 1, primitive.shade || 1);
          ctx.fill();
          if (primitive.stroke) {
            ctx.strokeStyle = primitive.stroke;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = primitive.color;
          ctx.lineWidth = primitive.width;
          ctx.beginPath();
          ctx.moveTo(primitive.a.x, primitive.a.y);
          ctx.lineTo(primitive.b.x, primitive.b.y);
          ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;

      glows.forEach(function (glow) {
        var radial = ctx.createRadialGradient(glow.x, glow.y, 0, glow.x, glow.y, glow.radius);
        radial.addColorStop(0, rgba(glow.color, 0.5, 1));
        radial.addColorStop(1, rgba(glow.color, 0, 1));
        ctx.fillStyle = radial;
        ctx.fillRect(glow.x - glow.radius, glow.y - glow.radius, glow.radius * 2, glow.radius * 2);
      });

      ctx.fillStyle = 'rgba(30,25,20,.66)';
      ctx.fillRect(16 * ratio, canvas.height - 42 * ratio, 340 * ratio, 28 * ratio);
      ctx.fillStyle = '#fff';
      ctx.font = Math.round(13 * ratio) + 'px system-ui, sans-serif';
      ctx.textAlign = 'left';
      var hudText = state.showroom
        ? '3D-витрина каталога · ' + slots.length + ' товаров Лемана ПРО'
        : spec.length.toFixed(2) + ' × ' + spec.width.toFixed(2) + ' × ' + spec.height.toFixed(2) +
          ' м · ' + (state.mode === 'inside' ? 'вид изнутри' : 'обзор снаружи');
      if (glbStats.ready) hudText += ' · Lux3D ' + glbStats.ready;
      ctx.fillText(hudText, 26 * ratio, canvas.height - 23 * ratio);

      state.raf = window.requestAnimationFrame(draw);
    }

    function rotate(dx, dy) {
      state.yaw -= Number(dx) * 0.006;
      state.pitch = clamp(state.pitch + Number(dy) * 0.004,
        state.mode === 'inside' ? -1.1 : 0.08,
        state.mode === 'inside' ? 1.1 : 1.3);
    }

    function zoom(delta) {
      if (state.mode === 'inside') state.fov = clamp(state.fov + Number(delta), 34, 95);
      else state.distance = clamp(state.distance * (1 + Number(delta) * 0.03), maxDim * 0.8, maxDim * 4.2);
    }

    function setMode(mode) {
      if (mode !== 'orbit' && mode !== 'inside') return;
      state.mode = mode;
      if (mode === 'inside') { state.yaw = 0; state.pitch = 0; state.fov = 62; }
      else { state.yaw = -0.68; state.pitch = 0.42; state.distance = maxDim * 2.05; state.fov = 58; }
    }

    function onPointerDown(event) {
      if (event.button && event.button !== 0) return;
      state.drag = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture && canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('dragging');
    }
    function onPointerMove(event) {
      if (!state.drag) return;
      rotate(event.clientX - state.drag.x, event.clientY - state.drag.y);
      state.drag.x = event.clientX;
      state.drag.y = event.clientY;
    }
    function onPointerUp() {
      state.drag = null;
      canvas.classList.remove('dragging');
    }
    function onWheel(event) {
      event.preventDefault();
      zoom(event.deltaY < 0 ? -3 : 3);
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', resize);

    resize();
    state.raf = window.requestAnimationFrame(draw);

    return {
      canvas: canvas,
      rotate: rotate,
      zoom: zoom,
      setMode: setMode,
      getMode: function () { return state.mode; },
      getAngles: function () { return { yaw: state.yaw, pitch: state.pitch, fov: state.fov }; },
      destroy: function () {
        state.destroyed = true;
        window.cancelAnimationFrame(state.raf);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas.removeEventListener('wheel', onWheel);
        window.removeEventListener('resize', resize);
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      }
    };
  }

  function mountShowroom(container, options) {
    options = options || {};
    var products = options.products || [];
    var spec = Product3D && Product3D.showroomSpec
      ? Product3D.showroomSpec(products.length)
      : { length: 12, width: 10, height: 3.3, door: { wall: 'south', offset: 0, width: 0.9, height: 2.1 }, window: { enabled: false } };
    var slots = Product3D && Product3D.buildShowroomSlots
      ? Product3D.buildShowroomSlots(products, spec)
      : [];
    return mount(container, Object.assign({}, options, {
      roomSpec: spec, slots: slots, products: products, showroom: true, mode: 'orbit'
    }));
  }

  window.Room3D = {
    mount: mount,
    mountShowroom: mountShowroom,
    parseGlb: parseGlb,
    rendererName: function () {
      return window.Room3DWebGL && window.Room3DWebGL.available() ? 'webgl' : 'canvas';
    }
  };
})();
