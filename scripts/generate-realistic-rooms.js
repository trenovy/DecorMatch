/* Генератор реалистичных SVG-интерьеров DecorMatch.
 * Запуск: node scripts/generate-realistic-rooms.js
 * Изображения локальные, не требуют сети и внешних API. */
'use strict';

var fs = require('fs');
var path = require('path');
var dir = path.resolve(__dirname, '..', 'public', 'images');

var styles = {
  'dopamine': {
    wall: '#f8e4cf', wallDark: '#e6c9ad', side: '#eed7bf', floor: '#c98f5e', floorDark: '#a86f42',
    sofa: '#ff8f63', sofaDark: '#d96b45', accent: '#ffd45c', accent2: '#69bfa8', art: ['#ff9f68', '#ffd45c', '#69c6b3'],
    light: '#fff3d8', night: false, classic: false, neon: false
  },
  'neon': {
    wall: '#202744', wallDark: '#11162e', side: '#171d38', floor: '#2c2145', floorDark: '#171129',
    sofa: '#3b356c', sofaDark: '#241f45', accent: '#ff4fa3', accent2: '#4fe3ff', art: ['#ff4fa3', '#4fe3ff', '#ffd166'],
    light: '#8fa6ff', night: true, classic: false, neon: true
  },
  'hermitage': {
    wall: '#8c3b3f', wallDark: '#5e2b32', side: '#742f36', floor: '#9c7046', floorDark: '#6d4a2a',
    sofa: '#6d2f36', sofaDark: '#482026', accent: '#f5d98b', accent2: '#24445a', art: ['#f5d98b', '#8c3b3f', '#24445a'],
    light: '#ffe6a8', night: false, classic: true, neon: false
  },
  'scandinavian': {
    wall: '#ece6db', wallDark: '#d8cfc0', side: '#e2dbcf', floor: '#c8a06c', floorDark: '#a87f4d',
    sofa: '#ded5c7', sofaDark: '#b9ad9d', accent: '#c8a06c', accent2: '#8fa981', art: ['#c8a06c', '#a8b5a0', '#e9e3d5'],
    light: '#fffaf0', night: false, classic: false, neon: false
  }
};

