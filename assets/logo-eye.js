(() => {
  const eye = document.querySelector('.logo-eye');
  if (!eye) return;

  const canTrack = matchMedia('(any-pointer: fine) and (prefers-reduced-motion: no-preference)');
  let frame = 0;
  let pointerX = 0;
  let pointerY = 0;

  function move(x, y) {
    eye.style.setProperty('--eye-x', x.toFixed(2) + 'px');
    eye.style.setProperty('--eye-y', y.toFixed(2) + 'px');
  }

  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    move(0, 0);
  }

  document.addEventListener('pointermove', event => {
    if (!canTrack.matches || event.pointerType !== 'mouse') return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const rect = eye.getBoundingClientRect();
      const dx = pointerX - (rect.left + rect.width / 2);
      const dy = pointerY - (rect.top + rect.height / 2);
      const distance = Math.max(100, Math.hypot(dx, dy));
      move(dx / distance * rect.width * .15, dy / distance * rect.height * .115);
    });
  }, { passive: true });

  document.documentElement.addEventListener('pointerleave', reset);
  window.addEventListener('blur', reset);
  canTrack.addEventListener('change', reset);
})();
