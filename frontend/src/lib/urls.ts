/** Normalize job listing URLs so "Open listing" always opens externally. */

export function ensureExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'about:blank' || trimmed === '#') return null

  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith('//')) return `https:${trimmed}`

  // Relative Greenhouse-style paths
  if (trimmed.startsWith('/')) {
    return `https://boards.greenhouse.io${trimmed}`
  }

  // Bare domains / paths without scheme
  if (/^[a-z0-9.-]+\.[a-z]{2,}([/:].*)?$/i.test(trimmed)) {
    return `https://${trimmed}`
  }

  return null
}

export function openExternalListing(raw: string | null | undefined): boolean {
  const url = ensureExternalUrl(raw)
  if (!url) return false
  window.open(url, '_blank', 'noopener,noreferrer')
  return true
}
