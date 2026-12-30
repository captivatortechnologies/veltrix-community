import { useCallback, useEffect, useRef, useState } from 'react'
import { RollbackReview, type RollbackDecision, type RollbackRequest } from './RollbackReview'

/** Bind confirmation to the exact deployment the operator reviewed. */
export function useRollbackReview() {
  const [request, setRequest] = useState<RollbackRequest>()
  const pending = useRef<RollbackRequest | undefined>(undefined)
  useEffect(() => () => {
    pending.current?.resolve(null)
    pending.current = undefined
  }, [])
  const reviewRollback = useCallback((config: RollbackRequest['config'], preferred?: string) => new Promise<RollbackDecision>(resolve => {
    if (pending.current) return resolve(null)
    pending.current = { config, preferred, resolve }
    setRequest(pending.current)
  }), [])
  const rollbackDialog = request && (
    <RollbackReview key={request.config.id} {...request} resolve={answer => {
      if (pending.current !== request) return
      pending.current = undefined
      setRequest(undefined)
      request.resolve(answer)
    }} />
  )
  return { reviewRollback, rollbackDialog }
}
