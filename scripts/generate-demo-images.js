/* Генератор локальных изображений для демо-каталога.
 * Запуск: node scripts/generate-demo-images.js
 * Картинки не зависят от внешних сервисов и работают офлайн. */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.resolve(__dirname, '..');
var imagesDir = path.join(root, 'public', 'images');

var sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'public', 'js', 'demo-catalog.js'), 'utf8'), sandbox);
var products = sandbox.window.DEMO_CATALOG.slice();

var pluginManifest = JSON.parse(fs.readFileSync(path.join(root, 'public', 'examples', 'content-plugin.json'), 'utf8'));
products = products.concat(pluginManifest.products);

function parseHex(hex) {
  var value = String(hex || '#b76b4a').replace('#', '');
  if (value.length === 3) value = value.charAt(0) + value.charAt(0) + value.charAt(1) + value.charAt(1) + value.charAt(2) + value.charAt(2);
  return [parseInt(value.slice(0, 2), 16) || 0, parseInt(value.slice(2, 4), 16) || 0, parseInt(value.slice(4, 6), 16) || 0];
}

function toHex(parts) {
  return '#' + parts.map(function (n) {
    var s = Math.max(0, Math.min(255, Math.round(n))).toString(16);
    return s.length === 1 ? '0' + s : s;
  }).join('');
}

function mix(hex, target, ratio) {
  var c = parseHex(hex);
  var t = parseHex(target);
  return toHex([c[0] + (t[0] - c[0]) * ratio, c[1] + (t[1] - c[1]) * ratio, c[2] + (t[2] - c[2]) * ratio]);
}

