import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Copilot } from '../Copilot'
import AISettings from '../AISettings'
import api from '@/lib/apiClient'

vi.mock('@/lib/apiClient', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }))
const info = {
  app: 'sample-app',
  type: 'groups',
  selected: { action: 'UPDATED', count: 1, fields: [{ field: 'enabled', change: 'modified' }] },
  current: {
    status: 'DRAFT',
    version: 2,
    approvals: [],
    openDrift: 1,
    comments: 2,
    ticketLinks: 1,
    environments: [],
    deployments: [],
  },
}
beforeEach(() => vi.resetAllMocks())
describe('Copilot', () => {
  it('uses history context, waits for a click to send, and supports questions', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { info, vendor: 'claude', model: 'demo' } })
    vi.mocked(api.post).mockResolvedValue({ data: { text: 'Check this change.' } })
    render(<Copilot id="one" title="New group" entryId="history" />)
    fireEvent.click(screen.getByLabelText('Ask Copilot'))
    const prompt = await screen.findByText('Summarize this change')
    expect(api.get).toHaveBeenCalledWith(
      '/pipeline/copilot/one/context',
      expect.objectContaining({ params: { entryId: 'history' } }),
    )
    expect(api.post).not.toHaveBeenCalled()
    fireEvent.click(prompt)
    await screen.findByText('Check this change.')
    fireEvent.change(screen.getByLabelText('Ask about this change'), {
      target: { value: 'How do I check it?' },
    })
    fireEvent.click(screen.getByLabelText('Send question'))
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith(
        '/pipeline/copilot/one/ask',
        {
          entryId: 'history',
          question: 'How do I check it?',
          expectedVendor: 'claude',
          expectedModel: 'demo',
          previousQuestions: ['Summarize this change'],
        },
        expect.anything(),
      ),
    )
    fireEvent.click(screen.getByLabelText('Close Copilot'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('provides local context without model access', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { info } })
    render(<Copilot id="one" title="Review" />)
    fireEvent.click(screen.getByLabelText('Ask Copilot'))
    await screen.findByText('Connect a model to ask questions')
    expect(screen.getByLabelText('Send question')).toBeDisabled()
    expect(api.post).not.toHaveBeenCalled()
  })
  it('shows own keys only in Community', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        community: true,
        apps: [{ appId: 'example', name: 'Sample app' }],
        org: { funding: 'own', model: '', apps: [], enabled: false, allApps: false, vendor: 'openai' },
      },
    })
    render(<AISettings />)
    fireEvent.click(await screen.findByLabelText('Sample app'))
    expect(screen.getByLabelText('Sample app')).toBeChecked()
    expect(screen.queryByText('Included allowance')).toBeNull()
    expect(screen.getByLabelText('OpenAI API key')).toHaveAttribute('type', 'password')
  })
  it('sends the model allowlist and monthly limit to the platform route', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        limit: 0,
        providers: Object.fromEntries(
          ['openai', 'gemini', 'claude', 'bedrock', 'huggingface'].map((k) => [
            k,
            { enabled: false, models: ['sample'], region: 'us-west-2' },
          ]),
        ),
      },
    })
    vi.mocked(api.put).mockResolvedValue({ data: { saved: true } })
    render(<AISettings platform />)
    fireEvent.click(await screen.findByLabelText('Allow OpenAI'))
    const links = screen.getAllByRole('link', { name: /opens in a new tab/ })
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://platform.openai.com/api-keys',
      'https://aistudio.google.com/apikey',
      'https://platform.claude.com/keys/api-keys',
      'https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html',
      'https://huggingface.co/settings/tokens',
    ])
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    fireEvent.change(screen.getByLabelText('Monthly tokens per organization'), {
      target: { value: '5000' },
    })
    fireEvent.click(screen.getByText('Save changes'))
    await screen.findByText('Settings saved')
    expect(api.put).toHaveBeenCalledWith(
      '/platform-admin/ai',
      expect.objectContaining({
        limit: 5000,
        providers: expect.objectContaining({ openai: expect.objectContaining({ enabled: true }) }),
      }),
    )
  })
})

it('offers organization setup when the platform has no allowance or provider policy', async () => {
  vi.mocked(api.get).mockResolvedValue({
    data: {
      community: false,
      policy: null,
      used: 0,
      apps: [],
      org: { funding: 'own', vendor: 'openai', apps: [], enabled: false, model: '', allApps: true },
    },
  })
  render(<AISettings />)
  await screen.findByText('Platform allowance unavailable')
  expect(screen.getByLabelText('OpenAI API key')).toHaveAttribute('type', 'password')
  expect(screen.queryByText('Included allowance')).toBeNull()
  expect(screen.getByPlaceholderText('Enter your provider’s model ID')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('OpenAI API key'), { target: { value: 'unsaved-example' } })
  fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'gemini' } })
  expect(screen.getByLabelText('Model ID')).toHaveValue('gemini-helium')
  expect(screen.getByLabelText('Google Gemini API key')).toHaveAttribute('type', 'password')
  expect(screen.getByLabelText('Google Gemini API key')).toHaveValue('')
  expect(screen.queryByRole('link', { name: /OpenAI API key/ })).toBeNull()
  expect(screen.getByRole('link', { name: /Google AI Studio/ })).toHaveAttribute(
    'href',
    'https://aistudio.google.com/apikey',
  )
})
it('preserves the organization provider when selecting a different platform default', async () => {
  const providers = Object.fromEntries(
    ['openai', 'gemini', 'claude', 'bedrock', 'huggingface'].map((v) => [
      v,
      { enabled: true, configured: v === 'claude', models: [v + '-demo'] },
    ]),
  )
  vi.mocked(api.get).mockResolvedValue({
    data: {
      community: false,
      policy: { limit: 10000, providers },
      used: 0,
      apps: [],
      org: {
        funding: 'own',
        model: 'openai-demo',
        vendor: 'openai',
        apps: [],
        enabled: true,
        allApps: true,
        configured: true,
      },
    },
  })
  vi.mocked(api.put).mockResolvedValue({ data: { saved: true } })
  render(<AISettings />)
  fireEvent.click(await screen.findByRole('radio', { name: /Built-in/ }))
  expect(screen.getByLabelText('Provider')).toHaveValue('claude')
  expect(screen.queryByLabelText('OpenAI API key')).toBeNull()
  fireEvent.click(screen.getByText('Save changes'))
  await screen.findByText('Settings saved')
  expect(api.put).toHaveBeenCalledWith(
    '/pipeline/copilot/settings',
    expect.objectContaining({
      vendor: 'openai',
      model: 'openai-demo',
      includedVendor: 'claude',
      includedModel: 'claude-demo',
      funding: 'included',
    }),
  )
})
