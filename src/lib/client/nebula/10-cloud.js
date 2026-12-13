  // ---------- WebGL 云层 ----------
  let gl = null;
  let glProgram = null;
  let glBuffer = null;
  let glClusterTex = null;
  let glColorTex = null;
  let glStarTex = null;
  let glRippleTex = null;
  let starLightCanvas = null;
  let starLightCtx = null;
  let glUniforms = null;
  let glScale = 0.5;
  let glChecked = false;
  // 自适应画质：0 高 / 1 中 / 2 低，按帧时间升降
  let quality = 0;
  const qualityScale = [1, 0.85, 0.7];
  document.documentElement.dataset.nebulaQuality = '0';

  const VERT = `attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

  const FRAG = `precision mediump float;

uniform vec2 uRes;
uniform float uTime;
uniform float uTheme;
uniform vec2 uShift;
uniform float uRot;
uniform float uCount;
uniform float uAlpha;
uniform float uSat;
uniform float uBright;
uniform float uNarrow;
uniform vec3 uPointer;
uniform sampler2D uRipples;
uniform sampler2D uClusters;
uniform sampler2D uColors;
uniform sampler2D uStarLight;

float hash21(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(1.7, -2.3);
    a *= 0.5;
  }
  return v;
}

vec2 rot2(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  uv.y = 1.0 - uv.y;
  float aspect = uRes.x / uRes.y;
  // 指针附近的气体轻微吸附/旋涡
  vec2 pd = (uv - uPointer.xy) * vec2(aspect, 1.0);
  float pdist = length(pd);
  float pforce = exp(-pdist * pdist / 0.015) * uPointer.z;
  vec2 uvW = uv + (pd / max(pdist, 0.0001)) * pforce * 0.025;

  vec2 p = (uvW - 0.5) * vec2(aspect, 1.0);
  p = rot2(p, uRot) + uShift;

  vec2 q = p * 3.1 + vec2(uTime * 0.012, -uTime * 0.009);
  float warp = fbm(q * 0.75);
  float n1 = fbm(q + warp * 0.75);
  float n2 = fbm(q * 2.0 + vec2(uTime * 0.006, -uTime * 0.011));
  // 高频细节：让云团内部出现丝状纹理，而不是一块均匀的雾
  float detail = fbm(q * 6.0 + warp * 0.6);

  float dens = 0.0;
  float core = 0.0;
  // 只有最大的团产生主亮核（第 14 槽存核心索引）
  float coreIdx = texture2D(uClusters, vec2(14.5 / 16.0, 0.5)).r * 255.0;

  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float active = step(fi, uCount - 0.5);
    vec4 data = texture2D(uClusters, vec2((fi + 0.5) / 16.0, 0.5));
    vec2 d = (uvW - data.xy) * vec2(aspect, 1.0);
    float r = max(0.02, data.z * (1.0 + sin(uTime * 0.09 + fi * 1.7) * 0.035));
    // 每团拉成不同方向的椭圆，再叠一个偏心子团：像被潮汐/星风拉开的云
    // 每个团的椭圆方向做固定哈希抖动，避免 fi*2.1 的规律序列
    float tilt = fi * 1.7 + fract(fi * 0.6180339) * 4.2;
    vec2 rd = rot2(d, tilt + uTime * 0.008);
    rd.y *= 0.62;
    float g = exp(-dot(rd, rd) / (r * r));
    g *= g;
    vec2 off = vec2(cos(fi * 3.3), sin(fi * 3.3)) * r * 0.5;
    vec2 d2 = d - off;
    float g2 = exp(-dot(d2, d2) / (r * r * 0.35)) * 0.55;
    // 远层：随相机偏移更多的第二层云，形成体积视差
    vec2 dFar = d - uShift * 0.4;
    float gFar = exp(-dot(dFar, dFar) / (r * r * 1.25)) * 0.3;
    g += g2 + gFar;
    float shape = smoothstep(0.34, 0.62, n1 + g * 0.5);
    shape *= 0.38 + detail * 0.96;
    shape *= 1.0 - smoothstep(0.6, 0.8, n2) * 0.35;
    float w = g * shape * data.w * active;
    dens += w;
    float isCore = 1.0 - step(0.5, abs(fi - coreIdx));
    core += exp(-dot(d, d) / (r * r * 0.04)) * data.w * active * isCore;
  }

  // 团与团之间的稀薄介质，避免星云只像几个孤立的圆
  float mist = smoothstep(0.4, 0.82, n1) * 0.05;
  dens += mist;

  // 全局包络：把多个团连成一整片星云（body 存在 cluster 纹理第 15 槽）
  vec4 body = texture2D(uClusters, vec2(15.5 / 16.0, 0.5));
  vec2 bd = (uv - body.xy) * vec2(aspect, 1.0) / max(0.001, body.z * (1.0 + sin(uTime * 0.11) * 0.05));
  dens += exp(-dot(bd, bd)) * smoothstep(0.3, 0.68, n1) * body.w;

  // 四色相由不同频率的噪声分别控制，各占一小片、互相穿插：
  // 蓝/青打底，玫瑰在中频噪声里成片，金色只在高频细节的尖峰里出现。
  // 没有任何一个色相能铺满整片，也不会按到中心的距离形成色带。
  vec3 cBlue = texture2D(uColors, vec2(0.03125, 0.5)).rgb;
  vec3 cGold = texture2D(uColors, vec2(0.09375, 0.5)).rgb;
  vec3 cTeal = texture2D(uColors, vec2(0.15625, 0.5)).rgb;
  vec3 cRose = texture2D(uColors, vec2(0.21875, 0.5)).rgb;
  vec3 cCore = texture2D(uColors, vec2(0.28125, 0.5)).rgb;

  // 一条连续的色相梯度穿过整片星云：蓝 → 青 → 玫瑰。
  // 空间位置给一个很缓的偏移，低频噪声只做轻微扰动，
  // 所以相邻像素的色相总是接近的，不会出现独立色块或碎块拼接。
  // 色相场挂在「星云空间」：p 已经过相机旋转/平移，颜色会跟着星云一起转。
  // 同时让高密度/核心更冷，低密度外缘更暖，颜色不再是屏幕上的固定色带。
  float hot = smoothstep(0.35, 1.5, core);
  float edge = 1.0 - smoothstep(0.05, 0.55, dens);
  float hueT = clamp(
    0.5 +
    p.x * 0.55 +
    p.y * 0.3 +
    (n1 - 0.5) * 0.45 +
    (detail - 0.5) * 0.12 -
    hot * 0.3 +
    edge * 0.14,
    0.0, 1.0
  );
  vec3 col;
  if (hueT < 0.5) {
    col = mix(cBlue, cTeal, smoothstep(0.0, 0.5, hueT));
  } else {
    col = mix(cTeal, cRose, smoothstep(0.5, 1.0, hueT));
  }

  // 金色尘埃：只在高频尖峰出现，面积很小
  col = mix(col, cGold, smoothstep(0.82, 0.94, detail) * 0.16);

  // 中心冷白核：只做很轻的一层，不形成明显的球
  float coreZone = smoothstep(0.6, 1.6, core);
  col = mix(col, cCore, coreZone * (0.3 + 0.12 * uTheme));
  col *= 0.78 + detail * 0.44;
  float alpha = smoothstep(0.03, 0.82, dens);
  // 亮色放缓高频起伏，避免纸上出现粉尘颗粒；暗色保留强对比
  alpha *= mix(0.72 + detail * 0.5, 0.42 + detail * 1.05, uTheme);
  alpha = clamp(alpha + coreZone * 0.03, 0.0, 1.0);

  float lane = smoothstep(0.5, 0.8, n2) * clamp(dens * 3.0, 0.0, 1.0);
  float laneCol = mix(0.1, 0.52, uTheme);
  float laneAlpha = mix(0.4, 0.34, uTheme);
  col *= 1.0 - lane * laneCol;
  alpha *= 1.0 - lane * laneAlpha;
  // 细纤维：用高频细节刻出细丝，避免只剩一大团雾
  float threads = smoothstep(0.52, 0.78, detail);
  col *= 1.0 - threads * 0.24;
  alpha *= 1.0 - threads * 0.1;

  // 星光照亮周围气体：星不是浮在云上的贴片，而是嵌在云里
  vec4 slTex = texture2D(uStarLight, uv);
  float slA = clamp(slTex.a, 0.0, 1.0);
  col += slTex.rgb * slA * (0.2 + uTheme * 0.4) * (0.55 + dens * 0.9);
  alpha += slA * 0.16;

  // 冲击波经过云层时，气体也亮起一圈；最多同时 3 圈
  for (int k = 0; k < 3; k++) {
    vec4 rip = texture2D(uRipples, vec2((float(k) + 0.5) / 4.0, 0.5));
    float ripAge = clamp(rip.z, 0.0, 1.0);
    vec2 rd = (uv - rip.xy) * vec2(aspect, 1.0);
    float ripR = 0.02 + ripAge * 0.55;
    float ring = exp(-pow((length(rd) - ripR) / 0.04, 2.0)) * (1.0 - ripAge) * rip.w;
    col += cCore * ring * 0.35;
    alpha += ring * 0.1;
  }

  // 恒星照亮的那团气体：核心向暖白提亮
  vec3 warm = vec3(1.0, 0.95, 0.88);
  col = mix(col, warm, clamp(core * (uTheme * 0.3 + 0.18), 0.0, 0.65));
  alpha = clamp(alpha + core * 0.1, 0.0, 1.0);

  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, uSat);
  col = clamp(col * uBright, 0.0, 1.0);
  // 细节同时作用在透明度上：纸上的云才有厚薄，不是一层均匀色膜
  alpha *= 0.68 + detail * 0.62;
  // 手机竖屏：标题区云气柔化，保证文字对比；下半屏保持完整
  alpha *= mix(1.0, 0.94 + 0.06 * smoothstep(0.12, 0.3, uv.y), uNarrow);

  // 画布边缘淡出，避免云被裁出一条直边
  float edgeFade =
    smoothstep(0.0, 0.06, uv.x) * smoothstep(0.0, 0.06, 1.0 - uv.x) *
    smoothstep(0.0, 0.06, uv.y) * smoothstep(0.0, 0.06, 1.0 - uv.y);
  alpha *= edgeFade * uAlpha;

  gl_FragColor = vec4(col, alpha);
}`;

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      // 着色器失败时回落 2D；把编译错误留在控制台，便于定位
      console.warn('[nebula] shader compile failed:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const initGl = () => {
    if (cloudCanvas === starCanvas) return false;
    try {
      gl = cloudCanvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      gl = null;
    }
    if (!gl) return false;

    const vs = compile(gl.VERTEX_SHADER, VERT);
    // 手机端少一层 FBM octave：首帧更快，纹理依旧够用
    const fragmentSource = window.innerWidth <= 1024 ? FRAG.replace('i < 4', 'i < 3') : FRAG;
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vs || !fs) {
      gl = null;
      return false;
    }
    glProgram = gl.createProgram();
    gl.attachShader(glProgram, vs);
    gl.attachShader(glProgram, fs);
    gl.linkProgram(glProgram);
    if (!gl.getProgramParameter(glProgram, gl.LINK_STATUS)) {
      console.warn('[nebula] program link failed:', gl.getProgramInfoLog(glProgram));
      gl = null;
      return false;
    }
    gl.useProgram(glProgram);

    glBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, glBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(glProgram, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    glClusterTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glClusterTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16 * 4));

    glColorTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glColorTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16 * 4));

    // 星光纹理：把星点画成一张小图，云层着色器采样它，让星照亮周围气体
    starLightCanvas = document.createElement('canvas');
    starLightCanvas.width = 256;
    starLightCanvas.height = 256;
    starLightCtx = starLightCanvas.getContext('2d');
    glStarTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glStarTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    // 冲击波纹理：4×1，最多同时 3 圈
    glRippleTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glRippleTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16));

    glUniforms = {
      res: gl.getUniformLocation(glProgram, 'uRes'),
      time: gl.getUniformLocation(glProgram, 'uTime'),
      theme: gl.getUniformLocation(glProgram, 'uTheme'),
      shift: gl.getUniformLocation(glProgram, 'uShift'),
      rot: gl.getUniformLocation(glProgram, 'uRot'),
      count: gl.getUniformLocation(glProgram, 'uCount'),
      alpha: gl.getUniformLocation(glProgram, 'uAlpha'),
      sat: gl.getUniformLocation(glProgram, 'uSat'),
      bright: gl.getUniformLocation(glProgram, 'uBright'),
      narrow: gl.getUniformLocation(glProgram, 'uNarrow'),
      pointer: gl.getUniformLocation(glProgram, 'uPointer'),
      ripples: gl.getUniformLocation(glProgram, 'uRipples'),
      clusters: gl.getUniformLocation(glProgram, 'uClusters'),
      colors: gl.getUniformLocation(glProgram, 'uColors'),
      starLight: gl.getUniformLocation(glProgram, 'uStarLight'),
    };

    gl.disable(gl.DEPTH_TEST);
    // 单次全屏三角形，直接写 straight alpha；开混合会把颜色预乘一次
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    uploadGlColors();
    return true;
  };

  const uploadGlColors = () => {
    if (!gl || !glColorTex) return;
    const data = new Uint8Array(16 * 4);
    // 槽位 0-3：核心蓝白 / 青 / 金 / 橙红外缘 —— 着色器按距离采样
    const roles = [palette[1], palette[2], palette[3], palette[4], palette[5]];
    for (let i = 0; i < 16; i += 1) {
      const color = roles[i] || [0, 0, 0];
      data[i * 4] = color[0];
      data[i * 4 + 1] = color[1];
      data[i * 4 + 2] = color[2];
      data[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, glColorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  };

  const drawGl = (t) => {
    if (!gl) return;
    drawStarLight(t);
    const active = Math.min(clusters.length, 12);
    const data = new Uint8Array(16 * 4);
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    // 半径/权重也随宽度连续插值，不再在 1024 处跳变
    const desk = smoothstep(864, 1184, window.innerWidth);
    const mobile = 1 - desk;
    const mobileRadius = isDark ? 0.68 : 0.8;
    const radiusFactor = mobileRadius + (1.3 - mobileRadius) * desk;
    for (let i = 0; i < active; i += 1) {
      const cluster = clusters[i];
      const drift = clusterDrift(cluster, t);
      const p = project((cluster.cx + drift.x) * width, (cluster.cy + drift.y) * height, cluster.z);
      const radius = Math.min(0.62, Math.max(0.03, cluster.spread * radiusFactor * p.scale));
      const mobileWeight = isDark
        ? 0.5 + Math.min(0.5, cluster.count * 0.012)
        : 0.68 + Math.min(0.08, cluster.count * 0.004);
      const desktopWeight = 0.35 + Math.min(0.65, cluster.count * 0.02);
      let weight = desktopWeight + (mobileWeight - desktopWeight) * mobile;
      weight *= 1 + Math.sin(t * 0.08 + cluster.breath) * 0.12;
      // 手机端上半屏的团轻一点，避免压住头像/标题
      const upper = Math.min(1, Math.max(0, (cluster.cy - 0.12) / 0.45));
      weight *= 1 - mobile * 0.08 * (1 - upper);
      data[i * 4] = Math.round((p.x / width) * 255);
      data[i * 4 + 1] = Math.round((p.y / height) * 255);
      data[i * 4 + 2] = Math.round(radius * 255);
      data[i * 4 + 3] = Math.round(Math.min(1, weight) * 255);
      const px = p.x / width;
      const py = p.y / height;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    // 第 14 槽：主亮核索引（按篇数最大的团）
    let coreIndex = 0;
    let coreScore = -1;
    for (let i = 0; i < active; i += 1) {
      const cluster = clusters[i];
      const dist = Math.hypot(cluster.cx - pivotX, cluster.cy - pivotY);
      // 大团优先，但离中心越远分数越低，主亮核不会落在边缘
      const score = cluster.count / (0.18 + dist * 2.5);
      if (score > coreScore) {
        coreScore = score;
        coreIndex = i;
      }
    }
    data[14 * 4] = coreIndex;
    data[14 * 4 + 1] = 0;
    data[14 * 4 + 2] = 0;
    data[14 * 4 + 3] = 255;

    // 第 15 槽：全局包络中心/半径/强度
    const bodyX = (minX + maxX) / 2;
    const bodyY = (minY + maxY) / 2;
    const bodyR = Math.max(0.18, Math.max(maxX - minX, maxY - minY) * 0.62);
    data[15 * 4] = Math.round(bodyX * 255);
    data[15 * 4 + 1] = Math.round(bodyY * 255);
    data[15 * 4 + 2] = Math.round(Math.min(1, bodyR) * 255);
    data[15 * 4 + 3] = Math.round(0.22 * 255);
    gl.bindTexture(gl.TEXTURE_2D, glClusterTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);

    gl.useProgram(glProgram);
    gl.viewport(0, 0, cloudCanvas.width, cloudCanvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(glUniforms.res, cloudCanvas.width, cloudCanvas.height);
    gl.uniform1f(glUniforms.time, t);
    gl.uniform1f(glUniforms.theme, isDark ? 1 : 0);
    gl.uniform2f(glUniforms.shift, camera.yaw * 0.12, -camera.pitch * 0.12);
    gl.uniform1f(glUniforms.rot, camera.yaw * 0.18);
    gl.uniform1f(glUniforms.count, active);
    // 浓度/饱和/顶部柔化都随宽度连续插值
    gl.uniform1f(glUniforms.alpha, isDark ? 0.88 + 0.12 * mobile : 0.62 + 0.33 * mobile);
    gl.uniform1f(glUniforms.sat, isDark ? 1.2 : 1.3 + 0.25 * mobile);
    gl.uniform1f(glUniforms.bright, 1.0);
    gl.uniform1f(glUniforms.narrow, mobile);
    const pointerForce = pointer.inside && !camera.dragging ? 0.65 : 0;
    gl.uniform3f(
      glUniforms.pointer,
      width > 0 ? pointer.x / width : 0.5,
      height > 0 ? pointer.y / height : 0.5,
      pointerForce,
    );
    const rippleData = new Uint8Array(16);
    const latest = ripples.slice(-3);
    for (let k = 0; k < 3; k += 1) {
      const rip = latest[k];
      if (!rip) continue;
      const age = Math.min(1, Math.max(0, (performance.now() - rip.t0) / 1100));
      rippleData[k * 4] = Math.round((rip.x / width) * 255);
      rippleData[k * 4 + 1] = Math.round((rip.y / height) * 255);
      rippleData[k * 4 + 2] = Math.round(age * 255);
      rippleData[k * 4 + 3] = Math.round((1 - age) * 255);
    }
    gl.bindTexture(gl.TEXTURE_2D, glRippleTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rippleData);


    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glClusterTex);
    gl.uniform1i(glUniforms.clusters, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glColorTex);
    gl.uniform1i(glUniforms.colors, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, glStarTex);
    gl.uniform1i(glUniforms.starLight, 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, glRippleTex);
    gl.uniform1i(glUniforms.ripples, 3);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // ---------- 2D 云层回落 ----------
  const drawEnvelope2D = (t) => {
    const cx = pivotX * width;
    const cy = pivotY * height;
    const radius = Math.min(width, height) * (0.42 + Math.sin(t * 0.08) * 0.02);
    if (radius <= 4) return;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    grad.addColorStop(0, `rgba(${palette[1].join(', ')}, ${isDark ? 0.1 : 0.06})`);
    grad.addColorStop(0.55, `rgba(${palette[3].join(', ')}, ${isDark ? 0.045 : 0.03})`);
    grad.addColorStop(1, `rgba(${palette[3].join(', ')}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  };

  // 与 GL 的连续色场对齐：蓝 → 青 → 玫瑰，按团在布局中的位置取色。
  const mixColor = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const colorOf = (cluster, lobeHue) => {
    const t = Math.min(1, Math.max(0, 0.5 +
      (cluster.cx - 0.5) * 0.55 +
      (cluster.cy - 0.5) * 0.3 +
      (lobeHue - 1) * 0.05));
    const col = t < 0.5
      ? mixColor(palette[1], palette[3], t * 2)
      : mixColor(palette[3], palette[4], (t - 0.5) * 2);
    return col.join(', ');
  };

  const drawClouds2D = (t) => {
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    for (const cluster of clusters) {
      const drift = clusterDrift(cluster, t);
      const spreadPx = cluster.spread * Math.min(width, height);
      const strength = Math.min(
        isDark ? 0.38 : 0.24,
        cloudAlpha * (0.72 + Math.min(1.1, cluster.count * 0.03)),
      );
      const lobeCount = window.innerWidth <= 1024 ? 2 : 3;
      for (let l = 0; l < lobeCount; l += 1) {
        const lobe = cluster.lobes[l];
        const ang = lobe.angle + t * 0.014 * lobe.dir + Math.sin(t * 0.11 + lobe.phase) * 0.06;
        const cx = (cluster.cx + drift.x) * width + Math.cos(ang) * spreadPx * lobe.dist;
        const cy = (cluster.cy + drift.y) * height + Math.sin(ang) * spreadPx * lobe.dist * 0.85;
        const edge = Math.min(cx, width - cx, cy, height - cy);
        const radius = Math.min(spreadPx * lobe.size, edge / 1.45);
        if (radius <= 8) continue;
        const breathe = 1 + Math.sin(t * 0.16 + lobe.phase) * 0.08;
        const color = colorOf(cluster, lobe.hue);
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * breathe);
        grad.addColorStop(0, `rgba(${color}, ${strength})`);
        grad.addColorStop(0.32, `rgba(${color}, ${strength * 0.62})`);
        grad.addColorStop(0.62, `rgba(${color}, ${strength * 0.26})`);
        grad.addColorStop(0.85, `rgba(${color}, ${strength * 0.06})`);
        grad.addColorStop(1, `rgba(${color}, 0)`);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(lobe.tilt + ang * 0.35);
        ctx.scale(1.38, 0.82);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, radius * breathe, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const drawCores2D = (t) => {
    // 与 GL 一致：只画一个靠近中心的主核
    let coreIndex = 0;
    let coreScore = -1;
    for (let i = 0; i < clusters.length; i += 1) {
      const cluster = clusters[i];
      const dist = Math.hypot(cluster.cx - pivotX, cluster.cy - pivotY);
      const score = cluster.count / (0.18 + dist * 2.5);
      if (score > coreScore) {
        coreScore = score;
        coreIndex = i;
      }
    }
    for (let i = 0; i < clusters.length; i += 1) {
      const cluster = clusters[i];
      if (i !== coreIndex) continue;
      const drift = clusterDrift(cluster, t);
      const spreadPx = cluster.spread * Math.min(width, height);
      const cx = (cluster.cx + drift.x) * width;
      const cy = (cluster.cy + drift.y) * height;
      const edge = Math.min(cx, width - cx, cy, height - cy);
      const radius = Math.min(spreadPx * 0.5, edge / 1.3);
      if (radius <= 12) continue;
      const breathe = 1 + Math.sin(t * 0.12 + cluster.rot) * 0.06;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * breathe);
      if (isDark) {
        ctx.globalCompositeOperation = 'lighter';
        grad.addColorStop(0, 'rgba(255, 242, 226, 0.18)');
        grad.addColorStop(0.32, 'rgba(255, 228, 206, 0.07)');
        grad.addColorStop(0.7, 'rgba(255, 220, 198, 0.02)');
        grad.addColorStop(1, 'rgba(255, 220, 198, 0)');
      } else {
        ctx.globalCompositeOperation = 'destination-out';
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.16)');
        grad.addColorStop(0.4, 'rgba(0, 0, 0, 0.07)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * breathe, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const drawDust2D = (t) => {
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    for (const cluster of clusters) {
      const drift = clusterDrift(cluster, t);
      const spreadPx = cluster.spread * Math.min(width, height);
      const cx = (cluster.cx + drift.x) * width;
      const cy = (cluster.cy + drift.y) * height;
      const rot = t * 0.01 * cluster.dir + cluster.rot;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      for (const dust of cluster.dust) {
        const dx = dust.ox * spreadPx;
        const dy = dust.oy * spreadPx;
        const x = cx + dx * cos - dy * sin;
        const y = cy + dx * sin + dy * cos;
        const twinkle = 0.7 + Math.sin(t * 0.5 + dust.phase) * 0.3;
        const color = colorOf(cluster, dust.hue);
        ctx.fillStyle = `rgba(${color}, ${dust.alpha * twinkle * (isDark ? 0.8 : 0.7)})`;
        ctx.beginPath();
        ctx.arc(x, y, dust.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  };

