import React from 'react'
import { Link } from 'react-router-dom'
import { AppContext } from '../installHostRuntime'

export interface AppLinkProps {
  /** One of the app's own pages, e.g. "/connections". Navigates without reloading. */
  page?: string
  /** A platform route ("/environments") or an external URL, which opens in a new tab. */
  href?: string
  children: React.ReactNode
  className?: string
}

const LINK_CLASS =
  'font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary rounded-sm'

const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i

/** A link from an app page to another of its pages, a platform route or an external site. */
export const AppLink: React.FC<AppLinkProps> = ({ page, href, children, className }) => {
  const appId = React.useContext(AppContext)?.appId
  const classes = className ? `${LINK_CLASS} ${className}` : LINK_CLASS

  if (page !== undefined && appId) {
    const path = page.startsWith('/') ? page : `/${page}`
    return (
      <Link to={`/apps/${appId}${path}`} className={classes}>
        {children}
      </Link>
    )
  }
  if (href && EXTERNAL.test(href)) {
    const safe = /^(https?|mailto):/i.test(href)
    return safe ? (
      <a href={href} target="_blank" rel="noreferrer" className={classes}>
        {children}
      </a>
    ) : (
      <span>{children}</span>
    )
  }
  if (href) {
    return (
      <Link to={href} className={classes}>
        {children}
      </Link>
    )
  }
  return <span>{children}</span>
}
