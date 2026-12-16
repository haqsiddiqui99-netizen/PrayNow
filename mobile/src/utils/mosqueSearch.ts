/** The PIN inside an address, as six digits ("208 001" and "208001" both give "208001"), or ''. */
export function pinOf(address?: string | null): string {
  const found = [...String(address ?? '').matchAll(/(?:^|\D)(\d{3}\s?\d{3})(?!\d)/g)]
  return found.length ? found[found.length - 1][1].replace(/\s/g, '') : ''
}

/** Lower-case search words. A PIN typed as "208 001" stays one word. */
export function searchWords(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .replace(/(^|\s)(\d{3})\s(\d{3})(?=\s|$)/g, '$1$2$3')
    .split(/\s+/)
    .filter(Boolean)
}
