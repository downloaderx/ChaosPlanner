import { useLayoutEffect, useState } from "react";

export function useMobilePopoverPosition(open, containerRef, triggerSelector) {
  const [top, setTop] = useState(null);
  useLayoutEffect(() => {
    if (!open) { setTop(null); return; }
    const position = () => {
      const trigger = containerRef.current?.querySelector(triggerSelector);
      setTop(window.innerWidth <= 640 && trigger
        ? Math.max(12, Math.min(window.innerHeight - 56, trigger.getBoundingClientRect().bottom + 8)) : null);
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); };
  }, [open, containerRef, triggerSelector]);
  return top;
}
