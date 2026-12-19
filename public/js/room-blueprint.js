/* DecorMatch room blueprint: параметры комнаты → проверенный план → миниатюра
 * для 3D-сцены. Все размеры задаются пользователем в метрах. */
(function () {
  'use strict';

  var WALL_LABELS = {
    north: 'северная',
    east: 'восточная',
    south: 'южная',
    west: 'западная'
  };

  var ROOM_LABELS = {
    living: 'Гостиная',
    bedroom: 'Спальня',
    kitchen: 'Кухня',
    office: 'Кабинет',
    bathroom: 'Ванная'
  };

  function number(value, fallback, min, max) {
    var parsed = Number(String(value == null ? '' : value).replace(',', '.'));
    if (!isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }

  function wallLength(spec, wall) {
    return wall === 'north' || wall === 'south' ? spec.length : spec.width;
  }

  function normalise(raw) {
    raw = raw || {};
    var spec = {
      roomType: ROOM_LABELS[raw.roomType] ? raw.roomType : 'living',
      length: number(raw.length, 5, 1.5, 20),
      width: number(raw.width, 4, 1.5, 20),
      height: number(raw.height, 2.7, 2, 6),
      door: {},
      window: {}
    };

    var doorWall = WALL_LABELS[raw.door && raw.door.wall] ? raw.door.wall : 'south';
    var doorLen = wallLength(spec, doorWall);
    var doorWidth = number(raw.door && raw.door.width, 0.9, 0.6, Math.min(1.5, doorLen - 0.2));
    spec.door = {
      wall: doorWall,
      offset: number(raw.door && raw.door.offset, Math.max(0, (doorLen - doorWidth) / 2), 0, doorLen - doorWidth),
      width: doorWidth,
      height: number(raw.door && raw.door.height, 2.1, 1.8, Math.min(2.4, spec.height - 0.05)),
      bottom: 0
    };

    var windowWall = WALL_LABELS[raw.window && raw.window.wall] ? raw.window.wall : 'north';
    var windowLen = wallLength(spec, windowWall);
    var windowWidth = number(raw.window && raw.window.width, 1.8, 0.5, Math.min(3.5, windowLen - 0.2));
    var windowHeight = number(raw.window && raw.window.height, 1.4, 0.6, Math.min(2.4, spec.height - 0.5));
    spec.window = {
      enabled: raw.window ? raw.window.enabled !== false : true,
      wall: windowWall,
      offset: number(raw.window && raw.window.offset, Math.max(0, (windowLen - windowWidth) / 2), 0, windowLen - windowWidth),
      width: windowWidth,
      height: windowHeight,
      sill: number(raw.window && raw.window.sill, 0.8, 0.2, Math.max(0.2, spec.height - windowHeight - 0.1))
    };
    spec.area = Math.round(spec.length * spec.width * 10) / 10;
    spec.volume = Math.round(spec.length * spec.width * spec.height * 10) / 10;
    return spec;
  }

  function overlap(a0, a1, b0, b1) { return a0 < b1 && b0 < a1; }

  function validate(spec) {
    if (!spec) return 'Заполните параметры комнаты';
    if (spec.length < 1.5 || spec.width < 1.5 || spec.height < 2) return 'Размеры комнаты слишком малы';
    if (spec.length > 20 || spec.width > 20 || spec.height > 6) return 'Размеры комнаты слишком велики';
    if (spec.door.width > wallLength(spec, spec.door.wall) - 0.2) return 'Дверь не помещается на выбранной стене';
    if (spec.door.offset + spec.door.width > wallLength(spec, spec.door.wall) + 0.001) return 'Дверь выходит за пределы стены';
    if (spec.door.height > spec.height - 0.05) return 'Дверь выше комнаты';
    if (!spec.window.enabled) return '';
    if (spec.window.width > wallLength(spec, spec.window.wall) - 0.2) return 'Окно не помещается на выбранной стене';
    if (spec.window.offset + spec.window.width > wallLength(spec, spec.window.wall) + 0.001) return 'Окно выходит за пределы стены';
    if (spec.window.sill + spec.window.height > spec.height - 0.05) return 'Окно выходит за пределы стены по высоте';
    if (spec.door.wall === spec.window.wall &&
        overlap(spec.door.offset, spec.door.offset + spec.door.width,
          spec.window.offset, spec.window.offset + spec.window.width)) {
      return 'Дверь и окно на одной стене пересекаются — измените отступы';
    }
    return '';
  }

  function draw(canvas, raw) {
    if (!canvas) return;
    var spec = normalise(raw);
    var ratio = Math.min(window.devicePixelRatio || 1, 2);
    var cssWidth = Math.max(320, canvas.clientWidth || 600);
    var cssHeight = Math.max(280, canvas.clientHeight || 420);
    canvas.width = Math.round(cssWidth * ratio);
    canvas.height = Math.round(cssHeight * ratio);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    var pad = 58;
    var scale = Math.min((cssWidth - pad * 2) / spec.length, (cssHeight - pad * 2) / spec.width);
    var cx = cssWidth / 2;
    var cy = cssHeight / 2;
    function px(x) { return cx + x * scale; }
    function py(z) { return cy + z * scale; }

    ctx.fillStyle = '#fcfaf7';
    ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#f3ede4';
    ctx.fillRect(px(-spec.length / 2), py(-spec.width / 2), spec.length * scale, spec.width * scale);

    ctx.strokeStyle = 'rgba(120, 104, 88, .16)';
    ctx.lineWidth = 1;
    for (var gx = -Math.floor(spec.length / 2); gx <= Math.floor(spec.length / 2); gx++) {
      ctx.beginPath(); ctx.moveTo(px(gx), py(-spec.width / 2)); ctx.lineTo(px(gx), py(spec.width / 2)); ctx.stroke();
    }
    for (var gz = -Math.floor(spec.width / 2); gz <= Math.floor(spec.width / 2); gz++) {
      ctx.beginPath(); ctx.moveTo(px(-spec.length / 2), py(gz)); ctx.lineTo(px(spec.length / 2), py(gz)); ctx.stroke();
    }

    function openingSegments(wall, opening) {
      var len = wallLength(spec, wall);
      var start = -len / 2 + opening.offset;
      var end = start + opening.width;
      return { start: start, end: end, len: len };
    }

    function drawWall(wall) {
      var len = wallLength(spec, wall);
      var openings = [];
      if (spec.door.wall === wall) {
        var door = openingSegments(wall, spec.door);
        door.type = 'door';
        openings.push(door);
      }
      if (spec.window.enabled && spec.window.wall === wall) {
        var win = openingSegments(wall, spec.window);
        win.type = 'window';
        openings.push(win);
      }
      openings.sort(function (a, b) { return a.start - b.start; });

      ctx.strokeStyle = '#6f5f50';
      ctx.lineWidth = 5;
      ctx.lineCap = 'square';
      var cursor = -len / 2;
      openings.forEach(function (op) {
        drawWallSegment(wall, cursor, op.start);
        drawOpening(wall, op);
        cursor = op.end;
      });
      drawWallSegment(wall, cursor, len / 2);
    }

    function drawWallSegment(wall, from, to) {
      if (to - from < 0.01) return;
      ctx.strokeStyle = '#6f5f50';
      ctx.lineWidth = 5;
      ctx.beginPath();
      if (wall === 'north') { ctx.moveTo(px(from), py(-spec.width / 2)); ctx.lineTo(px(to), py(-spec.width / 2)); }
      if (wall === 'south') { ctx.moveTo(px(from), py(spec.width / 2)); ctx.lineTo(px(to), py(spec.width / 2)); }
      if (wall === 'west') { ctx.moveTo(px(-spec.length / 2), py(from)); ctx.lineTo(px(-spec.length / 2), py(to)); }
      if (wall === 'east') { ctx.moveTo(px(spec.length / 2), py(from)); ctx.lineTo(px(spec.length / 2), py(to)); }
      ctx.stroke();
    }

    function drawOpening(wall, op) {
      var isWindow = op.type === 'window';
      ctx.strokeStyle = isWindow ? '#6aa7c7' : '#b46b4a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (wall === 'north') {
        ctx.moveTo(px(op.start), py(-spec.width / 2)); ctx.lineTo(px(op.end), py(-spec.width / 2));
      } else if (wall === 'south') {
        ctx.moveTo(px(op.start), py(spec.width / 2)); ctx.lineTo(px(op.end), py(spec.width / 2));
      } else if (wall === 'west') {
        ctx.moveTo(px(-spec.length / 2), py(op.start)); ctx.lineTo(px(-spec.length / 2), py(op.end));
      } else {
        ctx.moveTo(px(spec.length / 2), py(op.start)); ctx.lineTo(px(spec.length / 2), py(op.end));
      }
      ctx.stroke();

      if (wall === 'north' || wall === 'south') {
        var y = py(wall === 'north' ? -spec.width / 2 : spec.width / 2);
        ctx.fillStyle = isWindow ? '#34718c' : '#a85638';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(isWindow ? 'ОКНО' : 'ДВЕРЬ', (px(op.start) + px(op.end)) / 2, y + (wall === 'north' ? -10 : 18));
      } else {
        var x = px(wall === 'west' ? -spec.length / 2 : spec.length / 2);
        ctx.save();
        ctx.translate(x + (wall === 'west' ? -12 : 12), (py(op.start) + py(op.end)) / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = isWindow ? '#34718c' : '#a85638';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(isWindow ? 'ОКНО' : 'ДВЕРЬ', 0, 0);
        ctx.restore();
      }
    }

    ['north', 'east', 'south', 'west'].forEach(drawWall);

    ctx.fillStyle = '#7a6a5c';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ROOM_LABELS[spec.roomType] + ' · ' + spec.area.toFixed(1) + ' м²', cx, cy + 4);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('высота ' + spec.height.toFixed(2) + ' м', cx, cy + 22);

    ctx.strokeStyle = '#a08d78';
    ctx.lineWidth = 1;
    var bottomY = py(spec.width / 2) + 34;
    ctx.beginPath();
    ctx.moveTo(px(-spec.length / 2), bottomY); ctx.lineTo(px(spec.length / 2), bottomY);
    ctx.moveTo(px(-spec.length / 2), bottomY - 5); ctx.lineTo(px(-spec.length / 2), bottomY + 5);
    ctx.moveTo(px(spec.length / 2), bottomY - 5); ctx.lineTo(px(spec.length / 2), bottomY + 5);
    ctx.stroke();
    ctx.fillStyle = '#6f5f50';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('длина ' + spec.length.toFixed(2) + ' м', cx, bottomY + 17);

    var leftX = px(-spec.length / 2) - 34;
    ctx.beginPath();
    ctx.moveTo(leftX, py(-spec.width / 2)); ctx.lineTo(leftX, py(spec.width / 2));
    ctx.moveTo(leftX - 5, py(-spec.width / 2)); ctx.lineTo(leftX + 5, py(-spec.width / 2));
    ctx.moveTo(leftX - 5, py(spec.width / 2)); ctx.lineTo(leftX + 5, py(spec.width / 2));
    ctx.stroke();
    ctx.save();
    ctx.translate(leftX - 14, cy);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('ширина ' + spec.width.toFixed(2) + ' м', 0, 0);
    ctx.restore();

    ctx.fillStyle = '#b46b4a';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('↑ СЕВЕР', 14, 20);
  }

  function toDataURL(raw) {
    var canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 420;
    canvas.style.width = '640px';
    canvas.style.height = '420px';
    draw(canvas, raw);
    return canvas.toDataURL('image/png');
  }

  window.RoomBlueprint = {
    WALL_LABELS: WALL_LABELS,
    ROOM_LABELS: ROOM_LABELS,
    normalise: normalise,
    validate: validate,
    draw: draw,
    toDataURL: toDataURL
  };
})();
