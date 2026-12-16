CREATE TABLE IF NOT EXISTS pending_login (
  id TEXT PRIMARY KEY, state TEXT NOT NULL, nonce TEXT NOT NULL,
  verifier TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS website_session (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, csrf TEXT NOT NULL,
  started INTEGER NOT NULL, expires INTEGER NOT NULL, device TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS website_session_subject ON website_session(subject, expires);
