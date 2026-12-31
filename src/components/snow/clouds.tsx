'use client';

import { useEffect, useRef, useState } from 'react';

const VERTEX_SHADER = `#version 300 es
in vec2 position;
out vec2 vUv;
void main() {
  vUv = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImage;
uniform sampler2D uDepth;
uniform vec2 uScale;
uniform vec2 uOffset;
uniform vec3 uSun;
uniform float uAspect;
uniform float uTime;
uniform vec3 uGlow;

void main() {
  vec2 base = vUv * uScale + uOffset;
  float depth = texture(uDepth, base).r;
  float rise = sin(uTime * 0.7 + base.x * 3.0) * 0.65 + sin(uTime * 0.47 - base.x * 6.0 + 1.7) * 0.35;
  float sway = sin(uTime * 0.3 + base.y * 2.0);
  vec2 shift = vec2(sway * 0.011, rise * 0.028) * smoothstep(0.15, 1.0, depth);
  vec3 tone = texture(uImage, clamp(base + shift, 0.001, 0.999)).rgb;
  float lum = dot(tone, vec3(0.299, 0.587, 0.114));
  vec2 delta = (vUv - uSun.xy) * vec2(uAspect, 1.0);
  float glow = exp(-dot(delta, delta) * 11.0);
  float light = glow * uSun.z * smoothstep(0.1, 0.55, lum) * (0.55 + depth * 0.45);
  tone += uGlow * light * 0.07;
  tone = mix(tone, tone * vec3(0.94, 1.02, 1.1), light * 0.35);
  outColor = vec4(tone, 1.0);
}`;

function createShader(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

function createTexture(gl: WebGL2RenderingContext, image: HTMLImageElement, unit: number) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.src = source;
    image
      .decode()
      .then(() => resolve(image))
      .catch(reject);
  });
}

export function Clouds() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = canvas?.closest('[data-sky]') as HTMLElement | null;
    const gl = canvas?.getContext('webgl2', {
      antialias: false,
      premultipliedAlpha: false,
    });
    if (!canvas || !root || !gl) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    let active = true;
    let frame = 0;
    let visible = true;
    let textures: HTMLImageElement[] = [];
    const glTextures: (WebGLTexture | null)[] = [];
    const pointer = { x: 0.5, y: 0.6, power: 0, tx: 0.5, ty: 0.6, target: 0 };

    const vs = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return undefined;

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3f(gl.getUniformLocation(program, 'uGlow'), 0.55, 0.82, 1);

    const sunLoc = gl.getUniformLocation(program, 'uSun');
    const timeLoc = gl.getUniformLocation(program, 'uTime');
    const scaleLoc = gl.getUniformLocation(program, 'uScale');
    const offsetLoc = gl.getUniformLocation(program, 'uOffset');
    const aspectLoc = gl.getUniformLocation(program, 'uAspect');

    const resize = () => {
      if (!textures.length) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.25);
      const width = canvas.offsetWidth || window.innerWidth;
      const height = canvas.offsetHeight || window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);

      const aspect = width / Math.max(1, height);
      const imageAspect = textures[0].naturalWidth / Math.max(1, textures[0].naturalHeight);
      const scaleX = aspect > imageAspect ? 1 : aspect / imageAspect;
      const scaleY = aspect > imageAspect ? imageAspect / aspect : 1;
      const unit = 1 / 1.06;
      gl.uniform2f(scaleLoc, scaleX * unit, scaleY * unit);
      gl.uniform2f(offsetLoc, (1 - scaleX) * 0.5, (1 - scaleY) * 0.5);
      gl.uniform1f(aspectLoc, aspect);
    };

    const draw = (now: number) => {
      if (!active || !visible) {
        frame = 0;
        return;
      }
      pointer.x += (pointer.tx - pointer.x) * 0.08;
      pointer.y += (pointer.ty - pointer.y) * 0.08;
      pointer.power += (pointer.target - pointer.power) * 0.06;
      gl.uniform3f(sunLoc, pointer.x, pointer.y, pointer.power);
      gl.uniform1f(timeLoc, now * 0.001);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      frame = window.requestAnimationFrame(draw);
    };

    const onMove = (e: PointerEvent) => {
      const rect = root.getBoundingClientRect();
      pointer.tx = (e.clientX - rect.left) / Math.max(1, rect.width);
      pointer.ty = (e.clientY - rect.top) / Math.max(1, rect.height);
      pointer.target = 1;
    };
    const onLeave = () => {
      pointer.target = 0;
    };

    const observer = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
      if (visible && textures.length && !frame) {
        frame = window.requestAnimationFrame(draw);
      }
    });
    observer.observe(root);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    window.addEventListener('resize', resize);

    Promise.all([loadImage('/media/clouds.webp'), loadImage('/media/clouds-depth.webp')])
      .then((loaded) => {
        if (!active) return;
        textures = loaded;
        glTextures.push(createTexture(gl, loaded[0], 0), createTexture(gl, loaded[1], 1));
        gl.uniform1i(gl.getUniformLocation(program, 'uImage'), 0);
        gl.uniform1i(gl.getUniformLocation(program, 'uDepth'), 1);
        resize();
        setReady(true);
        frame = window.requestAnimationFrame(draw);
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', resize);
      glTextures.forEach((t) => t && gl.deleteTexture(t));
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        maskImage: 'linear-gradient(to bottom, black 72%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, black 72%, transparent 100%)',
      }}
    >
      <img
        src="/media/clouds.webp"
        alt=""
        className="h-full w-full object-cover opacity-55"
        style={{
          filter: 'saturate(0.95) brightness(0.75)',
        }}
      />
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${
          ready ? 'opacity-65' : 'opacity-0'
        }`}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 65% 50% at 50% 24%, transparent 0%, rgba(16,16,15,0.45) 65%, #10100f 100%)',
        }}
      />
    </div>
  );
}