function render(name, s) {
  var gradientDefs = '';
  var lamps = '';
  var windows = '';
  var art = '';
  var floorLines = '';
  var i;

  if (s.neon) {
    lamps = '<path d="M430 155 H1170" stroke="' + s.accent + '" stroke-width="6" opacity=".9" filter="url(#glow)"/>' +
      '<path d="M430 172 H1170" stroke="' + s.accent2 + '" stroke-width="4" opacity=".8" filter="url(#glow)"/>' +
      '<rect x="470" y="500" width="280" height="10" rx="5" fill="' + s.accent + '" opacity=".7" filter="url(#glow)"/>' +
      '<rect x="900" y="520" width="230" height="8" rx="4" fill="' + s.accent2 + '" opacity=".65" filter="url(#glow)"/>';
  } else if (s.classic) {
    lamps = '<g filter="url(#glow)"><path d="M800 0 V120" stroke="' + s.accent + '" stroke-width="5"/>' +
      '<path d="M690 120 Q800 60 910 120" fill="none" stroke="' + s.accent + '" stroke-width="8"/>' +
      '<circle cx="720" cy="140" r="14" fill="' + s.light + '"/><circle cx="800" cy="126" r="16" fill="' + s.light + '"/>' +
      '<circle cx="880" cy="140" r="14" fill="' + s.light + '"/></g>' +
      '<rect x="420" y="140" width="760" height="14" fill="url(#gold)"/>' +
      '<path d="M420 150 H1180 M420 640 H1180" stroke="' + s.accent + '" stroke-width="5" opacity=".8"/>';
  } else {
    lamps = '<ellipse cx="800" cy="60" rx="120" ry="32" fill="' + s.light + '" opacity=".5" filter="url(#blur36)"/>' +
      '<rect x="770" y="0" width="60" height="90" rx="10" fill="#d8c9b4"/>' +
      '<path d="M755 90 H845 L830 120 H770 Z" fill="' + s.light + '" filter="url(#glow)"/>';
  }

  if (s.classic) {
    art = '<rect x="900" y="235" width="200" height="150" rx="4" fill="url(#gold)" stroke="#6b4b1e" stroke-width="5"/>' +
      '<rect x="914" y="249" width="172" height="122" fill="#24445a"/>' +
      '<circle cx="960" cy="290" r="22" fill="#e8d4a8" opacity=".9"/>' +
      '<path d="M920 365 L975 300 L1010 335 L1070 270" fill="none" stroke="#c9ad72" stroke-width="4"/>' +
      '<rect x="500" y="245" width="150" height="120" rx="2" fill="url(#gold)"/>' +
      '<ellipse cx="575" cy="305" rx="48" ry="38" fill="#7a4a42"/>' +
      '<path d="M535 330 Q575 270 615 330" fill="none" stroke="#f5d98b" stroke-width="4"/>';
  } else if (s.neon) {
    art = '<rect x="900" y="235" width="200" height="150" rx="4" fill="#151a35" stroke="' + s.accent2 + '" stroke-width="4"/>' +
      '<circle cx="1000" cy="310" r="50" fill="none" stroke="' + s.accent + '" stroke-width="7" filter="url(#glow)"/>' +
      '<path d="M920 360 L960 295 L1000 340 L1040 265 L1080 360" fill="none" stroke="' + s.accent2 + '" stroke-width="6" filter="url(#glow)"/>';
  } else {
    art = '<rect x="900" y="235" width="200" height="150" rx="3" fill="#fff" stroke="#c9b8a2" stroke-width="7"/>' +
      '<rect x="916" y="251" width="168" height="118" fill="' + s.art[2] + '"/>' +
      '<circle cx="970" cy="295" r="30" fill="' + s.art[0] + '" opacity=".9"/>' +
      '<path d="M925 360 L990 285 L1030 325 L1075 270" fill="none" stroke="' + s.art[1] + '" stroke-width="9"/>';
  }

  if (!s.neon) {
    windows = '<rect x="510" y="230" width="270" height="300" rx="4" fill="url(#sky)" stroke="#b9a58e" stroke-width="10"/>' +
      '<path d="M645 230 V530 M510 380 H780" stroke="#b9a58e" stroke-width="8"/>' +
      '<path d="M780 210 L1180 760 L980 760 Z" fill="#fff" opacity=".12" filter="url(#blur36)"/>' +
      '<path d="M485 220 Q505 350 490 545 L520 545 Q535 350 520 220 Z" fill="' + (s.classic ? '#7a3b3f' : '#f4efe6') + '" opacity=".9"/>' +
      '<path d="M795 220 Q815 350 800 545 L830 545 Q845 350 830 220 Z" fill="' + (s.classic ? '#7a3b3f' : '#f4efe6') + '" opacity=".9"/>';
  } else {
    windows = '<rect x="510" y="230" width="270" height="300" rx="4" fill="#11162e" stroke="#4fe3ff" stroke-width="4" opacity=".9"/>' +
      '<path d="M575 260 V500 M645 260 V500 M715 260 V500" stroke="' + s.accent + '" stroke-width="3" opacity=".5"/>';
  }

  for (i = 0; i < 12; i++) {
    var x = 40 + i * 130;
    floorLines += '<path d="M800 670 L' + x + ' 900" stroke="' + s.floorDark + '" stroke-width="2" opacity=".45"/>';
  }
  for (i = 1; i < 5; i++) {
    var y = 670 + i * i * 13;
    floorLines += '<path d="M0 ' + y + ' H1600" stroke="' + s.floorDark + '" stroke-width="2" opacity=".35"/>';
  }

  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900">' +
    '<defs>' +
    '<linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + s.wall + '"/><stop offset="1" stop-color="' + s.wallDark + '"/></linearGradient>' +
    '<linearGradient id="side" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + s.side + '"/><stop offset="1" stop-color="' + s.wallDark + '"/></linearGradient>' +
    '<linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + s.floor + '"/><stop offset="1" stop-color="' + s.floorDark + '"/></linearGradient>' +
    '<linearGradient id="sofa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + s.sofa + '"/><stop offset="1" stop-color="' + s.sofaDark + '"/></linearGradient>' +
    '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + (s.night ? '#223a6b' : '#bdd9e8') + '"/><stop offset="1" stop-color="' + (s.night ? '#101935' : '#f3e5cd') + '"/></linearGradient>' +
    '<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7dfa0"/><stop offset="1" stop-color="#a67c2c"/></linearGradient>' +
    '<radialGradient id="light"><stop offset="0" stop-color="' + s.light + '" stop-opacity=".55"/><stop offset="1" stop-color="' + s.light + '" stop-opacity="0"/></radialGradient>' +
    '<filter id="blur36"><feGaussianBlur stdDeviation="36"/></filter>' +
    '<filter id="blur12"><feGaussianBlur stdDeviation="12"/></filter>' +
    '<filter id="glow"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
    '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope=".07"/></feComponentTransfer></filter>' +
    '</defs>' +
    '<rect width="1600" height="900" fill="' + s.wallDark + '"/>' +
    '<polygon points="0,0 420,150 420,670 0,900" fill="url(#side)"/>' +
    '<polygon points="1600,0 1180,150 1180,670 1600,900" fill="url(#side)"/>' +
    '<rect x="420" y="150" width="760" height="520" fill="url(#wall)"/>' +
    '<polygon points="0,0 420,150 1180,150 1600,0" fill="' + s.wallDark + '"/>' +
    '<polygon points="420,670 1180,670 1600,900 0,900" fill="url(#floor)"/>' +
    '<g>' + floorLines + '</g>' +
    '<ellipse cx="800" cy="430" rx="720" ry="520" fill="url(#light)"/>' +
    windows + art + lamps +
    /* ковёр */
    '<ellipse cx="800" cy="745" rx="360" ry="95" fill="#000" opacity=".18" filter="url(#blur12)"/>' +
    '<ellipse cx="800" cy="730" rx="330" ry="82" fill="' + s.accent2 + '" opacity=".35"/>' +
    '<ellipse cx="800" cy="730" rx="285" ry="62" fill="none" stroke="#fff" stroke-width="4" opacity=".35"/>' +
    /* диван */
    '<ellipse cx="800" cy="790" rx="270" ry="42" fill="#000" opacity=".28" filter="url(#blur12)"/>' +
    '<rect x="565" y="615" width="470" height="150" rx="34" fill="url(#sofa)"/>' +
    '<rect x="540" y="640" width="80" height="125" rx="28" fill="url(#sofa)"/>' +
    '<rect x="980" y="640" width="80" height="125" rx="28" fill="url(#sofa)"/>' +
    '<rect x="620" y="525" width="360" height="120" rx="32" fill="url(#sofa)"/>' +
    '<path d="M665 545 V625 M800 545 V625 M935 545 V625" stroke="#fff" stroke-width="3" opacity=".22"/>' +
    '<rect x="655" y="555" width="100" height="80" rx="18" fill="' + s.accent + '" opacity=".85"/>' +
    '<rect x="845" y="555" width="100" height="80" rx="18" fill="' + s.accent2 + '" opacity=".8"/>' +
    '<path d="M595 765 V800 M1005 765 V800" stroke="#4b382b" stroke-width="12" opacity=".8"/>' +
    /* журнальный стол */
    '<ellipse cx="800" cy="810" rx="120" ry="30" fill="#000" opacity=".24" filter="url(#blur12)"/>' +
    '<ellipse cx="800" cy="790" rx="115" ry="32" fill="' + (s.classic ? '#d9b26a' : '#b9905f') + '"/>' +
    '<ellipse cx="800" cy="786" rx="100" ry="25" fill="' + (s.classic ? '#f0d79a' : '#d6b183') + '"/>' +
    '<path d="M735 800 V840 M865 800 V840" stroke="#6b4b2f" stroke-width="9"/>' +
    '<path d="M790 770 H820 L810 745 H800 Z" fill="' + s.accent + '"/>' +
    /* растение */
    '<ellipse cx="1270" cy="795" rx="60" ry="18" fill="#000" opacity=".2" filter="url(#blur12)"/>' +
    '<path d="M1230 690 H1310 L1298 790 H1242 Z" fill="' + (s.classic ? '#c9a86a' : '#b28d63') + '"/>' +
    '<path d="M1270 690 V520 M1270 620 Q1210 585 1195 535 M1270 600 Q1330 565 1345 515 M1270 660 Q1215 640 1190 605 M1270 650 Q1325 630 1355 595" fill="none" stroke="#4f7e46" stroke-width="10" stroke-linecap="round"/>' +
    '<ellipse cx="1195" cy="535" rx="34" ry="18" fill="#5f9a58" transform="rotate(-35 1195 535)"/>' +
    '<ellipse cx="1345" cy="515" rx="34" ry="18" fill="#5f9a58" transform="rotate(35 1345 515)"/>' +
    '<ellipse cx="1190" cy="605" rx="28" ry="15" fill="#6da85f" transform="rotate(-25 1190 605)"/>' +
    '<ellipse cx="1355" cy="595" rx="28" ry="15" fill="#6da85f" transform="rotate(25 1355 595)"/>' +
    /* торшер */
    '<path d="M320 790 V600" stroke="#5b5148" stroke-width="8"/>' +
    '<path d="M270 600 H370 L350 530 H290 Z" fill="' + s.light + '" opacity=".9" filter="url(#glow)"/>' +
    '<ellipse cx="320" cy="800" rx="48" ry="12" fill="#5b5148"/>' +
    '<rect width="1600" height="900" filter="url(#grain)" opacity=".5"/>' +
    '</svg>';

  return svg;
}

if (!fs.existsSync(dir)) fs.mkdirSync(dir);
Object.keys(styles).forEach(function (key) {
  var content = render(key, styles[key]);
  var files = ['room-' + key + '.svg', 'room-' + key + '-real.svg'];
  files.forEach(function (file) {
    fs.writeFileSync(path.join(dir, file), content, 'utf8');
    console.log('Создан ' + file);
  });
});
