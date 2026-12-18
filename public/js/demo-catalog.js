/* Демо-каталог DecorMatch: отделочные материалы, мебель и декор.
 * Используется, если нет токена Лемана ПРО. Для каждого товара есть
 * метаданные, необходимые алгоритму подбора: категория, стиль, цвет, цена.
 */
window.DEMO_CATALOG = [
  // Отделочные материалы
  { id: 'd01', name: 'Обои виниловые Nordic linen, 10 м²', category: 'materials', styles: ['scandinavian', 'minimalism'], color: '#e9e3d5', colorName: 'Молочный', material: 'Винил', price: 2490, tags: ['стена', 'текстура'], url: 'https://lemanapro.ru/catalogue/oboi/', image: '/images/d01.svg' },
  { id: 'd02', name: 'Краска интерьерная Loft grey, 2,5 л', category: 'materials', styles: ['loft', 'minimalism'], color: '#8f9297', colorName: 'Графит', material: 'Акрил', price: 3190, tags: ['стена', 'краска'], url: 'https://lemanapro.ru/catalogue/kraska/', image: '/images/d02.svg' },
  { id: 'd03', name: 'Ламинат терракотовый Oak warm, 1 м²', category: 'materials', styles: ['scandinavian', 'loft'], color: '#b76b4a', colorName: 'Терракота', material: 'Ламинат', price: 1690, tags: ['пол', 'дерево'], url: 'https://lemanapro.ru/catalogue/laminat/', image: '/images/d03.svg' },
  { id: 'd04', name: 'Плитка керамическая Sage matte, 1 м²', category: 'materials', styles: ['minimalism', 'scandinavian'], color: '#a8b5a0', colorName: 'Шалфей', material: 'Керамика', price: 2290, tags: ['пол', 'кухня'], url: 'https://lemanapro.ru/catalogue/plitka/', image: '/images/d04.svg' },
  { id: 'd05', name: 'Обои ботанический принт Botanical, 10 м²', category: 'materials', styles: ['scandinavian', 'minimalism'], color: '#d9e4d6', colorName: 'Светло-зелёный', material: 'Флизелин', price: 2890, tags: ['стена', 'растения'], url: 'https://lemanapro.ru/catalogue/oboi/', image: '/images/d05.svg' },
  { id: 'd06', name: 'Краска небесно-голубая Sky matte, 2,5 л', category: 'materials', styles: ['scandinavian', 'minimalism'], color: '#b8cedd', colorName: 'Небесный', material: 'Акрил', price: 3090, tags: ['стена', 'спальня'], url: 'https://lemanapro.ru/catalogue/kraska/', image: '/images/d06.svg' },
  { id: 'd07', name: 'Паркет дуб тёплый Natural oak, 1 м²', category: 'materials', styles: ['scandinavian', 'loft'], color: '#c8a06c', colorName: 'Дуб', material: 'Дерево', price: 3590, tags: ['пол', 'дерево'], url: 'https://lemanapro.ru/catalogue/parquet/', image: '/images/d07.svg' },
  { id: 'd08', name: 'Плитка мраморная White marble, 1 м²', category: 'materials', styles: ['minimalism', 'loft'], color: '#eeeeea', colorName: 'Белый мрамор', material: 'Керамогранит', price: 3990, tags: ['пол', 'ванная'], url: 'https://lemanapro.ru/catalogue/plitka/', image: '/images/d08.svg' },
  { id: 'd09', name: 'Обои индустриальные Concrete look, 10 м²', category: 'materials', styles: ['loft'], color: '#9c9c98', colorName: 'Бетон', material: 'Винил', price: 2690, tags: ['стена', 'бетон'], url: 'https://lemanapro.ru/catalogue/oboi/', image: '/images/d09.svg' },
  { id: 'd10', name: 'Краска глубокий синий Midnight, 2,5 л', category: 'materials', styles: ['loft', 'minimalism'], color: '#33465e', colorName: 'Тёмно-синий', material: 'Акрил', price: 3290, tags: ['стена', 'кабинет'], url: 'https://lemanapro.ru/catalogue/kraska/', image: '/images/d10.svg' },
  { id: 'd11', name: 'Линолеум тёплый бежевый Cozy, 1 м²', category: 'materials', styles: ['scandinavian'], color: '#d7c7b2', colorName: 'Бежевый', material: 'Линолеум', price: 1290, tags: ['пол', 'кухня'], url: 'https://lemanapro.ru/catalogue/linoleum/', image: '/images/d11.svg' },
  { id: 'd12', name: 'Шторы льняные Natural linen, 2 шт.', category: 'materials', styles: ['scandinavian', 'minimalism'], color: '#e2d6c3', colorName: 'Лён', material: 'Лён', price: 3490, tags: ['текстиль', 'окно'], url: 'https://lemanapro.ru/catalogue/shtory/', image: '/images/d12.svg' },

  // Мебель
  { id: 'f01', name: 'Диван угловой Cloud sofa, бежевый', category: 'furniture', styles: ['scandinavian', 'minimalism'], color: '#ded5c7', colorName: 'Бежевый', material: 'Рогожка', price: 42990, tags: ['гостиная', 'диван'], url: 'https://lemanapro.ru/catalogue/divany/', image: '/images/f01.svg' },
  { id: 'f02', name: 'Кресло скандинавское Nordic chair, дуб', category: 'furniture', styles: ['scandinavian', 'minimalism'], color: '#c2a37b', colorName: 'Дуб', material: 'Дерево', price: 12990, tags: ['гостиная', 'кресло'], url: 'https://lemanapro.ru/catalogue/kresla/', image: '/images/f02.svg' },
  { id: 'f03', name: 'Стол журнальный Round oak, 80 см', category: 'furniture', styles: ['scandinavian', 'minimalism'], color: '#bb9867', colorName: 'Дуб', material: 'Дерево', price: 8990, tags: ['гостиная', 'стол'], url: 'https://lemanapro.ru/catalogue/zhurnальные-stoly/', image: '/images/f03.svg' },
  { id: 'f04', name: 'Стеллаж открытый Loft shelf, чёрный', category: 'furniture', styles: ['loft', 'minimalism'], color: '#353535', colorName: 'Чёрный', material: 'Металл', price: 11990, tags: ['гостиная', 'полка'], url: 'https://lemanapro.ru/catalogue/steellazhi/', image: '/images/f04.svg' },
  { id: 'f05', name: 'Кровать деревянная Oak bed, 160×200', category: 'furniture', styles: ['scandinavian', 'minimalism'], color: '#b8956b', colorName: 'Дуб', material: 'Дерево', price: 28990, tags: ['спальня', 'кровать'], url: 'https://lemanapro.ru/catalogue/krovati/', image: '/images/f05.svg' },
  { id: 'f06', name: 'Комод белый Nordic chest, 6 ящиков', category: 'furniture', styles: ['scandinavian', 'minimalism'], color: '#f1f0eb', colorName: 'Белый', material: 'МДФ', price: 15990, tags: ['спальня', 'комод'], url: 'https://lemanapro.ru/catalogue/komody/', image: '/images/f06.svg' },
  { id: 'f07', name: 'Стул обеденный Terracotta chair', category: 'furniture', styles: ['scandinavian', 'loft'], color: '#b96a4d', colorName: 'Терракота', material: 'Полипропилен', price: 5990, tags: ['кухня', 'стул'], url: 'https://lemanapro.ru/catalogue/stulya/', image: '/images/f07.svg' },
  { id: 'f08', name: 'Стол обеденный Industrial table, 160×90', category: 'furniture', styles: ['loft'], color: '#7a5c43', colorName: 'Орех', material: 'Дерево/металл', price: 21990, tags: ['кухня', 'стол'], url: 'https://lemanapro.ru/catalogue/stoly/', image: '/images/f08.svg' },
  { id: 'f09', name: 'Тумба прикроватная Sage nightstand', category: 'furniture', styles: ['scandinavian', 'minimalism'], color: '#aab9a3', colorName: 'Шалфей', material: 'МДФ', price: 7490, tags: ['спальня', 'тумба'], url: 'https://lemanapro.ru/catalogue/tumby-prikrovatnye/', image: '/images/f09.svg' },
  { id: 'f10', name: 'Кресло офисное Mesh grey', category: 'furniture', styles: ['minimalism', 'loft'], color: '#8b8f93', colorName: 'Серый', material: 'Сетка', price: 13990, tags: ['кабинет', 'кресло'], url: 'https://lemanapro.ru/catalogue/kresla-ofisnye/', image: '/images/f10.svg' },
  { id: 'f11', name: 'Пуф круглый Cloud pouf, кремовый', category: 'furniture', styles: ['scandinavian', 'minimalism'], color: '#e7ddc9', colorName: 'Кремовый', material: 'Велюр', price: 4990, tags: ['гостиная', 'пуф'], url: 'https://lemanapro.ru/catalogue/pufy/', image: '/images/f11.svg' },
  { id: 'f12', name: 'Шкаф модульный White storage', category: 'furniture', styles: ['minimalism', 'scandinavian'], color: '#f4f4f1', colorName: 'Белый', material: 'МДФ', price: 18990, tags: ['спальня', 'шкаф'], url: 'https://lemanapro.ru/catalogue/shkafy/', image: '/images/f12.svg' },

  // Декор
  { id: 'a01', name: 'Ваза керамическая Terra, терракота', category: 'decor', styles: ['scandinavian', 'loft'], color: '#bb6b4d', colorName: 'Терракота', material: 'Керамика', price: 1990, tags: ['ваза', 'стол'], url: 'https://lemanapro.ru/catalogue/vazy/', image: '/images/a01.svg' },
  { id: 'a02', name: 'Постер абстрактный Nordic petals', category: 'decor', styles: ['scandinavian', 'minimalism'], color: '#d6b8a5', colorName: 'Пудровый', material: 'Бумага', price: 1290, tags: ['картина', 'стена'], url: 'https://lemanapro.ru/catalogue/postery/', image: '/images/a02.svg' },
  { id: 'a03', name: 'Светильник настольный Sage lamp', category: 'decor', styles: ['scandinavian', 'minimalism'], color: '#9fb29a', colorName: 'Шалфей', material: 'Металл', price: 3490, tags: ['лампа', 'стол'], url: 'https://lemanapro.ru/catalogue/nastolnye-lampy/', image: '/images/a03.svg' },
  { id: 'a04', name: 'Подушка декоративная Linen cream', category: 'decor', styles: ['scandinavian', 'minimalism'], color: '#e6ddcc', colorName: 'Кремовый', material: 'Лён', price: 990, tags: ['подушка', 'диван'], url: 'https://lemanapro.ru/catalogue/podushki/', image: '/images/a04.svg' },
  { id: 'a05', name: 'Ковер шерстяной Sand rug, 160×230', category: 'decor', styles: ['scandinavian', 'minimalism'], color: '#d8c9b2', colorName: 'Песочный', material: 'Шерсть', price: 8990, tags: ['ковёр', 'пол'], url: 'https://lemanapro.ru/catalogue/kovry/', image: '/images/a05.svg' },
  { id: 'a06', name: 'Люстра подвесная Black dome', category: 'decor', styles: ['loft', 'minimalism'], color: '#2f2f2f', colorName: 'Чёрный', material: 'Металл', price: 6490, tags: ['лампа', 'потолок'], url: 'https://lemanapro.ru/catalogue/lyustry/', image: '/images/a06.svg' },
  { id: 'a07', name: 'Растение искусственное Monstera, 120 см', category: 'decor', styles: ['scandinavian', 'loft'], color: '#5b7f55', colorName: 'Зелёный', material: 'Пластик', price: 2790, tags: ['растение', 'пол'], url: 'https://lemanapro.ru/catalogue/rasteniya-iskusstvennye/', image: '/images/a07.svg' },
  { id: 'a08', name: 'Картина городской пейзаж Loft city', category: 'decor', styles: ['loft'], color: '#6a7078', colorName: 'Графит', material: 'Холст', price: 4490, tags: ['картина', 'стена'], url: 'https://lemanapro.ru/catalogue/kartiny/', image: '/images/a08.svg' },
  { id: 'a09', name: 'Свеча ароматическая Amber & oak', category: 'decor', styles: ['scandinavian', 'minimalism'], color: '#c08d5f', colorName: 'Янтарь', material: 'Воск', price: 790, tags: ['свеча', 'стол'], url: 'https://lemanapro.ru/catalogue/svechi/', image: '/images/a09.svg' },
  { id: 'a10', name: 'Плетёная корзина Natural wicker', category: 'decor', styles: ['scandinavian', 'loft'], color: '#b08d5f', colorName: 'Рогоз', material: 'Рогоз', price: 1590, tags: ['корзина', 'хранение'], url: 'https://lemanapro.ru/catalogue/korziny/', image: '/images/a10.svg' },
  { id: 'a11', name: 'Часы настенные Minimal circle', category: 'decor', styles: ['minimalism', 'scandinavian'], color: '#e8e6e1', colorName: 'Белый', material: 'Пластик', price: 2190, tags: ['часы', 'стена'], url: 'https://lemanapro.ru/catalogue/chasy-nastennye/', image: '/images/a11.svg' },
  { id: 'a12', name: 'Бра настенное Brass line', category: 'decor', styles: ['loft', 'minimalism'], color: '#c5a059', colorName: 'Латунь', material: 'Металл', price: 3890, tags: ['лампа', 'стена'], url: 'https://lemanapro.ru/catalogue/brass-nastennye/', image: '/images/a12.svg' },
  { id: 'a13', name: 'Ваза стеклянная Sky blue', category: 'decor', styles: ['scandinavian', 'minimalism'], color: '#a9c8d6', colorName: 'Голубой', material: 'Стекло', price: 1490, tags: ['ваза', 'стол'], url: 'https://lemanapro.ru/catalogue/vazy/', image: '/images/a13.svg' },
  { id: 'a14', name: 'Текстильный плед Graphite soft', category: 'decor', styles: ['loft', 'minimalism'], color: '#61666b', colorName: 'Графит', material: 'Хлопок', price: 1890, tags: ['плед', 'диван'], url: 'https://lemanapro.ru/catalogue/pledy/', image: '/images/a14.svg' }
];

window.STYLE_LABELS = {
  scandinavian: 'Скандинавский',
  loft: 'Лофт',
  minimalism: 'Минимализм'
};

window.ROOM_LABELS = {
  living: 'Гостиная',
  bedroom: 'Спальня',
  kitchen: 'Кухня',
  office: 'Кабинет',
  bathroom: 'Ванная'
};
