import type { ReactNode } from 'react'
import { ensureExternalUrl } from '../lib/urls'

type Props = {
  href: string | null | undefined
  className?: string
  children?: ReactNode
}

/** Opens the real company job URL. Blocks example.com / blank placeholders. */
export function ExternalListingLink({ href, className, children = 'Open listing' }: Props) {
  const url = ensureExternalUrl(href)
  if (!url) {
    return (
      <span
        className={className}
        title="This job has no real company URL (test/placeholder link removed)"
        style={{ opacity: 0.6, cursor: 'default' }}
      >
        Listing unavailable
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
