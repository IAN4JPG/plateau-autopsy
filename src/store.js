export class MemoryStore {
  constructor() {
    this.states = new Map();
    this.connections = new Map();
    this.sessions = new Map();
    this.rateLimits = new Map();
  }

  async createOAuthState(record) {
    for (const [key, value] of this.states) if (value.expiresAt <= record.createdAt) this.states.delete(key);
    this.states.set(record.stateHash, { ...record });
  }

  async consumeOAuthState(stateHash, browserHash, now) {
    const record = this.states.get(stateHash);
    this.states.delete(stateHash);
    return Boolean(record && record.browserHash === browserHash && record.expiresAt > now);
  }

  async upsertConnection(record) {
    const existing = this.connections.get(record.userKey);
    this.connections.set(record.userKey, {
      ...record,
      version: (existing?.version ?? 0) + 1,
      refreshLeaseId: null,
      refreshLeaseUntil: 0,
      createdAt: existing?.createdAt ?? record.createdAt,
    });
    for (const [sessionHash, session] of this.sessions) {
      if (session.userKey === record.userKey) this.sessions.delete(sessionHash);
    }
  }

  async createSession(record) {
    for (const [key, value] of this.sessions) if (value.expiresAt <= record.createdAt) this.sessions.delete(key);
    this.sessions.set(record.sessionHash, { ...record });
  }

  async getSession(sessionHash, now) {
    const session = this.sessions.get(sessionHash);
    if (!session || session.expiresAt <= now) {
      this.sessions.delete(sessionHash);
      return null;
    }
    const connection = this.connections.get(session.userKey);
    if (!connection) return null;
    return { session: { ...session }, connection: { ...connection } };
  }

  async claimRefresh(userKey, leaseId, now, leaseUntil) {
    const connection = this.connections.get(userKey);
    if (!connection || connection.refreshLeaseUntil > now) return null;
    connection.refreshLeaseId = leaseId;
    connection.refreshLeaseUntil = leaseUntil;
    return { ...connection };
  }

  async completeRefresh(userKey, leaseId, encryptedBundle, tokenExpiresAt, now) {
    const connection = this.connections.get(userKey);
    if (!connection || connection.refreshLeaseId !== leaseId) return false;
    connection.encryptedBundle = encryptedBundle;
    connection.tokenExpiresAt = tokenExpiresAt;
    connection.version += 1;
    connection.refreshLeaseId = null;
    connection.refreshLeaseUntil = 0;
    connection.updatedAt = now;
    return true;
  }

  async releaseRefresh(userKey, leaseId) {
    const connection = this.connections.get(userKey);
    if (connection?.refreshLeaseId === leaseId) {
      connection.refreshLeaseId = null;
      connection.refreshLeaseUntil = 0;
    }
  }

  async deleteConnection(userKey) {
    this.connections.delete(userKey);
    for (const [sessionHash, session] of this.sessions) {
      if (session.userKey === userKey) this.sessions.delete(sessionHash);
    }
  }

  async incrementRateLimit(bucket, expiresAt) {
    for (const [key, value] of this.rateLimits) if (value.expiresAt <= Date.now()) this.rateLimits.delete(key);
    const current = this.rateLimits.get(bucket);
    const count = (current?.count ?? 0) + 1;
    this.rateLimits.set(bucket, { count, expiresAt });
    return count;
  }
}

export class D1Store {
  constructor(db) {
    this.db = db;
  }

  async createOAuthState(record) {
    await this.db.batch([
      this.db.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").bind(record.createdAt),
      this.db.prepare(
        "INSERT INTO oauth_states (state_hash, browser_hash, created_at, expires_at) VALUES (?, ?, ?, ?)",
      ).bind(record.stateHash, record.browserHash, record.createdAt, record.expiresAt),
    ]);
  }

  async consumeOAuthState(stateHash, browserHash, now) {
    const row = await this.db.prepare(
      "DELETE FROM oauth_states WHERE state_hash = ? AND browser_hash = ? AND expires_at > ? RETURNING state_hash",
    ).bind(stateHash, browserHash, now).first();
    return Boolean(row);
  }

