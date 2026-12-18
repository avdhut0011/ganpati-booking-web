export function apiOrigin(value, required = false) {
  const input = value?.trim();
  if (!input && !required) return '';
  if (!input) throw new Error('Set VITE_API_ORIGIN to the HTTPS API origin for Android');
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
      url.search || url.hash || url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    throw new Error('Use a remote HTTPS origin without credentials, path or query');
  }
  return url.origin;
}

export function receiptUrl(origin, path) {
  if (!path) return '';
  if (!path.startsWith('/api/files/')) throw new Error('Unexpected receipt URL');
  return origin + path;
}
