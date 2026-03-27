/**
 * Server-Sent Events hub — push live updates to all connected clients
 */
const clients = new Set();

function addClient(res) {
  clients.add(res);
  res.on('close', () => clients.delete(res));
}

/**
 * Broadcast event to all connected SSE clients
 * @param {'products'|'gallery'|'stores'|'config'|'reviews'} channel
 * @param {'created'|'updated'|'deleted'} action
 * @param {*} [data]
 */
function broadcast(channel, action, data) {
  const payload = JSON.stringify({ channel, action, data, ts: Date.now() });
  for (const client of clients) {
    try { client.write(`data: ${payload}\n\n`); } catch {}
  }
}

module.exports = { addClient, broadcast };
