const { db } = require('../config/db');

const MAX_LOGS = 5000;

/**
 * @param {'login_success'|'login_failed'|'logout'|'password_changed'|'auth_rejected'|'rate_limited'|'path_traversal'|'upload_blocked'|'suspicious_request'} event
 * @param {'info'|'warn'|'critical'} severity
 * @param {string|null} ip
 * @param {string|null} details
 */
function logSecurity(event, severity, ip, details) {
  try {
    db.prepare(
      'INSERT INTO security_logs (event, severity, ip, details) VALUES (?, ?, ?, ?)'
    ).run(event, severity, ip || null, details || null);

    // Очистка старых логов
    const count = db.prepare('SELECT COUNT(*) as c FROM security_logs').get().c;
    if (count > MAX_LOGS) {
      db.prepare(
        'DELETE FROM security_logs WHERE id NOT IN (SELECT id FROM security_logs ORDER BY created_at DESC LIMIT ?)'
      ).run(MAX_LOGS);
    }
  } catch (e) {
    console.error('[SecurityLog Error]', e.message);
  }
}

module.exports = { logSecurity };
