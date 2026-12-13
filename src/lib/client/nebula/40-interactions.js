  // ---------- 交互 ----------
  const isInteractive = (target) =>
    target instanceof Element &&
    !!target.closest('a, button, input, textarea, select, summary, [role="button"], [data-no-nebula]');

  const inHero = (x, y) =>
    x >= hostRect.left && x <= hostRect.right && y >= hostRect.top && y <= hostRect.bottom;

  let down = null;

  // 拖动星云时锁住文本选中：否则鼠标划过标题区会留下蓝色选区。
  const setDragLock = (on) => {
    document.body.classList.toggle('nebula-dragging', on);
    if (on) window.getSelection()?.removeAllRanges();
  };

  window.addEventListener(
    'pointermove',
    (event) => {
      pointer.x = event.clientX - hostRect.left;
      pointer.y = event.clientY - hostRect.top;
      pointer.inside =
        event.clientX >= hostRect.left &&
        event.clientX <= hostRect.right &&
        event.clientY >= hostRect.top &&
        event.clientY <= hostRect.bottom;

      if (down) {
        const dx = event.clientX - down.x;
        const dy = event.clientY - down.y;
        // 鼠标：移动 10px 即旋转；触屏：横向意图明确时才旋转，
        // 纵向手势交给浏览器滚动，避免抢走页面滚动。
        const horizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
        if (!down.dragging && Math.hypot(dx, dy) > 10 &&
            (event.pointerType === 'mouse' || horizontal)) {
          down.dragging = true;
          camera.dragging = true;
          setDragLock(true);
        }
        if (down.dragging) {
          if (event.pointerType !== 'mouse') {
            touchGlow = { x: pointer.x, y: pointer.y, t0: performance.now() };
          }
          const mdx = event.clientX - down.lastX;
          const mdy = event.clientY - down.lastY;
          camera.yaw += mdx * 0.0022;
          camera.pitch += mdy * 0.0017;
          camera.yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, camera.yaw));
          camera.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.pitch));
          camera.vYaw = mdx * 0.0022;
          camera.vPitch = mdy * 0.0017;
        }
        down.lastX = event.clientX;
        down.lastY = event.clientY;
      } else if (width > 0 && pointer.inside) {
        camera.targetYaw = (pointer.x / width - 0.5) * 0.24;
        camera.targetPitch = (pointer.y / height - 0.5) * 0.16;
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (isInteractive(event.target) || !inHero(event.clientX, event.clientY)) return;
      lastInteraction = performance.now();
      if (event.pointerType !== 'mouse') {
        touchGlow = { x: pointer.x, y: pointer.y, t0: performance.now() };
      }
      // 鼠标在星云画幅上按下时，不要开始选文字；
      // 触屏不 preventDefault，纵向滚动仍由浏览器处理。
      if (event.pointerType === 'mouse') event.preventDefault();
      down = {
        x: event.clientX,
        y: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        t0: performance.now(),
        dragging: false,
        type: event.pointerType,
      };
    },
    { passive: false },
  );

  window.addEventListener(
    'pointerup',
    (event) => {
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      const elapsed = performance.now() - down.t0;
      const wasDragging = down.dragging;
      down = null;
      camera.dragging = false;
      lastInteraction = performance.now();
      setDragLock(false);

      if (wasDragging) return;
      // 轻点/短按：在指针位置放一圈冲击波（触屏同样可用，不阻止滚动）
      if (moved < 12 && elapsed < 500 && inHero(event.clientX, event.clientY)) {
        ripples.push({
          x: event.clientX - hostRect.left,
          y: event.clientY - hostRect.top,
          t0: performance.now(),
        });
        if (ripples.length > 3) ripples.shift();
      }
    },
    { passive: true },
  );

  const cancelDrag = () => {
    down = null;
    camera.dragging = false;
    setDragLock(false);
  };
  window.addEventListener('pointercancel', cancelDrag, { passive: true });
  window.addEventListener('blur', cancelDrag);

  // 双指在星云区域按住后旋转：阻止该区域缩放/滚动，用两指夹角 + 中心位移驱动相机。
  let twoFinger = null;
  const touchPos = (touch) => ({
    x: touch.clientX - hostRect.left,
    y: touch.clientY - hostRect.top,
  });
  window.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length !== 2) return;
      const a = touchPos(event.touches[0]);
      const b = touchPos(event.touches[1]);
      if (!inHero(event.touches[0].clientX, event.touches[0].clientY) ||
          !inHero(event.touches[1].clientX, event.touches[1].clientY)) return;
      event.preventDefault();
      twoFinger = {
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        yaw: camera.yaw,
        pitch: camera.pitch,
      };
      down = null;
      camera.dragging = true;
      lastInteraction = performance.now();
      camera.vYaw = 0;
      camera.vPitch = 0;
      touchGlow = { x: twoFinger.cx, y: twoFinger.cy, t0: performance.now() };
    },
    { passive: false },
  );
  window.addEventListener(
    'touchmove',
    (event) => {
      if (!twoFinger || event.touches.length < 2) return;
      event.preventDefault();
      const a = touchPos(event.touches[0]);
      const b = touchPos(event.touches[1]);
      let da = Math.atan2(b.y - a.y, b.x - a.x) - twoFinger.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      camera.yaw = Math.max(
        -MAX_YAW,
        Math.min(MAX_YAW, twoFinger.yaw + da * 1.15 + (cx - twoFinger.cx) * 0.0022),
      );
      camera.pitch = Math.max(
        -MAX_PITCH,
        Math.min(MAX_PITCH, twoFinger.pitch + (cy - twoFinger.cy) * 0.0022),
      );
      touchGlow = { x: cx, y: cy, t0: performance.now() };
      lastInteraction = performance.now();
    },
    { passive: false },
  );
  const endTwoFinger = (event) => {
    if (!twoFinger || event.touches.length >= 2) return;
    twoFinger = null;
    camera.dragging = false;
    lastInteraction = performance.now();
    camera.vYaw = 0;
    camera.vPitch = 0;
    camera.targetYaw = camera.yaw;
    camera.targetPitch = camera.pitch;
  };
  window.addEventListener('touchend', endTwoFinger, { passive: true });
  window.addEventListener('touchcancel', endTwoFinger, { passive: true });

  const resetCamera = () => {
    camera.targetYaw = 0;
    camera.targetPitch = 0;
    camera.vYaw = 0;
    camera.vPitch = 0;
  };
  window.addEventListener('dblclick', (event) => {
    if (isInteractive(event.target) || !inHero(event.clientX, event.clientY)) return;
    resetCamera();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) resetCamera();
  });

  window.addEventListener(
    'pointerleave',
    () => {
      pointer.inside = false;
      camera.targetYaw = 0;
      camera.targetPitch = 0;
    },
    { passive: true },
  );

