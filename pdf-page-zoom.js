/*
 * FRZ PDF Express — responsive page-preview fit and pinch zoom
 * Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations.
 * SPDX-License-Identifier: MIT
 */
(function () {
  'use strict';

  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 4;
  const STEP = 1.2;

  function initStack(stack) {
    if (!stack || stack.dataset.frzZoomReady === 'true') return;
    stack.dataset.frzZoomReady = 'true';
    stack.classList.add('frz-page-zoom-stack');

    const controls = document.createElement('div');
    controls.className = 'page-zoom-controls';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'PDF page zoom controls');
    controls.innerHTML = '<span class="page-zoom-caption">Page zoom</span>' +
      '<button type="button" class="btn ghost page-zoom-out" aria-label="Zoom out" title="Zoom out">−</button>' +
      '<output class="page-zoom-label" aria-live="polite">Fit</output>' +
      '<button type="button" class="btn ghost page-zoom-in" aria-label="Zoom in" title="Zoom in">+</button>' +
      '<button type="button" class="btn ghost page-zoom-fit" aria-label="Fit page to preview width" title="Fit page to preview width">Fit</button>' +
      '<span class="page-zoom-hint">Pinch with two fingers to zoom</span>';
    stack.before(controls);

    const label = controls.querySelector('.page-zoom-label');
    const outButton = controls.querySelector('.page-zoom-out');
    const inButton = controls.querySelector('.page-zoom-in');
    const fitButton = controls.querySelector('.page-zoom-fit');
    let zoom = 1;
    let pinch = null;
    let lastAvailableWidth = -1;

    function availableWidth() {
      const css = getComputedStyle(stack);
      const horizontalPadding = parseFloat(css.paddingLeft || '0') + parseFloat(css.paddingRight || '0');
      return Math.max(0, stack.clientWidth - horizontalPadding);
    }

    function pageDimensions(slot) {
      const wrap = slot.querySelector('.page-wrap');
      const canvas = wrap && wrap.querySelector('canvas');
      const placeholder = wrap && wrap.querySelector('.page-render-placeholder');
      return {
        width: Number(slot.dataset.pdfWidth) || (canvas && canvas.width) || (placeholder && parseFloat(placeholder.style.width)) || 0,
        height: Number(slot.dataset.pdfHeight) || (canvas && canvas.height) || (placeholder && parseFloat(placeholder.style.height)) || 0,
      };
    }

    function applyZoom() {
      const room = availableWidth();
      if (!room) return;
      lastAvailableWidth = room;
      const slots = [...stack.children].filter(el => el.classList.contains('page-slot'));
      const hasPages = slots.length > 0;
      controls.hidden = !hasPages;
      outButton.disabled = !hasPages || zoom <= MIN_ZOOM + 0.001;
      inButton.disabled = !hasPages || zoom >= MAX_ZOOM - 0.001;
      if (!hasPages) {
        zoom = 1;
        label.textContent = 'Fit';
        stack.style.alignItems = '';
        return;
      }

      label.textContent = zoom === 1 ? 'Fit · 100%' : `${Math.round(zoom * 100)}%`;
      stack.style.alignItems = zoom > 1 ? 'flex-start' : 'center';
      slots.forEach(slot => {
        const natural = pageDimensions(slot);
        const wrap = slot.querySelector('.page-wrap');
        if (!natural.width || !natural.height || !wrap) return;
        const fitWidth = Math.min(natural.width, room);
        const scale = fitWidth / natural.width * zoom;
        slot.style.flex = '0 0 auto';
        slot.style.position = 'relative';
        slot.style.maxWidth = 'none';
        slot.style.width = `${natural.width * scale}px`;
        slot.style.height = `${natural.height * scale}px`;
        wrap.style.width = `${natural.width}px`;
        wrap.style.height = `${natural.height}px`;
        wrap.style.transformOrigin = 'top left';
        wrap.style.transform = `scale(${scale})`;
        wrap.dataset.frzZoomScale = String(scale);
      });
      stack.dispatchEvent(new CustomEvent('frz-page-zoomchange', { detail: { zoom } }));
    }

    function setZoom(next, anchor) {
      const previous = zoom;
      zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      if (Math.abs(previous - zoom) < 0.002) return;
      const oldRect = anchor && anchor.slot ? anchor.slot.getBoundingClientRect() : null;
      const focusX = anchor ? anchor.x : 0;
      const focusY = anchor ? anchor.y : 0;
      applyZoom();
      if (anchor && anchor.slot && oldRect) {
        const newRect = anchor.slot.getBoundingClientRect();
        const newX = newRect.left + anchor.fx * newRect.width;
        const newY = newRect.top + anchor.fy * newRect.height;
        stack.scrollLeft += newX - focusX;
        stack.scrollTop += newY - focusY;
      }
    }

    function startPinch(touches, target) {
      const first = touches[0], second = touches[1];
      const distance = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
      const x = (first.clientX + second.clientX) / 2;
      const y = (first.clientY + second.clientY) / 2;
      const slot = target && target.closest('.page-slot');
      const rect = slot && slot.getBoundingClientRect();
      pinch = {
        distance: Math.max(1, distance),
        zoom,
        slot,
        x,
        y,
        fx: rect && rect.width ? Math.max(0, Math.min(1, (x - rect.left) / rect.width)) : 0.5,
        fy: rect && rect.height ? Math.max(0, Math.min(1, (y - rect.top) / rect.height)) : 0.5,
      };
      const overlay = target && target.closest('.page-overlay');
      if (overlay) overlay.dispatchEvent(new CustomEvent('frz-page-pinchstart'));
    }

    outButton.addEventListener('click', () => setZoom(zoom / STEP));
    inButton.addEventListener('click', () => setZoom(zoom * STEP));
    fitButton.addEventListener('click', () => setZoom(1));

    stack.addEventListener('touchstart', event => {
      if (event.touches.length === 2) {
        startPinch(event.touches, event.target);
        event.preventDefault();
      }
    }, { passive: false });
    stack.addEventListener('touchmove', event => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const first = event.touches[0], second = event.touches[1];
      const distance = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
      const x = (first.clientX + second.clientX) / 2;
      const y = (first.clientY + second.clientY) / 2;
      setZoom(pinch.zoom * distance / pinch.distance, {
        slot: pinch.slot,
        x,
        y,
        fx: pinch.fx,
        fy: pinch.fy,
      });
    }, { passive: false });
    const finishPinch = event => {
      if (!event.touches || event.touches.length < 2) pinch = null;
    };
    stack.addEventListener('touchend', finishPinch, { passive: true });
    stack.addEventListener('touchcancel', finishPinch, { passive: true });

    const refresh = () => {
      const room = availableWidth();
      if (room && Math.abs(room - lastAvailableWidth) > 0.5) applyZoom();
    };
    const observer = new MutationObserver(() => {
      if (!stack.children.length) zoom = 1;
      applyZoom();
    });
    observer.observe(stack, { childList: true, subtree: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(refresh).observe(stack);
    window.addEventListener('resize', refresh, { passive: true });
    applyZoom();
  }

  function init() {
    ['annStack', 'ffStack'].forEach(id => initStack(document.getElementById(id)));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
