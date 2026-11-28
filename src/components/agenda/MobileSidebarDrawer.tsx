import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Native-feel mobile drawer. Wraps a sidebar so it slides in on swipe-from-left-edge.
 * Desktop (>= md) renders the children inline with no overlay.
 */
export function MobileSidebarDrawer({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  children: ReactNode;
}) {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const [dragX, setDragX] = useState<number | null>(null);
  const startX = useRef(0);
  const startY = useRef(0);
  const tracking = useRef<"idle" | "edge-open" | "drawer-close">("idle");
  const width = useRef(288); // matches w-72

  // Edge-swipe to open
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      // detect mobile only by viewport (md breakpoint = 768)
      if (window.innerWidth >= 768) return;
      if (open) {
        // start tracking close-swipe inside the drawer
        const el = drawerRef.current;
        if (el && el.contains(e.target as Node)) {
          startX.current = t.clientX;
          startY.current = t.clientY;
          tracking.current = "drawer-close";
        }
      } else if (t.clientX <= 24) {
        startX.current = t.clientX;
        startY.current = t.clientY;
        tracking.current = "edge-open";
      }
    };
    const onMove = (e: TouchEvent) => {
      if (tracking.current === "idle") return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - startX.current;
      const dy = t.clientY - startY.current;
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) {
        tracking.current = "idle";
        setDragX(null);
        return;
      }
      if (tracking.current === "edge-open" && dx > 0) {
        e.preventDefault();
        setDragX(Math.min(dx, width.current));
      } else if (tracking.current === "drawer-close" && dx < 0) {
        e.preventDefault();
        setDragX(width.current + dx); // dx is negative
      }
    };
    const onEnd = () => {
      if (tracking.current === "idle") return;
      const x = dragX;
      if (tracking.current === "edge-open") {
        if (x !== null && x > width.current * 0.35) onOpenChange(true);
      } else if (tracking.current === "drawer-close") {
        if (x !== null && x < width.current * 0.65) onOpenChange(false);
      }
      tracking.current = "idle";
      setDragX(null);
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [open, dragX, onOpenChange]);

  // Lock body scroll while open
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (open) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => { document.body.style.overflow = prev; };
    }
  }, [open]);

  const dragging = dragX !== null;
  const translatePx = dragging
    ? (tracking.current === "edge-open" ? dragX! - width.current : dragX! - width.current)
    : open ? 0 : -width.current;

  return (
    <>
      {/* Desktop: inline */}
      <div className="hidden md:flex">{children}</div>

      {/* Mobile: overlay + drawer */}
      <div className="md:hidden">
        <div
          onClick={() => onOpenChange(false)}
          className={cn(
            "fixed inset-0 z-40 bg-black/40 transition-opacity",
            open || dragging ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none",
          )}
          style={dragging ? { opacity: Math.max(0, Math.min(1, (translatePx + width.current) / width.current)) } : undefined}
        />
        <div
          ref={drawerRef}
          className={cn(
            "fixed top-0 bottom-0 left-0 z-50 flex",
            dragging ? "" : "transition-transform duration-300 ease-out",
          )}
          style={{ transform: `translateX(${translatePx}px)` }}
        >
          {children}
        </div>
      </div>
    </>
  );
}