function esc(text) {
  return String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

var iconTypes = {
  d01: 'wall', d02: 'paint', d03: 'floor', d04: 'floor', d05: 'wallpaper', d06: 'paint',
  d07: 'floor', d08: 'floor', d09: 'wallpaper', d10: 'paint', d11: 'floor', d12: 'curtain',
  f01: 'sofa', f02: 'chair', f03: 'table', f04: 'shelf', f05: 'bed', f06: 'chest',
  f07: 'chair', f08: 'table', f09: 'chest', f10: 'officechair', f11: 'pouf', f12: 'wardrobe',
  a01: 'vase', a02: 'poster', a03: 'lamp', a04: 'cushion', a05: 'rug', a06: 'lamp',
  a07: 'plant', a08: 'poster', a09: 'candle', a10: 'basket', a11: 'clock', a12: 'lamp',
  a13: 'vase', a14: 'plaid',
  'plugin-warm-vase': 'vase', 'plugin-warm-plaid': 'plaid'
};

function icon(type, c, dark) {
  var stroke = 'stroke="' + dark + '" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"';
  switch (type) {
    case 'wall':
      return '<rect x="150" y="75" width="300" height="250" rx="10" fill="#ffffff" ' + stroke + '/>' +
        '<path d="M150 140 H450 M150 205 H450 M150 270 H450" stroke="' + c + '" stroke-width="7" opacity=".6"/>' +
        '<path d="M230 75 V325 M370 75 V325" stroke="' + c + '" stroke-width="4" opacity=".35"/>';
    case 'wallpaper':
      return '<rect x="150" y="75" width="300" height="250" rx="10" fill="#ffffff" ' + stroke + '/>' +
        '<path d="M205 300 Q230 220 205 170 Q180 120 205 100 M300 300 Q325 220 300 170 Q275 120 300 100 M395 300 Q420 220 395 170 Q370 120 395 100" fill="none" stroke="' + c + '" stroke-width="8"/>' +
        '<circle cx="205" cy="150" r="13" fill="' + c + '"/><circle cx="300" cy="145" r="16" fill="' + c + '"/><circle cx="395" cy="150" r="13" fill="' + c + '"/>';
    case 'paint':
      return '<path d="M215 160 H385 L365 315 H235 Z" fill="#ffffff" ' + stroke + '/>' +
        '<path d="M215 160 Q300 190 385 160" fill="none" ' + stroke + '/>' +
        '<rect x="255" y="118" width="90" height="45" rx="8" fill="' + c + '"/>' +
        '<path d="M320 118 L355 80" ' + stroke + '/>' +
        '<path d="M225 250 H375" stroke="' + c + '" stroke-width="9" opacity=".7"/>';
    case 'floor':
      return '<rect x="145" y="95" width="310" height="215" rx="10" fill="#ffffff" ' + stroke + '/>' +
        '<path d="M145 150 H455 M145 205 H455 M145 260 H455 M250 95 V150 M360 150 V205 M210 205 V260 M330 260 V310" stroke="' + c + '" stroke-width="6" opacity=".8"/>';
    case 'curtain':
      return '<path d="M160 80 H440 L420 310 Q390 290 370 310 Q340 290 320 310 Q290 290 270 310 Q240 290 220 310 Q190 290 180 310 Z" fill="' + c + '" opacity=".55"/>' +
        '<path d="M200 80 V300 M300 80 V305 M400 80 V300" fill="none" ' + stroke + '/>' +
        '<path d="M140 72 H460" ' + stroke + '/>';
    case 'sofa':
      return '<rect x="150" y="150" width="300" height="130" rx="28" fill="' + c + '" opacity=".75" ' + stroke + '/>' +
        '<rect x="130" y="185" width="55" height="100" rx="20" fill="' + c + '" ' + stroke + '/>' +
        '<rect x="415" y="185" width="55" height="100" rx="20" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M180 280 V315 M420 280 V315" ' + stroke + '/>' +
        '<path d="M300 155 V230" stroke="#fff" stroke-width="6" opacity=".7"/>';
    case 'chair':
      return '<path d="M210 100 Q300 75 390 100 L375 235 H225 Z" fill="' + c + '" opacity=".75" ' + stroke + '/>' +
        '<rect x="200" y="225" width="200" height="45" rx="14" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M225 270 L210 325 M375 270 L390 325" ' + stroke + '/>';
    case 'officechair':
      return '<rect x="235" y="80" width="130" height="165" rx="28" fill="' + c + '" opacity=".75" ' + stroke + '/>' +
        '<rect x="195" y="235" width="210" height="42" rx="14" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M300 277 V320 M250 330 H350" ' + stroke + '/>';
    case 'table':
      return '<rect x="130" y="160" width="340" height="42" rx="16" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M170 202 V315 M430 202 V315" ' + stroke + '/>' +
        '<circle cx="300" cy="135" r="26" fill="#ffffff" ' + stroke + '/>';
    case 'shelf':
      return '<path d="M185 80 V320 M415 80 V320 M185 145 H415 M185 225 H415 M185 305 H415" fill="none" ' + stroke + '/>' +
        '<rect x="205" y="95" width="40" height="45" rx="5" fill="' + c + '"/>' +
        '<rect x="340" y="175" width="55" height="45" rx="5" fill="' + c + '" opacity=".8"/>' +
        '<circle cx="270" cy="260" r="20" fill="' + c + '"/>';
    case 'bed':
      return '<rect x="140" y="105" width="42" height="205" rx="12" fill="' + c + '" ' + stroke + '/>' +
        '<rect x="182" y="195" width="268" height="80" rx="16" fill="' + c + '" opacity=".65" ' + stroke + '/>' +
        '<rect x="210" y="155" width="100" height="48" rx="12" fill="#ffffff" ' + stroke + '/>' +
        '<path d="M190 275 V315 M445 275 V315" ' + stroke + '/>';
    case 'chest':
      return '<rect x="190" y="110" width="220" height="200" rx="12" fill="' + c + '" opacity=".7" ' + stroke + '/>' +
        '<path d="M190 175 H410 M190 240 H410" ' + stroke + '/>' +
        '<circle cx="300" cy="150" r="8" fill="#fff" ' + stroke + '/><circle cx="300" cy="215" r="8" fill="#fff" ' + stroke + '/><circle cx="300" cy="280" r="8" fill="#fff" ' + stroke + '/>';
    case 'wardrobe':
      return '<rect x="195" y="70" width="210" height="245" rx="10" fill="' + c + '" opacity=".65" ' + stroke + '/>' +
        '<path d="M300 70 V315" ' + stroke + '/>' +
        '<circle cx="280" cy="195" r="7" fill="#fff" ' + stroke + '/><circle cx="320" cy="195" r="7" fill="#fff" ' + stroke + '/>';
    case 'pouf':
      return '<ellipse cx="300" cy="180" rx="125" ry="45" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M175 180 Q190 285 300 290 Q410 285 425 180" fill="' + c + '" opacity=".8" ' + stroke + '/>' +
        '<path d="M230 200 Q300 240 370 200" fill="none" stroke="#fff" stroke-width="6" opacity=".7"/>';
    case 'vase':
      return '<path d="M265 95 H335 L325 140 Q385 175 370 245 Q355 310 300 310 Q245 310 230 245 Q215 175 275 140 Z" fill="' + c + '" opacity=".85" ' + stroke + '/>' +
        '<path d="M255 100 Q300 118 345 100" fill="none" ' + stroke + '/>' +
        '<path d="M300 140 V175" stroke="#fff" stroke-width="7" opacity=".65"/>' +
        '<path d="M300 125 Q275 80 255 65 M300 125 Q325 80 345 65" fill="none" stroke="' + dark + '" stroke-width="5"/>';
    case 'poster':
      return '<rect x="175" y="75" width="250" height="245" rx="6" fill="#ffffff" ' + stroke + '/>' +
        '<rect x="195" y="95" width="210" height="205" fill="' + mix(c, '#ffffff', 0.65) + '"/>' +
        '<circle cx="255" cy="165" r="34" fill="' + c + '"/>' +
        '<path d="M200 280 L275 190 L330 250 L395 175" fill="none" stroke="' + dark + '" stroke-width="9"/>';
    case 'lamp':
      return '<path d="M215 105 H385 L355 185 H245 Z" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M300 185 V285 M245 295 H355" ' + stroke + '/>' +
        '<circle cx="300" cy="285" r="12" fill="' + c + '"/>';
    case 'cushion':
      return '<path d="M175 120 Q300 95 425 120 Q450 200 425 280 Q300 305 175 280 Q150 200 175 120 Z" fill="' + c + '" opacity=".8" ' + stroke + '/>' +
        '<path d="M190 135 Q300 155 410 135 M190 265 Q300 245 410 265" fill="none" stroke="#fff" stroke-width="6" opacity=".6"/>';
    case 'rug':
      return '<rect x="140" y="120" width="320" height="190" rx="18" fill="' + c + '" opacity=".75" ' + stroke + '/>' +
        '<rect x="165" y="145" width="270" height="140" rx="10" fill="none" stroke="#fff" stroke-width="7" opacity=".75"/>' +
        '<path d="M195 175 H405 M195 215 H405 M195 255 H405" stroke="#fff" stroke-width="5" opacity=".5"/>';
    case 'plaid':
      return '<path d="M170 110 Q230 90 300 110 Q370 90 430 110 L410 300 Q340 280 300 300 Q260 280 190 300 Z" fill="' + c + '" opacity=".8" ' + stroke + '/>' +
        '<path d="M210 115 L225 295 M270 108 L280 298 M330 108 L320 298 M390 115 L375 295" stroke="#fff" stroke-width="6" opacity=".55"/>';
    case 'plant':
      return '<path d="M245 220 H355 L340 310 H260 Z" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M300 220 V105 M300 165 Q240 130 225 85 M300 150 Q360 120 375 75 M300 190 Q255 175 235 145 M300 180 Q345 165 365 135" fill="none" stroke="' + dark + '" stroke-width="9"/>' +
        '<ellipse cx="225" cy="85" rx="24" ry="13" fill="' + c + '" transform="rotate(-35 225 85)"/>' +
        '<ellipse cx="375" cy="75" rx="24" ry="13" fill="' + c + '" transform="rotate(35 375 75)"/>';
    case 'poster-alt':
      return '<rect x="175" y="75" width="250" height="245" fill="' + c + '" ' + stroke + '/>';
    case 'candle':
      return '<rect x="255" y="155" width="90" height="155" rx="12" fill="' + c + '" ' + stroke + '/>' +
        '<path d="M300 155 V135" ' + stroke + '/>' +
        '<path d="M300 130 Q280 100 300 70 Q320 100 300 130 Z" fill="#f0b95c"/>' +
        '<path d="M275 210 H325" stroke="#fff" stroke-width="7" opacity=".7"/>';
    case 'basket':
      return '<path d="M205 150 H395 L375 305 H225 Z" fill="' + c + '" opacity=".8" ' + stroke + '/>' +
        '<path d="M215 200 H385 M220 250 H380" ' + stroke + '/>' +
        '<path d="M250 150 Q300 95 350 150" fill="none" ' + stroke + '/>';
    case 'clock':
      return '<circle cx="300" cy="195" r="115" fill="#ffffff" ' + stroke + '/>' +
        '<circle cx="300" cy="195" r="14" fill="' + c + '"/>' +
        '<path d="M300 195 V120 M300 195 L355 230" stroke="' + dark + '" stroke-width="9"/>';
    default:
      return '<circle cx="300" cy="190" r="95" fill="' + c + '" opacity=".75" ' + stroke + '/>' +
        '<rect x="240" y="130" width="120" height="120" rx="14" fill="#ffffff" ' + stroke + '/>';
  }
}

if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir);

