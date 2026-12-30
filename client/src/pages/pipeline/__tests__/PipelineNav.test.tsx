import React from 'react'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PipelineNav from '../PipelineNav'

const renderWithRouter = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <PipelineNav />
    </MemoryRouter>
  )

describe('PipelineNav', () => {
  it('renders all navigation items', () => {
    renderWithRouter('/pipeline')
    expect(screen.getByText('Dashboard')).toBeTruthy()
    expect(screen.getByText('Deployment matrix')).toBeTruthy()
    expect(screen.getByText('Drift')).toBeTruthy()
  })

  it('highlights the active tab based on route', () => {
    renderWithRouter('/pipeline')
    const dashboardLink = screen.getByText('Dashboard').closest('a')
    expect(dashboardLink?.getAttribute('aria-current')).toBe('page')
  })

  it('highlights environments tab when on environments route', () => {
    renderWithRouter('/pipeline/environments')
    const envLink = screen.getByText('Deployment matrix').closest('a')
    expect(envLink?.getAttribute('aria-current')).toBe('page')

    const dashboardLink = screen.getByText('Dashboard').closest('a')
    expect(dashboardLink?.className).toContain('border-transparent')
  })

  it('highlights drift tab when on drift route', () => {
    renderWithRouter('/pipeline/drift')
    const driftLink = screen.getByText('Drift').closest('a')
    expect(driftLink?.getAttribute('aria-current')).toBe('page')
  })

  it('renders correct links', () => {
    renderWithRouter('/pipeline')
    expect(screen.getByText('Dashboard').closest('a')?.getAttribute('href')).toBe('/pipeline')
    expect(screen.getByText('Deployment matrix').closest('a')?.getAttribute('href')).toBe('/pipeline/environments')
    expect(screen.getByText('Drift').closest('a')?.getAttribute('href')).toBe('/pipeline/drift')
  })
})
