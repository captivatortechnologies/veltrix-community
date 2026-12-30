import React from 'react'
import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { OktaOrgCheck } from '../OktaOrgCheck'
import { checkOktaOrgs } from '../../appConfigResources'
vi.mock('../../appConfigResources', () => ({ checkOktaOrgs: vi.fn() }))
test('org comparison clears a previous result when the destination changes', async () => {
  vi.mocked(checkOktaOrgs)
    .mockResolvedValueOnce({ shared: true, verified: false })
    .mockResolvedValueOnce({ shared: false, verified: true })
  render(
    <OktaOrgCheck
      env="source"
      tags={[
        { id: 'source', name: 'TEST' },
        { id: 'dest', name: 'STAGE' },
        { id: 'other', name: 'Other' },
      ]}
    />,
  )
  const choose = screen.getByLabelText('Compare Okta destination')
  const button = screen.getByRole('button', { name: 'Check organizations' })
  expect(button).toBeDisabled()
  fireEvent.change(choose, { target: { value: 'dest' } })
  fireEvent.click(button)
  expect(await screen.findByText(/Promotion blocked/)).toBeInTheDocument()
  fireEvent.change(choose, { target: { value: 'other' } })
  expect(screen.queryByText(/Promotion blocked/)).toBeNull()
  fireEvent.click(button)
  expect(await screen.findByText(/Separate Okta organizations verified/)).toBeInTheDocument()
})
