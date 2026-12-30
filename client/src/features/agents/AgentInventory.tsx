import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { getUser } from '@/services/authService'
import { getApiKeys } from '@/services/apiKeyService'
import { usePermissions } from '@/hooks/usePermissions'
import { KeyDirectory } from '@/pages/settings/KeyDirectory'

export default function AgentInventory() {
  const {hasPermission, isLoading} = usePermissions()
  const user = getUser()
  const read = hasPermission('apiKey','read')
  const query = useQuery({
    queryKey:['agent-key-directory', user?.customerId, user?.id],
    queryFn: getApiKeys, enabled:read, retry:false,
    select: keys => keys.filter(k => k.type === 'api'),
  })
  const denied = !read || (query.error as {response?:{status?:number}} | null)?.response?.status === 403
  return <div className="space-y-5 py-4 text-content-primary">
    <h1 className="text-2xl font-semibold">AI agents</h1>
    <p className="max-w-3xl text-sm text-content-secondary">
      Community uses role-based API keys for external assistants and MCP clients. Use one dedicated key per assistant.
      The directory includes other API clients too. Community does not track agent registration or provide a global kill switch.
    </p>
    {isLoading ? <p role="status">Checking access…</p> : denied ?
      <p className="rounded-xl border border-border bg-surface-raised p-5">Ask an organization administrator for API key read permission to view this directory.</p> :
      <>
        <div className="flex flex-wrap items-center gap-4">
          <Link to="/settings/keys-token" className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground">{hasPermission('apiKey','write')?'Manage API keys':'View API keys'}</Link>
          <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh</button>
        </div>
        {query.isPending ? <p role="status">Loading directory…</p> : query.isError ? <p role="alert">Could not load the directory. Refresh to try again.</p> :
          query.data.length ? <KeyDirectory keys={query.data}/> : <p className="rounded-xl border border-border bg-surface-raised p-6">No API keys yet.</p>}
      </>
    }
  </div>
}
