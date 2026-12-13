  // ---------- 星点 ----------
  const starColorOf = (hue) => (isDark ? STAR_DARK : STAR_LIGHT)[hue % 4] ?? starTint.join(', ');

  // 星点/星光都用预渲染 sprite，避免每帧创建上百个径向渐变
  const starSpriteCache = new Map();
  const starSprite = (color, kind) => {
    const key = `${kind}|${color}`;
    const cached = starSpriteCache.get(key);
    if (cached) return cached;
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${color}, 1)`);
    if (kind === 'light') {
      grad.addColorStop(0.45, `rgba(${color}, 0.45)`);
    } else {
      grad.addColorStop(0.28, `rgba(${color}, 0.45)`);
      grad.addColorStop(0.62, `rgba(${color}, 0.14)`);
    }
    grad.addColorStop(1, `rgba(${color}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    starSpriteCache.set(key, canvas);
    return canvas;
  };

  const shockBoost = (x, y) => {
    let boost = 0;
    for (const ripple of ripples) {
      const age = (performance.now() - ripple.t0) / 1000;
      if (age < 0 || age > 1.1) continue;
      const radius = 24 + Math.pow(age, 0.7) * 230;
      const dist = Math.hypot(x - ripple.x, y - ripple.y);
      const band = Math.abs(dist - radius);
      if (band < 34) {
        boost += (1 - age / 1.1) * (1 - band / 34) * 0.9;
      }
    }
    return boost;
  };

  // 同一套星点状态给两张画布共用：星点层画星核，星光层画它照亮的气体。
  const starState = (cluster, star, t) => {
    const unit = Math.min(width, height);
    const drift = Math.sin(t * star.speed + star.phase) * star.amp;
    const driftY = Math.cos(t * star.speed * 0.85 + star.phase) * star.amp * 0.8;
    const wobble = clusterDrift(cluster, t);
    const worldX = (cluster.cx + wobble.x) * width + star.ox * cluster.spread * unit + drift;
    const worldY = (cluster.cy + wobble.y) * height + star.oy * cluster.spread * unit + driftY;
    const p = project(worldX, worldY, star.z);
    let x = p.x;
    let y = p.y;
    let boost = 0;

    // 指针引力：星星被轻轻吸向指针，并绕出一个很小的切线位移
    if (pointer.inside && !camera.dragging) {
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 170 && dist > 0.001) {
        const near = 1 - dist / 170;
        const pull = near * near * 7;
        x -= (dx / dist) * pull;
        y -= (dy / dist) * pull;
        x += (-dy / dist) * pull * 0.55;
        y += (dx / dist) * pull * 0.55;
        boost = near * 0.55;
      }
    }

    boost += shockBoost(x, y);

    // 景深：团后方的星被气体衰减，前方的星更亮更大
    const depth = Math.min(1, Math.max(-1, (star.z - cluster.z) / 50));
    const depthNorm = (depth + 1) / 2;
    const twinkle = 0.86 + Math.sin(t * 0.7 + star.phase * 2.3) * 0.14;
    const alpha =
      Math.min(0.99, (star.flash * 0.9 + boost * 0.45) * twinkle) * (0.55 + 0.45 * depthNorm);
    const baseScale =
      Math.max(1, Math.min(1.9, unit / 420)) * (isDark ? 1 : 1.06) * (0.88 + 0.24 * depthNorm);

    return {
      x,
      y,
      boost,
      alpha,
      color: starColorOf(star.hue),
      core: star.r * baseScale * p.scale,
      depthNorm,
    };
  };

  // 星光层：把每颗星画成柔光，上传给云层着色器，让星照亮周围气体。
  // 这样星不是「浮在云上的贴片」，而是嵌在云里。
  let lastStarLight = 0;
  const drawStarLight = (t) => {
    if (!starLightCtx || !gl) return;
    // 星光变化很慢：按时间降频（质量档越低越少更新）
    const now = performance.now();
    const interval = quality === 2 ? 66 : quality === 1 ? 50 : 33;
    if (now - lastStarLight < interval) return;
    lastStarLight = now;
    const cw = starLightCanvas.width;
    const ch = starLightCanvas.height;
    starLightCtx.clearRect(0, 0, cw, ch);
    starLightCtx.globalCompositeOperation = 'lighter';

    for (const cluster of clusters) {
      for (const star of cluster.stars) {
        const state = starState(cluster, star, t);
        const radius = Math.max(1.5, ((state.core * 5.5) / width) * cw);
        const x = (state.x / width) * cw;
        const y = (state.y / height) * ch;
        const sprite = starSprite(state.color, 'light');
        starLightCtx.globalAlpha = state.alpha * (camera.dragging ? 0.22 : 0.28);
        starLightCtx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, glStarTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, starLightCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  };

  const drawStars = (t, clear = true) => {
    if (clear) ctx.clearRect(0, 0, width, height);
    for (const cluster of clusters) {
      for (const star of cluster.stars) {
        const state = starState(cluster, star, t);
        const { x, y, boost, alpha, color, core } = state;

        const halo = core * 5.4;
        const sprite = starSprite(color, 'star');
        ctx.globalAlpha = alpha * (isDark ? 0.45 : 0.55);
        ctx.drawImage(sprite, x - halo, y - halo, halo * 2, halo * 2);
        ctx.globalAlpha = 1;

        if (quality < 2 && !(camera.dragging && frameEma > 20) && star.flash > 0.9 && boost < 0.15 && state.depthNorm > 0.45) {
          const spike = core * 8;
          ctx.strokeStyle = `rgba(${color}, ${alpha * 0.3})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(x - spike, y);
          ctx.lineTo(x + spike, y);
          ctx.moveTo(x, y - spike);
          ctx.lineTo(x, y + spike);
          ctx.moveTo(x - spike * 0.5, y - spike * 0.5);
          ctx.lineTo(x + spike * 0.5, y + spike * 0.5);
          ctx.moveTo(x - spike * 0.5, y + spike * 0.5);
          ctx.lineTo(x + spike * 0.5, y - spike * 0.5);
          ctx.stroke();
        }

        ctx.fillStyle = `rgba(${color}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, core, 0, Math.PI * 2);
        ctx.fill();

        if (boost > 0.02) {
          ctx.fillStyle = `rgba(${color}, ${boost * 0.55})`;
          ctx.beginPath();
          ctx.arc(x, y, core * 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 触摸点光晕：手指按下/拖动时有一个可感知的反馈
    if (touchGlow) {
      const age = (performance.now() - touchGlow.t0) / 650;
      if (age >= 1) {
        touchGlow = null;
      } else {
        const r = 16 + age * 34;
        const sprite = starSprite(starTint.join(', '), 'light');
        ctx.globalAlpha = (1 - age) * 0.32;
        ctx.drawImage(sprite, touchGlow.x - r, touchGlow.y - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
      }
    }

    // 冲击波环：画在星点之后，让星点从环上「亮起来」
    const now = performance.now();
    for (const ripple of ripples) {
      const age = (now - ripple.t0) / 1000;
      if (age < 0 || age > 1.1) continue;
      const radius = 24 + Math.pow(age, 0.7) * 230;
      const alpha = (1 - age / 1.1) * 0.4;
      ctx.strokeStyle = `rgba(${starTint.join(', ')}, ${alpha})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  // 首帧后检查 WebGL 是否真的画出了东西：部分手机 GPU 会「编译通过但输出全透明」。
  // 空白就切回 2D 回落；正常则标记 ready，隐藏 CSS 静态星云兜底。
  const checkGlOutput = () => {
    if (!gl || glChecked) return;
    glChecked = true;
    try {
      const w = cloudCanvas.width;
      const h = cloudCanvas.height;
      gl.finish();
      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let maxAlpha = 0;
      for (let i = 3; i < pixels.length; i += 16) {
        if (pixels[i] > maxAlpha) maxAlpha = pixels[i];
      }
      if (maxAlpha < 8) {
        // 输出空白：停用 WebGL，改走 Canvas 2D 画法
        gl = null;
        resize();
        draw(performance.now());
      }
    } catch {
      gl = null;
      resize();
      draw(performance.now());
    }
    document.documentElement.dataset.nebulaReady = 'true';
    document.documentElement.dataset.nebulaMode = gl ? 'gl' : '2d';
  };

  const draw = (time) => {
    const t = time / 1000;
    // 相机缓动与闲置呼吸；拖拽中直接跟手，不被缓动拉回
    if (camera.dragging) {
      camera.targetYaw = camera.yaw;
      camera.targetPitch = camera.pitch;
    } else if (Math.abs(camera.vYaw) > 0.0005 || Math.abs(camera.vPitch) > 0.0005) {
      // 松手后的惯性滑行
      camera.yaw += camera.vYaw;
      camera.pitch += camera.vPitch;
      camera.vYaw *= 0.92;
      camera.vPitch *= 0.92;
      camera.yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, camera.yaw));
      camera.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.pitch));
    } else {
      camera.vYaw = 0;
      camera.vPitch = 0;
      camera.yaw += (camera.targetYaw + Math.sin(t * 0.08) * 0.012 - camera.yaw) * 0.07;
      camera.pitch += (camera.targetPitch - camera.pitch) * 0.07;
    }

    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      if (performance.now() - ripples[i].t0 > 1200) ripples.splice(i, 1);
    }

    if (!gl) {
      document.documentElement.dataset.nebulaMode = '2d';
      ctx.clearRect(0, 0, width, height);
      drawEnvelope2D(t);
      drawClouds2D(t);
      drawCores2D(t);
      drawDust2D(t);
      drawStars(t, false);
    } else {
      drawGl(t);
      drawStars(t);
      checkGlOutput();
    }
  };

