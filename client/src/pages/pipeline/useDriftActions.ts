import { useMutation, useQueryClient } from '@tanstack/react-query'
import { pipelineApi, PIPELINE_SUMMARY_QUERY_KEY } from '@/components/shared/Pipeline'
import { DRIFT_QUERY_KEY } from '@/components/shared/Pipeline/api/pipelineApi'
import { useToast } from '@/components/shared/Toast'

export function useDriftActions() {
  const client = useQueryClient()
  const toast = useToast()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: DRIFT_QUERY_KEY }),
    client.invalidateQueries({ queryKey: PIPELINE_SUMMARY_QUERY_KEY }),
  ])
  const mutation = useMutation({
    retry: false,
    mutationFn: ({ id, action }: { id: string; action: string }) => pipelineApi.resolveDrift(id, action),
    onSuccess: async (record) => {
      // Acknowledgment leaves an incident open. Use the server's list and totals for both actions.
      await refresh()
      toast.success(record.isResolved ? 'Drift resolved.' : 'Acknowledged. The incident remains open.')
    },
    onError: (error) => toast.error(error.message || 'Could not update drift'),
  })
  return {
    refresh,
    busy: mutation.isPending,
    resolve: (id: string, action: string) => mutation.mutate({ id, action }),
  }
}
