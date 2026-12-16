// One authority only. D1-shaped storage; never store raw session cookies or IdP tokens.
const hash = async (value) => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(value)
)), b => b.toString(16).padStart(2, '0')).join('');
export const opaque = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
export function websiteStore(db, now = () => Math.floor(Date.now()/1000)) {
  const query = (sql, ...params) => db.prepare(sql).bind(...params);
  const session = async (cookie) => cookie && query(
    'SELECT * FROM website_session WHERE id = ? AND expires > ?', await hash(cookie), now()
  ).first();
  return {
    session,
    async begin({state, nonce, verifier}) {
      const cookie = opaque();
      await query('DELETE FROM pending_login WHERE expires <= ?', now()).run();
      await query('INSERT INTO pending_login VALUES (?,?,?,?,?)',
        await hash(cookie), state, nonce, verifier, now()+300).run();
      return cookie;
    },
    async consume(cookie, state) {
      return cookie && query('DELETE FROM pending_login WHERE id = ? AND state = ? AND expires > ? RETURNING *',
        await hash(cookie), state, now()).first();
    },
    async create(subject, ttl, device) {
      const cookie = opaque();
      await query('DELETE FROM website_session WHERE expires <= ?', now()).run();
      await query('INSERT INTO website_session VALUES (?,?,?,?,?,?)',
        await hash(cookie), subject, opaque(), now(), now()+ttl, device).run();
      return cookie;
    },
    async list(subject) {
      return (await query('SELECT id, device, started FROM website_session WHERE subject = ? AND expires > ? ORDER BY started DESC',
        subject, now()).all()).results;
    },
    async revokeOthers(current) {
      await query('DELETE FROM website_session WHERE subject = ? AND id != ?', current.subject, current.id).run();
    },
    async logout(cookie) {
      if (cookie) await query('DELETE FROM website_session WHERE id = ?', await hash(cookie)).run();
    },
  };
}
