const express = require('express');
const { db } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { broadcast } = require('../utils/sse');

const router = express.Router();

// GET /api/albums — список альбомов с превью фото (публичный)
router.get('/', (req, res) => {
  const albums = db.prepare(`
    SELECT a.*,
      (SELECT COUNT(*) FROM gallery WHERE album_id = a.id) as photo_count,
      (SELECT image_url FROM gallery WHERE album_id = a.id ORDER BY sort_order, id LIMIT 1) as first_photo
    FROM albums a ORDER BY a.sort_order, a.created_at DESC
  `).all();

  // Для каждого альбома получаем 4 превью-фото
  const enriched = albums.map(a => {
    const previews = db.prepare(
      'SELECT id, image_url, title FROM gallery WHERE album_id = ? AND image_url IS NOT NULL ORDER BY sort_order, id LIMIT 4'
    ).all(a.id);
    return { ...a, previews };
  });

  res.json(enriched);
});

// GET /api/albums/:id — один альбом с фото
router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const album = db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
  if (!album) return res.status(404).json({ error: 'Альбом не найден' });

  const photos = db.prepare(
    'SELECT * FROM gallery WHERE album_id = ? ORDER BY sort_order, id'
  ).all(id);

  res.json({ ...album, photos });
});

// POST /api/albums — создать альбом (админ)
router.post('/', requireAuth, (req, res) => {
  const { title, description, color1, color2 } = req.body;
  if (!title) return res.status(400).json({ error: 'Укажите название альбома' });

  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM albums').get().m || 0;

  const result = db.prepare(
    'INSERT INTO albums (title, description, color1, color2, sort_order) VALUES (?, ?, ?, ?, ?)'
  ).run(title, description || '', color1 || '#2d1f0e', color2 || '#d4a018', maxOrder + 1);

  const album = db.prepare('SELECT * FROM albums WHERE id = ?').get(result.lastInsertRowid);
  broadcast('albums', 'created', album);
  res.status(201).json(album);
});

// PUT /api/albums/:id — обновить альбом (админ)
router.put('/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const album = db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
  if (!album) return res.status(404).json({ error: 'Альбом не найден' });

  const { title, description, color1, color2 } = req.body;
  db.prepare(
    'UPDATE albums SET title = ?, description = ?, color1 = ?, color2 = ? WHERE id = ?'
  ).run(
    title || album.title,
    description !== undefined ? description : album.description,
    color1 || album.color1,
    color2 || album.color2,
    id
  );

  const updated = db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
  broadcast('albums', 'updated', updated);
  res.json(updated);
});

// PUT /api/albums/:id/cover — установить обложку (админ)
router.put('/:id/cover', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  const { photo_id } = req.body;
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const photo = db.prepare('SELECT image_url FROM gallery WHERE id = ?').get(photo_id);
  if (!photo) return res.status(404).json({ error: 'Фото не найдено' });

  db.prepare('UPDATE albums SET cover_image = ? WHERE id = ?').run(photo.image_url, id);
  res.json({ message: 'Обложка обновлена' });
});

// PUT /api/albums/reorder — изменить порядок альбомов (админ)
router.put('/reorder', requireAuth, (req, res) => {
  const { order } = req.body; // [{id, sort_order}]
  if (!Array.isArray(order)) return res.status(400).json({ error: 'Нужен массив order' });

  const stmt = db.prepare('UPDATE albums SET sort_order = ? WHERE id = ?');
  const updateMany = db.transaction((items) => {
    for (const item of items) stmt.run(item.sort_order, item.id);
  });
  updateMany(order);
  res.json({ message: 'Порядок обновлён' });
});

// PUT /api/albums/:id/photos/reorder — порядок фото в альбоме (админ)
router.put('/:id/photos/reorder', requireAuth, (req, res) => {
  const { order } = req.body; // [{id, sort_order}]
  if (!Array.isArray(order)) return res.status(400).json({ error: 'Нужен массив order' });

  const stmt = db.prepare('UPDATE gallery SET sort_order = ? WHERE id = ?');
  const updateMany = db.transaction((items) => {
    for (const item of items) stmt.run(item.sort_order, item.id);
  });
  updateMany(order);
  res.json({ message: 'Порядок фото обновлён' });
});

// PUT /api/albums/:id/assign — назначить фото в альбом (админ)
router.put('/:id/assign', requireAuth, (req, res) => {
  const albumId = parseInt(req.params.id);
  const { photo_ids } = req.body; // [1,2,3]
  if (!Array.isArray(photo_ids)) return res.status(400).json({ error: 'Нужен массив photo_ids' });

  // Filter out photos already in this album (prevent duplicates)
  const alreadyIn = db.prepare(
    `SELECT id FROM gallery WHERE album_id = ? AND id IN (${photo_ids.map(() => '?').join(',')})`
  ).all(albumId, ...photo_ids).map(r => r.id);
  const newIds = photo_ids.filter(id => !alreadyIn.includes(id));
  if (!newIds.length) return res.json({ message: 'Все фото уже в этом альбоме', skipped: alreadyIn.length });

  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM gallery WHERE album_id = ?').get(albumId)?.m || 0;
  const stmt = db.prepare('UPDATE gallery SET album_id = ?, sort_order = ? WHERE id = ?');
  const assignMany = db.transaction((ids) => {
    ids.forEach((id, i) => stmt.run(albumId, maxOrder + i + 1, id));
  });
  assignMany(newIds);

  // Обновляем обложку если нет
  const album = db.prepare('SELECT * FROM albums WHERE id = ?').get(albumId);
  if (album && !album.cover_image && photo_ids.length > 0) {
    const photo = db.prepare('SELECT image_url FROM gallery WHERE id = ?').get(photo_ids[0]);
    if (photo?.image_url) {
      db.prepare('UPDATE albums SET cover_image = ? WHERE id = ?').run(photo.image_url, albumId);
    }
  }

  broadcast('gallery', 'updated', {});
  res.json({ message: `${newIds.length} фото добавлено в альбом`, added: newIds.length, skipped: alreadyIn.length });
});

// PUT /api/albums/unassign — убрать фото из альбома (админ)
router.put('/unassign', requireAuth, (req, res) => {
  const { photo_ids } = req.body;
  if (!Array.isArray(photo_ids)) return res.status(400).json({ error: 'Нужен массив photo_ids' });

  const stmt = db.prepare('UPDATE gallery SET album_id = NULL, sort_order = 0 WHERE id = ?');
  const unassignMany = db.transaction((ids) => {
    ids.forEach(id => stmt.run(id));
  });
  unassignMany(photo_ids);
  res.json({ message: `${photo_ids.length} фото убрано из альбома` });
});

// DELETE /api/albums/:id — удалить альбом (фото остаются) (админ)
router.delete('/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const album = db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
  if (!album) return res.status(404).json({ error: 'Альбом не найден' });

  // Открепляем фото
  db.prepare('UPDATE gallery SET album_id = NULL WHERE album_id = ?').run(id);
  db.prepare('DELETE FROM albums WHERE id = ?').run(id);

  broadcast('albums', 'deleted', { id });
  res.json({ message: 'Альбом удалён, фото сохранены' });
});

module.exports = router;
