// Horizontal canvas zoom keeps every bar available through native scrolling.
export function setupBarChartZoom(chart) {
  const canvas = document.getElementById('chart');
  const container = canvas?.closest('.chart-container');
  const viewport = container?.querySelector('.chart-viewport');
  const surface = container?.querySelector('.chart-surface');
  const controls = document.getElementById('chart-zoom-controls');
  if (!viewport || !surface || !controls) return null;

  const zoomOut = controls.querySelector('[data-chart-zoom="out"]');
  const zoomIn = controls.querySelector('[data-chart-zoom="in"]');
  const reset = controls.querySelector('[data-chart-zoom="reset"]');
  const listeners = [];
  let zoom = 1;
  let pinch = null;
  let touchStart = null;
  let mouseDrag = null;
  let suppressClickUntil = 0;
  const MAX_ZOOM = 8;

  function listen(element, type, handler, options) {
    element.addEventListener(type, handler, options);
    listeners.push(() => element.removeEventListener(type, handler, options));
  }

  function updateControls() {
    const empty = chart.data.labels.length === 0;
    zoomOut.disabled = empty || zoom <= 1;
    zoomIn.disabled = empty || zoom >= MAX_ZOOM;
    reset.disabled = zoom <= 1;
    reset.textContent = `${Math.round(zoom * 100)}%`;
    viewport.classList.toggle('chart-viewport--zoomed', zoom > 1);
  }

  function setZoom(nextZoom, anchor = viewport.clientWidth / 2, contentPoint) {
    const width = viewport.clientWidth;
    if (!width) return;
    if (!chart.data.labels.length) nextZoom = 1;
    // Anchor the same point under the fingers / cursor as the canvas grows.
    const point = contentPoint ?? (viewport.scrollLeft + anchor) / (width * zoom);
    zoom = Math.min(MAX_ZOOM, Math.max(1, nextZoom));
    surface.style.width = `${zoom * 100}%`;
    chart.resize();
    viewport.scrollLeft = Math.max(0, Math.min(width * (zoom - 1), point * width * zoom - anchor));
    updateControls();
  }

  function suppressClick() {
    suppressClickUntil = Date.now() + 400;
  }

  function startTouch(event) {
    mouseDrag = null;
    if (event.touches.length === 2) {
      const [a, b] = event.touches;
      const midpoint = (a.clientX + b.clientX) / 2 - viewport.getBoundingClientRect().left;
      pinch = {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        zoom,
        point: (viewport.scrollLeft + midpoint) / (viewport.clientWidth * zoom),
      };
      if (event.cancelable) event.preventDefault();
      suppressClick();
    } else if (event.touches.length === 1) {
      touchStart = event.touches[0].clientX;
    }
  }

  function moveTouch(event) {
    if (pinch && event.touches.length === 2) {
      if (event.cancelable) event.preventDefault();
      const [a, b] = event.touches;
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const midpoint = (a.clientX + b.clientX) / 2 - viewport.getBoundingClientRect().left;
      if (pinch.distance > 0) setZoom(pinch.zoom * distance / pinch.distance, midpoint, pinch.point);
      suppressClick();
    } else if (touchStart !== null && event.touches.length === 1 &&
               Math.abs(event.touches[0].clientX - touchStart) > 6) {
      suppressClick();
    }
  }

  function endTouch(event) {
    if (pinch) suppressClick();
    pinch = null;
    touchStart = event.touches.length === 1 ? event.touches[0].clientX : null;
  }

  function finishMouseDrag(event) {
    if (!mouseDrag || event.pointerId !== mouseDrag.id) return;
    if (mouseDrag.moved) suppressClick();
    mouseDrag = null;
    viewport.classList.remove('chart-viewport--dragging');
    if (viewport.hasPointerCapture?.(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
  }

  container.classList.add('chart-container--bar');
  controls.hidden = false;
  viewport.tabIndex = 0;
  viewport.setAttribute('aria-describedby', 'chart-zoom-hint');
  surface.style.width = '100%';
  viewport.scrollLeft = 0;
  chart.resize();
  updateControls();

  listen(zoomOut, 'click', () => setZoom(zoom / 1.5));
  listen(zoomIn, 'click', () => setZoom(zoom * 1.5));
  listen(reset, 'click', () => setZoom(1));
  listen(viewport, 'touchstart', startTouch, { passive: false });
  listen(viewport, 'touchmove', moveTouch, { passive: false });
  listen(viewport, 'touchend', endTouch);
  listen(viewport, 'touchcancel', endTouch);
  listen(viewport, 'wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    setZoom(zoom * Math.exp(-event.deltaY * 0.01), event.clientX - viewport.getBoundingClientRect().left);
  }, { passive: false });
  listen(viewport, 'pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || zoom <= 1) return;
    mouseDrag = { id: event.pointerId, x: event.clientX, scroll: viewport.scrollLeft, moved: false };
  });
  listen(viewport, 'pointermove', (event) => {
    if (!mouseDrag || event.pointerId !== mouseDrag.id) return;
    const delta = event.clientX - mouseDrag.x;
    if (!mouseDrag.moved && Math.abs(delta) <= 6) return;
    if (!mouseDrag.moved) viewport.setPointerCapture?.(event.pointerId);
    mouseDrag.moved = true;
    viewport.scrollLeft = mouseDrag.scroll - delta;
    viewport.classList.add('chart-viewport--dragging');
    suppressClick();
  });
  listen(viewport, 'pointerup', finishMouseDrag);
  listen(viewport, 'pointercancel', finishMouseDrag);
  listen(viewport, 'pointerleave', (event) => {
    if (mouseDrag && !mouseDrag.moved) finishMouseDrag(event);
  });
  listen(viewport, 'keydown', (event) => {
    if (event.key === '+' || event.key === '=') setZoom(zoom * 1.5);
    else if (event.key === '-') setZoom(zoom / 1.5);
    else if (event.key === '0') setZoom(1);
    else return; // Arrow keys use the browser's native horizontal scrolling.
    event.preventDefault();
  });

  return {
    shouldSuppressClick: () => Date.now() < suppressClickUntil,
    reset() {
      setZoom(1);
      updateControls();
    },
    destroy() {
      listeners.forEach(remove => remove());
      container.classList.remove('chart-container--bar');
      viewport.classList.remove('chart-viewport--zoomed', 'chart-viewport--dragging');
      viewport.removeAttribute('tabindex');
      viewport.removeAttribute('aria-describedby');
      surface.style.width = '';
      viewport.scrollLeft = 0;
      controls.hidden = true;
    },
  };
}
