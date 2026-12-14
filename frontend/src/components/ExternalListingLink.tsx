import type { MouseEventHandler, ReactNode } from 'react'
import { ensureExternalUrl, preferGreenhouseJobUrl } from '../lib/urls'

type Props = {
  href: string | null | undefined
  className?: string
  children?: ReactNode
  onClick?: MouseEventHandler<HTMLAnchorElement>
  companyHint?: string
}

/** Opens the real company job URL. Blocks example.com / blank placeholders. */
export function ExternalListingLink({
  href,
  className,
  children = 'Open listing',
  onClick,
  companyHint = '',
}: Props) {
  const raw = ensureExternalUrl(href)
  const url = raw ? preferGreenhouseJobUrl(raw, companyHint) : null
  if (!url) {
    return (
      <span
        className={className}
        title="This job has no real company URL (test/placeholder or expired listing)"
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
      onClick={(e) => {
        e.stopPropagation()
        onClick?.(e)
      }}
    >
      {children}
    </a>
  )
}
