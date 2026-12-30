import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SandboxRunPanel } from '../components/SandboxRunPanel'
import { sandboxApi, SandboxApiError, type RunSandboxResponse } from '../../../services/sandboxApi'

vi.mock('../../../services/sandboxApi', async () => {
  const actual = await vi.importActual<typeof import('../../../services/sandboxApi')>(
    '../../../services/sandboxApi',
  )
  return {
    ...actual,
    sandboxApi: { run: vi.fn(), targets: vi.fn() },
  }
})

const SANDBOX_ID = 'sb-1'

function okResult(overrides: Partial<RunSandboxResponse> = {}): RunSandboxResponse {
  return {
    runId: 'run-x',
    handler: 'validate',
    configTypeId: 'x',
    ok: true,
    result: { valid: true },
    error: null,
    timedOut: false,
    durationMs: 12,
    logs: [],
    ...overrides,
  }
}

// Deliberately generic, non-Splunk config type ids/names — proves the panel derives
// everything from the manifest prop rather than any hardcoded app knowledge.
const WIDGETS = { id: 'widgets', name: 'Widgets', handlers: ['validate', 'healthCheck'] }
const GADGETS = { id: 'gadgets', name: 'Gadgets', handlers: ['validate', 'driftDetect', 'deploy', 'rollback'] }

