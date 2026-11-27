// Browsers deliver trackpad pinches as either a wheel event or a WebKit gesture.
export function bindMapZoom(surface, zoom) {
  const blocking = {capture: true, passive: false};
  const touches = new Set();
  let gestureScale = null;
  let lastGestureEnd = -Infinity;

  function apply(factor, event) {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    const rect = surface.getBoundingClientRect();
    const inside = event.clientX >= rect.left && event.clientX < rect.right &&
      event.clientY >= rect.top && event.clientY < rect.bottom;
    zoom(factor, inside ? event.clientX : rect.left + rect.width / 2,
      inside ? event.clientY : rect.top + rect.height / 2);
  }

  surface.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') touches.add(event.pointerId);
  }, true);
  const release = event => touches.delete(event.pointerId);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    surface.addEventListener(name, release, true);
  }

  surface.addEventListener('wheel', event => {
    if (!event.deltaY) return;
    event.preventDefault();
    if (gestureScale !== null || touches.size >= 2 ||
        (event.ctrlKey && performance.now() - lastGestureEnd < 80)) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientHeight : 1;
    const exponent = -event.deltaY * unit * (event.ctrlKey ? 0.012 : 0.004);
    apply(Math.exp(Math.max(-1, Math.min(1, exponent))), event);
  }, blocking);

  surface.addEventListener('gesturestart', event => {
    event.preventDefault();
    gestureScale = event.scale > 0 ? event.scale : 1;
  }, blocking);
  surface.addEventListener('gesturechange', event => {
    event.preventDefault();
    if (gestureScale === null || !(event.scale > 0)) return;
    if (touches.size < 2) apply(event.scale / gestureScale, event);
    gestureScale = event.scale;
  }, blocking);
  surface.addEventListener('gestureend', event => {
    event.preventDefault();
    gestureScale = null;
    lastGestureEnd = performance.now();
  }, blocking);
}
