/** Point and drag on a chart while leaving vertical swipes and pinch zoom to the browser. */
export function bindCanvasPointer(
  canvas: HTMLCanvasElement,
  handlers: {
    tap: (event: PointerEvent) => void;
    drag: (event: PointerEvent, dx: number, dy: number) => void;
    hover?: (event: PointerEvent) => void;
  },
) {
  let contact: { id: number; x: number; y: number; dragging: boolean } | null =
    null;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isPrimary) {
        contact = null;
        return;
      }
      if (event.button !== 0) return;
      contact = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dragging: false,
      };
      // Touch has implicit capture. A mouse drag must continue outside the canvas.
      if (event.pointerType !== 'touch') {
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(event.pointerId);
        handlers.hover?.(event);
      }
    },
    options,
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (contact?.id !== event.pointerId) {
        if (event.pointerType !== 'touch') handlers.hover?.(event);
        return;
      }
      const dx = event.clientX - contact.x;
      const dy = event.clientY - contact.y;
      if (!contact.dragging) {
        const touch = event.pointerType === 'touch';
        if (Math.hypot(dx, dy) < (touch ? 6 : 2)) return;
        // WebKit can send movement before it cancels a pointer for native scrolling.
        if (touch && Math.abs(dy) > Math.abs(dx)) {
          contact = null;
          return;
        }
        contact.dragging = true;
      }
      contact.x = event.clientX;
      contact.y = event.clientY;
      handlers.drag(event, dx, dy);
    },
    options,
  );
  canvas.addEventListener(
    'pointerup',
    (event) => {
      if (contact?.id !== event.pointerId) return;
      if (!contact.dragging) handlers.tap(event);
      contact = null;
    },
    options,
  );
  const cancel = (event: PointerEvent) => {
    if (contact?.id === event.pointerId) contact = null;
  };
  canvas.addEventListener('pointercancel', cancel, options);
  canvas.addEventListener('lostpointercapture', cancel, options);
  return () => listeners.abort();
}
