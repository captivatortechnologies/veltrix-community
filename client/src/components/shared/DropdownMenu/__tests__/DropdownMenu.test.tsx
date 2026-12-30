import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from '../DropdownMenu';

const setup = (onProfile = vi.fn(), onSignOut = vi.fn()) =>
  render(
    <div>
      <button>Before</button>
      <DropdownMenu
        label="Account menu"
        trigger={<span>Local Dev</span>}
        header={<p>dev@local.test</p>}
      >
        <DropdownMenuItem onSelect={onProfile}>My Profile</DropdownMenuItem>
        <DropdownMenuItem onSelect={vi.fn()} disabled>
          Billing
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onSignOut} tone="danger">
          Sign out
        </DropdownMenuItem>
      </DropdownMenu>
    </div>
  );

const trigger = () => screen.getByRole('button', { name: 'Account menu' });

describe('DropdownMenu', () => {
  it('exposes menu-button semantics and starts closed', () => {
    setup();
    expect(trigger()).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens on click, focuses the first item and shows the header', async () => {
    setup();
    await userEvent.click(trigger());
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Account menu' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'My Profile' })).toHaveFocus();
    expect(screen.getByText('dev@local.test')).toBeInTheDocument();
  });

  it('opens from the keyboard with ArrowDown', async () => {
    setup();
    trigger().focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('moves between enabled items with arrows, Home and End, wrapping at the ends', async () => {
    setup();
    await userEvent.click(trigger());
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'My Profile' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'My Profile' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    setup();
    await userEvent.click(trigger());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('closes on Tab without trapping focus', async () => {
    setup();
    await userEvent.click(trigger());
    await userEvent.tab();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on an outside click', async () => {
    setup();
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole('button', { name: 'Before' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('runs the handler, closes and returns focus when an item is chosen', async () => {
    const onSignOut = vi.fn();
    setup(vi.fn(), onSignOut);
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('skips disabled items', async () => {
    const { container } = setup();
    await userEvent.click(trigger());
    expect(screen.getByRole('menuitem', { name: 'Billing' })).toBeDisabled();
    expect(container.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
  });

  it('connects the trigger to the open menu for assistive technology', async () => {
    setup();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger());
    expect(trigger()).toHaveAttribute('aria-controls', screen.getByRole('menu').id);
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('DropdownMenu options', () => {
  const setupFloating = (onSelect = vi.fn()) =>
    render(
      <div style={{ overflow: 'hidden' }}>
        <DropdownMenu label="More actions" trigger={<span>⋯</span>} showChevron={false} floating>
          <DropdownMenuItem onSelect={onSelect}>Edit</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={vi.fn()} disabled description="Only drafts can be deleted">
            Delete
          </DropdownMenuItem>
        </DropdownMenu>
      </div>
    );

  it('renders a floating menu outside its clipping ancestor and still closes on choice', async () => {
    const onSelect = vi.fn();
    const { container } = setupFloating(onSelect);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));

    const menu = screen.getByRole('menu');
    expect(container).not.toContainElement(menu);
    expect(menu).toHaveStyle({ position: 'fixed' });
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus();

    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('keeps a floating menu on screen near the left edge', async () => {
    setupFloating();
    const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('role') === 'menu'
          ? new DOMRect(-80, 140, 256, 160)
          : new DOMRect(144, 100, 32, 32);
      });
    try {
      await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
      expect(screen.getByRole('menu')).toHaveStyle({ left: '8px' });
    } finally {
      bounds.mockRestore();
    }
  });

  it('closes a floating menu on an outside click and when the page scrolls', async () => {
    setupFloating();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.scroll(window);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('shows a separator and an item description', async () => {
    setupFloating();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));

    expect(screen.getByRole('separator')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Delete/ })).toHaveTextContent('Only drafts can be deleted');
    expect(screen.getByRole('menu')).toHaveAccessibleName('More actions');
  });
});
