import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConfigDriftPanel, type ConfigDriftPanelProps } from '../ConfigDriftPanel'

const base: ConfigDriftPanelProps = { records: [], unresolved: [], loading: false, error: null, checking: false, busy: null, onCheckNow: vi.fn(), onCorrect: vi.fn(), onAcknowledge: vi.fn() }
const record = { id: 'drift-1', appId: 'app', canvasId: 'canvas-1', configTypeId: 'rules', environmentId: 'prod', componentId: 'comp-1', severity: 'critical' as const, diffs: [{ field: 'rule', expected: 'enabled', actual: 'disabled', severity: 'critical' as const }], detectedAt: '2026-10-01T12:00:00Z', isResolved: false, resolvedAt: null, resolvedAction: null, component: { id: 'comp-1', hostname: 'target' }, environment: { id: 'prod', name: 'Production' } }

describe('configuration drift status', () => {
  it('does not claim synchronization before any check', () => {
    render(<ConfigDriftPanel {...base} />)
    expect(screen.getByText('Drift status has not been verified')).toBeTruthy()
    expect(screen.queryByText('In sync')).toBeNull()
  })
  it('does not claim synchronization after a failed check', () => {
    render(<ConfigDriftPanel {...base} lastDriftCheckAt="2026-10-01T12:00:00Z" error="HTTP 401" />)
    expect(screen.getByText('Drift status could not be verified')).toBeTruthy()
    expect(screen.queryByText('In sync')).toBeNull()
  })
  it('shows synchronization only after a successful check with no active incidents', () => {
    render(<ConfigDriftPanel {...base} lastDriftCheckAt="2026-10-01T12:00:00Z" />)
    expect(screen.getByText('In sync')).toBeTruthy()
  })
  it('acknowledged drift remains open and can be corrected without acknowledging again', () => {
    render(<ConfigDriftPanel {...base} canWrite records={[record]} unresolved={[{ ...record, acknowledgedAt: '2026-10-01T12:30:00Z' }]} />)
    expect(screen.getByText(/Acknowledged, awaiting correction/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Correct' })).toBeTruthy()
    expect(screen.queryByText('In sync')).toBeNull()
  })
  it('read-only users can inspect diffs but cannot check, acknowledge, or correct', () => {
    render(<ConfigDriftPanel {...base} records={[record]} unresolved={[record]} />)
    expect(screen.queryByRole('button', { name: 'Check drift now' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Correct' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull()
    expect(screen.getByText('disabled')).toBeTruthy()
  })
})
