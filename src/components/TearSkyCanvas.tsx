import { useEffect, useRef } from 'react';
import { HALDEN_ASSETS } from '../data/vetanosSeed';

interface TearSkyCanvasProps {
  mode: 'hero' | 'night';
  onFirstMove?: () => void;
  className?: string;
}

const VERT_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAG_SRC = `
  precision highp float;

  varying vec2 v_uv;

  uniform sampler2D u_sky;
  uniform sampler2D u_under;
  uniform sampler2D u_hand;

  uniform vec2 u_res;
  uniform vec2 u_skySize;
  uniform vec2 u_underSize;
  uniform float u_time;
  uniform float u_open;
  uniform float u_mode;
  uniform vec2 u_ptr;
  uniform vec3 u_live;
  uniform vec4 u_tears[18];

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  float smax(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return max(a, b) + h * h * k * 0.25;
  }

  vec2 coverUV(vec2 uv, float canvasAspect, float texAspect, float zoom) {
    vec2 c = uv - 0.5;
    if (canvasAspect > texAspect) {
      c.y *= texAspect / canvasAspect;
    } else {
      c.x *= canvasAspect / texAspect;
    }
    return c / zoom + 0.5;
  }

  vec4 sampleHand(vec2 uv, float appear) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || appear <= 0.001) {
      return vec4(0.0);
    }
    vec4 h = texture2D(u_hand, uv);
    float wristCorner = smoothstep(0.45, 0.95, uv.x) * smoothstep(0.45, 0.95, uv.y);
    float topWristEdge = smoothstep(0.45, 0.98, uv.y) * smoothstep(0.35, 0.75, uv.x);
    float rightWristEdge = smoothstep(0.45, 0.98, uv.x) * smoothstep(0.35, 0.75, uv.y);
    float wristFade = 1.0 - clamp(max(wristCorner, max(topWristEdge, rightWristEdge)), 0.0, 1.0);
    h.a *= wristFade * appear;
    return h;
  }

  void main() {
    float aspect = u_res.x / max(u_res.y, 1.0);
    vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0);
    float aa = 1.4 / max(u_res.y, 1.0);

    vec2 hc = vec2(0.0, -0.03);
    float field = -1.0;

    if (u_mode < 0.5) {
      if (u_open > 0.0005) {
        vec2 d = p - hc;
        d.x /= 0.86;
        float lowNoise = (fbm3(d * 3.6 + vec2(2.1, 4.7)) * 2.0 - 1.0) * 0.08;
        float openEase = smoothstep(0.0, 0.16, u_open);
        float baseR = 0.235 * u_open;
        field = baseR + lowNoise * clamp(u_open, 0.0, 1.0) - length(d) - mix(0.11, 0.0, openEase);
      }
    } else {
      float splitX = (0.60 - 0.5) * aspect;
      float currentX = mix(0.5 * aspect + 0.36, splitX, u_open);
      float splitNoise = (fbm3(vec2(p.y * 2.3 + 3.4, p.x * 0.9 + 1.2)) * 2.0 - 1.0) * 0.17;
      field = (p.x - (currentX + p.y * 0.085)) + splitNoise;
    }

    if (u_live.z > 0.001) {
      float liveR = mix(-0.078, 0.075, u_live.z);
      float liveField = liveR - length(p - u_live.xy);
      field = smax(field, liveField, 0.045);
    }

    for (int i = 0; i < 18; i++) {
      float anim = u_tears[i].w;
      if (anim > 0.001) {
        float effR = mix(-0.078, u_tears[i].z, anim);
        float tField = effR - length(p - u_tears[i].xy);
        field = smax(field, tField, 0.045);
      }
    }

    float e1 = (vnoise(p * 13.0 + vec2(2.3, 5.1)) * 2.0 - 1.0) * 0.05;
    float e2 = (vnoise(p * 42.0 + vec2(7.8, 1.4)) * 2.0 - 1.0) * 0.022;
    float e3 = (vnoise(p * 120.0 + vec2(3.7, 9.2)) * 2.0 - 1.0) * 0.006;
    float f = field + e1 + e2 + e3;

    float skyAspect = u_skySize.x / max(u_skySize.y, 1.0);
    vec2 skyUV = coverUV(v_uv, aspect, skyAspect, 1.06);
    float drift = sin(u_time * 6.2831853 / 120.0) * 0.012;
    vec2 flow = (vec2(
      vnoise(v_uv * 2.6 + vec2(u_time * 0.022, 0.0)),
      vnoise(v_uv * 2.6 + vec2(5.2, 1.3) - vec2(0.0, u_time * 0.018))
    ) * 2.0 - 1.0) * 0.006;
    skyUV += vec2(drift, 0.0) + flow + u_ptr * 0.006;
    vec3 skyCol = texture2D(u_sky, clamp(skyUV, 0.001, 0.999)).rgb;

    float underAspect = u_underSize.x / max(u_underSize.y, 1.0);
    vec2 underUV = coverUV(v_uv, aspect, underAspect, 1.10);
    underUV -= u_ptr * 0.016;
    vec3 underCol = texture2D(u_under, clamp(underUV, 0.001, 0.999)).rgb;

    float inDist = max(f, 0.0);
    float rimShadow = mix(0.42, 1.0, smoothstep(0.0, 0.075, inDist));
    underCol *= rimShadow;

    float outDist = max(-f, 0.0);
    float coreW = mix(0.007, 0.023, vnoise(p * 26.0 + vec2(11.4, 4.9)));

    float fibre = (vnoise(p * 240.0) * 0.65 + vnoise(p * 520.0) * 0.35) * 2.0 - 1.0;
    vec3 coreCol = vec3(0.984, 0.980, 0.965) + vec3(fibre * 0.028);
    coreCol *= mix(0.84, 1.0, smoothstep(0.0, coreW * 0.38, outDist));

    float lipDist = max(outDist - coreW, 0.0);
    float lipDark = 1.0 - 0.13 * (1.0 - smoothstep(0.0, 0.05, lipDist));
    float lipHi = 0.07 * (1.0 - smoothstep(0.0, 0.007, lipDist));
    vec3 shadedSky = skyCol * lipDark + vec3(lipHi);

    float coreMask = 1.0 - smoothstep(coreW - aa * 1.6, coreW + aa * 1.6, outDist);
    vec3 paperCol = mix(shadedSky, coreCol, coreMask);

    float holeMask = smoothstep(-aa, aa, f);
    vec3 col = mix(paperCol, underCol, holeMask);

    if (u_mode < 0.5) {
      float handAppear = smoothstep(0.5, 1.0, u_open);
      if (handAppear > 0.001) {
        float handDrop = (1.0 - handAppear) * 0.05;
        vec2 handCenter = hc + vec2(0.045, -0.165 + handDrop);
        vec2 huv = (p - handCenter) / 0.5 + 0.5;

        vec2 shBase = huv + vec2(-0.026, 0.032);
        float shA = 0.0;
        shA += sampleHand(shBase, handAppear).a * 0.36;
        shA += sampleHand(shBase + vec2(0.012, 0.008), handAppear).a * 0.16;
        shA += sampleHand(shBase + vec2(-0.012, 0.008), handAppear).a * 0.16;
        shA += sampleHand(shBase + vec2(0.008, -0.012), handAppear).a * 0.16;
        shA += sampleHand(shBase + vec2(-0.008, -0.012), handAppear).a * 0.16;
        col *= 1.0 - shA * 0.42 * (1.0 - holeMask);

        vec4 handCol = sampleHand(huv, handAppear);
        if (handCol.a > 0.001) {
          float insideHandShade = smoothstep(-0.012, 0.016, f);
          float handLight = mix(1.0, 0.62, insideHandShade);
          col = mix(col, handCol.rgb * handLight, handCol.a);
        }
      }
    }

    float grain = (hash(gl_FragCoord.xy + fract(u_time * 17.3) * 1000.0) * 2.0 - 1.0) * 0.009;
    col = clamp(col + grain, 0.0, 1.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const imgCache = new Map<string, Promise<HTMLImageElement>>();

function loadImg(url: string): Promise<HTMLImageElement> {
  const cached = imgCache.get(url);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
  imgCache.set(url, promise);
  return promise;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function openEase(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const inv = 1 - t;
  const quart = 1 - inv * inv * inv * inv;
  const overshoot = Math.sin(t * Math.PI) * 0.048 * Math.pow(t, 1.35);
  return quart + overshoot;
}

export function TearSkyCanvas({ mode, onFirstMove, className = '' }: TearSkyCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const firstMoveRef = useRef(onFirstMove);
  firstMoveRef.current = onFirstMove;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      canvas.style.display = 'none';
      return;
    }

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      canvas.style.display = 'none';
      return;
    }

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      canvas.style.display = 'none';
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const locPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

    const u = {
      sky: gl.getUniformLocation(prog, 'u_sky'),
      under: gl.getUniformLocation(prog, 'u_under'),
      hand: gl.getUniformLocation(prog, 'u_hand'),
      res: gl.getUniformLocation(prog, 'u_res'),
      skySize: gl.getUniformLocation(prog, 'u_skySize'),
      underSize: gl.getUniformLocation(prog, 'u_underSize'),
      time: gl.getUniformLocation(prog, 'u_time'),
      open: gl.getUniformLocation(prog, 'u_open'),
      mode: gl.getUniformLocation(prog, 'u_mode'),
      ptr: gl.getUniformLocation(prog, 'u_ptr'),
      live: gl.getUniformLocation(prog, 'u_live'),
      tears: gl.getUniformLocation(prog, 'u_tears'),
    };

    gl.uniform1i(u.sky, 0);
    gl.uniform1i(u.under, 1);
    gl.uniform1i(u.hand, 2);
    gl.uniform1f(u.mode, mode === 'hero' ? 0.0 : 1.0);

    const createTex = (img: HTMLImageElement) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      return tex;
    };

    const createDummyTex = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 0])
      );
      return tex;
    };

    const MAX_TEARS = 18;
    const tearDuration = mode === 'hero' ? 2.8 : 3.6;
    const tears: Array<{ x: number; y: number; radius: number; duration: number; born: number }> = [];
    const tearFloatData = new Float32Array(MAX_TEARS * 4);

    let disposed = false;
    let ready = false;
    let inView = false;
    let rafId = 0;
    let openStartTime: number | null = null;
    let skySize: [number, number] = [16, 9];
    let underSize: [number, number] = [16, 9];

    let ptrTargetX = 0;
    let ptrTargetY = 0;
    let ptrX = 0;
    let ptrY = 0;

    let liveOver = false;
    let liveX = 0;
    let liveY = 0;
    let liveAnim = 0;
    let lastTearX = 999;
    let lastTearY = 999;
    let movedOnce = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };

    const toAspectCoords = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const nx = (clientX - rect.left) / Math.max(rect.width, 1);
      const ny = 1 - (clientY - rect.top) / Math.max(rect.height, 1);
      const aspect = rect.width / Math.max(rect.height, 1);
      return {
        px: (nx - 0.5) * aspect,
        py: ny - 0.5,
        parX: (nx - 0.5) * 2,
        parY: (ny - 0.5) * 2,
      };
    };

    const addTear = (x: number, y: number, radius: number, duration: number) => {
      const now = performance.now() * 0.001;
      if (tears.length >= MAX_TEARS) tears.shift();
      tears.push({ x, y, radius, duration, born: now });
    };

    const handleMove = (clientX: number, clientY: number) => {
      if (!ready || reducedMotion) return;
      const c = toAspectCoords(clientX, clientY);
      ptrTargetX = c.parX;
      ptrTargetY = c.parY;
      liveX = c.px;
      liveY = c.py;
      liveOver = true;

      if (!movedOnce) {
        movedOnce = true;
        firstMoveRef.current?.();
      }

      const dist = Math.hypot(c.px - lastTearX, c.py - lastTearY);
      if (dist >= 0.055) {
        const r = 0.085 + Math.random() * 0.03;
        addTear(c.px, c.py, r, tearDuration);
        lastTearX = c.px;
        lastTearY = c.py;
      }
    };

    const onPointerMove = (e: PointerEvent) => handleMove(e.clientX, e.clientY);
    const onPointerDown = (e: PointerEvent) => {
      if (!ready || reducedMotion) return;
      const c = toAspectCoords(e.clientX, e.clientY);
      liveX = c.px;
      liveY = c.py;
      liveOver = true;
      lastTearX = c.px;
      lastTearY = c.py;
      if (!movedOnce) {
        movedOnce = true;
        firstMoveRef.current?.();
      }
      addTear(c.px, c.py, 0.17, 4.2);
    };
    const onPointerLeave = () => {
      liveOver = false;
      ptrTargetX = 0;
      ptrTargetY = 0;
      lastTearX = 999;
      lastTearY = 999;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        handleMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onTouchEnd = () => {
      liveOver = false;
      lastTearX = 999;
      lastTearY = 999;
    };

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('touchmove', onTouchMove, { passive: true });
    canvas.addEventListener('touchend', onTouchEnd, { passive: true });

    const renderFrame = (nowMs: number) => {
      if (disposed || !ready) return;
      resize();

      const now = nowMs * 0.001;
      let openVal = 1.0;

      if (!reducedMotion) {
        if (openStartTime === null) {
          openStartTime = now + (mode === 'hero' ? 0.35 : 0.15);
        }
        const elapsed = now - openStartTime;
        openVal = elapsed <= 0 ? 0.0 : openEase(Math.min(elapsed / 1.5, 1.0));

        ptrX += (ptrTargetX - ptrX) * 0.08;
        ptrY += (ptrTargetY - ptrY) * 0.08;
        const liveTarget = liveOver ? 1.0 : 0.0;
        liveAnim += (liveTarget - liveAnim) * (liveOver ? 0.22 : 0.1);
      } else {
        openVal = 1.0;
        ptrX = 0;
        ptrY = 0;
        liveAnim = 0;
      }

      for (let i = tears.length - 1; i >= 0; i--) {
        if (now - tears[i].born >= tears[i].duration) {
          tears.splice(i, 1);
        }
      }

      tearFloatData.fill(0);
      for (let i = 0; i < tears.length && i < MAX_TEARS; i++) {
        const tr = tears[i];
        const uAge = (now - tr.born) / tr.duration;
        const anim =
          uAge < 0.07 ? smoothstep(0.0, 0.07, uAge) : 1.0 - smoothstep(0.07, 1.0, uAge);
        const off = i * 4;
        tearFloatData[off] = tr.x;
        tearFloatData[off + 1] = tr.y;
        tearFloatData[off + 2] = tr.radius;
        tearFloatData[off + 3] = anim;
      }

      gl.uniform2f(u.res, canvas.width, canvas.height);
      gl.uniform2f(u.skySize, skySize[0], skySize[1]);
      gl.uniform2f(u.underSize, underSize[0], underSize[1]);
      gl.uniform1f(u.time, reducedMotion ? 0.0 : now);
      gl.uniform1f(u.open, openVal);
      gl.uniform2f(u.ptr, ptrX, ptrY);
      gl.uniform3f(u.live, liveX, liveY, liveAnim);
      gl.uniform4fv(u.tears, tearFloatData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (!reducedMotion && inView) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        rafId = 0;
      }
    };

    const startLoop = () => {
      if (disposed || !ready) return;
      if (reducedMotion) {
        renderFrame(performance.now());
        return;
      }
      if (!rafId && inView) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? false;
        if (inView) startLoop();
        else stopLoop();
      },
      { threshold: 0.01 }
    );
    io.observe(canvas);

    const onResize = () => {
      if (ready && (reducedMotion || inView)) {
        renderFrame(performance.now());
      }
    };
    window.addEventListener('resize', onResize);

    const underUrl = mode === 'hero' ? HALDEN_ASSETS.painting : HALDEN_ASSETS.nightSky;
    const loaders: Promise<HTMLImageElement>[] = [loadImg(HALDEN_ASSETS.skyFull), loadImg(underUrl)];
    if (mode === 'hero') loaders.push(loadImg(HALDEN_ASSETS.hand));

    Promise.all(loaders)
      .then(([skyImg, underImg, handImg]) => {
        if (disposed) return;
        skySize = [skyImg.naturalWidth || 16, skyImg.naturalHeight || 9];
        underSize = [underImg.naturalWidth || 16, underImg.naturalHeight || 9];

        gl.activeTexture(gl.TEXTURE0);
        createTex(skyImg);

        gl.activeTexture(gl.TEXTURE1);
        createTex(underImg);

        gl.activeTexture(gl.TEXTURE2);
        if (handImg) createTex(handImg);
        else createDummyTex();

        ready = true;
        if (inView || reducedMotion) startLoop();
      })
      .catch(() => {
        if (!disposed) canvas.style.display = 'none';
      });

    return () => {
      disposed = true;
      stopLoop();
      io.disconnect();
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
    };
  }, [mode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`absolute inset-0 w-full h-full block cursor-crosshair touch-pan-y ${className}`}
    />
  );
}