  async upsertConnection(record) {
    await this.db.batch([
      this.db.prepare(
        `INSERT INTO connections
          (user_key, encrypted_bundle, token_expires_at, version, refresh_lease_id, refresh_lease_until, created_at, updated_at)
         VALUES (?, ?, ?, 1, NULL, 0, ?, ?)
         ON CONFLICT(user_key) DO UPDATE SET
          encrypted_bundle = excluded.encrypted_bundle,
          token_expires_at = excluded.token_expires_at,
          version = connections.version + 1,
          refresh_lease_id = NULL,
          refresh_lease_until = 0,
          updated_at = excluded.updated_at`,
      ).bind(
        record.userKey,
        record.encryptedBundle,
        record.tokenExpiresAt,
        record.createdAt,
        record.updatedAt,
      ),
      this.db.prepare("DELETE FROM sessions WHERE user_key = ?").bind(record.userKey),
    ]);
  }

  async createSession(record) {
    await this.db.batch([
      this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(record.createdAt),
      this.db.prepare(
        "INSERT INTO sessions (session_hash, user_key, csrf_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      ).bind(record.sessionHash, record.userKey, record.csrfHash, record.createdAt, record.expiresAt),
    ]);
  }

  async getSession(sessionHash, now) {
    const row = await this.db.prepare(
      `SELECT s.session_hash, s.user_key, s.csrf_hash, s.created_at AS session_created_at,
              s.expires_at AS session_expires_at, c.encrypted_bundle, c.token_expires_at,
              c.version, c.refresh_lease_id, c.refresh_lease_until,
              c.created_at AS connection_created_at, c.updated_at
       FROM sessions s JOIN connections c ON c.user_key = s.user_key
       WHERE s.session_hash = ? AND s.expires_at > ?`,
    ).bind(sessionHash, now).first();
    if (!row) return null;
    return {
      session: {
        sessionHash: row.session_hash,
        userKey: row.user_key,
        csrfHash: row.csrf_hash,
        createdAt: row.session_created_at,
        expiresAt: row.session_expires_at,
      },
      connection: {
        userKey: row.user_key,
        encryptedBundle: row.encrypted_bundle,
        tokenExpiresAt: row.token_expires_at,
        version: row.version,
        refreshLeaseId: row.refresh_lease_id,
        refreshLeaseUntil: row.refresh_lease_until,
        createdAt: row.connection_created_at,
        updatedAt: row.updated_at,
      },
    };
  }

  async claimRefresh(userKey, leaseId, now, leaseUntil) {
    const row = await this.db.prepare(
      `UPDATE connections SET refresh_lease_id = ?, refresh_lease_until = ?
       WHERE user_key = ? AND refresh_lease_until <= ?
       RETURNING user_key, encrypted_bundle, token_expires_at, version, created_at, updated_at`,
    ).bind(leaseId, leaseUntil, userKey, now).first();
    if (!row) return null;
    return {
      userKey: row.user_key,
      encryptedBundle: row.encrypted_bundle,
      tokenExpiresAt: row.token_expires_at,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async completeRefresh(userKey, leaseId, encryptedBundle, tokenExpiresAt, now) {
    const result = await this.db.prepare(
      `UPDATE connections SET encrypted_bundle = ?, token_expires_at = ?, version = version + 1,
       refresh_lease_id = NULL, refresh_lease_until = 0, updated_at = ?
       WHERE user_key = ? AND refresh_lease_id = ?`,
    ).bind(encryptedBundle, tokenExpiresAt, now, userKey, leaseId).run();
    return (result.meta?.changes ?? 0) === 1;
  }

  async releaseRefresh(userKey, leaseId) {
    await this.db.prepare(
      "UPDATE connections SET refresh_lease_id = NULL, refresh_lease_until = 0 WHERE user_key = ? AND refresh_lease_id = ?",
    ).bind(userKey, leaseId).run();
  }

  async deleteConnection(userKey) {
    await this.db.batch([
      this.db.prepare("DELETE FROM sessions WHERE user_key = ?").bind(userKey),
      this.db.prepare("DELETE FROM connections WHERE user_key = ?").bind(userKey),
    ]);
  }

  async incrementRateLimit(bucket, expiresAt) {
    await this.db.prepare("DELETE FROM rate_limits WHERE expires_at <= ?").bind(Date.now()).run();
    const row = await this.db.prepare(
      `INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(bucket) DO UPDATE SET count = rate_limits.count + 1, expires_at = excluded.expires_at
       RETURNING count`,
    ).bind(bucket, expiresAt).first();
    return row.count;
  }
}

export function storeFromEnv(env) {
  if (env?.STORE) return env.STORE;
  if (env?.DB) return new D1Store(env.DB);
  return null;
}
