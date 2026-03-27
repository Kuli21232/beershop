const express = require('express');
const { db } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { broadcast } = require('../utils/sse');

const router = express.Router();

// Миграция: создание таблицы site_config
db.prepare(`
  CREATE TABLE IF NOT EXISTS site_config (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`).run();

// Значения по умолчанию
const defaults = {
  site_name: 'BEERSHOP',
  site_tagline: 'Сеть магазинов разливного пива',
  hero_title: 'Живое пиво',
  hero_title_accent: 'в Таганроге',
  hero_description: 'Более 20 сортов живого разливного пива собственного производства и от лучших пивоварен России',
  hero_image: '',
  hero_stat1_num: '20+',
  hero_stat1_label: 'Сортов пива',
  hero_stat2_num: '28',
  hero_stat2_label: 'Магазинов',
  hero_stat3_num: '7+',
  hero_stat3_label: 'Лет опыта',
  advantages_1_title: 'Своя пивоварня',
  advantages_1_desc: 'Варим пиво на собственном оборудовании в Таганроге — всегда свежее и натуральное',
  advantages_1_icon: 'brewery',
  advantages_2_title: '28 магазинов',
  advantages_2_desc: 'Широкая сеть точек продаж в Таганроге и Ростовской области',
  advantages_2_icon: 'stores',
  advantages_3_title: 'Качество',
  advantages_3_desc: 'Контроль качества на каждом этапе — от солода до вашего бокала',
  advantages_3_icon: 'quality',
  advantages_4_title: 'Доступные цены',
  advantages_4_desc: 'Честные цены без наценок посредников — напрямую от производителя',
  advantages_4_icon: 'price',
  contact_phone: '8 (800) 533-77-43',
  contact_email: 'info@24beershop.ru',
  contact_address: 'г. Таганрог',
  social_vk: '',
  social_telegram: '',
  social_instagram: '',
  color_primary: '#d4a018',
  color_bg: '#0d0804',
  color_card: '#2d1f0e',
  footer_text: 'Чрезмерное употребление алкоголя вредит здоровью',
};

// Сидирование значений по умолчанию
const seedStmt = db.prepare('INSERT OR IGNORE INTO site_config (key, value) VALUES (?, ?)');
const seedAll = db.transaction(() => {
  for (const [key, value] of Object.entries(defaults)) {
    seedStmt.run(key, value);
  }
});
seedAll();

// GET /api/config — получить все настройки (публичный)
router.get('/', (req, res) => {
  try {
    const rows = db.prepare('SELECT key, value FROM site_config').all();
    const config = {};
    for (const row of rows) {
      config[row.key] = row.value;
    }
    res.json(config);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка при получении конфигурации' });
  }
});

// PUT /api/config — обновить настройки (админ)
router.put('/', requireAuth, (req, res) => {
  try {
    const updates = req.body;
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      return res.status(400).json({ error: 'Ожидается объект с парами ключ-значение' });
    }

    const updateStmt = db.prepare(
      'INSERT INTO site_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );

    const updateAll = db.transaction((entries) => {
      for (const [key, value] of entries) {
        updateStmt.run(key, String(value));
      }
    });

    updateAll(Object.entries(updates));

    const rows = db.prepare('SELECT key, value FROM site_config').all();
    const config = {};
    for (const row of rows) {
      config[row.key] = row.value;
    }
    broadcast('config', 'updated', config);
    res.json(config);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка при обновлении конфигурации' });
  }
});

module.exports = router;
