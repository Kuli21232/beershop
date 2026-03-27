const express = require('express');
const { db } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { logSecurity } = require('../utils/securityLog');

const router = express.Router();

function getIP(req) {
  return req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'unknown';
}

// ==================== ЛОГИ ====================

// GET /api/security/logs — журнал безопасности
router.get('/logs', requireAuth, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 100, 500);
  const severity = req.query.severity;
  const event = req.query.event;

  let sql = 'SELECT * FROM security_logs WHERE 1=1';
  const params = [];

  if (severity && ['info', 'warn', 'critical'].includes(severity)) {
    sql += ' AND severity = ?';
    params.push(severity);
  }
  if (event) {
    sql += ' AND event = ?';
    params.push(event);
  }

  sql += ' ORDER BY created_at DESC LIMIT ?';
  params.push(limit);

  const logs = db.prepare(sql).all(...params);
  res.json(logs);
});

// GET /api/security/stats — статистика безопасности
router.get('/stats', requireAuth, (req, res) => {
  const total = db.prepare('SELECT COUNT(*) as c FROM security_logs').get().c;
  const today = db.prepare(
    "SELECT COUNT(*) as c FROM security_logs WHERE created_at >= DATE('now')"
  ).get().c;
  const criticalToday = db.prepare(
    "SELECT COUNT(*) as c FROM security_logs WHERE severity = 'critical' AND created_at >= DATE('now')"
  ).get().c;
  const warnToday = db.prepare(
    "SELECT COUNT(*) as c FROM security_logs WHERE severity = 'warn' AND created_at >= DATE('now')"
  ).get().c;
  const failedLogins24h = db.prepare(
    "SELECT COUNT(*) as c FROM security_logs WHERE event = 'login_failed' AND created_at >= DATETIME('now', '-24 hours')"
  ).get().c;
  const successLogins24h = db.prepare(
    "SELECT COUNT(*) as c FROM security_logs WHERE event = 'login_success' AND created_at >= DATETIME('now', '-24 hours')"
  ).get().c;

  const topFailedIPs = db.prepare(
    "SELECT ip, COUNT(*) as c FROM security_logs WHERE event = 'login_failed' AND created_at >= DATETIME('now', '-7 days') GROUP BY ip ORDER BY c DESC LIMIT 5"
  ).all();

  const byEvent = db.prepare(
    "SELECT event, COUNT(*) as c FROM security_logs WHERE created_at >= DATETIME('now', '-7 days') GROUP BY event ORDER BY c DESC"
  ).all();

  const recentCritical = db.prepare(
    "SELECT * FROM security_logs WHERE severity = 'critical' ORDER BY created_at DESC LIMIT 5"
  ).all();

  // Статистика банов
  const activeBans = db.prepare("SELECT COUNT(*) as c FROM banned_clients WHERE active = 1").get().c;
  const totalBans = db.prepare("SELECT COUNT(*) as c FROM banned_clients").get().c;
  const autoBans = db.prepare("SELECT COUNT(*) as c FROM banned_clients WHERE auto_banned = 1").get().c;

  res.json({
    total, today, criticalToday, warnToday,
    failedLogins24h, successLogins24h,
    topFailedIPs, byEvent, recentCritical,
    activeBans, totalBans, autoBans
  });
});

// DELETE /api/security/logs — очистить логи
router.delete('/logs', requireAuth, (req, res) => {
  db.prepare('DELETE FROM security_logs').run();
  res.json({ message: 'Логи очищены' });
});

// ==================== БАНЫ ====================

// GET /api/security/bans — список забаненных
router.get('/bans', requireAuth, (req, res) => {
  const active = req.query.active;
  let sql = 'SELECT * FROM banned_clients';
  const params = [];

  if (active === '1' || active === '0') {
    sql += ' WHERE active = ?';
    params.push(parseInt(active));
  }

  sql += ' ORDER BY banned_at DESC';
  const bans = db.prepare(sql).all(...params);

  // Для каждого бана считаем количество инцидентов с этого IP
  const enriched = bans.map(ban => {
    const incidents = ban.ip
      ? db.prepare("SELECT COUNT(*) as c FROM security_logs WHERE ip = ? AND severity IN ('warn','critical')").get(ban.ip)?.c || 0
      : 0;
    return { ...ban, incidents };
  });

  res.json(enriched);
});

