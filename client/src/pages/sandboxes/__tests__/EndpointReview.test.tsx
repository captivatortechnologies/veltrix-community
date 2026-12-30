import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EndpointReview } from '../EndpointReview'
import report from '../api-review.json'
import assurance from '../assurance.json'

it('includes every app and separates reference matches from unverified endpoints', async () => {
  expect(report.apps.map((a) => a.id).sort()).toEqual(assurance.apps.map((a) => a.id).sort())
  const user = userEvent.setup()
  render(<EndpointReview appId="fleet" />)
  await user.click(screen.getByRole('button', { name: /Review routes/ }))
  expect(screen.getByText('GET /api/v1/fleet/fleets')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Reference for GET /api/v1/fleet/fleets' })).toHaveAttribute(
    'href',
    report.sources.fleet,
  )
  await user.click(screen.getByLabelText('Only unmatched'))
  expect(screen.queryByText('GET /api/v1/fleet/fleets')).not.toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Endpoint application'), 'velociraptor')
  expect(screen.getByText('gRPC')).toBeInTheDocument()
  expect(screen.getAllByText('/proto.API/Query')).toHaveLength(8)
})

it('copies the selected API target and clears the type when changing apps', async () => {
  const user = userEvent.setup()
  render(<EndpointReview appId="microsoft-entra-id" />)
  await user.click(screen.getByRole('button', { name: /Review routes/ }))
  const type = screen.getByLabelText('Configuration type')
  await user.selectOptions(type, 'groups')
  await user.click(screen.getByRole('button', { name: /Copy JSON/ }))
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual({
    appId: 'microsoft-entra-id',
    configTypeId: 'groups',
  })
  await user.selectOptions(screen.getByLabelText('Endpoint application'), 'fleet')
  expect(type).toHaveValue('')
  expect(screen.getByText('{"appId":"fleet"}')).toBeInTheDocument()
})

it('distinguishes protocol, database and credential limitations for every configuration', async () => {
  for (const app of report.apps) {
    const covered = new Set(app.routes.flatMap((r) => r.configs))
    for (const entry of app.nonHttp) {
      expect(covered.has(entry.configTypeId)).toBe(false)
      covered.add(entry.configTypeId)
    }
    expect([...covered].sort()).toEqual(
      assurance.apps
        .find((a) => a.id === app.id)
        ?.configs.map((t) => t.id)
        .sort(),
    )
  }
  const user = userEvent.setup()
  render(<EndpointReview appId="greenbone" />)
  await user.click(screen.getByRole('button', { name: /Review routes/ }))
  await user.selectOptions(screen.getByLabelText('Configuration type'), 'targets')
  expect(screen.getByText('get_targets, get_version')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Endpoint application'), 'cloud-governance')
  expect(screen.getByText('Platform database')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Endpoint application'), 'microsoft-entra-id')
  await user.selectOptions(screen.getByLabelText('Configuration type'), 'terms-of-use-agreements')
  expect(screen.getByText('Delegated authentication required')).toBeInTheDocument()
  expect(screen.queryByText('All observed routes matched.')).not.toBeInTheDocument()
})

it('keeps recorded results separate from the route and clears stale evidence on selection', async () => {
  const user = userEvent.setup()
  render(<EndpointReview appId="sonarqube" />)
  await user.click(screen.getByRole('button', { name: /Review routes/ }))
  await user.selectOptions(screen.getByLabelText('Configuration type'), 'global-permissions')
  const evidence = screen.getByRole('region', { name: 'Recorded vendor test' })
  expect(evidence).toHaveTextContent('Passed')
  expect(evidence).toHaveTextContent('Verify restoration')
  expect(evidence).toHaveTextContent('does not contact your tenant')
  expect(screen.getByText('Internal API')).toBeVisible()
  await user.selectOptions(screen.getByLabelText('Endpoint application'), 'trend-micro-vision-one')
  expect(evidence).not.toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Configuration type'), 'custom-compliance-rules')
  expect(screen.getByText('No test recorded')).toBeVisible()
})

it('moves between apps needing review and copies an app-scoped MCP query', async () => {
  const user = userEvent.setup()
  render(<EndpointReview appId="cyberark" />)
  await user.click(screen.getByRole('button', { name: /Review routes/ }))
  await user.selectOptions(screen.getByLabelText('Configuration type'), 'cyberark-vault-groups')
  await user.click(screen.getByLabelText('Only unmatched'))
  expect(screen.getByText(/PVWA version/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: /Copy MCP query/ }))
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual({
    name: 'veltrix_get_endpoint_evidence',
    arguments: { appId: 'cyberark', gap: 'unmatched_routes', limit: 20 },
  })
  await user.click(screen.getByRole('button', { name: /Next app/ }))
  expect(screen.getByLabelText('Endpoint application')).not.toHaveValue('cyberark')
  expect(screen.getByLabelText('Configuration type')).toHaveValue('')
  expect(screen.queryByText('App query copied')).not.toBeInTheDocument()
  expect(screen.queryByText('Matched')).not.toBeInTheDocument()
})

it('filters recorded tests, copies the matching MCP filter and resets for a new app', async () => {
  const user = userEvent.setup()
  render(<EndpointReview appId="cribl" />)
  await user.click(screen.getByRole('button', { name: /Review routes/ }))
  await user.click(screen.getByRole('button', { name: /License required · 2/ }))
  const selector = screen.getByLabelText('Configuration type') as HTMLSelectElement
  expect(selector.options.length).toBe(2)
  expect(screen.getByRole('region', { name: 'Recorded vendor test' })).toHaveTextContent('License required')
  await user.click(screen.getByRole('button', { name: /Copy MCP query/ }))
  expect(JSON.parse(await navigator.clipboard.readText()).arguments).toEqual({
    appId: 'cribl',
    vendorResult: 'blocked',
    limit: 20,
  })
  await user.click(screen.getByRole('button', { name: /No test recorded ·/ }))
  await user.click(screen.getByRole('button', { name: /Copy MCP query/ }))
  expect(JSON.parse(await navigator.clipboard.readText()).arguments.gap).toBe('no_vendor_test')
  await user.selectOptions(screen.getByLabelText('Endpoint application'), 'tanium')
  expect(selector).toHaveValue('')
  expect(screen.queryByRole('group', { name: 'Vendor test filters' })).not.toBeInTheDocument()
  expect(screen.getAllByText(/Cortex XSOAR client/).length).toBeGreaterThan(0)
})
