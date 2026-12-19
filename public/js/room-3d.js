/* DecorMatch room 3D viewer: чертёж комнаты → интерактивная 3D-визуализация.
 * Собственный software-рендерер на canvas без внешних библиотек: стены с дверью
 * и окном, мебель и товары каталога вращаются мышью и переключаются в вид изнутри. */
(function () {
  'use strict';

  var PI = Math.PI;
  var NEAR = 0.08;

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

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
  function scale(a, k) { return { x: a.x * k, y: a.y * k, z: a.z * k }; }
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

  function loadImage(src) {
    return new Promise(function (resolve) {
      if (!src) return resolve(null);
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { resolve(null); };
      image.src = src;
    });
  }

  function mount(container, options) {
    options = options || {};
    var spec = window.RoomBlueprint ? window.RoomBlueprint.normalise(options.roomSpec) : options.roomSpec;
    var art = options.artDirection || {};
    var slots = options.slots || art.layout || [];
    var products = options.products || [];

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

    var images = Object.create(null);
    products.forEach(function (product) {
      if (product && product.id && product.image) {
        images[product.id] = null;
        loadImage(product.image).then(function (image) { images[product.id] = image; });
      }
    });

    var maxDim = Math.max(spec.length, spec.width, spec.height);
    var state = {
      mode: options.mode === 'inside' ? 'inside' : 'orbit',
      yaw: options.yaw != null ? options.yaw : -0.68,
      pitch: options.pitch != null ? options.pitch : 0.42,
      distance: options.distance || maxDim * 2.05,
      fov: 58,
      drag: null,
      raf: 0,
      destroyed: false
    };

    var camera = null;
    var primitives = [];
    var glows = [];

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
        stroke: settings.stroke || '', image: settings.image || null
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

    function addWallPanel(slot, color, image, alpha) {
      var panelWidth = slot.width || slot.w || 0.9;
      var panelHeight = slot.height || slot.h || 0.7;
      var length = wallLength(slot.wall);
      var center = clamp(Number(slot.s) || length / 2, panelWidth / 2 + 0.02, length - panelWidth / 2 - 0.02);
      var bottom = clamp(slot.y || 1.45, panelHeight / 2 + 0.1, spec.height - panelHeight / 2 - 0.1);
      var points = [
        wallPoint(slot.wall, center - panelWidth / 2, bottom - panelHeight / 2),
        wallPoint(slot.wall, center + panelWidth / 2, bottom - panelHeight / 2),
        wallPoint(slot.wall, center + panelWidth / 2, bottom + panelHeight / 2),
        wallPoint(slot.wall, center - panelWidth / 2, bottom + panelHeight / 2)
      ];
      addPolygon(points, color, { alpha: alpha == null ? 1 : alpha, shade: 1, stroke: '#7a5337', image: image });
    }

    function addBillboard(position, image, color) {
      var size = 0.42;
      var hw = size / 2;
      var hh = size * 0.38;
      var points = [
        add(add(position, scale(camera.right, -hw)), scale(camera.up, -hh)),
        add(add(position, scale(camera.right, hw)), scale(camera.up, -hh)),
        add(add(position, scale(camera.right, hw)), scale(camera.up, hh)),
        add(add(position, scale(camera.right, -hw)), scale(camera.up, hh))
      ];
      addPolygon(points, color, { alpha: 0.96, shade: 1, stroke: 'rgba(255,255,255,.9)', image: image });
    }

    function addGlow(position, color) {
      var cam = toCamera(position);
      if (cam.z < NEAR) return;
      var screen = project(cam);
      glows.push({ x: screen.x, y: screen.y, radius: Math.max(28, canvas.width * 0.05), color: color });
    }

    function buildScene() {
      primitives = [];
      glows = [];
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
        var image = product ? images[product.id] : null;
        var color = slot.color || palette[(index + 1) % palette.length];
        if (slot.kind === 'artwork' || slot.kind === 'mirror') {
          addWallPanel(slot, color, image);
          return;
        }
        var height = slot.h || 0.4;
        addBox(slot, color, slot.kind === 'rug' ? 0.96 : 1);
        if (slot.kind === 'lamp') {
          addGlow({ x: slot.x, y: height + 0.12, z: slot.z }, accent2);
        }
        if (image) {
          addBillboard({ x: slot.x, y: height + 0.34, z: slot.z }, image, color);
        }
      });
    }

    function drawImagePolygon(primitive) {
      var image = primitive.image;
      if (!image || !image.naturalWidth) return false;
      var xs = primitive.points.map(function (p) { return p.x; });
      var ys = primitive.points.map(function (p) { return p.y; });
      var left = Math.min.apply(null, xs);
      var right = Math.max.apply(null, xs);
      var top = Math.min.apply(null, ys);
      var bottom = Math.max.apply(null, ys);
      var ratio = image.naturalWidth / image.naturalHeight;
      var bw = right - left;
      var bh = bottom - top;
      var width = bw;
      var height = width / ratio;
      if (height > bh) { height = bh; width = height * ratio; }
      ctx.drawImage(image, left + (bw - width) / 2, top + (bh - height) / 2, width, height);
      return true;
    }

    function draw() {
      if (state.destroyed) return;
      buildScene();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      var gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
      gradient.addColorStop(0, state.mode === 'inside' ? '#e7ded2' : '#f7f3ee');
      gradient.addColorStop(1, '#e6ded4');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      primitives.sort(function (a, b) { return b.depth - a.depth; });
      primitives.forEach(function (primitive) {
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
          ctx.save();
          ctx.clip();
          drawImagePolygon(primitive);
          ctx.restore();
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

      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      ctx.fillStyle = 'rgba(30,25,20,.66)';
      ctx.fillRect(16 * ratio, canvas.height - 42 * ratio, 320 * ratio, 28 * ratio);
      ctx.fillStyle = '#fff';
      ctx.font = Math.round(13 * ratio) + 'px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(spec.length.toFixed(2) + ' × ' + spec.width.toFixed(2) + ' × ' + spec.height.toFixed(2) +
        ' м · ' + (state.mode === 'inside' ? 'вид изнутри' : 'обзор снаружи'), 26 * ratio, canvas.height - 23 * ratio);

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

  window.Room3D = { mount: mount };
})();
