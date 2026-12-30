import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import AIWorkspace from '../AIWorkspace'

vi.mock('../AISettings', () => ({ default: () => <div>Model connection</div> }))
vi.mock('../../agents/AgentInventory', () => ({ default: () => <div>Assistant permissions</div> }))

function Path() {
  return <output>{useLocation().search}</output>
}

describe('AI settings navigation', () => {
  it('mounts only the selected tab and preserves unrelated parameters', () => {
    render(
      <MemoryRouter initialEntries={['/settings/ai?source=qa']}>
        <AIWorkspace />
        <Path />
      </MemoryRouter>,
    )
    expect(screen.getByRole('tab', { name: 'AI Copilot' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByText('Assistant permissions')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'AI agents' }))
    expect(screen.getByText('?source=qa&tab=agents')).toBeInTheDocument()
    expect(screen.queryByText('Model connection')).toBeNull()
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Assistant permissions')
  })
  it('links directly to agents and supports keyboard navigation', () => {
    render(
      <MemoryRouter initialEntries={['/settings/ai?tab=agents']}>
        <AIWorkspace />
      </MemoryRouter>,
    )
    const agent = screen.getByRole('tab', { name: 'AI agents' })
    expect(agent).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(agent, { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'AI Copilot' })).toHaveFocus()
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Model connection')
  })
})
