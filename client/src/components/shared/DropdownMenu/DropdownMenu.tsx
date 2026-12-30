import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { OverlayPortal } from '../OverlayPortal';

export interface DropdownMenuProps {
  /** Accessible name of the trigger button, for example "Account menu". */
  label: string;
  /** Visible trigger content (avatar, name). A chevron is added. */
  trigger: React.ReactNode;
  /** Non-interactive block at the top of the menu, such as the signed-in name and email. */
  header?: React.ReactNode;
  align?: 'left' | 'right';
  /** Menu width as a Tailwind width class. */
  widthClassName?: string;
  className?: string;
  /** Set to `false` for an icon-only trigger such as a row's "More actions" button. */
  showChevron?: boolean;
  /** Replaces the trigger's default padding and text classes; the focus ring is kept. */
  triggerClassName?: string;
  /**
   * Renders the menu in a portal, positioned against the viewport, so a scrolling or clipping
   * ancestor (a table wrapper, a modal body) cannot cut it off. It opens upward when there is no
   * room below and closes when the page scrolls or resizes.
   */
  floating?: boolean;
  /** `DropdownMenuItem`s and `DropdownMenuSeparator`s. */
  children: React.ReactNode;
}

interface FloatingPosition {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

const FLOATING_GAP = 8;
const FLOATING_MIN_SPACE_BELOW = 280;
const DEFAULT_TRIGGER_CLASS = 'gap-2 rounded-[10px] px-2 py-1 text-sm text-content-primary hover:bg-surface-hover';

interface MenuContextValue {
  close: (returnFocus?: boolean) => void;
}

const MenuContext = React.createContext<MenuContextValue>({ close: () => undefined });

const ITEM_SELECTOR = '[role="menuitem"]:not([disabled])';

/**
 * DropdownMenu Component
 *
 * A button-triggered menu following the WAI-ARIA menu button pattern: the trigger exposes
 * `aria-haspopup`/`aria-expanded`, focus moves to the first item on open, arrow keys, Home and
 * End move between items, Escape closes and returns focus to the trigger, Tab and an outside
 * click close, and choosing an item closes the menu. Colors come from design tokens.
 * Pass `floating` when the menu sits inside something that clips, such as a table.
 *
 * @example
 * <DropdownMenu label="Account menu" trigger={<span>Local Dev</span>}>
 *   <DropdownMenuItem icon={<LogOut size={16} />} tone="danger" onSelect={signOut}>Sign out</DropdownMenuItem>
 * </DropdownMenu>
 */
export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  label,
  trigger,
  header,
  align = 'right',
  widthClassName = 'w-60',
  className = '',
  showChevron = true,
  triggerClassName = DEFAULT_TRIGGER_CLASS,
  floating = false,
  children,
}) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<FloatingPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const items = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);

  useLayoutEffect(() => {
    if (!open || !floating) {
      setPosition(null);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < FLOATING_MIN_SPACE_BELOW && rect.top > spaceBelow;
    setPosition({
      top: openUpward ? undefined : rect.bottom + FLOATING_GAP,
      bottom: openUpward ? window.innerHeight - rect.top + FLOATING_GAP : undefined,
      left: align === 'left' ? rect.left : undefined,
      right: align === 'right' ? window.innerWidth - rect.right : undefined,
    });
  }, [open, floating, align]);

  const ready = open && (!floating || position !== null);

  // A right-aligned trigger can sit near the left edge in a stacked row.
  useLayoutEffect(() => {
    if (!ready || !floating) return;
    const rect = menuRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    if (rect.left < FLOATING_GAP) {
      setPosition(p => ({ ...p, left: FLOATING_GAP, right: undefined }));
    } else if (rect.right > window.innerWidth - FLOATING_GAP) {
      setPosition(p => ({ ...p, right: FLOATING_GAP, left: undefined }));
    }
  }, [ready, floating]);

  useEffect(() => {
    if (ready) items()[0]?.focus();
  }, [ready]);

  useEffect(() => {
    if (!open || !floating) return undefined;
    const dismiss = () => close(false);
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [open, floating, close]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) close(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open, close]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent) => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const focusAt = (next: number) => {
      event.preventDefault();
      list[(next + list.length) % list.length]?.focus();
    };

    switch (event.key) {
      case 'ArrowDown':
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        focusAt(index <= 0 ? -1 : index - 1);
        break;
      case 'Home':
        focusAt(0);
        break;
      case 'End':
        focusAt(-1);
        break;
      case 'Escape':
        event.preventDefault();
        close();
        break;
      case 'Tab':
        close(false);
        break;
      default:
    }
  };

  const menu = (
    <MenuContext.Provider value={{ close }}>
      <div
        ref={menuRef}
        id={menuId}
        role="menu"
        aria-label={label}
        onKeyDown={handleMenuKeyDown}
        style={floating ? { position: 'fixed', zIndex: 1000, maxWidth: 'calc(100vw - 16px)', ...position } : undefined}
        className={`${widthClassName} rounded-xl border border-border bg-surface-overlay p-1.5 shadow-lg ${
          floating ? '' : `absolute top-full z-40 mt-2 ${align === 'right' ? 'right-0' : 'left-0'}`
        }`}
      >
        {header && <div className="border-b border-border px-2.5 pb-2 pt-1">{header}</div>}
        <div className={header ? 'pt-1.5' : ''}>{children}</div>
      </div>
    </MenuContext.Provider>
  );

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleTriggerKeyDown}
        className={`flex items-center transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${triggerClassName}`}
      >
        {trigger}
        {showChevron && (
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 text-content-tertiary transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          />
        )}
      </button>

      {ready && (floating ? <OverlayPortal>{menu}</OverlayPortal> : menu)}
    </div>
  );
};

DropdownMenu.displayName = 'DropdownMenu';

export interface DropdownMenuItemProps {
  onSelect: () => void;
  icon?: React.ReactNode;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** A second line under the label, for example why the item is disabled. */
  description?: string;
  children: React.ReactNode;
}

export const DropdownMenuItem: React.FC<DropdownMenuItemProps> = ({
  onSelect,
  icon,
  tone = 'default',
  disabled = false,
  description,
  children,
}) => {
  const { close } = React.useContext(MenuContext);

  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={disabled}
      onClick={() => {
        close();
        onSelect();
      }}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-surface-hover focus:bg-surface-hover focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-50 ${
        tone === 'danger' ? 'text-danger' : 'text-content-primary'
      }`}
    >
      {icon && (
        <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center">{icon}</span>
      )}
      {description ? (
        <span className="min-w-0">
          <span className="block">{children}</span>
          <span className="block text-xs text-content-tertiary">{description}</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
};

DropdownMenuItem.displayName = 'DropdownMenuItem';

/** A divider between groups of items. */
export const DropdownMenuSeparator: React.FC = () => (
  <div role="separator" className="my-1.5 border-t border-border" />
);

DropdownMenuSeparator.displayName = 'DropdownMenuSeparator';

export default DropdownMenu;
