import type { ReactNode } from 'react'
import { ensureExternalUrl } from '../lib/urls'

type Props = {
  href: string | null | undefined
  className?: string
  children?: ReactNode
}

/** Always opens the original job URL in a new tab (never SPA-routed). */
export function ExternalListingLink({ href, className, children = 'Open listing' }: Props) {
  const url = ensureExternalUrl(href)
  if (!url) {
    return (
      <span className={className} title="No public listing URL" style={{ opacity: 0.55 }}>
        No listing URL
      </span>
    )
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  )
}
