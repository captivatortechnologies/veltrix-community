import React from 'react'
import { AppContext } from '../installHostRuntime'

export interface CanProps {
  /** One of the app's declared resources, or a platform resource with `platform`. */
  resource: string
  action: string
  /** Checks a platform resource (e.g. "credential") instead of one the app declares. */
  platform?: boolean
  /** Shown instead when the user lacks the permission. */
  fallback?: React.ReactNode
  children: React.ReactNode
}

/**
 * Renders its children only for a user who holds the permission. This is a
 * convenience for the interface; the server enforces the permission itself.
 */
export const Can: React.FC<CanProps> = ({ resource, action, platform = false, fallback = null, children }) => {
  const permissions = React.useContext(AppContext)?.permissions
  const allowed = permissions ? permissions.has(resource, action, platform ? { appId: null } : undefined) : false
  return <>{allowed ? children : fallback}</>
}