describe('SandboxRunPanel — checks panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sandboxApi.targets).mockResolvedValue([
      { id: 'test-target', hostname: 'test.local', port: '443', configTypeIds: ['widgets', 'gadgets'] },
    ])
  })

  it('derives "Run all checks" purely from the manifest — no hardcoded config types/handlers', async () => {
    vi.mocked(sandboxApi.run).mockResolvedValue(okResult())
    const user = userEvent.setup()
    render(
      <SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS, GADGETS]} />,
    )

    await user.click(screen.getByRole('button', { name: 'Run all checks' }))

    await waitFor(() => expect(sandboxApi.run).toHaveBeenCalledTimes(4))
    // validate + healthCheck for Widgets, validate + driftDetect for Gadgets — never
    // deploy/rollback, and never a call for a config type this test didn't declare.
    expect(sandboxApi.run).toHaveBeenNthCalledWith(1, SANDBOX_ID, { configTypeId: 'widgets', handler: 'validate' })
    expect(sandboxApi.run).toHaveBeenNthCalledWith(2, SANDBOX_ID, { configTypeId: 'widgets', handler: 'healthCheck', componentId: 'test-target' })
    expect(sandboxApi.run).toHaveBeenNthCalledWith(3, SANDBOX_ID, { configTypeId: 'gadgets', handler: 'validate' })
    expect(sandboxApi.run).toHaveBeenNthCalledWith(4, SANDBOX_ID, { configTypeId: 'gadgets', handler: 'driftDetect', componentId: 'test-target' })
    expect(sandboxApi.run).not.toHaveBeenCalledWith(SANDBOX_ID, expect.objectContaining({ handler: 'deploy' }))
    expect(sandboxApi.run).not.toHaveBeenCalledWith(SANDBOX_ID, expect.objectContaining({ handler: 'rollback' }))

    // The arbitrary fixture names render — this fails immediately if the panel were
    // hardcoded to any specific app's config type ids (e.g. "indexes"/"roles").
    expect(await screen.findAllByText('Widgets')).not.toHaveLength(0)
    expect(screen.getAllByText('Gadgets').length).toBeGreaterThan(0)
  })

  it('scopes the batch to the chosen target and clears old results on change', async () => {
    vi.mocked(sandboxApi.targets).mockResolvedValue([
      { id: 'a', hostname: 'a.local', port: '443', configTypeIds: ['gadgets'] },
      { id: 'b', hostname: 'b.local', port: '443', configTypeIds: ['widgets'] },
    ])
    vi.mocked(sandboxApi.run).mockResolvedValue(okResult())
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS, GADGETS]} />)
    const select = screen.getByLabelText('Sandbox target')
    await screen.findByText(/2 checks will be skipped/)
    await user.selectOptions(select, 'b')
    await user.click(screen.getByRole('button', { name: 'Run all checks' }))
    await screen.findByText(/3 of 4 checks completed/)
    expect(sandboxApi.run).toHaveBeenCalledTimes(3)
    expect(sandboxApi.run).toHaveBeenCalledWith(SANDBOX_ID, {
      configTypeId: 'widgets', handler: 'healthCheck', componentId: 'b',
    })
    expect(screen.getByText(/does not support this configuration/)).toBeInTheDocument()
    await user.selectOptions(select, 'a')
    expect(screen.queryByText(/checks completed/)).toBeNull()
  })

  it('keeps validation available when discovery fails and lets the operator retry', async () => {
    vi.mocked(sandboxApi.targets).mockRejectedValueOnce(new Error('Unavailable'))
    vi.mocked(sandboxApi.run).mockResolvedValue(okResult())
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS]} />)
    await screen.findByText(/Could not load sandbox targets/)
    await user.click(screen.getByRole('button', { name: 'Run all checks' }))
    await screen.findByText(/1 of 2 checks completed/)
    expect(sandboxApi.run).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Retry targets' }))
    await screen.findByRole('option', { name: 'test.local:443' })
    expect(screen.getByLabelText('Sandbox target')).toHaveValue('')
  })

  it('says there is nothing to check when no config type declares a runnable handler', () => {
    render(
      <SandboxRunPanel
        sandboxId={SANDBOX_ID}
        sandboxStatus="ACTIVE"
        configTypes={[{ id: 'ledger', name: 'Ledger', handlers: ['deploy', 'rollback'] }]}
      />,
    )

    expect(
      screen.getByText(
        'No configuration type declares a runnable handler (validate, healthCheck, driftDetect or getStatus) — nothing to check.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run all checks' })).toBeDisabled()
  })

  it('expands a check to show its result JSON and logs, including a distinct timedOut badge', async () => {
    vi.mocked(sandboxApi.run).mockResolvedValue(
      okResult({
        ok: false,
        timedOut: true,
        durationMs: 30000,
        result: null,
        error: 'Handler exceeded the 30s limit',
        logs: [{ level: 'error', line: 'still running…' }],
      }),
    )
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS]} />)

    await user.click(screen.getByRole('button', { name: 'Run all checks' }))
    await waitFor(() => expect(sandboxApi.run).toHaveBeenCalledTimes(2))

    const timedOutBadges = await screen.findAllByText('Timed out')
    expect(timedOutBadges.length).toBeGreaterThan(0)

    const [firstRow] = screen.getAllByRole('button', { expanded: false })
    await user.click(firstRow)

    expect(await screen.findByText('still running…')).toBeInTheDocument()
    expect(screen.getByText(/Handler exceeded the 30s limit/)).toBeInTheDocument()
  })

  it('aborts the remaining checks on a 429 (concurrency) response and marks them skipped', async () => {
    vi.mocked(sandboxApi.run)
      .mockResolvedValueOnce(okResult({ configTypeId: 'widgets', handler: 'validate' }))
      .mockRejectedValueOnce(
        new SandboxApiError('Sandbox runner concurrency limit reached (2 concurrent run(s) per tenant)', 429),
      )
    const user = userEvent.setup()
    render(
      <SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS, GADGETS]} />,
    )

    await user.click(screen.getByRole('button', { name: 'Run all checks' }))

    await waitFor(() => expect(sandboxApi.run).toHaveBeenCalledTimes(2))
    // Third and fourth planned checks (gadgets/validate, gadgets/driftDetect) never ran.
    expect(screen.getAllByText('Skipped').length).toBe(2)
    expect(screen.getByText(/\[429\]/)).toBeInTheDocument()
    expect(screen.getByText(/concurrency limit reached/)).toBeInTheDocument()
  })

  it('handles a 409 (never synced/syncing) response for a single check without crashing the batch UI', async () => {
    vi.mocked(sandboxApi.run).mockRejectedValue(new SandboxApiError('Sandbox is still syncing', 409))
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS]} />)

    await user.click(screen.getByRole('button', { name: 'Run all checks' }))

    expect(await screen.findByText(/\[409\]/)).toBeInTheDocument()
    expect(screen.getByText(/Sandbox is still syncing/)).toBeInTheDocument()
  })

  it('handles a 410 (expired sandbox) response with a clear message', async () => {
    vi.mocked(sandboxApi.run).mockRejectedValue(new SandboxApiError('Sandbox has expired', 410))
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS]} />)

    await user.click(screen.getByRole('button', { name: 'Run all checks' }))

    expect(await screen.findByText(/\[410\]/)).toBeInTheDocument()
    expect(screen.getByText(/Sandbox has expired/)).toBeInTheDocument()
  })

  it('still supports the manual single-handler run independently of the batch', async () => {
    vi.mocked(sandboxApi.run).mockResolvedValue(okResult({ configTypeId: 'widgets', handler: 'validate' }))
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS]} />)

    await waitFor(() => expect(screen.getByRole('button', { name: 'Run handler' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Run handler' }))

    await waitFor(() =>
      expect(sandboxApi.run).toHaveBeenCalledWith(SANDBOX_ID, { configTypeId: 'widgets', handler: 'validate' }),
    )
    expect(await screen.findByText('Completed')).toBeInTheDocument()
  })

  it('disables "Run all checks" while the sandbox is not ACTIVE', () => {
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="SYNCING" configTypes={[WIDGETS]} />)
    expect(screen.getByRole('button', { name: 'Run all checks' })).toBeDisabled()
  })

  it('distinguishes completed execution from invalid, unhealthy and unverifiable results', async () => {
    vi.mocked(sandboxApi.run).mockImplementation(async (_, request) => okResult({
      ...request,
      result: request.handler === 'validate' ? { valid:false } :
        request.handler === 'healthCheck' ? { healthy:false, score:0, checks:[] } :
        { checked:false, hasDrift:false, diffs:[] },
    }))
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS,GADGETS]} />)
    await user.click(screen.getByRole('button', { name:'Run all checks' }))
    expect(await screen.findByText('4 of 4 checks completed')).toBeInTheDocument()
    expect(screen.getByText('Unhealthy · 0%')).toBeInTheDocument()
    expect(screen.getAllByText('Invalid draft')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name:/^Unverified 1$/ }))
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText('Invalid draft')).toBeNull()
    await user.type(screen.getByRole('searchbox'), 'unknown')
    expect(screen.getByText('No checks match these filters.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name:'Reset' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
  })

  it('rejects invalid fields locally and sends a sample item for a single check', async () => {
    vi.mocked(sandboxApi.run).mockResolvedValue(okResult())
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS]} />)
    const input = screen.getByLabelText(/Sample fields/)
    await user.type(input,'invalid')
    await user.click(screen.getByRole('button', { name:'Run handler' }))
    expect(sandboxApi.run).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a JSON object')
    await user.clear(input)
    await user.click(input)
    await user.paste('{"enabled":false,"count":0}')
    await user.click(screen.getByRole('button', { name:'Run handler' }))
    expect(sandboxApi.run).toHaveBeenCalledWith(SANDBOX_ID, {
      configTypeId:'widgets', handler:'validate',
      canvas:{sections:[{name:'Sample 1',fields:{enabled:false,count:0}}]},
    })
    expect(await screen.findByText('The sample passed validation.')).toBeInTheDocument()
  })

  it('stops scheduling checks when the operator stops a batch', async () => {
    let finish!: (value:RunSandboxResponse) => void
    vi.mocked(sandboxApi.run).mockImplementationOnce(() => new Promise(resolve=>{finish=resolve}))
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[WIDGETS]} />)
    await user.click(screen.getByRole('button', { name:'Run all checks' }))
    await user.click(screen.getByRole('button', { name:'Stop after current check' }))
    finish(okResult())
    expect(await screen.findByText('Skipped')).toBeInTheDocument()
    expect(sandboxApi.run).toHaveBeenCalledTimes(1)
  })

  it('blocks target-only checks when there is no compatible component', async () => {
    vi.mocked(sandboxApi.targets).mockResolvedValueOnce([])
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE"
      configTypes={[{ ...WIDGETS, handlers: ['healthCheck'] }]} />)
    await screen.findByText(/1 check will be skipped/)
    expect(screen.getByRole('button', { name: 'Run all checks' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Run handler' })).toBeDisabled()
  })

  it('does not claim a match after comparing an empty draft', async () => {
    vi.mocked(sandboxApi.run).mockResolvedValue(okResult({handler:'driftDetect',result:{hasDrift:false,diffs:[]}}))
    const user = userEvent.setup()
    render(<SandboxRunPanel sandboxId={SANDBOX_ID} sandboxStatus="ACTIVE" configTypes={[{...WIDGETS,handlers:['driftDetect']}]} />)
    await user.click(screen.getByRole('button', { name:'Run handler' }))
    expect(sandboxApi.run).toHaveBeenCalledWith(SANDBOX_ID, {
      configTypeId: 'widgets', handler: 'driftDetect', componentId: 'test-target',
    })
    expect(await screen.findByText('No baseline')).toBeInTheDocument()
  })
})
