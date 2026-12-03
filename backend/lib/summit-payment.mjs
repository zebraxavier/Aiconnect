import { statement } from './summit-http.mjs';
import { hex } from './summit-providers.mjs';

export const fingerprint = async bytes => hex(await crypto.subtle.digest('SHA-256', bytes));

export async function indexExistingProofs(env) {
  const { results } = await statement(env, `SELECT id, proof_key FROM registrations WHERE proof_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM registration_proofs WHERE registration_proofs.proof_key=registrations.proof_key)`).all();
  for (const { id, proof_key: key } of results) {
    const file = await env.BUCKET.get(key);
    if (!file) continue;
    const hash = await fingerprint(await new Response(file.body).arrayBuffer());
    await statement(env, `INSERT OR IGNORE INTO registration_proofs (proof_key, registration_id, fingerprint) SELECT ?, id, ? FROM registrations WHERE id=? AND proof_key=?`, key, hash, id, key).run();
  }
}
