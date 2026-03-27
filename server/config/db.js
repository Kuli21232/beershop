const Database = require('better-sqlite3');
const bcrypt = require('bcrypt');
const path = require('path');
const fs = require('fs');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const DB_PATH = path.join(dataDir, 'beershop.db');

const db = new Database(DB_PATH);

// Включаем WAL для лучшей производительности и foreign keys
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ==================== СОЗДАНИЕ ТАБЛИЦ ====================

db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    brewery TEXT NOT NULL,
    type TEXT NOT NULL,
    abv REAL NOT NULL,
    ibu INTEGER DEFAULT 0,
    price INTEGER NOT NULL DEFAULT 0,
    rating REAL DEFAULT 0,
    rating_count INTEGER DEFAULT 0,
    description TEXT,
    density TEXT,
    shelf_life TEXT,
    color1 TEXT DEFAULT '#2d1f0e',
    color2 TEXT DEFAULT '#4a3520',
    badge TEXT DEFAULT '',
    image_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS albums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    cover_image TEXT,
    color1 TEXT DEFAULT '#2d1f0e',
    color2 TEXT DEFAULT '#d4a018',
    sort_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS gallery (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('store','event','product')),
    album_id INTEGER,
    sort_order INTEGER DEFAULT 0,
    color1 TEXT DEFAULT '#2d1f0e',
    color2 TEXT DEFAULT '#4a3520',
    height INTEGER DEFAULT 280,
    image_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    author TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
    text TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS stores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    phone TEXT,
    hours TEXT,
    metro TEXT,
    lat REAL,
    lng REAL,
    image_url TEXT
  );

  CREATE TABLE IF NOT EXISTS product_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    viewed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS security_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info',
    ip TEXT,
    details TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_security_logs_created ON security_logs(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_security_logs_severity ON security_logs(severity);

  CREATE TABLE IF NOT EXISTS banned_clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip TEXT,
    fingerprint TEXT,
    reason TEXT NOT NULL DEFAULT 'auto',
    auto_banned INTEGER DEFAULT 0,
    banned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME,
    banned_by TEXT DEFAULT 'system',
    active INTEGER DEFAULT 1
  );

  CREATE INDEX IF NOT EXISTS idx_banned_ip ON banned_clients(ip);
  CREATE INDEX IF NOT EXISTS idx_banned_fp ON banned_clients(fingerprint);
  CREATE INDEX IF NOT EXISTS idx_banned_active ON banned_clients(active);
