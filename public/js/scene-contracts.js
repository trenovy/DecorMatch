/* DecorMatch — контракты сцены: layout_scene_graph.json и asset_manifest.json.
 * Модуль связывает слоты room-placement, паспорта product-3d и GLB-ассеты
 * Lux3D в данные с 5-DoF (позиция/поворот/масштаб), пригодные для любого
 * рендерера. Работает в браузере и в Node.js, без внешних зависимостей.
 */
(function (root, factory) {
  var api = factory();
  root.SceneContracts = api;
  if (root.window && root.window !== root) root.window.SceneContracts = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FLOOR_PARENT = {
    living: 'floor_living_room',
    bedroom: 'floor_bedroom',
    kitchen: 'floor_kitchen',
    office: 'floor_office',
    bath: 'floor_bathroom'
  };

  function num(value, fallback) {
    var parsed = Number(value);
    return isFinite(parsed) ? parsed : (isFinite(Number(fallback)) ? Number(fallback) : 0);
  }

  function round(value, digits) {
    var power = Math.pow(10, digits == null ? 3 : digits);
    return Math.round(num(value, 0) * power) / power;
  }

  function modelOf(slot) {
    return (slot && (slot.model3d || (slot.product && slot.product.model3d))) || {};
  }

  function productOf(slot) {
    return (slot && slot.product) || {};
  }

  /* Мебель у стены остаётся напольной: `wall` — только ориентация/привязка.
   * Родитель wall_* получают лишь реально навесные объекты. */
  function wallMounted(slot) {
    if (!slot) return false;
    if (slot.mount === 'wall') return true;
    if (!slot.wall) return false;
    var mountedKind = /artwork|mirror|clock|frame|curtain|surface-wall|shelf/i;
    if (slot.y != null && num(slot.y, 0) <= 0 && (slot.x != null || slot.z != null) &&
        !mountedKind.test(String(slot.kind || ''))) return false;
    if (mountedKind.test(String(slot.kind || ''))) return true;
    var model = modelOf(slot);
    return model.mount === 'wall' || mountedKind.test(String(model.kind || ''));
  }

  function parentOf(slot, art) {
    if (!slot) return FLOOR_PARENT.living;
    if (slot.mount === 'ceiling' || modelOf(slot).mount === 'ceiling') return 'ceiling';
    if (wallMounted(slot)) return 'wall_' + (slot.wall || 'north');
    return FLOOR_PARENT[art && art.roomType] || FLOOR_PARENT.living;
  }

  function objectId(slot, index) {
    if (slot && slot.id) return String(slot.id);
    var product = productOf(slot);
    if (product.id) return String(product.id) + '_' + (index + 1);
    var kind = modelOf(slot).kind || (slot && slot.kind) || 'object';
    return String(kind).replace(/[^a-z0-9_-]+/gi, '_') + '_' + (index + 1);
  }

  function relationsOf(slot, all) {
    var relations = [];
    if (!slot) return relations;
    var parent = parentOf(slot, null);
    if (parent === 'ceiling') relations.push('MOUNTED_ON:ceiling');
    else if (parent.indexOf('wall_') === 0) relations.push('AGAINST_WALL:' + parent.slice(5));
    else {
      relations.push('ON_FLOOR:' + parent);
      if (slot.wall) relations.push('AGAINST_WALL:' + slot.wall);
    }

    if (slot.zone) relations.push('IN_ZONE:' + slot.zone);

    var id = objectId(slot, 0);
    (all || []).forEach(function (other, index) {
      if (!other || other === slot || objectId(other, index) === id) return;
      var dx = num(other.x, 0) - num(slot.x, 0);
      var dz = num(other.z, 0) - num(slot.z, 0);
      var distance = Math.sqrt(dx * dx + dz * dz);
      if (distance > 0.01 && distance < 1.6) {
        relations.push('NEAR:' + objectId(other, index));
      }
    });

    var kind = modelOf(slot).kind || slot.kind;
    var support = {
      chair: ['table', 'desk'], stool: ['table', 'desk'],
      'lamp-table': ['desk', 'dresser', 'nightstand'],
      pillow: ['sofa', 'bed'], throw: ['sofa', 'bed', 'armchair'],
      vase: ['table', 'desk', 'console'], candle: ['table', 'dresser', 'console']
    }[kind];
    if (support && support.length) {
      (all || []).forEach(function (other, index) {
        if (!other || other === slot || relations.length >= 8) return;
        var otherKind = modelOf(other).kind || other.kind;
        if (support.indexOf(otherKind) >= 0) relations.push('ON:' + objectId(other, index));
      });
    }
    return relations.slice(0, 8);
  }

  function dimensionsOf(slot) {
    var model = modelOf(slot);
    var mounted = wallMounted(slot);
    return {
      width: round(mounted ? num(slot.width, num(slot.w, num(model.w, 0.5))) : num(slot.w, num(model.w, 0.5)), 3),
      depth: round(num(slot.d, num(model.d, 0.5)), 3),
      height: round(mounted ? num(slot.height, num(slot.h, num(model.h, 0.5))) : num(slot.h, num(model.h, 0.5)), 3)
    };
  }

  function baseHeight(slot, spec) {
    var model = modelOf(slot);
    var dims = dimensionsOf(slot);
    if (slot.mount === 'ceiling' || model.mount === 'ceiling') {
      return num(slot.y, num(spec && spec.height, 2.7) - dims.height - 0.05);
    }
    if (wallMounted(slot)) {
      return num(slot.y, num(model.y, 1.5)) - dims.height / 2;
    }
    return Math.max(0, num(slot.y, 0));
  }

  function objectFromSlot(slot, index, art, all) {
    var model = modelOf(slot);
    var product = productOf(slot);
    var asset = model.asset || {};
    var dims = dimensionsOf(slot);
    var base = {
      w: num(model.w, dims.width),
      d: num(model.d, dims.depth),
      h: num(model.h, dims.height)
    };
    var failed = !!(slot && slot._placement && slot._placement.ok === false);
    return {
      id: objectId(slot, index),
      category: model.kind || (slot && slot.kind) || product.category || 'box',
      catalog_ref: product.id || slot.productId || '',
      position: [round(slot.x, 3), round(baseHeight(slot, art && art.roomSpec), 3), round(slot.z, 3)],
      rotation_deg: round(num(slot.rot, 0) * 180 / Math.PI, 2),
      scale: [
        round(dims.width / base.w, 4),
        round(dims.height / base.h, 4),
        round(dims.depth / base.d, 4)
      ],
      dimensions_m: dims,
      mount: model.mount || (slot && slot.mount) || 'floor',
      parent: parentOf(slot, art),
      relations: relationsOf(slot, all),
      asset_ref: asset.url || '',
      status: failed ? 'warning' : 'placed',
      reason: failed && slot._placement ? String(slot._placement.reason || 'constraint') : ''
    };
  }

  function layoutSceneGraph(art, options) {
    art = art || {};
    options = options || {};
    var slots = options.slots || art.layout || art.slots || [];
    return {
      schema: 'decormatch.layout_scene_graph/1',
      roomType: art.roomType || 'living',
      roomSpec: art.roomSpec || null,
      objects: (slots || []).map(function (slot, index) {
        return objectFromSlot(slot, index, art, slots);
      })
    };
  }

  function assetManifest(art, options) {
    art = art || {};
    options = options || {};
    var manifest = {};
    var seen = Object.create(null);
    var slots = options.slots || art.layout || art.slots || [];

    function add(model, product) {
      if (!model) return;
      var asset = model.asset || {};
      var ref = product && product.id ? product.id : (model.productId || model.catalog_ref || '');
      if (!ref || seen[ref]) return;
      seen[ref] = true;
      var dims = {
        width: round(num(model.w, 0.5), 3),
        depth: round(num(model.d, 0.5), 3),
        height: round(num(model.h, 0.5), 3)
      };
      var requested = !!asset.provider;
      manifest[ref] = {
        glb_url: asset.url || '',
        dimensions_m: dims,
        pbr: requested ? asset.pbr !== false : false,
        polygons: num(asset.polygons, 0),
        source_card: String((product && product.image) || model.image || ''),
        provider: asset.provider || '',
        status: asset.status || '',
        face_count: num(asset.faceCount, 0),
        ai_predict_size: requested ? asset.aiPredictSize !== false : false,
        normalized: requested ? !!asset.normalized : false,
        error: asset.error || ''
      };
    }

    slots.forEach(function (slot) {
      if (!slot) return;
      add(modelOf(slot), productOf(slot));
    });
    (art.models || []).forEach(function (model) { add(model, null); });
    (options.products || art.products || []).forEach(function (product) {
      if (product && product.model3d) add(product.model3d, product);
    });
    return { schema: 'decormatch.asset_manifest/1', assets: manifest };
  }

  function build(art, options) {
    art = art || {};
    var manifest = assetManifest(art, options);
    return {
      layout_scene_graph: layoutSceneGraph(art, options),
      asset_manifest: manifest,
      scene: {
        schema: 'decormatch.scene_bundle/1',
        style: art.styleKey || art.style || '',
        palette: (art.palette || []).slice(0, 8),
        roomType: art.roomType || 'living',
        roomSpec: art.roomSpec || null,
        provider: art.generationMode || 'local-blueprint-3d',
        generatedAt: new Date().toISOString(),
        assetCount: Object.keys(manifest.assets || {}).length
      }
    };
  }

  return {
    layoutSceneGraph: layoutSceneGraph,
    assetManifest: assetManifest,
    build: build
  };
});
