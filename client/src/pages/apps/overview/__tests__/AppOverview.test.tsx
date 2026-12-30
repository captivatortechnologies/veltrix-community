import React from 'react'
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AppOverview from '../AppOverview'
import SetupGuide from '../SetupGuide'
import { AppContext, type AppContextValue } from '../../../../appRuntime/installHostRuntime'
import { useApps } from '../../../../contexts/AppContext'
import { appService } from '../../../../services/appService'
import { configurationCanvasApi } from '@/components/shared/ConfigurationCanvas'
import * as resources from '../../appConfigResources'
const makeConfig = (values: Record<string, unknown>) => ({ toolType: 'edr', ...values })

vi.mock('../../../../contexts/AppContext', () => ({ useApps: vi.fn() }))
vi.mock('../../../../services/appService', () => ({ appService: { getAppDetail: vi.fn() } }))
vi.mock('@/components/shared/ConfigurationCanvas', () => ({ configurationCanvasApi: { getAll: vi.fn() } }))
vi.mock('../../appConfigResources', () => ({ fetchTags: vi.fn(), fetchComponents: vi.fn() }))

const app = {
  appId: 'edr',
  name: 'EDR',
  version: '1.0.0',
  category: 'EDR',
  pages: [{ path: '/connections', label: 'Connections', component: 'Connections' }],
  configurationTypes: [
    { id: 'policies', name: 'Prevention Policies' },
    { id: 'groups', name: 'Host Groups' },
  ],
}

const context = { appId: 'edr' } as AppContextValue

function renderIn(ui: React.ReactNode) {
  return render(
    <MemoryRouter>
      <AppContext.Provider value={context}>{ui}</AppContext.Provider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  ;(useApps as unknown as Mock).mockReturnValue({ enabledApps: [app] })
  ;(appService.getAppDetail as unknown as Mock).mockResolvedValue({
    configurationTypes: [
      { id: 'policies', name: 'Prevention Policies', description: 'Block malicious behaviour', componentTypes: ['edr-tenant'] },
      { id: 'groups', name: 'Host Groups', componentTypes: ['edr-tenant'] },
    ],
  })
  ;(resources.fetchTags as Mock).mockResolvedValue([])
  ;(resources.fetchComponents as Mock).mockResolvedValue([])
  ;(configurationCanvasApi.getAll as unknown as Mock).mockResolvedValue([])
})

