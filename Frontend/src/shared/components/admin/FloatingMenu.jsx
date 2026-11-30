import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * FloatingMenu - the row "..." / kebab menu of an admin table.
 *
 * The old menus were `position: absolute` panels inside the table's `overflow-x-auto` wrapper, so an open menu
 * stretched the table (a scroll area / empty gap under the row) or was clipped by it. This renders the same panel
 * in a portal with `position: fixed`, anchored under the trigger's wrapper (its parent element), flipped upward
 * near the bottom of the screen and aligned to the trigger's right edge. Children and behaviour are unchanged.
 *
 * Put it exactly where the absolute panel was, inside the `relative` wrapper that holds the trigger button.
 * Pass the same classes as before (the absolute / top / right / margin ones are ignored here).
 */
export default function FloatingMenu({ className = "", children, ...rest }) {
  const anchorRef = useRef(null);
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current?.parentElement;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    let top = rect.bottom + 4;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 4);
    const left = Math.min(Math.max(8, rect.right - width), Math.max(8, window.innerWidth - width - 8));
    setPos({ top, left });
  }, []);

  useLayoutEffect(() => {
    place();
  }, [place, children]);

  useEffect(() => {
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [place]);

  // Drop the positioning utilities of the old absolute panel; everything else (width, colours, padding) is kept.
  const panelClass = className
    .split(/\s+/)
    .filter((c) => c && !/^(absolute|relative|top-|right-|left-|bottom-|mt-|mb-|z-)/.test(c))
    .join(" ");

  return (
    <>
      <span ref={anchorRef} className="hidden" aria-hidden="true" />
      {createPortal(
        <div
          ref={menuRef}
          {...rest}
          className={panelClass}
          style={{
            position: "fixed",
            top: pos?.top ?? 0,
            left: pos?.left ?? 0,
            zIndex: 10000,
            visibility: pos ? "visible" : "hidden",
            maxHeight: "calc(100vh - 16px)",
            overflowY: "auto",
          }}
          // Page level "click outside" handlers listen on the document; keep presses on the panel from reaching them.
          onMouseDown={(e) => {
            e.stopPropagation();
            rest.onMouseDown?.(e);
          }}
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