// POST /api/security/bans — ручной бан
router.post('/bans', requireAuth, (req, res) => {
  const { ip, fingerprint, reason, duration_hours } = req.body;
  const adminIP = getIP(req);

  if (!ip && !fingerprint) {
    return res.status(400).json({ error: 'Укажите IP или fingerprint для блокировки' });
  }

  // Проверяем, не забанен ли уже
  if (ip) {
    const existing = db.prepare("SELECT id FROM banned_clients WHERE ip = ? AND active = 1").get(ip);
    if (existing) {
      return res.status(409).json({ error: `IP ${ip} уже заблокирован (бан #${existing.id})` });
    }
  }

  let expiresAt = null;
  if (duration_hours && duration_hours > 0) {
    expiresAt = new Date(Date.now() + duration_hours * 3600000).toISOString().replace('T', ' ').slice(0, 19);
  }

  const result = db.prepare(
    `INSERT INTO banned_clients (ip, fingerprint, reason, auto_banned, expires_at, banned_by)
     VALUES (?, ?, ?, 0, ?, ?)`
  ).run(
    ip || null,
    fingerprint || null,
    reason || 'Ручная блокировка администратором',
    expiresAt,
    `admin (${adminIP})`
  );

  logSecurity('manual_ban', 'critical', adminIP,
    `Ручная блокировка: IP=${ip || '-'}, FP=${fingerprint || '-'}, причина: ${reason || 'не указана'}, до: ${expiresAt || 'бессрочно'}`
  );

  const ban = db.prepare('SELECT * FROM banned_clients WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(ban);
});

// PUT /api/security/bans/:id/unban — разбанить
router.put('/bans/:id/unban', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const ban = db.prepare('SELECT * FROM banned_clients WHERE id = ?').get(id);
  if (!ban) return res.status(404).json({ error: 'Бан не найден' });

  if (!ban.active) return res.status(400).json({ error: 'Бан уже снят' });

  const adminIP = getIP(req);
  db.prepare('UPDATE banned_clients SET active = 0 WHERE id = ?').run(id);

  logSecurity('unban', 'info', adminIP,
    `Разбан: IP=${ban.ip || '-'}, FP=${ban.fingerprint || '-'} (бан #${id})`
  );

  res.json({ message: 'Блокировка снята', id, ip: ban.ip, fingerprint: ban.fingerprint });
});

// PUT /api/security/bans/:id/reban — повторный бан
router.put('/bans/:id/reban', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const ban = db.prepare('SELECT * FROM banned_clients WHERE id = ?').get(id);
  if (!ban) return res.status(404).json({ error: 'Бан не найден' });

  if (ban.active) return res.status(400).json({ error: 'Уже заблокирован' });

  const { duration_hours } = req.body || {};
  let expiresAt = null;
  if (duration_hours && duration_hours > 0) {
    expiresAt = new Date(Date.now() + duration_hours * 3600000).toISOString().replace('T', ' ').slice(0, 19);
  }

  const adminIP = getIP(req);
  db.prepare('UPDATE banned_clients SET active = 1, expires_at = ?, banned_at = CURRENT_TIMESTAMP WHERE id = ?').run(expiresAt, id);

  logSecurity('reban', 'critical', adminIP,
    `Повторный бан: IP=${ban.ip || '-'}, FP=${ban.fingerprint || '-'} (бан #${id}), до: ${expiresAt || 'бессрочно'}`
  );

  res.json({ message: 'Блокировка восстановлена', id });
});

// DELETE /api/security/bans/:id — полное удаление записи бана
router.delete('/bans/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Некорректный ID' });

  const ban = db.prepare('SELECT * FROM banned_clients WHERE id = ?').get(id);
  if (!ban) return res.status(404).json({ error: 'Бан не найден' });

  db.prepare('DELETE FROM banned_clients WHERE id = ?').run(id);

  const adminIP = getIP(req);
  logSecurity('ban_deleted', 'info', adminIP,
    `Удалён бан #${id}: IP=${ban.ip || '-'}, FP=${ban.fingerprint || '-'}`
  );

  res.json({ message: 'Запись удалена', id });
});

// POST /api/security/bans/ban-ip-from-logs — быстрый бан IP из логов
router.post('/bans/ban-ip-from-logs', requireAuth, (req, res) => {
  const { ip, reason, duration_hours } = req.body;
  const adminIP = getIP(req);

  if (!ip) return res.status(400).json({ error: 'IP не указан' });

  const existing = db.prepare("SELECT id FROM banned_clients WHERE ip = ? AND active = 1").get(ip);
  if (existing) {
    return res.status(409).json({ error: `IP ${ip} уже заблокирован` });
  }

  // Собираем информацию об инцидентах с этого IP
  const incidents = db.prepare(
    "SELECT COUNT(*) as c FROM security_logs WHERE ip = ? AND severity IN ('warn','critical')"
  ).get(ip)?.c || 0;

  let expiresAt = null;
  if (duration_hours && duration_hours > 0) {
    expiresAt = new Date(Date.now() + duration_hours * 3600000).toISOString().replace('T', ' ').slice(0, 19);
  }

  const result = db.prepare(
    `INSERT INTO banned_clients (ip, fingerprint, reason, auto_banned, expires_at, banned_by)
     VALUES (?, NULL, ?, 0, ?, ?)`
  ).run(ip, reason || `Ручной бан из логов (${incidents} инцидентов)`, expiresAt, `admin (${adminIP})`);

  logSecurity('manual_ban', 'critical', adminIP,
    `Бан из логов: IP=${ip}, инцидентов: ${incidents}, до: ${expiresAt || 'бессрочно'}`
  );

  const ban = db.prepare('SELECT * FROM banned_clients WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ ...ban, incidents });
});

module.exports = router;
