/* DecorMatch — описания 3D-моделей для товаров каталога.
 * Модуль работает и в браузере, и в Node.js. Каждая карточка Лемана ПРО
 * получает model3d: тип геометрии, габариты в метрах, способ монтажа и
 * цвет. Эти же данные используют 3D-витрина каталога и генератор комнаты.
 */
(function (root, factory) {
  var api = factory();
  root.Product3D = api;
  if (root.window && root.window !== root) root.window.Product3D = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT = {
    'surface-wall': { w: 1.06, d: 0.02, h: 2.2, y: 1.2, mount: 'wall' },
    'surface-floor': { w: 1.6, d: 1.2, h: 0.02, y: 0, mount: 'floor' },
    sofa: { w: 2.1, d: 0.95, h: 0.82, mount: 'floor' },
    armchair: { w: 0.85, d: 0.8, h: 0.85, mount: 'floor' },
    chair: { w: 0.46, d: 0.5, h: 0.9, mount: 'floor' },
    stool: { w: 0.4, d: 0.4, h: 0.55, mount: 'floor' },
    pouf: { w: 0.4, d: 0.4, h: 0.46, mount: 'floor' },
    bed: { w: 1.6, d: 2, h: 0.6, mount: 'floor' },
    wardrobe: { w: 1, d: 0.55, h: 2, mount: 'floor' },
    dresser: { w: 1.2, d: 0.45, h: 0.85, mount: 'floor' },
    desk: { w: 1.4, d: 0.7, h: 0.75, mount: 'floor' },
    table: { w: 1.2, d: 0.7, h: 0.75, mount: 'floor' },
    nightstand: { w: 0.45, d: 0.42, h: 0.5, mount: 'floor' },
    console: { w: 0.8, d: 0.3, h: 0.8, mount: 'floor' },
    shelf: { w: 0.9, d: 0.25, h: 0.06, y: 1.6, mount: 'wall' },
    vase: { w: 0.18, d: 0.18, h: 0.3, mount: 'floor' },
    bowl: { w: 0.25, d: 0.25, h: 0.1, mount: 'floor' },
    basket: { w: 0.28, d: 0.28, h: 0.25, mount: 'floor' },
    jug: { w: 0.16, d: 0.16, h: 0.25, mount: 'floor' },
    tray: { w: 0.24, d: 0.24, h: 0.04, mount: 'floor' },
    artwork: { w: 0.9, d: 0.04, h: 0.65, y: 1.6, mount: 'wall' },
    mirror: { w: 0.6, d: 0.05, h: 1.2, y: 1.5, mount: 'wall' },
    clock: { w: 0.4, d: 0.05, h: 0.4, y: 1.75, mount: 'wall' },
    frame: { w: 0.25, d: 0.03, h: 0.32, y: 1.6, mount: 'wall' },
    candle: { w: 0.08, d: 0.08, h: 0.25, mount: 'floor' },
    figure: { w: 0.15, d: 0.15, h: 0.2, mount: 'floor' },
    'lamp-table': { w: 0.3, d: 0.3, h: 0.5, mount: 'floor' },
    'lamp-floor': { w: 0.4, d: 0.4, h: 1.6, mount: 'floor' },
    'lamp-pendant': { w: 0.4, d: 0.4, h: 0.5, y: 2.2, mount: 'ceiling' },
    'lamp-chandelier': { w: 0.7, d: 0.7, h: 0.5, y: 2.2, mount: 'ceiling' },
    'lamp-ceiling': { w: 0.5, d: 0.5, h: 0.15, y: 2.65, mount: 'ceiling' },
    pillow: { w: 0.5, d: 0.5, h: 0.16, mount: 'floor' },
    rug: { w: 1.6, d: 1.2, h: 0.025, mount: 'floor' },
    throw: { w: 1.5, d: 0.9, h: 0.06, mount: 'floor' },
    curtain: { w: 1.8, d: 0.08, h: 2, y: 1.2, mount: 'wall' },
    dispenser: { w: 0.1, d: 0.1, h: 0.2, mount: 'floor' },
    plant: { w: 0.45, d: 0.45, h: 0.8, mount: 'floor' },
    box: { w: 0.35, d: 0.35, h: 0.4, mount: 'floor' }
  };

  var LIMITS = {
    'surface-wall': { w: [0.4, 4], d: [0.01, 0.1], h: [0.8, 3] },
    'surface-floor': { w: [0.4, 4], d: [0.4, 3.5], h: [0.01, 0.05] },
    sofa: { w: [1.1, 3.2], d: [0.6, 1.2], h: [0.6, 1.1] },
    armchair: { w: [0.5, 1.3], d: [0.5, 1.1], h: [0.6, 1.2] },
    chair: { w: [0.35, 1], d: [0.35, 1], h: [0.5, 1.2] },
    stool: { w: [0.25, 0.8], d: [0.25, 0.8], h: [0.3, 0.9] },
    pouf: { w: [0.25, 0.9], d: [0.25, 0.9], h: [0.25, 0.7] },
    bed: { w: [0.8, 2.2], d: [1.5, 2.4], h: [0.35, 1.2] },
    wardrobe: { w: [0.4, 2.8], d: [0.3, 0.9], h: [0.6, 2.5] },
    dresser: { w: [0.4, 2.2], d: [0.3, 0.8], h: [0.35, 1.4] },
    desk: { w: [0.6, 2.2], d: [0.4, 1], h: [0.5, 1] },
    table: { w: [0.4, 2.2], d: [0.35, 1.2], h: [0.35, 1] },
    nightstand: { w: [0.25, 0.9], d: [0.25, 0.8], h: [0.25, 0.9] },
    console: { w: [0.4, 1.8], d: [0.15, 0.6], h: [0.25, 1.2] },
    shelf: { w: [0.25, 2], d: [0.05, 0.5], h: [0.03, 0.12] },
    vase: { w: [0.08, 0.6], d: [0.08, 0.6], h: [0.1, 1] },
    bowl: { w: [0.1, 0.6], d: [0.1, 0.6], h: [0.04, 0.3] },
    basket: { w: [0.12, 0.7], d: [0.12, 0.7], h: [0.08, 0.6] },
    jug: { w: [0.08, 0.4], d: [0.08, 0.4], h: [0.12, 0.5] },
    tray: { w: [0.1, 0.7], d: [0.1, 0.7], h: [0.02, 0.1] },
    artwork: { w: [0.2, 2.4], d: [0.01, 0.1], h: [0.2, 1.6] },
    mirror: { w: [0.2, 2], d: [0.01, 0.1], h: [0.3, 2.2] },
    clock: { w: [0.15, 1], d: [0.01, 0.1], h: [0.15, 1] },
    frame: { w: [0.1, 0.8], d: [0.01, 0.08], h: [0.1, 1] },
    candle: { w: [0.03, 0.3], d: [0.03, 0.3], h: [0.05, 0.5] },
    figure: { w: [0.05, 0.5], d: [0.05, 0.5], h: [0.05, 0.6] },
    'lamp-table': { w: [0.15, 0.8], d: [0.15, 0.8], h: [0.2, 1] },
    'lamp-floor': { w: [0.2, 1], d: [0.2, 1], h: [0.6, 2.1] },
    'lamp-pendant': { w: [0.2, 1.2], d: [0.2, 1.2], h: [0.15, 0.9] },
    'lamp-chandelier': { w: [0.3, 1.6], d: [0.3, 1.6], h: [0.15, 1] },
    'lamp-ceiling': { w: [0.2, 1.2], d: [0.2, 1.2], h: [0.05, 0.4] },
    pillow: { w: [0.2, 1], d: [0.2, 1], h: [0.05, 0.35] },
    rug: { w: [0.5, 4.5], d: [0.4, 3.5], h: [0.01, 0.06] },
    throw: { w: [0.5, 3], d: [0.4, 2.5], h: [0.02, 0.25] },
    curtain: { w: [0.4, 4], d: [0.02, 0.2], h: [0.8, 2.8] },
    dispenser: { w: [0.05, 0.3], d: [0.05, 0.3], h: [0.08, 0.5] },
    plant: { w: [0.15, 1], d: [0.15, 1], h: [0.2, 2.4] },
    box: { w: [0.1, 1], d: [0.1, 1], h: [0.1, 1] }
  };

  var LABELS = {
    'surface-wall': 'Отделка стен', 'surface-floor': 'Отделка пола',
    sofa: 'Диван', armchair: 'Кресло', chair: 'Стул', stool: 'Табурет',
    pouf: 'Пуф', bed: 'Кровать', wardrobe: 'Шкаф', dresser: 'Комод',
    desk: 'Письменный стол', table: 'Стол', nightstand: 'Тумба',
    console: 'Консоль', shelf: 'Полка', vase: 'Ваза', bowl: 'Миска',
    basket: 'Корзина', jug: 'Кувшин', tray: 'Поднос', artwork: 'Картина',
    mirror: 'Зеркало', clock: 'Часы', frame: 'Рамка', candle: 'Свечи',
    figure: 'Световая фигура', 'lamp-table': 'Настольная лампа',
    'lamp-floor': 'Торшер', 'lamp-pendant': 'Подвесной светильник',
    'lamp-chandelier': 'Люстра', 'lamp-ceiling': 'Потолочный светильник',
    pillow: 'Подушка', rug: 'Ковёр', throw: 'Плед', curtain: 'Штора',
    dispenser: 'Дозатор', plant: 'Растение', box: 'Предмет'
  };

  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  function parseNumber(value) {
    var parsed = parseFloat(String(value == null ? '' : value).replace(',', '.'));
    return isFinite(parsed) ? parsed : 0;
  }

  function normalCm(value) {
    // В демо-каталоге встречаются значения вида 1002 вместо 100.2 см.
    if (value > 250 && value < 3000) return value / 10;
    return value;
  }

  function parseSize(product, kind) {
    var text = [product && product.name, product && product.description,
      product && product.categoryName, JSON.stringify((product && product.attributes) || {})]
        .join(' ').toLowerCase();
    var found = text.match(/(\d+(?:[.,]\d+)?)\s*[xх×]\s*(\d+(?:[.,]\d+)?)(?:\s*[xх×]\s*(\d+(?:[.,]\d+)?))?\s*(мм|mm|см|cm|м|m)?/);
    var out = { w: 0, d: 0, h: 0, source: '' };
    if (found) {
      var unit = (found[4] || 'см').toLowerCase();
      var factor = unit === 'м' || unit === 'm' ? 1 : unit === 'мм' || unit === 'mm' ? 0.001 : 0.01;
      var a = normalCm(parseNumber(found[1])) * factor;
      var b = normalCm(parseNumber(found[2])) * factor;
      var c = found[3] ? normalCm(parseNumber(found[3])) * factor : 0;
      out.source = 'dimensions';
      var tallKinds = ['wardrobe', 'dresser', 'nightstand', 'console'];
      if (tallKinds.indexOf(kind) >= 0 && c) {
        out.w = a;
        out.h = Math.max(b, c);
        out.d = Math.min(b, c);
      } else if (kind === 'artwork' || kind === 'mirror' || kind === 'clock' || kind === 'frame' || kind === 'curtain') {
        out.w = a;
        out.h = b || c;
        out.d = DEFAULT[kind].d;
      } else if (kind === 'rug' || kind === 'throw' || kind === 'pillow' || kind === 'surface-floor') {
        out.w = Math.max(a, b);
        out.d = Math.min(a, b);
        if (kind !== 'surface-floor') out.h = c || DEFAULT[kind].h;
      } else if (kind === 'surface-wall') {
        out.w = a;
        out.h = b || DEFAULT[kind].h;
        out.d = DEFAULT[kind].d;
      } else {
        out.w = a;
        out.d = b;
        out.h = c;
      }
    }
    if (!out.h) {
      var height = text.match(/(?:высота|height)\D{0,8}(\d+(?:[.,]\d+)?)\s*(мм|mm|см|cm|м|m)?/);
      if (height) {
        var hu = (height[2] || 'см').toLowerCase();
        out.h = parseNumber(height[1]) * (hu === 'м' || hu === 'm' ? 1 : hu === 'мм' || hu === 'mm' ? 0.001 : 0.01);
        out.source = out.source || 'height';
      }
    }
    if (!out.w || !out.d) {
      var diameter = text.match(/(?:диаметр|diameter|ø|d)\D{0,6}(\d+(?:[.,]\d+)?)\s*(мм|mm|см|cm|м|m)?/);
      if (diameter) {
        var du = (diameter[2] || 'см').toLowerCase();
        var dv = parseNumber(diameter[1]) * (du === 'м' || du === 'm' ? 1 : du === 'мм' || du === 'mm' ? 0.001 : 0.01);
        if (!out.w) out.w = dv;
        if (!out.d) out.d = dv;
        out.source = out.source || 'diameter';
      }
    }
    if (!out.w && !out.d && !out.h) {
      var single = text.match(/(?:^|\D)(\d+(?:[.,]\d+)?)\s*(мм|mm|см|cm|м|m)(?:\D|$)/);
      if (single) {
        var su = (single[2] || 'см').toLowerCase();
        var sv = parseNumber(single[1]) * (su === 'м' || su === 'm' ? 1 : su === 'мм' || su === 'mm' ? 0.001 : 0.01);
        if (kind === 'vase' || kind === 'candle' || kind === 'figure' || kind === 'dispenser' ||
            kind.indexOf('lamp') === 0 || kind === 'bowl' || kind === 'basket' || kind === 'jug') {
          out.h = sv;
          out.source = 'single-height';
        }
      }
    }
    return out;
  }

  function fit(kind, parsed) {
    var base = DEFAULT[kind] || DEFAULT.box;
    var limit = LIMITS[kind] || LIMITS.box;
    function value(candidate, fallback, range) {
      if (!candidate || !isFinite(candidate) || candidate <= 0) return fallback;
      return clamp(candidate, range[0], range[1]);
    }
    return {
      w: value(parsed.w, base.w, limit.w),
      d: value(parsed.d, base.d || base.w, limit.d),
      h: value(parsed.h, base.h, limit.h),
      y: base.y || 0,
      mount: base.mount || 'floor',
      sizeSource: parsed.source || 'category-default'
    };
  }

  function classify(product) {
    product = product || {};
    var name = String(product.name || '');
    var text = [name, product.description, product.categoryName, (product.tags || []).join(' ')]
      .join(' ').toLowerCase();
    var kind = 'box';
    var subKind = '';

    if (product.category === 'materials' || /обо|краск|ламинат|керамогранит|плитк|материал/.test(text)) {
      kind = /ламинат|паркет|напольн|(?:керамогранит|плитк)(?!.*настен)/.test(text) &&
        !/плитк.*настен|настен.*плитк/.test(text) ? 'surface-floor' : 'surface-wall';
    } else if (/торшер/.test(text)) {
      kind = 'lamp-floor'; subKind = 'floor';
    } else if (/люстр/.test(text)) {
      kind = 'lamp-chandelier'; subKind = 'chandelier';
    } else if (/подвесн/.test(text)) {
      kind = 'lamp-pendant'; subKind = 'pendant';
    } else if (/потолочн/.test(text)) {
      kind = 'lamp-ceiling'; subKind = 'ceiling';
    } else if (/ламп/.test(text)) {
      kind = 'lamp-table'; subKind = 'table';
    } else if (/светильник/.test(text)) {
      kind = 'lamp-pendant'; subKind = 'pendant';
    } else if (/ковер|ковёр/.test(text)) {
      kind = 'rug';
    } else if (/картин|постер/.test(text)) {
      kind = 'artwork';
    } else if (/зеркал/.test(text)) {
      kind = 'mirror';
    } else if (/часы/.test(text)) {
      kind = 'clock';
    } else if (/рамк/.test(text)) {
      kind = 'frame';
    } else if (/ваз/.test(text)) {
      kind = 'vase';
    } else if (/поднос/.test(text)) {
      kind = 'tray';
    } else if (/корзин/.test(text)) {
      kind = 'basket';
    } else if (/миск/.test(text)) {
      kind = 'bowl';
    } else if (/кувшин/.test(text)) {
      kind = 'jug';
    } else if (/подушк/.test(text)) {
      kind = 'pillow';
    } else if (/плед|покрывал/.test(text)) {
      kind = 'throw';
    } else if (/штор/.test(text)) {
      kind = 'curtain';
    } else if (/дозатор/.test(text)) {
      kind = 'dispenser';
    } else if (/свеч/.test(text)) {
      kind = 'candle';
    } else if (/фигур/.test(text)) {
      kind = 'figure';
    } else if (/растен|кактус|фикус|пальм|суккулент/.test(text)) {
      kind = 'plant';
    } else if (/диван|кресло-кровать/.test(text)) {
      kind = 'sofa';
    } else if (/кресло/.test(text)) {
      kind = 'armchair';
    } else if (/стул|табурет/.test(text)) {
      kind = 'stool';
    } else if (/кровать/.test(text)) {
      kind = 'bed';
    } else if (/шкаф|стеллаж/.test(text)) {
      kind = 'wardrobe';
    } else if (/комод/.test(text)) {
      kind = 'dresser';
    } else if (/тумб/.test(text)) {
      kind = 'nightstand';
    } else if (/компьютерн|письменн|рабоч.*стол/.test(text)) {
      kind = 'desk';
    } else if (/консоль/.test(text)) {
      kind = 'console';
    } else if (/полк/.test(text)) {
      kind = 'shelf';
    } else if (/пуф/.test(text)) {
      kind = 'pouf';
    } else if (/стол/.test(text)) {
      kind = 'table';
    }

    var size = fit(kind, parseSize(product, kind));
    return {
      kind: kind,
      subKind: subKind,
      label: LABELS[kind] || 'Предмет',
      w: size.w,
      d: size.d,
      h: size.h,
      y: size.y,
      mount: size.mount,
      sizeSource: size.sizeSource,
      color: product.color || '#d8c9b2',
      material: product.material || '',
      image: product.image || '',
      productId: product.id || ''
    };
  }

  function decorateOne(product) {
    if (!product) return product;
    product.model3d = classify(product);
    return product;
  }

  function decorate(products) {
    if (!Array.isArray(products)) return products || [];
    products.forEach(decorateOne);
    return products;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function showroomSpec(count) {
    var total = Math.max(1, Number(count) || 1);
    var columns = Math.max(3, Math.ceil(Math.sqrt(total * 1.4)));
    var rows = Math.max(2, Math.ceil(total / columns));
    return {
      roomType: 'living',
      length: Math.max(9, columns * 1.35),
      width: Math.max(7, rows * 1.35),
      height: 3.3,
      door: { wall: 'south', offset: 0.2, width: 0.9, height: 2.1, bottom: 0 },
      window: { enabled: false, wall: 'north', offset: 0.8, width: 1.8, height: 1.4, sill: 0.8 }
    };
  }

  function wallPosition(spec, wall, s, depth) {
    if (wall === 'north') return { x: -spec.length / 2 + s, z: -spec.width / 2 + depth, rot: 0 };
    if (wall === 'south') return { x: -spec.length / 2 + s, z: spec.width / 2 - depth, rot: Math.PI };
    if (wall === 'west') return { x: -spec.length / 2 + depth, z: -spec.width / 2 + s, rot: Math.PI / 2 };
    return { x: spec.length / 2 - depth, z: -spec.width / 2 + s, rot: -Math.PI / 2 };
  }

  function buildShowroomSlots(products, spec) {
    spec = spec || showroomSpec((products || []).length);
    var list = Array.isArray(products) ? products : [];
    var columns = Math.max(3, Math.ceil(Math.sqrt(list.length * 1.4)));
    var rows = Math.max(2, Math.ceil(list.length / columns));
    var cellW = spec.length / columns;
    var cellD = spec.width / rows;
    var usedColumns = Math.min(columns, Math.max(1, list.length));
    var gridW = usedColumns * cellW;
    var gridD = rows * cellD;
    var walls = ['north', 'west', 'east', 'south'];
    var cursor = { north: 0.25, west: 0.25, east: 0.25, south: 0.25 };
    var row = { north: 0, west: 0, east: 0, south: 0 };
    var wallIndex = 0;
    var slots = [];

    list.forEach(function (product, index) {
      if (!product) return;
      var model = product.model3d || classify(product);
      var slot = {
        kind: model.kind,
        label: product.name || model.label,
        keywords: [],
        product: product,
        model3d: clone(model),
        w: model.w,
        d: model.d,
        h: model.h,
        rot: 0,
        color: model.color
      };

      if (model.mount === 'wall') {
        var wall = walls[wallIndex % walls.length];
        var length = wall === 'north' || wall === 'south' ? spec.length : spec.width;
        var width = Math.min(model.w, length - 0.3);
        if (cursor[wall] + width > length - 0.2) {
          cursor[wall] = 0.25;
          row[wall]++;
        }
        var y = clamp((model.y || 1.4) + row[wall] * 0.95, 0.35, spec.height - model.h / 2 - 0.1);
        var s = cursor[wall] + width / 2;
        var point = wallPosition(spec, wall, s, Math.max(0.03, Math.min(model.d, 0.3)));
        slot.wall = wall;
        slot.s = s;
        slot.width = width;
        slot.height = model.h;
        slot.y = y;
        slot.x = point.x;
        slot.z = point.z;
        slot.rot = point.rot;
        cursor[wall] += width + 0.18;
        wallIndex++;
      } else if (model.mount === 'ceiling') {
        var col = index % columns;
        var line = Math.floor(index / columns);
        slot.x = -gridW / 2 + (col + 0.5) * cellW;
        slot.z = -gridD / 2 + (line + 0.5) * cellD;
        slot.y = spec.height - 0.35;
      } else {
        var floorCol = index % columns;
        var floorRow = Math.floor(index / columns);
        slot.x = -gridW / 2 + (floorCol + 0.5) * cellW;
        slot.z = -gridD / 2 + (floorRow + 0.5) * cellD;
        var maxW = cellW * 0.86;
        var maxD = cellD * 0.86;
        if (slot.w > maxW || slot.d > maxD) {
          var ratio = Math.min(maxW / slot.w, maxD / slot.d);
          slot.w *= ratio;
          slot.d *= ratio;
          slot.h *= ratio;
        }
      }
      slots.push(slot);
    });
    return slots;
  }

  var COMPATIBLE = {
    'surface-wall': ['surface-wall'], 'surface-floor': ['surface-floor'],
    sofa: ['sofa'], bed: ['bed'],
    table: ['table', 'desk', 'nightstand', 'console', 'dresser'],
    chair: ['chair', 'stool', 'pouf'], stool: ['stool', 'chair'],
    wardrobe: ['wardrobe', 'shelf'], dresser: ['dresser', 'nightstand', 'console'],
    nightstand: ['nightstand', 'dresser'], console: ['console', 'dresser'],
    shelf: ['shelf'], pouf: ['pouf', 'stool'],
    lamp: ['lamp-table', 'lamp-floor', 'lamp-pendant', 'lamp-chandelier', 'lamp-ceiling'],
    'lamp-table': ['lamp-table', 'lamp-floor'],
    'lamp-floor': ['lamp-floor', 'lamp-table'],
    'lamp-pendant': ['lamp-pendant', 'lamp-chandelier'],
    'lamp-chandelier': ['lamp-chandelier', 'lamp-pendant'],
    'lamp-ceiling': ['lamp-ceiling', 'lamp-chandelier'],
    vase: ['vase', 'bowl', 'jug', 'figure', 'dispenser'],
    bowl: ['bowl', 'basket', 'tray', 'vase'],
    basket: ['basket', 'bowl'], jug: ['jug', 'vase'], tray: ['tray', 'bowl'],
    candle: ['candle', 'figure'], figure: ['figure', 'candle'],
    dispenser: ['dispenser', 'jug'],
    artwork: ['artwork', 'frame'], frame: ['frame', 'artwork'],
    mirror: ['mirror'], clock: ['clock'], curtain: ['curtain'],
    plant: ['plant'], rug: ['rug', 'throw', 'pillow'],
    throw: ['throw', 'rug'], pillow: ['pillow', 'throw']
  };

  function compatibleKinds(kind) {
    return (COMPATIBLE[kind] || [kind]).slice();
  }

  function safeSize(value, fallback, min, max) {
    if (!value || !isFinite(value) || value <= 0) return fallback;
    return clamp(value, min, Math.max(min, max));
  }

  /* Одна и та же подгонка габаритов используется каталогом, локальным 3D
   * и серверным арт-дирекшном для нейросети. */
  function fitSlot(slot, model, room) {
    model = model || {};
    room = room || {};
    var L = Number(room.length) || 5;
    var W = Number(room.width) || 4;
    var H = Number(room.height) || 2.7;
    slot.model3d = clone(model);

    if (slot.mount === 'ceiling' || model.mount === 'ceiling') {
      slot.mount = 'ceiling';
      slot.w = safeSize(model.w, slot.w || 0.4, 0.15, L * 0.4);
      slot.d = safeSize(model.d, slot.d || 0.4, 0.15, W * 0.4);
      slot.h = safeSize(model.h, slot.h || 0.3, 0.05, 1);
      slot.y = H - 0.3;
      return slot;
    }

    /* Как и в RoomPlacement.isWallSlot: `wall` у мебели — только ориентация.
     * Настенными считаем реально навесные категории или явный mount. */
    var wallMounted = slot.mount === 'wall' ||
      (!!slot.wall && /artwork|mirror|clock|frame|curtain|surface-wall|shelf/i.test(String(slot.kind || '')));
    if (wallMounted && slot.x == null) {
      var wallLength = (slot.wall === 'north' || slot.wall === 'south') ? L : W;
      slot.width = safeSize(model.w, slot.width || 0.9, 0.2, wallLength - 0.2);
      slot.height = safeSize(model.h, slot.height || 0.7, 0.15, Math.max(0.2, H - 0.4));
      slot.y = safeSize(slot.y || model.y || 1.5, 1.5,
        slot.height / 2 + 0.15, Math.max(slot.height / 2 + 0.16, H - slot.height / 2 - 0.1));
      return slot;
    }

    slot.w = safeSize(model.w, slot.w || 0.5, 0.15, Math.max(0.2, L - 0.2));
    slot.d = safeSize(model.d, slot.d || slot.w, 0.15, Math.max(0.2, W - 0.2));
    slot.h = safeSize(model.h, slot.h || 0.5, 0.02, Math.max(0.1, H - 0.15));
    return slot;
  }

  return {
    classify: classify,
    decorate: decorate,
    decorateOne: decorateOne,
    parseSize: parseSize,
    label: function (kind) { return LABELS[kind] || 'Предмет'; },
    listKinds: function () { return Object.keys(LABELS); },
    compatibleKinds: compatibleKinds,
    fitSlot: fitSlot,
    showroomSpec: showroomSpec,
    buildShowroomSlots: buildShowroomSlots
  };
});
