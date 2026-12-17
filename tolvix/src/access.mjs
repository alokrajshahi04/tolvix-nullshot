/**
 * Single-operator internal preview only. The service secret belongs in the
 * trusted gateway and Worker secret store, never in a browser bundle.
 * @param {Request} request
 * @param {string | undefined} secret
 * @param {() => Promise<Response>} handle
 */
export async function withOperatorAccess(request, secret, handle) {
  const reject = status => new Response('Preview unavailable.', {
    status, headers: { 'Cache-Control': 'no-store' },
  });
  if (request.method !== 'POST') return reject(405);
  if (!secret || secret.trim().length < 32) return reject(503);
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return reject(401);
  const encode = value => new TextEncoder().encode(value);
  const key = await crypto.subtle.importKey('raw', encode(secret), {
    name: 'HMAC', hash: 'SHA-256',
  }, false, ['sign', 'verify']);
  const tag = await crypto.subtle.sign('HMAC', key, encode(secret));
  if (!await crypto.subtle.verify('HMAC', key, tag, encode(auth.slice(7)))) return reject(401);
  return handle();
}
