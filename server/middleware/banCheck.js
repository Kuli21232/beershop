const { db } = require('../config/db');
const { logSecurity } = require('../utils/securityLog');

// ==================== НАСТРОЙКИ АВТОБАНА ====================
const AUTO_BAN_THRESHOLD = 10;        // попыток за окно
const AUTO_BAN_WINDOW_MIN = 30;       // окно в минутах
const AUTO_BAN_DURATION_HOURS = 24;   // длительность бана в часах
const ATTACK_PATTERNS = [
  /(\.\.|%2e%2e)/i,                   // path traversal
  /(union\s+select|;\s*drop\s|;\s*delete\s)/i,  // SQL injection
  /(<script|javascript:|onerror\s*=)/i,          // XSS
  /(\/etc\/passwd|\/etc\/shadow|\.env)/i,         // file access
  /(cmd=|exec=|system\()/i,                       // command injection
];

function getIP(req) {
  return req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'unknown';
}

/**
 * Проверяет, забанен ли клиент (по IP или fingerprint)
 */
function isBanned(ip, fingerprint) {
  let ban = null;

  // Проверка по IP
  if (ip) {
    ban = db.prepare(
      "SELECT * FROM banned_clients WHERE ip = ? AND active = 1 AND (expires_at IS NULL OR expires_at > DATETIME('now')) LIMIT 1"
    ).get(ip);
  }

  // Проверка по fingerprint
  if (!ban && fingerprint) {
    ban = db.prepare(
      "SELECT * FROM banned_clients WHERE fingerprint = ? AND active = 1 AND (expires_at IS NULL OR expires_at > DATETIME('now')) LIMIT 1"
    ).get(fingerprint);
  }

  return ban;
}

/**
 * Автобан: считает инциденты за последние N минут и банит если превышен порог
 */
function checkAutoban(ip, fingerprint) {
  if (!ip) return false;

  // Считаем подозрительные события за окно
  const count = db.prepare(
    `SELECT COUNT(*) as c FROM security_logs
     WHERE ip = ? AND severity IN ('warn','critical')
     AND created_at >= DATETIME('now', '-${AUTO_BAN_WINDOW_MIN} minutes')`
  ).get(ip)?.c || 0;

  if (count >= AUTO_BAN_THRESHOLD) {
    // Проверяем, не забанен ли уже
    const existing = db.prepare(
      "SELECT id FROM banned_clients WHERE ip = ? AND active = 1"
    ).get(ip);

    if (!existing) {
      const expiresAt = new Date(Date.now() + AUTO_BAN_DURATION_HOURS * 3600000).toISOString().replace('T', ' ').slice(0, 19);
      db.prepare(
        `INSERT INTO banned_clients (ip, fingerprint, reason, auto_banned, expires_at, banned_by)
         VALUES (?, ?, ?, 1, ?, 'system')`
      ).run(ip, fingerprint || null, `Автобан: ${count} инцидентов за ${AUTO_BAN_WINDOW_MIN} мин`, expiresAt);

      logSecurity('auto_ban', 'critical', ip, `Автобан IP: ${count} инцидентов за ${AUTO_BAN_WINDOW_MIN} мин. Бан до ${expiresAt}`);
      return true;
    }
  }
  return false;
}

/**
 * Проверяет URL на подозрительные паттерны атак
 */
function detectAttack(req) {
  const url = decodeURIComponent(req.originalUrl || '');
  const body = JSON.stringify(req.body || '');
  const combined = url + ' ' + body;

  for (const pattern of ATTACK_PATTERNS) {
    if (pattern.test(combined)) {
      return pattern.source;
    }
  }
  return null;
}

/**
 * Middleware: проверка бана + детекция атак
 */
function banCheck(req, res, next) {
  const ip = getIP(req);
  const fingerprint = req.headers['x-fingerprint'] || req.cookies?.fp || null;

  // 1. Проверяем, забанен ли клиент
  const ban = isBanned(ip, fingerprint);
  if (ban) {
    logSecurity('banned_request', 'warn', ip, `Запрос от забаненного: ${req.method} ${req.originalUrl} (ban #${ban.id})`);
    return res.status(403).json({
      error: 'Доступ заблокирован',
      reason: ban.reason,
      expires: ban.expires_at,
      ban_id: ban.id
    });
  }

  // 2. Детектим атаки в URL/body
  const attack = detectAttack(req);
  if (attack) {
    logSecurity('attack_detected', 'critical', ip, `Обнаружена атака: ${attack} в ${req.method} ${req.originalUrl}`);
    // Проверяем автобан после логирования
    checkAutoban(ip, fingerprint);
  }

  next();
}

/**
 * Вызывается после login_failed — проверяет нужен ли автобан
 */
function checkBanAfterFailedLogin(ip, fingerprint) {
  return checkAutoban(ip, fingerprint);
}

module.exports = { banCheck, isBanned, checkAutoban, checkBanAfterFailedLogin, getIP };
