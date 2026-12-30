import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipProps {
  /** Tooltip text/content. If empty/undefined, the trigger renders with no tooltip behavior. */
  content?: React.ReactNode;
  placement?: TooltipPlacement;
  /** Delay (ms) before showing on hover. Focus shows immediately — keyboard users shouldn't wait. */
  delayDuration?: number;
  disabled?: boolean;
  className?: string;
  /** The single trigger element. Wrapped in an inline-flex span, not cloned, so it works
   * with any child (a native button, an icon, a disabled control wrapped in a span, …). */
  children: React.ReactNode;
}

const placementStyles: Record<TooltipPlacement, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
};

/**
 * Tooltip Component
 *
 * A minimal, dependency-free tooltip: hover OR keyboard focus reveals a short text
 * description, linked to the trigger via `aria-describedby` (per the WAI-ARIA tooltip
 * pattern) so assistive tech announces it without relying on hover alone.
 *
 * An inactive description stays available to assistive technology. The visible
 * bubble sits outside clipping cards and scroll containers.
 *
 * @example Icon-only nav item (sidebar)
 * <Tooltip content="Sandboxes" placement="right">
 *   <button aria-label="Sandboxes"><FlaskConical size={18} /></button>
 * </Tooltip>
 *
 * @example Disabled control (wrap in a span — a disabled element won't fire hover/focus)
 * <Tooltip content="You don't have permission to do this">
 *   <span tabIndex={0}><Button disabled>Delete</Button></span>
 * </Tooltip>
 */
export const Tooltip: React.FC<TooltipProps> = ({
  content,
  placement = 'top',
  delayDuration = 300,
  disabled = false,
  className = '',
  children,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const showTimeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const tooltipId = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const isActive = !disabled && content != null && content !== '';

  useEffect(() => () => clearTimeout(showTimeoutRef.current), []);

  React.useLayoutEffect(() => {
    if (!isVisible || !isActive) return;
    const position = () => {
      if (!anchor.current || !bubble.current) return;
      const rect = anchor.current.getBoundingClientRect();
      const { width, height } = bubble.current.getBoundingClientRect();
      const gap = 8;
      const centerX = rect.left + (rect.width - width) / 2;
      const centerY = rect.top + (rect.height - height) / 2;
      const left = rect.left - width - gap;
      const right = rect.right + gap;
      const above = rect.top - height - gap;
      const below = rect.bottom + gap;
      let x = centerX;
      let y = centerY;
      if (placement === 'left' && left >= gap) x = left;
      else if (placement === 'right' && right + width <= window.innerWidth - gap) x = right;
      else y = (placement === 'bottom' && below + height <= window.innerHeight - gap) || above < gap ? below : above;
      bubble.current.style.left = Math.max(gap, Math.min(x, window.innerWidth - width - gap)) + 'px';
      bubble.current.style.top = Math.max(gap, Math.min(y, window.innerHeight - height - gap)) + 'px';
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [isVisible, isActive, placement, content]);

  const show = (immediate = false) => {
    if (!isActive) return;
    clearTimeout(showTimeoutRef.current);
    if (immediate) {
      setIsVisible(true);
    } else {
      showTimeoutRef.current = setTimeout(() => setIsVisible(true), delayDuration);
    }
  };

  const hide = () => {
    clearTimeout(showTimeoutRef.current);
    setIsVisible(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') hide();
  };

  return (
    <span
      ref={anchor}
      className={`relative inline-flex ${className}`}
      onMouseEnter={() => show()}
      onMouseLeave={hide}
      onFocus={() => show(true)}
      onBlur={hide}
      onKeyDown={handleKeyDown}
    >
      {React.isValidElement(children)
        ? React.cloneElement(children as React.ReactElement<{ 'aria-describedby'?: string }>, {
            'aria-describedby': isActive ? tooltipId : undefined,
          })
        : children}

      {isActive && (isVisible ? createPortal(
        <span ref={bubble} id={tooltipId} role="tooltip"
          className="pointer-events-none fixed z-[100] w-max max-w-[min(22rem,calc(100vw-16px))] whitespace-normal rounded-md bg-tooltip px-3 py-2 text-xs font-medium text-tooltip-foreground opacity-100 shadow-lg [overflow-wrap:anywhere]">
          {content}
        </span>,
        document.body,
      ) : (
        <span id={tooltipId} role="tooltip" className={`sr-only opacity-0 ${placementStyles[placement]}`}>
          {content}
        </span>
      ))}
    </span>
  );
};

Tooltip.displayName = 'Tooltip';

export default Tooltip;
