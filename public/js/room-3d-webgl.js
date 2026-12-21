/* DecorMatch — WebGL-рендер комнаты на Three.js.
 * Основной viewer: PBR-материалы из GLB Lux3D, процедурная архитектура,
 * мягкие тени, ACES-тонмаппинг, HDR-окружение и легкий bloom. Фотографии
 * карточек в сцену не попадают. Если WebGL недоступен, room-3d.js использует
 * собственный software-рендерер. */
(function () {
  'use strict';

  var THREE = window.THREE || null;
  var GLB_CACHE = Object.create(null);
  var WEBGL_SUPPORTED = null;

  /* EffectComposer хранит буферы в линейном пространстве. Финальный проход
   * обязан перевести результат в sRGB, иначе картинка станет тусклой/белой. */
  var OUTPUT_SHADER = {
    uniforms: { tDiffuse: { value: null } },
    vertexShader: [
      'varying vec2 vUv;',
      'void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D tDiffuse;',
      'varying vec2 vUv;',
      'void main() {',
      '  vec4 texel = texture2D(tDiffuse, vUv);',
      '  gl_FragColor = vec4(pow(max(texel.rgb, 0.0), vec3(1.0 / 2.2)), texel.a);',
      '}'
    ].join('\n')
  };

  var STYLE_PALETTES = {
    neon: ['#3a3f70', '#ff4fa3', '#4fe3ff', '#2a1f42'],
    hermitage: ['#efe4d2', '#8c3b3f', '#d8b065', '#9c7046'],
    dopamine: ['#fff0dc', '#ff9f68', '#69c6b3', '#ffd45c'],
    scandinavian: ['#f6f1e8', '#c8a06c', '#a8b5a0', '#ded5c7'],
    cinematic: ['#eee7d9', '#b4684a', '#a8b5a0', '#c8a06c']
  };

  function num(value, fallback) {
    var parsed = Number(value);
    return isFinite(parsed) ? parsed : (isFinite(Number(fallback)) ? Number(fallback) : 0);
  }

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function color(value, fallback) {
    var text = String(value || '').replace(/^#/, '');
    if (/^[0-9a-f]{6}$/i.test(text)) return '#' + text;
    if (/^[0-9a-f]{3}$/i.test(text)) {
      return '#' + text.charAt(0) + text.charAt(0) + text.charAt(1) + text.charAt(1) +
        text.charAt(2) + text.charAt(2);
    }
    return fallback || '#d8c9b2';
  }

  /* three.js r128 трактует hex как линейный цвет. Палитра каталога — sRGB:
   * без конвертации все материалы пересвечиваются и сцена становится белой. */
  function toLinear(value, fallback) {
    if (value && value.isColor) return value.clone();
    var result = new THREE.Color(color(value, fallback));
    if (result.convertSRGBToLinear) result.convertSRGBToLinear();
    return result;
  }

  function shade(value, factor, fallback) {
    return toLinear(value, fallback).multiplyScalar(factor);
  }

  /* У мебели `wall` означает только «приставлена к стене», а не монтаж.
   * Настенными считаются реально навесные категории — как в room-placement. */
  function floorFinish(slot) {
    if (!slot) return false;
    return String(slot.kind || '').toLowerCase() === 'surface-floor' ||
      String((slot.model3d && slot.model3d.kind) || '').toLowerCase() === 'surface-floor';
  }

  function wallMounted(slot) {
    if (!slot) return false;
    if (slot.mount === 'wall') return true;
    if (!slot.wall) return false;
    var mountedKind = /artwork|mirror|clock|frame|curtain|surface-wall|shelf/i;
    /* Слот с явной напольной позицией не становится настенным из-за того,
     * что каталог подобрал товар отделки стен. */
    if (slot.y != null && num(slot.y, 0) <= 0 && (slot.x != null || slot.z != null) &&
        !mountedKind.test(String(slot.kind || ''))) return false;
    if (mountedKind.test(String(slot.kind || ''))) return true;
    var model = slot.model3d || {};
    return model.mount === 'wall' || mountedKind.test(String(model.kind || ''));
  }

  function paletteOf(art) {
    var list = [];
    if (art && art.palette && art.palette.length) list = art.palette.slice();
    if (!list.length) list = (STYLE_PALETTES[art && art.styleKey] || STYLE_PALETTES.cinematic).slice();
    while (list.length < 4) list.push(STYLE_PALETTES.cinematic[list.length % 4]);
    return list.map(function (value) { return color(value, '#d8c9b2'); });
  }

  function available() {
    if (!THREE || !THREE.WebGLRenderer) return false;
    if (WEBGL_SUPPORTED !== null) return WEBGL_SUPPORTED;
    try {
      var probe = document.createElement('canvas');
      WEBGL_SUPPORTED = !!(probe.getContext('webgl2') || probe.getContext('webgl') ||
        probe.getContext('experimental-webgl'));
    } catch (e) {
      WEBGL_SUPPORTED = false;
    }
    return WEBGL_SUPPORTED;
  }

  function loadGlb(url) {
    if (!url) return null;
    if (GLB_CACHE[url]) return GLB_CACHE[url];
    var entry = { status: 'loading', scene: null, error: '' };
    GLB_CACHE[url] = entry;
    if (!THREE.GLTFLoader) {
      entry.status = 'error';
      entry.error = 'GLTFLoader недоступен';
      return entry;
    }
    try {
      new THREE.GLTFLoader().load(url, function (gltf) {
        entry.scene = gltf && gltf.scene ? gltf.scene : null;
        entry.status = entry.scene ? 'ready' : 'error';
        entry.error = entry.scene ? '' : 'В GLB нет сцены';
      }, undefined, function (error) {
        entry.status = 'error';
        entry.error = String(error && error.message || error || 'Ассет не загружен');
      });
    } catch (e) {
      entry.status = 'error';
      entry.error = e.message;
    }
    return entry;
  }

  function material(params) {
    var settings = params || {};
    return new THREE.MeshStandardMaterial({
      color: toLinear(settings.color, '#d8c9b2'),
      roughness: settings.roughness == null ? 0.82 : settings.roughness,
      metalness: settings.metalness || 0,
      transparent: !!settings.transparent,
      opacity: settings.opacity == null ? 1 : settings.opacity,
      side: settings.side || THREE.FrontSide,
      emissive: toLinear(settings.emissive, '#000000'),
      emissiveIntensity: settings.emissiveIntensity || 0
    });
  }

  function addBox(group, width, height, depth, x, y, z, tint, opts) {
    var settings = opts || {};
    var mesh = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.008, width), Math.max(0.008, height), Math.max(0.008, depth)),
      material({ color: tint, roughness: settings.roughness, metalness: settings.metalness,
        transparent: settings.transparent, opacity: settings.opacity })
    );
    mesh.position.set(num(x, 0), num(y, 0), num(z, 0));
    mesh.castShadow = settings.castShadow !== false;
    mesh.receiveShadow = true;
    if (settings.rotation) mesh.rotation.set(num(settings.rotation.x, 0), num(settings.rotation.y, 0), num(settings.rotation.z, 0));
    group.add(mesh);
    return mesh;
  }

  function addCylinder(group, radiusTop, radiusBottom, height, x, y, z, tint, opts) {
    var settings = opts || {};
    var mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.005, radiusTop), Math.max(0.005, radiusBottom),
        Math.max(0.005, height), settings.segments || 12),
      material({ color: tint, roughness: settings.roughness, metalness: settings.metalness })
    );
    mesh.position.set(num(x, 0), num(y, 0), num(z, 0));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function addSphere(group, radius, x, y, z, tint, opts) {
    var settings = opts || {};
    var mesh = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.005, radius), settings.segments || 12, settings.rings || 8),
      material({ color: tint, roughness: settings.roughness })
    );
    mesh.position.set(num(x, 0), num(y, 0), num(z, 0));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function tintOf(slot, index, palette) {
    return color((slot && slot.color) || (slot && slot.product && slot.product.color),
      palette[(index + 1) % palette.length]);
  }

  /* Процедурная геометрия используется только пока GLB в очереди/ошибке:
   * это габаритная модель из каталога, а не фотография карточки. */
  function fallbackObject(slot, index, transform, tint, palette, spec) {
    var w = transform.w, d = transform.d, h = transform.h;
    var y = transform.baseY;
    var kind = ((slot.model3d && slot.model3d.kind) || slot.kind || 'box').toLowerCase();
    var ceiling = kind === 'lamp-pendant' || kind === 'lamp-chandelier' || kind === 'lamp-ceiling' ||
      slot.mount === 'ceiling' || (slot.model3d && slot.model3d.mount === 'ceiling');
    /* Навесные объекты центрируются по y, напольные стоят на baseY. */
    var centerY = ceiling ? y : y + h / 2;
    var dark = palette[3];
    var light = palette[0];

    /* Отделка пола — это покрытие всей комнаты, а не маленький коврик
     * посреди сцены: иначе товар выглядит как наложенный предмет. */
    if (kind === 'surface-floor') {
      var floorGroup = new THREE.Group();
      addBox(floorGroup, num(spec && spec.length, 5), 0.008, num(spec && spec.width, 4),
        0, 0.006, 0, tint, { castShadow: false, roughness: 0.95 });
      return floorGroup;
    }

    /* Вся процедурная мебель строится в локальных координатах и поворачивается
     * вместе со слотом. Иначе OBB из room-placement и видимая геометрия
     * расходятся, и товары визуально налегают друг на друга. */
    var group = new THREE.Group();
    group.position.set(transform.x, 0, transform.z);
    group.rotation.y = -transform.rot;

    if (kind === 'rug' || kind === 'throw') {
      addBox(group, w, kind === 'rug' ? 0.03 : 0.014, d, 0, y + 0.015, 0, tint, { castShadow: false });
      return group;
    }
    if (kind === 'surface-wall' || kind === 'artwork' || kind === 'mirror' || kind === 'frame' || kind === 'clock') {
      addBox(group, w, h, Math.max(0.025, d), 0, centerY, 0, tint, { roughness: 0.7 });
      addBox(group, Math.max(0.02, w - 0.05), Math.max(0.02, h - 0.05), 0.012,
        0, centerY, 0, light, { castShadow: false, roughness: 0.9 });
      return group;
    }
    if (kind === 'sofa' || kind === 'armchair') {
      /* Спинка в локальных -Z: после поворота она у стены, заданной слотом. */
      addBox(group, w, h * 0.45, d, 0, y + h * 0.25, 0, tint);
      addBox(group, w, h * 0.55, d * 0.24, 0, y + h * 0.68, -d * 0.38, tint, { roughness: 0.9 });
      addBox(group, w * 0.12, h * 0.34, d, -w * 0.44, y + h * 0.55, 0, tint);
      addBox(group, w * 0.12, h * 0.34, d, w * 0.44, y + h * 0.55, 0, tint);
      return group;
    }
    if (kind === 'bed') {
      addBox(group, w, h * 0.36, d, 0, y + h * 0.18, 0, dark);
      addBox(group, w * 0.96, h * 0.22, d * 0.92, 0, y + h * 0.46, 0, light, { roughness: 0.95 });
      addBox(group, w * 0.42, h * 0.1, d * 0.12, -w * 0.24, y + h * 0.62, -d * 0.36, '#ffffff');
      addBox(group, w * 0.42, h * 0.1, d * 0.12, w * 0.24, y + h * 0.62, -d * 0.36, '#ffffff');
      return group;
    }
    if (kind === 'chair' || kind === 'stool' || kind === 'pouf') {
      addBox(group, w, h * 0.16, d, 0, y + h * 0.82, 0, tint);
      if (kind !== 'pouf') {
        addBox(group, w * 0.1, h * 0.68, d * 0.1, -w * 0.38, y + h * 0.42, -d * 0.34, dark);
        addBox(group, w * 0.1, h * 0.68, d * 0.1, w * 0.38, y + h * 0.42, -d * 0.34, dark);
        addBox(group, w * 0.1, h * 0.68, d * 0.1, -w * 0.38, y + h * 0.42, d * 0.34, dark);
        addBox(group, w * 0.1, h * 0.68, d * 0.1, w * 0.38, y + h * 0.42, d * 0.34, dark);
      } else {
        addCylinder(group, Math.min(w, d) * 0.42, Math.min(w, d) * 0.42, h, 0, y + h / 2, 0, tint);
      }
      return group;
    }
    if (kind === 'lamp' || kind.indexOf('lamp-') === 0) {
      if (ceiling) {
        var cable = Math.max(0.05, transform.specHeight - (centerY + h / 2));
        addCylinder(group, Math.max(0.008, w * 0.02), Math.max(0.008, w * 0.02), cable,
          0, centerY + h / 2 + cable / 2, 0, dark);
        addCylinder(group, w * 0.42, w * 0.22, h * 0.7, 0, centerY, 0, tint, { roughness: 0.55 });
      } else {
        addCylinder(group, w * 0.08, w * 0.12, h * 0.62, 0, y + h * 0.31, 0, dark);
        addCylinder(group, w * 0.42, w * 0.2, h * 0.38, 0, y + h * 0.8, 0, light, { roughness: 0.6 });
      }
      return group;
    }
    if (kind === 'vase' || kind === 'bowl' || kind === 'jug' || kind === 'dispenser' || kind === 'figure' || kind === 'basket' || kind === 'tray') {
      addCylinder(group, w * 0.34, w * 0.42, h, 0, centerY, 0, tint, { segments: 16, roughness: 0.55 });
      return group;
    }
    if (kind === 'plant') {
      addCylinder(group, w * 0.34, w * 0.28, h * 0.35, 0, y + h * 0.17, 0, dark);
      addSphere(group, Math.min(w, d) * 0.44, 0, y + h * 0.68, 0, tint);
      addSphere(group, Math.min(w, d) * 0.32, w * 0.18, y + h * 0.86, -d * 0.1, palette[2]);
      return group;
    }
    if (kind === 'curtain') {
      addBox(group, w, h, Math.max(0.02, d), 0, centerY, 0, tint, { roughness: 1 });
      return group;
    }
    if (kind === 'table' || kind === 'desk' || kind === 'console' || kind === 'nightstand' || kind === 'dresser' || kind === 'shelf' || kind === 'wardrobe') {
      addBox(group, w, h, d, 0, centerY, 0, tint);
      if (kind === 'table' || kind === 'desk' || kind === 'console') {
        var legH = h * 0.72;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (side) {
          addBox(group, Math.max(0.025, w * 0.05), legH, Math.max(0.025, d * 0.05),
            side[0] * w * 0.42, y + legH / 2, side[1] * d * 0.4, dark);
        });
      } else {
        addBox(group, Math.max(0.015, w * 0.02), h * 0.86, Math.max(0.015, d * 0.9),
          0, centerY, d * 0.48, dark, { castShadow: false });
      }
      return group;
    }
    if (kind === 'pillow' || kind === 'candle') {
      addBox(group, w, h, d, 0, centerY, 0, tint, { roughness: 0.95 });
      return group;
    }
    addBox(group, w, h, d, 0, centerY, 0, tint);
    return group;
  }

  function wallHole(wall, opening, length) {
    var u = num(opening.offset, 0);
    var width = num(opening.width, 0);
    if (wall === 'south' || wall === 'east') u = length - u - width;
    var bottom = num(opening.bottom != null ? opening.bottom : opening.sill, 0);
    var top = bottom + num(opening.height, 2.1);
    var center = clamp(u + width / 2, width / 2 + 0.02, length - width / 2 - 0.02);
    var half = Math.min(width / 2, length / 2 - 0.03);
    var path = new THREE.Path();
    path.moveTo(center - half, clamp(bottom, 0.02, top - 0.1));
    path.lineTo(center + half, clamp(bottom, 0.02, top - 0.1));
    path.lineTo(center + half, clamp(top, bottom + 0.1, 5));
    path.lineTo(center - half, clamp(top, bottom + 0.1, 5));
    path.closePath();
    return path;
  }

  function architecture(spec, palette) {
    var group = new THREE.Group();
    var L = num(spec.length, 5), W = num(spec.width, 4), H = num(spec.height, 2.7);
    /* Архитектура независимо от палитры мебели: пол заметно темнее стен,
     * иначе светлая скандинавская гамма сливается в один белый тон. */
    var floorTint = shade(palette[3], 0.52, '#77654f');
    var wallTint = shade(palette[0], 0.66, '#b6a893');
    var ceilingTint = shade(palette[0], 0.86, '#ddd3c2');
    var floor = addBox(group, L, 0.06, W, 0, -0.03, 0, floorTint, { castShadow: false, roughness: 0.95 });
    floor.receiveShadow = true;

    var ceiling = addBox(group, L, 0.05, W, 0, H + 0.025, 0, ceilingTint,
      { castShadow: false, roughness: 1 });
    ceiling.visible = false;

    var walls = [];
    ['north', 'south', 'west', 'east'].forEach(function (wall) {
      var length = wall === 'north' || wall === 'south' ? L : W;
      var shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(length, 0);
      shape.lineTo(length, H);
      shape.lineTo(0, H);
      shape.closePath();
      var door = spec.door || {};
      if (door.wall === wall && num(door.width, 0) > 0) shape.holes.push(wallHole(wall, door, length));
      var windowSpec = spec.window || {};
      if (windowSpec.enabled && windowSpec.wall === wall && num(windowSpec.width, 0) > 0) {
        shape.holes.push(wallHole(wall, {
          offset: windowSpec.offset, width: windowSpec.width,
          height: windowSpec.height, bottom: windowSpec.sill
        }, length));
      }
      var mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material({
        color: wallTint, roughness: 0.96, side: THREE.DoubleSide
      }));
      mesh.receiveShadow = true;
      mesh.userData.wall = wall;
      if (wall === 'north') { mesh.position.set(-L / 2, 0, -W / 2); mesh.rotation.y = 0; }
      if (wall === 'south') { mesh.position.set(L / 2, 0, W / 2); mesh.rotation.y = Math.PI; }
      if (wall === 'west') { mesh.position.set(-L / 2, 0, -W / 2); mesh.rotation.y = -Math.PI / 2; }
      if (wall === 'east') { mesh.position.set(L / 2, 0, W / 2); mesh.rotation.y = Math.PI / 2; }
      group.add(mesh);
      walls.push({ name: wall, mesh: mesh });
    });
    return { group: group, walls: walls, ceiling: ceiling };
  }

  function slotTransform(slot, spec) {
    var model = slot.model3d || {};
    var mounted = wallMounted(slot);
    var ceiling = slot.mount === 'ceiling' || model.mount === 'ceiling';
    var H = num(spec.height, 2.7);
    var w = num(mounted ? (slot.width || slot.w) : slot.w, num(model.w, 0.5));
    var d = num(slot.d, num(model.d, 0.5));
    var h = num(mounted ? (slot.height || slot.h) : slot.h, num(model.h, 0.5));
    /* Полная мебель и декор стоят на полу: y — это нижняя точка. Только
     * реально навесные объекты центрируются по y. */
    var baseY = ceiling
      ? num(slot.y, H - h - 0.05)
      : mounted
        ? num(slot.y, num(model.y, 1.5)) - h / 2
        : Math.max(0, num(slot.y, 0));
    return {
      x: num(slot.x, 0), z: num(slot.z, 0), rot: num(slot.rot, 0),
      w: Math.max(0.02, w), d: Math.max(0.02, d), h: Math.max(0.02, h),
      baseY: baseY, centerY: ceiling, specHeight: H
    };
  }

  function prepareGlbScene(entry, transform, tint) {
    var clone = entry.scene.clone(true);
    clone.traverse(function (child) {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      var mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach(function (mat) {
        if (!mat) return;
        mat.side = THREE.FrontSide;
        if (mat.color && mat.color.r > 0.92 && mat.color.g > 0.92 && mat.color.b > 0.92) {
          mat.color = toLinear(tint, '#d8c9b2');
        }
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.55;
      });
    });
    var box = new THREE.Box3().setFromObject(clone);
    var size = new THREE.Vector3();
    box.getSize(size);
    if (!isFinite(size.x) || !isFinite(size.y) || !isFinite(size.z) ||
        size.x <= 0 || size.y <= 0 || size.z <= 0) return null;
    var scale = new THREE.Vector3(transform.w / size.x, transform.h / size.y, transform.d / size.z);
    clone.scale.multiply(scale);
    clone.rotation.y = -transform.rot;
    box.setFromObject(clone);
    var center = new THREE.Vector3();
    box.getCenter(center);
    clone.position.x += transform.x - center.x;
    /* Навесный светильник центрируется по y, напольные предметы стоят на полу. */
    clone.position.y += transform.baseY - (transform.centerY ? center.y : box.min.y);
    clone.position.z += transform.z - center.z;
    return clone;
  }

  function environment(renderer) {
    try {
      var canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      var ctx = canvas.getContext('2d');
      var gradient = ctx.createLinearGradient(0, 0, 0, 128);
      gradient.addColorStop(0, '#b9c9df');
      gradient.addColorStop(0.45, '#e8dcc8');
      gradient.addColorStop(0.62, '#97866e');
      gradient.addColorStop(1, '#4b433a');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 128);
      var texture = new THREE.CanvasTexture(canvas);
      texture.encoding = THREE.sRGBEncoding;
      texture.mapping = THREE.EquirectangularReflectionMapping;
      var pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      var target = pmrem.fromEquirectangular(texture);
      pmrem.dispose();
      texture.dispose();
      return target.texture;
    } catch (e) {
      return null;
    }
  }

  function lighting(scene, palette) {
    var hemi = new THREE.HemisphereLight(toLinear('#f4f0e7'), toLinear('#6e5c47'), 0.55);
    var ambient = new THREE.AmbientLight(toLinear('#ffffff'), 0.1);
    var sun = new THREE.DirectionalLight(toLinear('#fff3dc'), 0.85);
    sun.position.set(3.5, 5.5, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.left = -8;
    sun.shadow.camera.right = 8;
    sun.shadow.camera.top = 8;
    sun.shadow.camera.bottom = -8;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 24;
    sun.shadow.bias = -0.0008;
    var warm = new THREE.PointLight(toLinear(palette[1], '#ffd6a5'), 0, 7);
    warm.position.set(-1.5, 2.15, 0.8);
    var accent = new THREE.PointLight(toLinear(palette[2], '#c9e0ff'), 0, 6);
    accent.position.set(1.4, 1.9, -1.2);
    [hemi, ambient, sun, warm, accent].forEach(function (light) { scene.add(light); });
    return { hemi: hemi, ambient: ambient, sun: sun, warm: warm, accent: accent };
  }

  function applyLighting(lights, name) {
    var groups = {
      day: { hemi: 0.55, ambient: 0.1, sun: 0.85, warm: 0, accent: 0 },
      evening: { hemi: 0.18, ambient: 0.07, sun: 0.12, warm: 1.1, accent: 0.18 },
      accent: { hemi: 0.28, ambient: 0.09, sun: 0.3, warm: 0.4, accent: 0.9 }
    };
    var values = groups[name] || groups.day;
    if (!lights) return name in groups ? name : 'day';
    lights.hemi.intensity = values.hemi;
    lights.ambient.intensity = values.ambient;
    lights.sun.intensity = values.sun;
    lights.warm.intensity = values.warm;
    lights.accent.intensity = values.accent;
    return name in groups ? name : 'day';
  }

  function mount(container, options) {
    if (!available() || !container) return null;
    options = options || {};
    var canvas = document.createElement('canvas');
    canvas.className = 'room3d-canvas';
    canvas.setAttribute('aria-label', 'Интерактивная 3D-визуализация комнаты (WebGL)');
    var hud = document.createElement('div');
    hud.className = 'room3d-webgl-hud';
    hud.style.cssText = 'position:absolute;left:14px;bottom:12px;padding:6px 10px;border-radius:8px;' +
      'background:rgba(30,25,20,.66);color:#fff;font:12px/1.3 system-ui,sans-serif;' +
      'pointer-events:none;z-index:2;max-width:calc(100% - 28px)';

    var renderer = null;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch (e) {
      return null;
    }
    if (!renderer) return null;

    var failed = false;
    function cleanup() {
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      if (hud.parentNode) hud.parentNode.removeChild(hud);
    }
    function fail(error) {
      if (failed) return null;
      failed = true;
      cleanup();
      if (error && console && console.warn) console.warn('[room-3d-webgl] ' + error.message);
      return null;
    }

    var spec = window.RoomBlueprint ? window.RoomBlueprint.normalise(options.roomSpec) : options.roomSpec;
    spec = spec || { length: 5, width: 4, height: 2.7, door: {}, window: {} };
    var art = options.artDirection || {};
    var slots = options.slots || art.layout || [];
    var palette = paletteOf(art);
    var showroom = !!options.showroom;
    var maxDim = Math.max(num(spec.length, 5), num(spec.width, 4), num(spec.height, 2.7));
    var state = {
      mode: showroom || options.mode !== 'inside' ? 'orbit' : 'inside',
      yaw: options.yaw != null ? num(options.yaw, 0) : (showroom ? -0.72 : -0.68),
      pitch: options.pitch != null ? num(options.pitch, 0) : (showroom ? 0.38 : 0.26),
      distance: num(options.distance, maxDim * (showroom ? 1.45 : 1.25)),
      fov: 58,
      drag: null,
      raf: 0,
      destroyed: false,
      lighting: 'day'
    };

    try {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.86;
      container.style.position = container.style.position || 'relative';
      container.appendChild(canvas);
      container.appendChild(hud);

      var scene = new THREE.Scene();
      /* Тёмный нейтральный фон отделяет светлую комнату от пустого кадра. */
      scene.background = toLinear(showroom ? '#e9e2d7' : '#3a352e', '#3a352e');
      var env = environment(renderer);
      if (env) scene.environment = env;
      var lights = lighting(scene, palette);
      applyLighting(lights, state.lighting);

      var camera = new THREE.PerspectiveCamera(state.fov, 1, 0.05, 120);
      var built = architecture(spec, palette);
      scene.add(built.group);

      var composer = null;
      if (THREE.EffectComposer && THREE.RenderPass && THREE.UnrealBloomPass && THREE.ShaderPass) {
        composer = new THREE.EffectComposer(renderer);
        composer.addPass(new THREE.RenderPass(scene, camera));
        /* Порог выше 1 и минимальная сила: bloom только по HDR-бликам, не по всей сцене.
         * UnrealBloomPass не должен быть последним — иначе он рисует только
         * свечение и теряет саму сцену. */
        var bloom = new THREE.UnrealBloomPass(new THREE.Vector2(1, 1), 0.055, 0.2, 1.02);
        composer.addPass(bloom);
        composer.addPass(new THREE.ShaderPass(OUTPUT_SHADER));
      }

      var objects = [];
      var glbStats = { ready: 0, loading: 0, error: 0 };

      slots.forEach(function (slot, index) {
        if (!slot) return;
        var transform = slotTransform(slot, spec);
        var tint = tintOf(slot, index, palette);
        var holder = new THREE.Group();
        var fallback = fallbackObject(slot, index, transform, tint, palette, spec);
        holder.add(fallback);
        scene.add(holder);
        var record = { slot: slot, holder: holder, fallback: fallback, glb: null, url: '', entry: null };
        objects.push(record);

        /* GLB отделки пола был бы маленьким лоскутом: покрытие рисуется
         * полноразмерным слоем выше. */
        if (floorFinish(slot)) return;
        var asset = (slot.model3d && slot.model3d.asset) || null;
        var url = asset && asset.status === 'ready' ? asset.url || '' : '';
        if (asset && asset.status === 'loading') glbStats.loading++;
        if (asset && asset.status === 'error') glbStats.error++;
        if (!url) return;
        record.url = url;
        var entry = loadGlb(url);
        record.entry = entry;
        if (!entry) return;
        if (entry.status === 'ready') {
          replaceWithGlb(record, entry, transform, tint);
        } else {
          waitForGlb(record, entry, transform, tint);
        }
      });

      function replaceWithGlb(record, entry, transform, tint) {
        if (state.destroyed || !entry.scene || record.glb) return;
        var model = prepareGlbScene(entry, transform, tint);
        if (!model) return;
        record.glb = model;
        record.holder.add(model);
        if (record.fallback && record.fallback.parentNode) record.holder.remove(record.fallback);
        record.fallback = null;
      }

      function waitForGlb(record, entry, transform, tint) {
        if (!entry || state.destroyed) return;
        var tries = 0;
        function check() {
          if (state.destroyed || record.glb || tries++ > 600) return;
          if (entry.status === 'ready') return replaceWithGlb(record, entry, transform, tint);
          if (entry.status === 'error') return;
          window.setTimeout(check, 120);
        }
        window.setTimeout(check, 120);
      }

      function resize() {
        if (state.destroyed || !renderer) return;
        var width = Math.max(1, container.clientWidth || 640);
        var height = Math.max(1, container.clientHeight || 420);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        if (composer) composer.setSize(width, height);
      }

      function updateCamera() {
        var target = { x: 0, y: num(spec.height, 2.7) * 0.36, z: 0 };
        var position;
        var forward;
        if (state.mode === 'inside') {
          position = { x: 0, y: 1.6, z: num(spec.width, 4) / 2 - 0.45 };
          forward = {
            x: Math.sin(state.yaw) * Math.cos(state.pitch),
            y: Math.sin(state.pitch),
            z: -Math.cos(state.yaw) * Math.cos(state.pitch)
          };
          target = { x: position.x + forward.x, y: position.y + forward.y, z: position.z + forward.z };
        } else {
          var cp = Math.cos(state.pitch);
          position = {
            x: target.x + Math.sin(state.yaw) * cp * state.distance,
            y: target.y + Math.sin(state.pitch) * state.distance,
            z: target.z + Math.cos(state.yaw) * cp * state.distance
          };
        }
        camera.position.set(position.x, position.y, position.z);
        camera.fov = state.fov;
        camera.updateProjectionMatrix();
        camera.lookAt(target.x, target.y, target.z);

        built.ceiling.visible = state.mode === 'inside';
        built.walls.forEach(function (item) {
          var center = item.name === 'north' ? { x: 0, z: -num(spec.width, 4) / 2 }
            : item.name === 'south' ? { x: 0, z: num(spec.width, 4) / 2 }
              : item.name === 'west' ? { x: -num(spec.length, 5) / 2, z: 0 }
                : { x: num(spec.length, 5) / 2, z: 0 };
          var outward = item.name === 'north' ? { x: 0, z: -1 } : item.name === 'south' ? { x: 0, z: 1 }
            : item.name === 'west' ? { x: -1, z: 0 } : { x: 1, z: 0 };
          var dx = position.x - center.x;
          var dz = position.z - center.z;
          item.mesh.visible = state.mode === 'inside' || (outward.x * dx + outward.z * dz) <= 0;
        });
      }

      function draw() {
        if (state.destroyed) return;
        glbStats.ready = 0;
        glbStats.loading = 0;
        glbStats.error = 0;
        objects.forEach(function (record) {
          if (record.glb) glbStats.ready++;
          else if (record.entry && record.entry.status === 'loading') glbStats.loading++;
          else if (record.entry && record.entry.status === 'error') glbStats.error++;
        });
        var hudText = showroom
          ? 'WebGL · PBR · ' + slots.length + ' товаров Лемана ПРО'
          : num(spec.length, 5).toFixed(2) + ' × ' + num(spec.width, 4).toFixed(2) +
            ' × ' + num(spec.height, 2.7).toFixed(2) + ' м · ' +
            (state.mode === 'inside' ? 'вид изнутри' : 'обзор снаружи') +
            ' · ' + state.lighting + ' свет';
        if (glbStats.ready) hudText += ' · Lux3D ' + glbStats.ready;
        if (glbStats.error) hudText += ' · fallback ' + glbStats.error;
        hud.textContent = hudText;

        updateCamera();
        if (composer) composer.render();
        else renderer.render(scene, camera);
        state.raf = window.requestAnimationFrame(draw);
      }

      function rotate(dx, dy) {
        state.yaw -= num(dx) * 0.006;
        state.pitch = clamp(state.pitch + num(dy) * 0.004,
          state.mode === 'inside' ? -1.1 : 0.08,
          state.mode === 'inside' ? 1.1 : 1.3);
      }

      function zoom(delta) {
        if (state.mode === 'inside') state.fov = clamp(state.fov + num(delta), 34, 95);
        else state.distance = clamp(state.distance * (1 + num(delta) * 0.03), maxDim * 0.8, maxDim * 4.2);
      }

      function setMode(mode) {
        if (mode !== 'orbit' && mode !== 'inside') return;
        state.mode = mode;
        if (mode === 'inside') { state.yaw = 0; state.pitch = 0; state.fov = 62; }
        else { state.yaw = -0.68; state.pitch = 0.26; state.distance = maxDim * 1.25; state.fov = 58; }
      }

      function onPointerDown(event) {
        if (event.button && event.button !== 0) return;
        state.drag = { x: event.clientX, y: event.clientY };
        if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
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
        renderer: 'webgl',
        rotate: rotate,
        zoom: zoom,
        setMode: setMode,
        getMode: function () { return state.mode; },
        getAngles: function () { return { yaw: state.yaw, pitch: state.pitch, fov: state.fov }; },
        setLighting: function (name) { state.lighting = applyLighting(lights, name); return state.lighting; },
        getLighting: function () { return state.lighting; },
        getStats: function () { return { ready: glbStats.ready, loading: glbStats.loading, error: glbStats.error }; },
        destroy: function () {
          state.destroyed = true;
          window.cancelAnimationFrame(state.raf);
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerup', onPointerUp);
          canvas.removeEventListener('pointercancel', onPointerUp);
          canvas.removeEventListener('wheel', onWheel);
          window.removeEventListener('resize', resize);
          objects.forEach(function (record) {
            if (record.fallback) scene.remove(record.fallback);
            if (record.glb) scene.remove(record.glb);
          });
          if (composer && composer.dispose) composer.dispose();
          if (renderer.dispose) renderer.dispose();
          cleanup();
        }
      };
    } catch (e) {
      return fail(e);
    }
  }

  function mountShowroom(container, options) {
    options = options || {};
    var products = options.products || [];
    var spec = window.Product3D && window.Product3D.showroomSpec
      ? window.Product3D.showroomSpec(products.length)
      : { length: 12, width: 10, height: 3.3, door: { wall: 'south', offset: 0, width: 0.9, height: 2.1 }, window: { enabled: false } };
    var slots = window.Product3D && window.Product3D.buildShowroomSlots
      ? window.Product3D.buildShowroomSlots(products, spec)
      : [];
    return mount(container, Object.assign({}, options, {
      roomSpec: spec, slots: slots, products: products, showroom: true, mode: 'orbit'
    }));
  }

  window.Room3DWebGL = {
    available: available,
    mount: mount,
    mountShowroom: mountShowroom,
    loadGlb: loadGlb
  };
})();
