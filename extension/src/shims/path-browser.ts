export function join(...parts: string[]): string {
  return parts
    .filter(Boolean)
    .map((p, idx) => (idx === 0 ? p.replace(/\/+$/, '') : p.replace(/^\/+|\/+$/g, '')))
    .filter(Boolean)
    .join('/');
}

export default { join };
