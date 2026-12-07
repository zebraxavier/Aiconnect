import { insertOnce, statement } from './summit-http.mjs';
import { hex } from './summit-providers.mjs';

export const fingerprint = async bytes => hex(await crypto.subtle.digest('SHA-256', bytes));

export async function removeStoredFiles(env, id) {
  const pending = id
    ? statement(env, 'SELECT file_key FROM pending_registration_file_deletions WHERE registration_id=?', id)
    : statement(env, 'SELECT file_key FROM pending_registration_file_deletions LIMIT 10');
  const { results } = await pending.all();
  const removed = await Promise.allSettled(results.map(async ({ file_key }) => {
    await env.BUCKET.delete(file_key);
    await statement(env, 'DELETE FROM pending_registration_file_deletions WHERE file_key=?', file_key).run();
  }));
  return removed.some(result => result.status === 'rejected');
}

export async function indexExistingProofs(env) {
  const { results } = await statement(env, `SELECT id, proof_key FROM registrations WHERE proof_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM registration_proofs WHERE registration_proofs.proof_key=registrations.proof_key)`).all();
  for (const { id, proof_key: key } of results) {
    const file = await env.BUCKET.get(key);
    if (!file) continue;
    const hash = await fingerprint(file.body);
    await insertOnce(env, 'registration_proofs', 'proof_key', '(proof_key, registration_id, fingerprint) SELECT ?, id, ? FROM registrations WHERE id=? AND proof_key=?', key, hash, id, key).run();
  }
}
