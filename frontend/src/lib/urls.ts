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

/** Known company careers hosts → Greenhouse board tokens */
const GH_BOARD_BY_HOST: Record<string, string> = {
  'syndigo.com': 'syndigo',
  'stripe.com': 'stripe',
  'notion.so': 'notion',
  'figma.com': 'figma',
  'cloudflare.com': 'cloudflare',
  'datadoghq.com': 'datadog',
  'gitlab.com': 'gitlab',
  'hashicorp.com': 'hashicorp',
  'twilio.com': 'twilio',
}

/** Prefer boards.greenhouse.io/{board}/jobs/{id} over marketing ?gh_jid= pages. */
export function preferGreenhouseJobUrl(raw: string, companyHint = ''): string {
  try {
    const u = new URL(raw)
    const host = u.hostname.replace(/^www\./, '').toLowerCase()
    const path = u.pathname
    const boardJob = path.match(/\/([^/]+)\/jobs\/(\d+)/i)
    // Embed form URL (avoids empty company careers filters)
    const embedFor = u.searchParams.get('for')
    const embedTok = u.searchParams.get('token')
    if (/job-boards\.greenhouse\.io$/i.test(host) && embedFor && embedTok) {
      return `https://job-boards.greenhouse.io/embed/job_app?for=${embedFor.toLowerCase()}&token=${embedTok}`
    }
    if (/greenhouse\.io$/i.test(host) && boardJob) {
      return `https://job-boards.greenhouse.io/embed/job_app?for=${boardJob[1].toLowerCase()}&token=${boardJob[2]}`
    }
    const jid = u.searchParams.get('gh_jid') || u.searchParams.get('jobId')
    if (jid) {
      if (/greenhouse\.io$/i.test(host)) {
        const token = path.split('/').filter(Boolean)[0]
        if (token) {
          return `https://job-boards.greenhouse.io/embed/job_app?for=${token.toLowerCase()}&token=${jid}`
        }
      }
      const fromHost = GH_BOARD_BY_HOST[host]
      const fromCompany = (companyHint || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
      const token = fromHost || (fromCompany && fromCompany.length > 2 ? fromCompany : '')
      if (token) {
        return `https://job-boards.greenhouse.io/embed/job_app?for=${token}&token=${jid}`
      }
    }
  } catch {
    /* ignore */
  }
  return raw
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
  if (
    !host ||
    BLOCKED_HOSTS.has(host) ||
    host.endsWith('.example.com') ||
    host.endsWith('.test') ||
    host.endsWith('.invalid') ||
    host.includes('example-corp')
  ) {
    return null
  }
  return preferGreenhouseJobUrl(url)
}

export function openExternalListing(
  raw: string | null | undefined,
  companyHint = '',
): boolean {
  const base = ensureExternalUrl(raw)
  if (!base) return false
  const url = preferGreenhouseJobUrl(base, companyHint)
  window.open(url, '_blank', 'noopener,noreferrer')
  return true
}
