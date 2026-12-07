import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { mysqlSettings, openMysql } from './storage-mysql.mjs';

export function productionDatabase(env, { requireMysql = false } = {}) {
  const driver = env.SUMMIT_DB_DRIVER?.trim().toLowerCase() || 'sqlite';
  if (driver === 'mysql') return mysqlSettings(env);
  if (driver !== 'sqlite') throw new Error('Set SUMMIT_DB_DRIVER to mysql or sqlite.');
  if (requireMysql) throw new Error('Set SUMMIT_DB_DRIVER=mysql and the DB_* settings for cPanel.');
  if ([env.DB_HOST, env.DB_PORT, env.DB_NAME, env.DB_USER, env.DB_PASSWORD, env.DB_TLS, env.DB_TLS_CA_FILE].some(Boolean)) {
    throw new Error('Set SUMMIT_DB_DRIVER=mysql to use the DB_* connection settings.');
  }
  return null;
}

async function openSqlite(data, migrations) {
  const sqlite = new DatabaseSync(resolve(data, 'registrations.sqlite'));
  sqlite.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY);');
  for (const name of (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort()) {
    const sql = await readFile(resolve(migrations, name), 'utf8');
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (!sqlite.prepare('SELECT name FROM migrations WHERE name=?').get(name)) {
        sqlite.exec(sql);
        sqlite.prepare('INSERT INTO migrations (name) VALUES (?)').run(name);
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  class Statement {
    constructor(query, args = []) { this.query = query; this.args = args; }
    bind(...args) { return new Statement(this.query, args); }
    run() { return { meta: { changes: Number(sqlite.prepare(this.query).run(...this.args).changes) } }; }
    first() { return sqlite.prepare(this.query).get(...this.args) || null; }
    all() { return { results: sqlite.prepare(this.query).all(...this.args) }; }
  }

  const db = {
    dialect: 'sqlite',
    prepare: query => new Statement(query),
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = statements.map(query => /^SELECT\b/i.test(query.query) ? query.all() : query.run());
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { sqlite, db, ping: () => sqlite.prepare('SELECT 1').get(), close: () => sqlite.close() };
}

export async function openStorage(data, migrations, mysql = null) {
  await mkdir(data, { recursive: true });
  const storage = mysql ? await openMysql(mysql) : await openSqlite(data, migrations);
  const bucket = {
    async put(key, bytes) {
      const location = resolve(data, key);
      await mkdir(dirname(location), { recursive: true });
      await writeFile(location, bytes, { flag: 'wx' });
    },
    async get(key) {
      try {
        return { body: await readFile(resolve(data, key)) };
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return null;
      }
    },
    async has(key) {
      const entry = await stat(resolve(data, key)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      return Boolean(entry?.isFile());
    },
    async delete(key) {
      await unlink(resolve(data, key)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    },
  };

  return { ...storage, bucket };
}