describe('AppOverview', () => {
  it('does not report zero configurations after an outage and supports retry', async () => {
    ;(configurationCanvasApi.getAll as unknown as Mock).mockRejectedValueOnce(new Error('offline'))
    renderIn(<AppOverview />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load configurations')
    expect(screen.queryByText('None yet')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Get set up' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('region', { name: 'Get set up' })).toBeInTheDocument()
  })

  it('walks a new tenant through setup, with the link on the first unfinished step only', async () => {
    renderIn(<AppOverview><p>Manages EDR policy as code.</p></AppOverview>)

    const checklist = await screen.findByRole('region', { name: 'Get set up' })
    expect(within(checklist).getByText('0 of 4 done')).toBeInTheDocument()
    expect(within(checklist).getAllByRole('link')).toHaveLength(1)
    expect(within(checklist).getByRole('link', { name: 'Open Environments' })).toHaveAttribute('href', '/environments')
    expect(screen.getByText('Manages EDR policy as code.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Pipeline at a glance' })).not.toBeInTheDocument()
  })

  it('moves the link to the next step as earlier ones are completed', async () => {
    ;(resources.fetchTags as Mock).mockResolvedValue([{ id: 'env-1', name: 'Production' }])
    renderIn(<AppOverview />)

    const checklist = await screen.findByRole('region', { name: 'Get set up' })
    expect(within(checklist).getByRole('link', { name: 'Add a connection' })).toHaveAttribute(
      'href',
      '/apps/edr/connections',
    )
  })

  it('replaces the checklist with pipeline counts once the app is in use', async () => {
    ;(resources.fetchTags as Mock).mockResolvedValue([{ id: 'env-1', name: 'Production' }])
    ;(resources.fetchComponents as Mock).mockResolvedValue([{ id: 'c1', type: ['edr-tenant'] }])
    ;(configurationCanvasApi.getAll as unknown as Mock).mockResolvedValue([
      makeConfig({ id: 'a', entityType: 'policies', status: 'DEPLOYED' }),
      makeConfig({ id: 'b', entityType: 'policies', status: 'PENDING_APPROVAL' }),
    ])
    renderIn(<AppOverview />)

    const stats = await screen.findByRole('region', { name: 'Pipeline at a glance' })
    expect(stats).toHaveTextContent('Configurations2')
    expect(stats).toHaveTextContent('Awaiting approval1')
    for (const [label, status] of [['Awaiting approval', 'PENDING_APPROVAL'], ['Deployed', 'DEPLOYED'], ['Needs attention', 'attention'], ['Ready to deploy', 'APPROVED']]) {
      expect(within(stats).getByRole('link', { name: new RegExp(label) })).toHaveAttribute('href', '/apps/edr/pipeline?status=' + status)
    }
    expect(screen.queryByRole('region', { name: 'Get set up' })).not.toBeInTheDocument()
  })

  it('links each configuration type to its list with its description and count', async () => {
    ;(configurationCanvasApi.getAll as unknown as Mock).mockResolvedValue([
      makeConfig({ id: 'a', entityType: 'policies' }),
    ])
    renderIn(<AppOverview />)

    const policies = await screen.findByRole('link', { name: /Prevention Policies/ })
    expect(policies).toHaveAttribute('href', '/apps/edr/config/policies')
    expect(policies).toHaveTextContent('1 configuration')
    expect(policies).toHaveTextContent('Block malicious behaviour')
    expect(screen.getByRole('link', { name: /Host Groups/ })).toHaveTextContent('None yet')
  })

  it('still renders when the tenant data cannot be loaded', async () => {
    ;(appService.getAppDetail as unknown as Mock).mockRejectedValue(new Error('503'))
    ;(configurationCanvasApi.getAll as unknown as Mock).mockRejectedValue(new Error('503'))
    renderIn(<AppOverview />)

    expect(await screen.findByRole('link', { name: /Prevention Policies/ })).toBeInTheDocument()
  })
})

describe('SetupGuide', () => {
  const steps = [
    {
      title: 'Add a connection',
      content: <p>Store the API token.</p>,
      action: { label: 'Open Connections', page: '/connections' },
      completes: 'connection' as const,
    },
    { title: 'Read the vendor docs', content: <p>See the vendor.</p>, action: { label: 'Vendor docs', href: 'https://example.com/docs' } },
  ]

  it('shows every step numbered, with in-app and external links', async () => {
    renderIn(<SetupGuide steps={steps} intro={<p>Before you start.</p>} />)

    expect(screen.getByText('Before you start.')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').filter((li) => li.querySelector('h3'))).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'Open Connections' })).toHaveAttribute('href', '/apps/edr/connections')
    const external = screen.getByRole('link', { name: 'Vendor docs' })
    expect(external).toHaveAttribute('href', 'https://example.com/docs')
    expect(external).toHaveAttribute('target', '_blank')
    expect(screen.queryByText('Done')).not.toBeInTheDocument()
  })

  it('lists what the app manages from its configuration types', () => {
    renderIn(<SetupGuide steps={steps} />)

    const manages = screen.getByRole('region', { name: 'What this app manages' })
    expect(within(manages).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Prevention Policies',
      'Host Groups',
    ])
  })

  it('marks a step done once the tenant has completed it', async () => {
    ;(resources.fetchComponents as Mock).mockResolvedValue([{ id: 'c1', type: ['edr-tenant'] }])
    renderIn(<SetupGuide steps={steps} />)

    expect(await screen.findByText('Done')).toBeInTheDocument()
  })
})
