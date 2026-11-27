/** Normalize job listing URLs so "Open listing" always opens a real company page. */

const BLOCKED_HOSTS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'example.edu',
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
])

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return ''
  }
}

export function ensureExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'about:blank' || trimmed === '#') return null

  let url = trimmed
  if (url.startsWith('//')) url = `https:${url}`
  else if (url.startsWith('/')) url = `https://boards.greenhouse.io${url}`
  else if (!/^https?:\/\//i.test(url)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}([/:].*)?$/i.test(url)) url = `https://${url}`
    else return null
  }

  const host = hostOf(url)
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith('.example.com')) {
    return null
  }
  return url
}

export function openExternalListing(raw: string | null | undefined): boolean {
  const url = ensureExternalUrl(raw)
  if (!url) return false
  window.open(url, '_blank', 'noopener,noreferrer')
  return true
}