`);

// Миграция: добавить колонку views к products
try {
  db.exec('ALTER TABLE products ADD COLUMN views INTEGER DEFAULT 0');
} catch (e) { /* колонка уже существует */ }

// Миграция: добавить плотность и срок годности к products
try {
  db.exec('ALTER TABLE products ADD COLUMN density TEXT');
} catch (e) { /* колонка уже существует */ }
try {
  db.exec('ALTER TABLE products ADD COLUMN shelf_life TEXT');
} catch (e) { /* колонка уже существует */ }

// Миграция: добавить album_id и sort_order к gallery
try { db.exec('ALTER TABLE gallery ADD COLUMN album_id INTEGER REFERENCES albums(id) ON DELETE SET NULL'); } catch (e) {}
try { db.exec('ALTER TABLE gallery ADD COLUMN sort_order INTEGER DEFAULT 0'); } catch (e) {}

// Миграция: добавить координаты к stores
try {
  db.exec('ALTER TABLE stores ADD COLUMN lat REAL');
} catch (e) { /* колонка уже существует */ }
try {
  db.exec('ALTER TABLE stores ADD COLUMN lng REAL');
} catch (e) { /* колонка уже существует */ }
try {
  db.exec('ALTER TABLE stores ADD COLUMN image_url TEXT');
} catch (e) { /* колонка уже существует */ }

// ==================== SEED ДАННЫХ ====================

function seed() {
  const adminCount = db.prepare('SELECT COUNT(*) as count FROM admins').get().count;

  if (adminCount === 0) {
    const email = process.env.ADMIN_EMAIL || 'admin@beershop.ru';
    const password = process.env.ADMIN_PASSWORD || 'securePassword123!';
    const hash = bcrypt.hashSync(password, 12);

    db.prepare('INSERT INTO admins (email, password_hash) VALUES (?, ?)').run(email, hash);
    console.log(`[DB] Администратор создан: ${email}`);
  }

  const productCount = db.prepare('SELECT COUNT(*) as count FROM products').get().count;

  if (productCount === 0) {
    const insertProduct = db.prepare(`
      INSERT INTO products (name, brewery, type, abv, ibu, price, rating, rating_count, description, density, shelf_life, color1, color2, badge)
      VALUES (@name, @brewery, @type, @abv, @ibu, @price, @rating, @rating_count, @description, @density, @shelf_life, @color1, @color2, @badge)
    `);

    const products = [
      // BS Таганрог — собственное производство
      { name: 'BS Майер нефильтрованное', brewery: 'BeerShop Таганрог', type: 'unfiltered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Приятный золотистый цвет, выраженный аромат хмеля, неповторимый вкус с карамельно-ореховыми нотками и нежной горчинкой.', density: '12%', shelf_life: '21 сутки', color1: '#4a3a10', color2: '#7a6520', badge: '' },
      { name: 'BS Таганрогское фильтрованное', brewery: 'BeerShop Таганрог', type: 'filtered', abv: 4.2, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Вкус нежный, приятный с небольшой хмелевой горчинкой и легкой солодовой сладостью.', density: '11%', shelf_life: '21 сутки', color1: '#3a3010', color2: '#5a4d18', badge: '' },
      { name: 'BS Баварское фильтрованное', brewery: 'BeerShop Таганрог', type: 'filtered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Насладитесь классическим светлым фильтрованным пивом с легкой горчинкой. Простой и понятный вкус для любителей традиционного пива.', density: '12%', shelf_life: '21 сутки', color1: '#4a3a10', color2: '#6b5a18', badge: '' },
      { name: 'BS Немецкое нефильтрованное', brewery: 'BeerShop Таганрог', type: 'unfiltered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Вкус сбалансированный, мягкий, устойчивый и насыщенный.', density: '12%', shelf_life: '21 сутки', color1: '#3d3518', color2: '#6b5a28', badge: '' },
      { name: 'BS Чеховское нефильтрованное', brewery: 'BeerShop Таганрог', type: 'unfiltered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Великолепный вкус и аромат молодого солода, сбалансированный букет травы хмеля, приятная легкая горчинка в послевкусии.', density: '12%', shelf_life: '21 сутки', color1: '#3a3510', color2: '#5a5520', badge: '' },
      { name: 'BS Германия фильтрованное', brewery: 'BeerShop Таганрог', type: 'filtered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Освежающий, великолепный вкус и аромат молодого солода, сбалансированный букет травы хмеля, приятная легкая горчинка в послевкусии.', density: '12%', shelf_life: '21 сутки', color1: '#4a4010', color2: '#7a6a20', badge: '' },
      { name: 'BS Пушкин нефильтрованное', brewery: 'BeerShop Таганрог', type: 'unfiltered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Освежающий крафт с мягким, сбалансированным вкусом. Нефильтрованное, с легкой дрожжевой ноткой и деликатной хмелевой горчинкой. Отличный выбор для любого случая.', density: '12%', shelf_life: '21 сутки', color1: '#3d2810', color2: '#6b4a20', badge: '' },
      { name: 'BS Петровское нефильтрованное', brewery: 'BeerShop Таганрог', type: 'unfiltered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Пиво с ароматом фруктовосолодовых нот, на вкус сладковато солодовый характер с переходом в легкую хмелевую горчинку.', density: '12%', shelf_life: '21 сутки', color1: '#3a2a10', color2: '#5a4520', badge: '' },
      { name: 'BS Бородинское тёмное нефильтрованное', brewery: 'BeerShop Таганрог', type: 'dark', abv: 4.7, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'На вкус имеет приятный контраст мягкости и сладости. В аромате присутствуют цветы, сухофрукты и, конечно, корочка черного хлеба. Цвет пива — тёмный янтарь.', density: '14%', shelf_life: '21 сутки', color1: '#1a1005', color2: '#3a2510', badge: '' },
      { name: 'BS Белоснежка белое нефильтрованное', brewery: 'BeerShop Таганрог', type: 'white', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Белое нефильтрованное, хорошо пенящееся пиво, с великолепным вкусом и ароматом молодого солода, сбалансированным букетом травы хмеля, оставляющим приятную легкую горчинку в послевкусии.', density: '12%', shelf_life: '21 сутки', color1: '#4a4a20', color2: '#7a7a38', badge: '' },
      { name: 'BS Карты, деньги, 2 хмеля', brewery: 'BeerShop Таганрог', type: 'unfiltered', abv: 5.0, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Мягкий солодовый вкус, повторяющий аромат, с добавлением легкой фруктовой сладости. Хмелевая горечь деликатная, придает напитку приятную сбалансированность и не перебивает солодовую основу. Послевкусие чистое, освежающее, с легкими зерновыми нюансами.', density: '14%', shelf_life: '21 сутки', color1: '#3d3010', color2: '#6b5520', badge: '' },
      { name: 'BS Крепкий Халк', brewery: 'BeerShop Таганрог', type: 'dark', abv: 7.0, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Пиво глубокого чёрного цвета с мягкой кремовой пеной. Вкус сочетает в себе шоколадный оттенок, плавно проявляющийся горечью от тёмного поджаренного солода.', density: '17%', shelf_life: '21 сутки', color1: '#1a0e05', color2: '#2d1a08', badge: '' },

      // Бавария — г. Владикавказ
      { name: 'Бавария светлое фильтрованное', brewery: 'Бавария, г. Владикавказ', type: 'filtered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Это классическое пиво обладает мягким вкусом и свежим ароматом светлого солода.', density: '12%', shelf_life: '180 суток', color1: '#4a4010', color2: '#7a6a20', badge: '' },
      { name: 'Бавария светлое нефильтрованное', brewery: 'Бавария, г. Владикавказ', type: 'unfiltered', abv: 4.5, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Это классическое пиво обладает мягким вкусом и легким дрожжевым ароматом.', density: '12%', shelf_life: '180 суток', color1: '#3d3510', color2: '#6b5a20', badge: '' },
      { name: 'Бавария тёмное фильтрованное', brewery: 'Бавария, г. Владикавказ', type: 'dark', abv: 4.9, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Это классическое пиво, приготовленное из тёмных сортов высококачественного немецкого солода. Имеет стойкий аромат и ярко выраженный сладковатый карамельный вкус с легким оттенком жжёного солода.', density: '15%', shelf_life: '180 суток', color1: '#1e1008', color2: '#3a2515', badge: '' },
      { name: 'Бавария «Эльф» светлое фильтрованное', brewery: 'Бавария, г. Владикавказ', type: 'filtered', abv: 4.0, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Светлое пиво традиционного немецкого направления с легким освежающим вкусом и насыщенным хмелевым ароматом.', density: '11%', shelf_life: '180 суток', color1: '#4a4510', color2: '#7a7020', badge: '' },
      { name: 'Бавария «Пражское» светлое фильтрованное', brewery: 'Бавария, г. Владикавказ', type: 'filtered', abv: 4.0, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Разливное светлое фильтрованное пиво Бавария «Пражское».', density: '12%', shelf_life: '180 суток', color1: '#3a3510', color2: '#5a5520', badge: '' },
      { name: 'Бавария «Владикавказское» светлое фильтрованное', brewery: 'Бавария, г. Владикавказ', type: 'filtered', abv: 4.0, ibu: 0, price: 0, rating: 0, rating_count: 0, description: 'Разливное светлое фильтрованное пиво Бавария «Владикавказское».', density: '11%', shelf_life: '180 суток', color1: '#3a3010', color2: '#5a4d18', badge: '' },
    ];

    const insertMany = db.transaction((items) => {
      for (const item of items) insertProduct.run(item);
    });
    insertMany(products);
    console.log(`[DB] Добавлено ${products.length} товаров`);
  }

  const reviewCount = db.prepare('SELECT COUNT(*) as count FROM reviews').get().count;

  if (reviewCount === 0) {
    const insertReview = db.prepare(`
      INSERT INTO reviews (product_id, author, rating, text, created_at)
      VALUES (@product_id, @author, @rating, @text, @created_at)
    `);

    const reviews = [];

    const insertManyReviews = db.transaction((items) => {
      for (const item of items) insertReview.run(item);
    });
    insertManyReviews(reviews);
    console.log(`[DB] Добавлено ${reviews.length} отзывов`);
  }

  const galleryCount = db.prepare('SELECT COUNT(*) as count FROM gallery').get().count;

  if (galleryCount === 0) {
    const insertGallery = db.prepare(`
      INSERT INTO gallery (title, category, color1, color2, height)
      VALUES (@title, @category, @color1, @color2, @height)
    `);

    const galleryItems = [];

    const insertManyGallery = db.transaction((items) => {
      for (const item of items) insertGallery.run(item);
    });
    insertManyGallery(galleryItems);
    console.log(`[DB] Добавлено ${galleryItems.length} фото в галерею`);
  }

  const storeCount = db.prepare('SELECT COUNT(*) as count FROM stores').get().count;

  if (storeCount === 0) {
    const insertStore = db.prepare(`
      INSERT INTO stores (name, address, city, phone, hours, metro, lat, lng, image_url)
      VALUES (@name, @address, @city, @phone, @hours, @metro, @lat, @lng, @image_url)
    `);

    const stores = [
      // === Таганрог ===
      { name: 'BeerShop на Октябрьской', address: 'ул. Октябрьская, 44В', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2155, lng: 38.9108, image_url: null },
      { name: 'BeerShop на Ватутина', address: 'ул. Ватутина, 40', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2280, lng: 38.9250, image_url: null },
      { name: 'BeerShop на Ломоносова 65/2', address: 'ул. Ломоносова, 65/2', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2340, lng: 38.8830, image_url: null },
      { name: 'BeerShop на Ломоносова 57', address: 'ул. Ломоносова, 57', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2335, lng: 38.8850, image_url: null },
      { name: 'BeerShop на Котлостроительной', address: 'ул. Котлостроительная, 18', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2050, lng: 38.9420, image_url: null },
      { name: 'BeerShop на Москатова', address: 'ул. Москатова, 6А', city: 'Таганрог', phone: '+7 (951) 513-30-55', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2195, lng: 38.9180, image_url: null },
      { name: 'BeerShop Пивоварня', address: 'ул. Фрунзе, 62', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2130, lng: 38.9270, image_url: null },
      { name: 'BeerShop на Николаевском', address: 'Николаевское шоссе, 6Д', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2415, lng: 38.8680, image_url: null },
      { name: 'BeerShop на Смирновском', address: 'Смирновский пер., 165', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2230, lng: 38.8910, image_url: null },
      { name: 'BeerShop на 13-й Аллее', address: '13-я Аллея, уч. 37', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2480, lng: 38.8550, image_url: null },
      { name: 'BeerShop на Чехова 361А', address: 'ул. Чехова, 361А', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2200, lng: 38.9170, image_url: null },
      { name: 'BeerShop на Чехова 346', address: 'ул. Чехова, 346-3', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2200, lng: 38.9130, image_url: null },
      { name: 'BeerShop Русское Поле', address: 'ул. Чехова, 320в, рынок «Русское поле»', city: 'Таганрог', phone: '+7 (951) 513-36-06', hours: 'Пн-Вс: 10:00 — 22:00', metro: '', lat: 47.2210, lng: 38.9050, image_url: null },
      { name: 'BeerShop на Лесной Бирже', address: 'ул. Лесная Биржа, 18а', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2050, lng: 38.9350, image_url: null },
      { name: 'BeerShop на Пархоменко', address: 'ул. Пархоменко, 7г', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2170, lng: 38.9180, image_url: null },
      { name: 'BeerShop в ТРК Лето', address: 'ул. Чучева, 38, ТРК «Лето», 1 этаж', city: 'Таганрог', phone: '+7 (928) 153-22-33', hours: 'Пн-Вс: 10:00 — 22:00', metro: '', lat: 47.2230, lng: 38.9310, image_url: null },
      { name: 'BeerShop Берёзка', address: 'ул. Москатова, 27а, рынок «Берёзка»', city: 'Таганрог', phone: '+7 (951) 513-30-55', hours: 'Пн-Вс: 10:00 — 22:00', metro: '', lat: 47.2200, lng: 38.9210, image_url: null },
      { name: 'BeerShop на Греческой', address: 'ул. Греческая, 48', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2120, lng: 38.9190, image_url: null },
      { name: 'BeerShop на 1-й Котельной', address: 'ул. 1-я Котельная, 69', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2160, lng: 38.9330, image_url: null },
      { name: 'BeerShop в Парковом', address: 'Парковый пер., 4', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2185, lng: 38.9230, image_url: null },
      { name: 'BeerShop на Мариупольском', address: 'Мариупольское шоссе, СНТ Рыбник, уч. 5', city: 'Таганрог', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.1950, lng: 38.9100, image_url: null },

      // === Неклиновский район ===
      { name: 'BeerShop Комаровка', address: 'ул. Свердловская, 2г', city: 'с. Комаровка, Неклиновский р-н', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.1700, lng: 38.7800, image_url: null },
      { name: 'BeerShop Николаевка', address: 'ул. Ленина, 176', city: 'с. Николаевка, Неклиновский р-н', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2000, lng: 38.7300, image_url: null },
      { name: 'BeerShop Покровское (Привокзальная)', address: 'ул. Привокзальная, 3/2', city: 'с. Покровское, Неклиновский р-н', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2170, lng: 38.7450, image_url: null },
      { name: 'BeerShop Покровское (Ленина)', address: 'ул. Ленина, 264', city: 'с. Покровское, Неклиновский р-н', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2180, lng: 38.7420, image_url: null },
      { name: 'BeerShop Троицкое', address: 'ул. Ленина, 94', city: 'с. Троицкое, Неклиновский р-н', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.2050, lng: 38.6900, image_url: null },
      { name: 'BeerShop Андреево-Мелентьево', address: 'ул. Победы, 3А', city: 'с. Андреево-Мелентьево, Неклиновский р-н', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.1680, lng: 38.8300, image_url: null },

      // === Матвеево-Курганский район ===
      { name: 'BeerShop Матвеев Курган', address: 'ул. Московская, 55', city: 'пос. Матвеев Курган', phone: '8 (800) 533-77-43', hours: 'Пн-Вс: 9:00 — 23:00', metro: '', lat: 47.5860, lng: 38.8250, image_url: null },
    ];

    const insertManyStores = db.transaction((items) => {
      for (const item of items) insertStore.run(item);
    });
    insertManyStores(stores);
    console.log(`[DB] Добавлено ${stores.length} магазинов`);
  }
}

module.exports = { db, seed };
