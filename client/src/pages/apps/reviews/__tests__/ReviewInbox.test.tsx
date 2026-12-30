import { useCallback, useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { ReviewInbox } from '@/components/ui/ReviewInbox'
import { reviewMentions } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import type { ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas'
import { useReviewLink } from '../useReviewLink'

afterEach(() => { vi.restoreAllMocks() })

it('refreshes on focus, loads a newly assigned configuration and reads only the focused reply', async () => {
  const notice = {
    author: 'Reviewer', configName: 'Peer review', appId: 'example', canvasId: 'cfg',
    commentId: 'reply', createdAt: '2026-12-29T12:00:00Z',
  }
  vi.spyOn(reviewMentions, 'unread').mockResolvedValueOnce([]).mockResolvedValueOnce([notice]).mockResolvedValue([])
  const read = vi.spyOn(reviewMentions, 'read').mockResolvedValue(undefined)
  const newRow = { id: 'cfg', version: 3 } as ConfigurationCanvasListItem
  function Pipeline() {
    const [rows, setRows] = useState<ConfigurationCanvasListItem[]>([])
    const [active, open] = useState<ConfigurationCanvasListItem>()
    const refresh = useCallback(async () => { setRows([newRow]) }, [])
    useReviewLink(rows, open, refresh)
    return <>
      <ReviewInbox />
      {active && <div id="review-comment-reply" tabIndex={-1} data-canvas={active.id}>Version {active.version}</div>}
    </>
  }
  render(<MemoryRouter initialEntries={['/apps/example/pipeline']}><Pipeline /></MemoryRouter>)
  fireEvent.focus(window)
  fireEvent.click(await screen.findByRole('button', { name: /1 unread/ }))
  expect(read).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('link', { name: /Peer review/ }))
  await waitFor(() => expect(screen.getByText('Version 3')).toHaveFocus())
  expect(read).toHaveBeenCalledWith('reply')
  expect(read).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.queryByRole('button', { name: /1 unread/ })).toBeNull())
})
