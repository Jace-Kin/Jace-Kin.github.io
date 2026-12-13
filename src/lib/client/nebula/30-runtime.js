  // ---------- 尺寸 ----------
  const resize = () => {
    const rect = host.getBoundingClientRect();
    hostRect = rect;
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    starCanvas.width = Math.round(width * dpr);
    starCanvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (gl) {
      // 窄屏用更高的云层分辨率，否则丝状结构会被放大糊掉
      const mobileAmt = 1 - smoothstep(864, 1184, width);
      glScale = Math.min(0.78, 0.55 + 0.2 * mobileAmt + (dpr >= 1.5 ? 0.03 : 0)) * qualityScale[quality];
      cloudCanvas.width = Math.max(1, Math.round(width * glScale));
      cloudCanvas.height = Math.max(1, Math.round(height * glScale));
      if (starLightCanvas) {
        starLightCanvas.width = Math.max(96, Math.round(width * 0.3));
        starLightCanvas.height = Math.max(96, Math.round(height * 0.3));
      }
    }
    layout();
  };

  // ---------- 主循环 ----------
  let raf = 0;
  let running = false;
  let visible = false;
  let lastFrameTime = 0;
  let frameEma = 16;
  let frameSamples = 0;
  let lastQualityChange = 0;
  let pendingQuality = 0;
  let lastDebugPaint = 0;

  const frame = (time) => {
    if (lastFrameTime) {
      const dt = Math.min(120, time - lastFrameTime);
      frameEma = frameEma * 0.9 + dt * 0.1;
      frameSamples += 1;
    }
    lastFrameTime = time;

    // 每 90 帧评估一次；降档快、升档慢，避免来回抖
    if (frameSamples >= 90) {
      frameSamples = 0;
      const now = performance.now();
      if (now - lastQualityChange > 2500) {
        if (frameEma > 23 && quality < 2) pendingQuality = quality + 1;
        else if (frameEma < 17.5 && quality > 0) pendingQuality = quality - 1;
        // 画质档只在空闲/松手后切换，避免交互中分辨率突然变化
        if (pendingQuality !== quality && !camera.dragging && now - lastInteraction > 1200) {
          quality = pendingQuality;
          document.documentElement.dataset.nebulaQuality = String(quality);
          lastQualityChange = now;
          resize();
        }
      }
    }

    if (window.__paintNebulaDebug && time - lastDebugPaint > 500) {
      lastDebugPaint = time;
      window.__paintNebulaDebug();
    }
    if (perfPanel && time - lastPerfPaint > 400) {
      lastPerfPaint = time;
      perfPanel.textContent = `nebula ${Math.round(1000 / Math.max(1, frameEma))}fps · q${quality} · ${document.documentElement.dataset.nebulaMode || '—'}`;
    }

    draw(time);
    if (running) raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (running || reduce || motionOff) return;
    running = true;
    lastFrameTime = 0;
    raf = requestAnimationFrame(frame);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const sync = () => {
    if (!ready) return;
    if (visible && !document.hidden && !reduce && !motionOff) start();
    else stop();
    if (reduce || motionOff) draw(performance.now());
  };

