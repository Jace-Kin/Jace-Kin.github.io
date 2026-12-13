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
          camera.yaw += mdx * 0.0018;
          camera.pitch += mdy * 0.0014;
          camera.yaw = Math.max(-0.42, Math.min(0.42, camera.yaw));
          camera.pitch = Math.max(-0.3, Math.min(0.3, camera.pitch));
          camera.vYaw = mdx * 0.0018;
          camera.vPitch = mdy * 0.0014;
        }
        down.lastX = event.clientX;
        down.lastY = event.clientY;
      } else if (width > 0 && pointer.inside) {
        camera.targetYaw = (pointer.x / width - 0.5) * 0.18;
        camera.targetPitch = (pointer.y / height - 0.5) * 0.12;
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (isInteractive(event.target) || !inHero(event.clientX, event.clientY)) return;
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

  window.addEventListener(
    'pointerleave',
    () => {
      pointer.inside = false;
      camera.targetYaw = 0;
      camera.targetPitch = 0;
    },
    { passive: true },
  );

