import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { it, expect, vi } from 'vitest'
import { MentionField, MentionText, mentionAt } from '../MentionField'
import { reviewMentions } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'

function Composer() {
  const [value, setValue] = useState('')
  return <MentionField canvasId="one" aria-label="Discussion" value={value} onValue={setValue} />
}
it('supports keyboard selection, multiple recipients and Escape', async () => {
  const search = vi.spyOn(reviewMentions, 'people').mockResolvedValue([
    { id: 'a', name: 'A Lee', handle: 'al' }, { id: 'b', name: 'A Liu', handle: 'alex' },
  ])
  const user = userEvent.setup()
  render(<Composer />)
  const field = screen.getByRole('textbox')
  await user.type(field, 'Hi @a')
  await screen.findByRole('listbox')
  await user.keyboard('{ArrowDown}{Enter}')
  expect(field).toHaveValue('Hi @alex ')
  await user.keyboard('@al{Escape}')
  expect(field).toHaveValue('Hi @alex @al')
  expect(screen.queryByRole('listbox')).toBeNull()
  await user.keyboard('{Backspace}')
  await user.click(await screen.findByRole('option', { name: /A Lee/ }))
  expect(field).toHaveValue('Hi @alex @al ')
  expect(search).toHaveBeenCalledTimes(1)
  search.mockRestore()
})
it('preserves text after the caret and skips addresses', () => {
  expect(mentionAt('me@company', 10)).toBeNull()
  expect(mentionAt('Hello @alice, yes', 9)).toEqual({ start: 6, end: 12, query: 'al' })
})
it('only highlights resolved mentions', () => {
  const { container } = render(<MentionText body="Hi @lee, (@Lee). @new joe@lee" mentions={[{ userId: '1', handle: 'lee' }]} />)
  expect(container.querySelectorAll('mark')).toHaveLength(2)
  expect(container.textContent).toBe('Hi @lee, (@Lee). @new joe@lee')
})
