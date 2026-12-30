import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AssuranceCenter } from '../AssuranceCenter'
import { sandboxApi, type Sandbox, type SandboxDetail } from '../../../services/sandboxApi'
import snapshot from '../assurance.json'

vi.mock('../../../services/sandboxApi', async () => {
  const api = await vi.importActual<typeof import('../../../services/sandboxApi')>(
    '../../../services/sandboxApi',
  )
  return { ...api, sandboxApi: { get: vi.fn(), run: vi.fn(), targets: vi.fn() } }
})
const sandbox = {
  id: 'dev',
  appId: 'sonarqube',
  name: 'QA only',
  status: 'ACTIVE',
  expiresAt: '2099-01-01T00:00:00Z',
} as Sandbox
const show = (sandboxes: Sandbox[] | null = []) =>
  render(
    <MemoryRouter>
      <AssuranceCenter edition="Main" sandboxes={sandboxes} />
    </MemoryRouter>,
  )
const button = (name: RegExp | string) => screen.getByRole('button', { name })
const result = () => screen.getByRole('status').textContent
const evidence = () => within(screen.getByRole('complementary'))

describe('Configuration Assurance Center', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  it('separates setup from live verification and opens the selected collector', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <AssuranceCenter edition="Community" sandboxes={[]} checks={[]}
          runtime={{ broker: { state: 'off', at: null }, lab: [], readiness: [
            { key: 'security-onion/soc-users', targets: 1, profiles: 1, state: 'configured' },
            { key: 'cortex-xdr/hash-exceptions', targets: 1, profiles: 0, state: 'invalid' },
          ] }} />
      </MemoryRouter>,
    )
    await user.click(button(/Drift collectors/))
    const panel = within(screen.getByRole('region', { name: 'Vendor setup' }))
    expect(panel.getByText('1 of 6 collector types configured')).toBeVisible()
    expect(panel.getByText(/Check profile or token/)).toBeVisible()
    await user.click(button(/Inspect setup for SOC Users/))
    expect(evidence().getByText('No checks recorded')).toBeVisible()
    expect(evidence().getByText('SOC Users')).toBeVisible()
  })
  it('separates current lab readings and broker confirmations from tenant results', async () => {
    const at = new Date().toISOString()
    render(
      <MemoryRouter>
        <AssuranceCenter
          edition="Main" sandboxes={[]} checks={[]}
          runtime={{
            broker: { state: 'confirmed', at },
            lab: [{ key: 'cortex-xdr/hash-exceptions', state: 'changed', at }],
          }}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('RabbitMQ · Confirmed')).toBeVisible()
    await userEvent.click(button(/0.*types checked in workspace/))
    expect(result()).toBe('6 results')
    expect(evidence().getByText(/Synthetic feed · Drift detected/)).toBeVisible()
    expect(evidence().getByText('No checks recorded')).toBeVisible()
  })
  it('keeps offline tests separate from vendor evidence and filters all follow-up cases', async () => {
    const user = userEvent.setup()
    show()
    expect(result()).toBe('1,196 results')
    expect(snapshot.apps).toHaveLength(97)
    await user.click(button(/^Vendor tested/))
    const tested = snapshot.apps.flatMap((app) => app.configs).filter((c) => c.live?.passed)
    expect(result()).toBe(tested.length.toLocaleString('en-US') + ' results')
    await user.click(button(/Follow-up cases/))
    // Preserve the original review set and include new cases that need a richer test fixture.
    const followUps = snapshot.apps.flatMap((app) => app.configs).filter((c) => c.followUp)
    expect(followUps.length).toBeGreaterThanOrEqual(290)
    expect(result()).toBe(followUps.length.toLocaleString('en-US') + ' results')
    await user.click(button(/Drift collectors/))
    expect(result()).toBe('6 results')
    expect(evidence().getByText('Queue simulation passed')).toBeVisible()
    expect(evidence().getByRole('link', { name: 'Download collector profile' })).toHaveAttribute(
      'download',
      'cortex-xdr-hash-exceptions.collector.json',
    )
    await user.click(evidence().getByText('Use a file import'))
    expect(evidence().getByRole('link', { name: 'Download export template' })).toHaveAttribute(
      'download',
      'cortex-xdr-hash-exceptions.template.json',
    )
    await user.click(button('Compare manually'))
    expect(evidence().getByLabelText('Observed state')).toBeVisible()
    expect(evidence().getByText(/Only the health check/)).toBeInTheDocument()
    await user.click(button(/Terms of Use Agreements/i))
    expect(button('Scheduled checks')).toHaveAttribute('aria-pressed', 'true')
    expect(evidence().getByText(/delegated authentication/)).toBeInTheDocument()
    expect(evidence().queryByText('Vendor lifecycle')).toBeNull()
  })

  it('distinguishes actual target failures from a passing queue simulation', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <AssuranceCenter
          edition="Community"
          sandboxes={[]}
          checks={[
            {
              key: 'cortex-xdr/hash-exceptions',
              source: 'feed',
              state: 'failed',
              at: '2026-12-28T02:00:00Z',
            },
          ]}
        />
      </MemoryRouter>,
    )
    await user.click(button(/Drift collectors/))
    expect(evidence().getByText('Check failed')).toBeVisible()
    expect(evidence().getByText('Queue simulation passed')).toBeVisible()
    await user.click(button(/Terms of Use Agreements/i))
    expect(evidence().getByText('No checks recorded')).toBeVisible()
    const profile = () =>
      JSON.parse(
        decodeURIComponent(
          evidence()
            .getByRole('link', { name: 'Download collector profile' })
            .getAttribute('href')!
            .split(',')[1],
        ),
      )
    expect(profile().source).toBe('graph')
    expect(profile().url).toBeUndefined()
    await user.selectOptions(evidence().getByRole('combobox', { name: 'Read from' }), 'feed')
    expect(profile().source).toBe('feed')
    expect(profile().auth).toBe('bearer')
    expect(profile().token).toBeUndefined()
    await user.click(button(/SOC Users/i))
    expect(profile().source).toBe('soc')
    expect(profile().url).toBeUndefined()
    expect(profile().auth).toBe('bearer')
    expect(evidence().getByText('GET /connect/users')).toBeVisible()
    expect(evidence().getByText('users/read')).toBeVisible()
    await user.selectOptions(evidence().getByRole('combobox', { name: 'Read from' }), 'feed')
    expect(profile().url).toContain('/security-onion/soc-users')
    expect(evidence().queryByText('GET /connect/users')).toBeNull()
  })
  it('separates queue simulations from live retests and explains blocked runs', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByText('View queue test'))
    expect(screen.getByText(/Auto-rollback restores/)).toBeVisible()
    const pending = snapshot.apps.flatMap((a) => a.configs).filter((c) => c.followUp && !c.live)
    await user.click(button(/Awaiting vendor test/))
    expect(result()).toBe(pending.length + ' results')
    await user.selectOptions(screen.getByLabelText('Application'), 'hashicorp-vault')
    await user.click(button(/^Incomplete ·/))
    expect(result()).toBe('2 results')
    expect(evidence().getByText(/licensed Vault Enterprise sandbox/)).toBeInTheDocument()
    await user.click(button('Reset'))
    expect(result()).toBe('1,196 results')
  })

  it('clears selection on pagination and resets empty search results', async () => {
    const user = userEvent.setup()
    show()
    const initial = evidence().getByRole('heading', { level: 2 }).textContent
    await user.click(button('Next page'))
    expect(evidence().getByRole('heading', { level: 2 }).textContent).not.toBe(initial)
    await user.type(screen.getByRole('searchbox'), 'no-such-entry')
    expect(button('Export results')).toBeDisabled()
    expect(screen.queryByRole('complementary')).toBeNull()
    await user.click(button('Show all configurations'))
    expect(result()).toBe('1,196 results')
  })

  it('limits the retest to the current configuration and explicitly selected sandbox', async () => {
    const user = userEvent.setup()
    const config = {
      id: 'global-settings',
      name: 'Global Settings',
      handlers: ['validate', 'deploy', 'rollback'],
    }
    vi.mocked(sandboxApi.get).mockResolvedValue({
      ...sandbox,
      manifest: { valid: true, appId: sandbox.appId, configTypes: [config, { ...config, id: 'other' }] },
    } as SandboxDetail)
    vi.mocked(sandboxApi.run).mockResolvedValue({
      ok: true,
      handler: 'validate',
      result: { valid: true },
      logs: [],
      durationMs: 20,
    } as Awaited<ReturnType<typeof sandboxApi.run>>)
    show([
      sandbox,
      { ...sandbox, id: 'expired', name: 'Old', expiresAt: '2000-01-01' },
      { ...sandbox, appId: 'other', name: 'Wrong app' },
    ])
    await user.selectOptions(screen.getByLabelText('Application'), 'sonarqube')
    await user.click(button(/Global Settings/i))
    expect(screen.queryByRole('button', { name: 'Old' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Wrong app' })).toBeNull()
    await user.click(button('QA only'))
    expect(sandboxApi.run).not.toHaveBeenCalled()
    await user.click(await screen.findByRole('button', { name: 'Run all checks' }))
    expect(sandboxApi.run).toHaveBeenCalledTimes(1)
    expect(sandboxApi.run).toHaveBeenCalledWith('dev', {
      configTypeId: 'global-settings',
      handler: 'validate',
    })
  })

  it('refuses a stale manifest without running checks', async () => {
    const user = userEvent.setup()
    vi.mocked(sandboxApi.get).mockResolvedValue({ ...sandbox, manifest: null })
    show([sandbox])
    await user.selectOptions(screen.getByLabelText('Application'), 'sonarqube')
    await user.click(button('QA only'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sync a valid app')
    expect(sandboxApi.run).not.toHaveBeenCalled()
  })
})