var written = 0;
products.forEach(function (product) {
  var color = product.color || '#b76b4a';
  var dark = mix(color, '#000000', 0.35);
  var soft = mix(color, '#ffffff', 0.78);
  var bg = mix(color, '#ffffff', 0.9);
  var name = String(product.name || 'Товар');
  if (name.length > 46) name = name.slice(0, 45) + '…';

  var shape = icon(iconTypes[product.id] || (product.category === 'materials' ? 'wall' : product.category === 'furniture' ? 'chair' : 'vase'), color, dark);
  shape = shape.split('fill="' + color + '"').join('fill="url(#prod)"');

  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450" width="600" height="450">' +
    '<defs>' +
    '<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#ffffff"/><stop offset=".72" stop-color="' + bg + '"/><stop offset="1" stop-color="' + soft + '"/></linearGradient>' +
    '<radialGradient id="spot"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>' +
    '<linearGradient id="prod" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="' + mix(color, '#ffffff', 0.45) + '"/>' +
    '<stop offset=".55" stop-color="' + color + '"/>' +
    '<stop offset="1" stop-color="' + dark + '"/></linearGradient>' +
    '<filter id="shadow" x="-30%" y="-30%" width="160%" height="180%">' +
    '<feDropShadow dx="6" dy="14" stdDeviation="12" flood-color="#3c2f25" flood-opacity=".28"/></filter>' +
    '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="3"/>' +
    '<feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope=".05"/></feComponentTransfer></filter>' +
    '</defs>' +
    '<rect width="600" height="450" fill="url(#bg)"/>' +
    '<ellipse cx="300" cy="180" rx="270" ry="220" fill="url(#spot)"/>' +
    '<path d="M0 360 H600 V450 H0 Z" fill="' + soft + '" opacity=".35"/>' +
    '<ellipse cx="305" cy="370" rx="155" ry="24" fill="#4a3a2d" opacity=".18" filter="url(#grain)"/>' +
    '<g filter="url(#shadow)">' + shape + '</g>' +
    '<rect width="600" height="450" filter="url(#grain)" opacity=".45"/>' +
    '</svg>';

  fs.writeFileSync(path.join(imagesDir, product.id + '.svg'), svg, 'utf8');
  written++;
});

/* Прописываем локальные пути в демо-каталоге и примере плагина,
 * чтобы карточки не зависели от внешнего хостинга изображений. */
var catalogSource = fs.readFileSync(path.join(root, 'public', 'js', 'demo-catalog.js'), 'utf8');
catalogSource = catalogSource.replace(/\{ id: '([^']+)'[^\n]*?image: 'https:\/\/images\.unsplash\.com\/[^']+'/g, function (match, id) {
  return match.replace(/image: '[^']+'/, "image: '/images/" + id + ".svg'");
});
fs.writeFileSync(path.join(root, 'public', 'js', 'demo-catalog.js'), catalogSource, 'utf8');

var pluginPathResolved = path.join(root, 'public', 'examples', 'content-plugin.json');
var pluginSource = fs.readFileSync(pluginPathResolved, 'utf8');
pluginManifest.products.forEach(function (product) {
  pluginSource = pluginSource.replace(new RegExp('"image":\\s*"' + product.image.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"'), '"image": "/images/' + product.id + '.svg"');
});
fs.writeFileSync(pluginPathResolved, pluginSource, 'utf8');

console.log('Создано SVG-изображений: ' + written);
console.log('Пути изображений обновлены в демо-каталоге и примере плагина');
