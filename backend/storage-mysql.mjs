import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export function mysqlSettings(env) {
  const port = Number(env.DB_PORT?.trim() || '3306');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set DB_PORT to a valid MySQL port.');
  const database = env.DB_NAME?.trim();
  const user = env.DB_USER?.trim();
  const password = env.DB_PASSWORD;
  const missing = [['DB_NAME', database], ['DB_USER', user], ['DB_PASSWORD', password]].filter(([, value]) => !value?.trim()).map(([name]) => name);
  if (missing.length) throw new Error(`Set ${missing.join(', ')} in the private server .env for MySQL.`);
  const tls = env.DB_TLS?.trim();
  if (tls && tls !== '0' && tls !== '1') throw new Error('Set DB_TLS to 1 to enable verified database TLS, or leave it blank.');
  return {
    host: env.DB_HOST?.trim() || 'localhost', port, database, user, password,
    tls: tls === '1', caFile: env.DB_TLS_CA_FILE?.trim(),
  };
}

class Statement {
  constructor(pool, query, args = []) {
    this.pool = pool;
    this.query = query;
    this.args = args;
  }

  bind(...args) { return new Statement(this.pool, this.query, args); }

  async run(connection = this.pool) {
    const [result] = await connection.execute(this.query, this.args);
    return { meta: { changes: result.affectedRows } };
  }

  async all(connection = this.pool) {
    const [results] = await connection.execute(this.query, this.args);
    return { results };
  }

  async first() {
    const { results } = await this.all();
    return results[0] ?? null;
  }
}

export async function openMysql(config) {
  const { createPool } = await import('mysql2/promise');
  const { host, tls, caFile, ...connectionOptions } = config;
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase());
  const ssl = tls || caFile ? { verifyIdentity: true, ca: caFile ? await readFile(caFile, 'utf8') : undefined } : undefined;
  const pool = createPool({
    ...connectionOptions, host, ssl, allowPublicKeyRetrieval: loopback,
    connectionLimit: 5, connectTimeout: 5_000, charset: 'UTF8MB4_BIN', flags: '-FOUND_ROWS',
  });
  try {
    const schema = await readFile(new URL('./mysql/schema.sql', import.meta.url), 'utf8');
    for (const query of schema.split(';').map(part => part.trim()).filter(Boolean)) {
      await pool.query(query);
    }
    const [columns] = await pool.query("SHOW COLUMNS FROM registrations LIKE 'workshop_date'");
    if (!columns.length) {
      try {
        await pool.query('ALTER TABLE registrations ADD COLUMN workshop_date VARCHAR(120), ADD INDEX registrations_workshop_date (workshop_date)');
      } catch (error) {
        // Another app process may have applied the same upgrade during startup.
        if (error.code !== 'ER_DUP_FIELDNAME') throw error;
      }
    }
    // Unpaid students hold a slot only until hold_expires_at. Existing ones get a fresh 48-hour hold.
    const [holdColumn] = await pool.query("SHOW COLUMNS FROM registrations LIKE 'hold_expires_at'");
    if (!holdColumn.length) {
      try {
        await pool.query('ALTER TABLE registrations ADD COLUMN hold_expires_at BIGINT AFTER workshop_date');
        await pool.query("UPDATE registrations SET hold_expires_at = UNIX_TIMESTAMP() * 1000 + 172800000 WHERE email_verified = 1 AND status = 'unpaid' AND hold_expires_at IS NULL");
      } catch (error) {
        if (error.code !== 'ER_DUP_FIELDNAME') throw error;
      }
    }
    // Only verified registrations own an email, so drafts never lock an address.
    const [verifiedEmail] = await pool.query("SHOW COLUMNS FROM registrations LIKE 'verified_email'");
    if (!verifiedEmail.length) {
      try {
        await pool.query('ALTER TABLE registrations ADD COLUMN verified_email VARCHAR(254) GENERATED ALWAYS AS (IF(email_verified = 1, LOWER(TRIM(email)), NULL)) STORED AFTER email_verified, ADD UNIQUE KEY registrations_verified_email_unique (verified_email)');
      } catch (error) {
        // Another app process may have applied the same upgrade during startup.
        if (!['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME'].includes(error.code)) throw error;
      }
    }
    const [oldEmailKey] = await pool.query("SHOW INDEX FROM registrations WHERE Key_name='registrations_email_unique'");
    if (oldEmailKey.length) {
      try {
        await pool.query('ALTER TABLE registrations DROP INDEX registrations_email_unique, ADD KEY registrations_email_normalized (email_normalized)');
      } catch (error) {
        if (!['ER_CANT_DROP_FIELD_OR_KEY', 'ER_DUP_KEYNAME'].includes(error.code)) throw error;
      }
    }
  } catch (error) {
    await pool.end();
    if (error.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED') {
      throw new Error('MySQL requires a verified TLS connection for this host. Set DB_TLS=1 and DB_TLS_CA_FILE if your provider supplies a CA certificate.');
    }
    const code = error.code || error.name;
    throw new Error(`MySQL startup failed (${code}). Check DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD and grants on that database.`);
  }

  const reportLock = `summit:reports:${createHash('sha256').update(config.database).digest('hex').slice(0, 32)}`;
  const db = {
    dialect: 'mysql',
    prepare: query => new Statement(pool, query),
    async batch(statements, { paymentReview = false, workshopSlots = false } = {}) {
      const connection = await pool.getConnection();
      try {
        if (statements.some(statement => !/^\s*SELECT\b/i.test(statement.query))) {
          await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        }
        await connection.beginTransaction();
        // Payment checks span registrations and proofs. Serialize those writes across app processes.
        if (paymentReview) await connection.query("SELECT name FROM summit_locks WHERE name='payment_review' FOR UPDATE");
        if (workshopSlots) await connection.query("SELECT name FROM summit_locks WHERE name='workshop_slots' FOR UPDATE");
        const results = [];
        for (const statement of statements) {
          const read = /^\s*SELECT\b/i.test(statement.query);
          results.push(await (read ? statement.all(connection) : statement.run(connection)));
        }
        await connection.commit();
        return results;
      } catch (error) {
        await connection.rollback().catch(() => connection.destroy());
        throw error;
      } finally {
        connection.release();
      }
    },
    async withReportLock(task) {
      const connection = await pool.getConnection();
      try {
        const [[lock]] = await connection.execute('SELECT GET_LOCK(?, 0) AS acquired', [reportLock]);
        if (lock.acquired !== 1) return;
        try {
          await task();
        } finally {
          await connection.execute('SELECT RELEASE_LOCK(?)', [reportLock]).catch(error => {
            connection.destroy();
            throw error;
          });
        }
      } finally {
        connection.release();
      }
    },
  };
  return { db, ping: () => pool.query('SELECT 1'), close: () => pool.end() };
}
