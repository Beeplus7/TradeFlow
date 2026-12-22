/** Parse a Captain ignite body. Empty is allowed. Invalid JSON is a 400, not a crash. */
export function parseIgniteRequestBody(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw ?? '');
  if (!text.trim()) return { ok: true, body: {} };
  try {
    const body = JSON.parse(text);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, error: 'invalid_body' };
    }
    return { ok: true, body };
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
}
