import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useConfigDrift } from '../useConfigDrift'
import type { DriftRecord } from '../../../components/shared/Pipeline'

const mocks = vi.hoisted(() => ({ get: vi.fn(), check: vi.fn(), resolve: vi.fn(), deploy: vi.fn(), poll: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn(), confirm: vi.fn() }))
vi.mock('../../../components/shared/Pipeline', () => ({ pipelineApi: { getCanvasDrift: mocks.get, checkCanvasDrift: mocks.check, resolveDrift: mocks.resolve } }))
vi.mock('../../../components/shared/Toast', () => ({ useToast: () => ({ error: mocks.error, success: mocks.success, info: mocks.info }) }))
vi.mock('../../../components/shared/ConfirmationDialog', () => ({ useConfirmDialog: () => ({ confirm: mocks.confirm }) }))
vi.mock('../appConfigResources', () => ({ deployCanvas: mocks.deploy, pollDeployment: mocks.poll }))

function hook() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderHook(() => useConfigDrift('canvas-1'), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
}
const incident = { id: 'drift-1', canvasId: 'canvas-1', environmentId: 'prod', environment: { name: 'Production' }, component: { hostname: 'target' } } as DriftRecord

describe('configuration drift actions', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.get.mockResolvedValue({ data: [], lastDriftCheckAt: null }); mocks.confirm.mockResolvedValue(true) })
  it('does not reuse a previous verification time while a check is pending', async () => {
    mocks.get.mockResolvedValue({ data: [], checkState: 'CHECKING', lastDriftCheckAt: '2026-12-01T01:00:00Z' })
    const { result } = hook()
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.lastDriftCheckAt).toBeNull()
  })
  it('rejects acknowledgement of an incident from another configuration', async () => {
    const { result } = hook()
    await act(() => result.current.acknowledge({ ...incident, canvasId: 'other' }))
    expect(mocks.resolve).not.toHaveBeenCalled()
  })
  it('rejects correction for another configuration before deployment', async () => {
    const { result } = hook()
    await act(() => result.current.correct({ ...incident, canvasId: 'other-canvas' }))
    expect(mocks.deploy).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining('different configuration'))
  })
  it('surfaces an async verification failure without marking the configuration in sync', async () => {
    const { result } = hook()
    await waitFor(() => expect(result.current.loading).toBe(false))
    mocks.check.mockResolvedValue({ queued: true })
    mocks.get.mockResolvedValue({ data: [], checkState: 'IDLE', lastDriftCheckAt: null, lastDriftCheckError: 'HTTP 401' })
    await act(() => result.current.checkNow())
    expect(result.current.error).toBe('HTTP 401')
    expect(result.current.lastDriftCheckAt).toBeNull()
  })
  it('keeps acknowledged incidents active when refreshing', async () => {
    mocks.get.mockResolvedValue({ data: [{ ...incident, isResolved: false, acknowledgedAt: '2026-10-01T12:00:00Z' }] })
    const { result } = hook()
    await waitFor(() => expect(result.current.unresolved).toHaveLength(1))
    await act(() => result.current.acknowledge(incident))
    expect(mocks.resolve).toHaveBeenCalledWith('drift-1', 'acknowledged')
    expect(result.current.unresolved).toHaveLength(1)
  })
  it('does not report correction when post-deployment verification rejects it', async () => {
    mocks.deploy.mockResolvedValue({ deploymentId: 'deployment-1' })
    mocks.poll.mockResolvedValue({ status: 'SUCCEEDED' })
    mocks.resolve.mockRejectedValue(new Error('Drift is still present'))
    const { result } = hook()
    await act(() => result.current.correct(incident))
    expect(mocks.resolve).toHaveBeenCalledWith('drift-1', 'redeployed')
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('Drift is still present')
  })
})
