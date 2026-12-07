import { useEffect, useRef, useState } from "react";

const vertexShader = `#version 300 es
in vec2 position;
out vec2 vUv;
void main() {
  vUv = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragmentShader = `#version 300 es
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
uniform vec3 uWarm;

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
  tone += uWarm * light * 0.07;
  tone = mix(tone, tone * vec3(1.08, 1.02, 0.94), light * 0.35);
  outColor = vec4(tone, 1.0);
}`;

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

function createTexture(gl, image, unit) {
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

function loadImage(source) {
  const image = new window.Image();
  image.src = source;
  return image.decode().then(() => image);
}

function readColor(name) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    const full = hex.length === 3 ? hex.split("").map((char) => char + char).join("") : hex;
    return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16));
  }
  return (value.match(/[\d.]+/g) || [255, 255, 255]).slice(0, 3).map(Number);
}

export default function Clouds() {
  const imageRef = useRef(null);
  const canvasRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    const root = canvas?.closest("[data-sky]");
    const gl = canvas?.getContext("webgl2", {
      antialias: false,
      premultipliedAlpha: false,
    });
    if (!image || !canvas || !root || !gl) return undefined;

    let active = true;
    let frame = 0;
    let visible = false;
    let textures = [];
    let glTextures = [];
    const pointer = { x: 0.5, y: 0.6, power: 0, tx: 0.5, ty: 0.6, target: 0 };

    const program = gl.createProgram();
    gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vertexShader));
    gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fragmentShader));
    gl.linkProgram(program);
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const warm = readColor("--color-flame").map((value) => value / 255);
    gl.uniform3f(gl.getUniformLocation(program, "uWarm"), ...warm);

    const sunLocation = gl.getUniformLocation(program, "uSun");
    const timeLocation = gl.getUniformLocation(program, "uTime");
    let previousTime = 0;

    const resize = () => {
      if (!textures.length) return;
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        window.matchMedia("(pointer: coarse)").matches ? 1 : 1.25
      );
      const width = canvas.offsetWidth;
      const height = canvas.offsetHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);

      const aspect = width / height;
      const imageAspect = textures[0].naturalWidth / textures[0].naturalHeight;
      const scaleX = aspect > imageAspect ? 1 : aspect / imageAspect;
      const scaleY = aspect > imageAspect ? imageAspect / aspect : 1;
      const unit = 1 / 1.06;
      gl.uniform2f(gl.getUniformLocation(program, "uScale"), scaleX * unit, scaleY * unit);
      gl.uniform2f(
        gl.getUniformLocation(program, "uOffset"),
        (1 - scaleX) * 0.5 + 0.5 * scaleX * (1 - unit),
        (1 - scaleY) * 0.7 + 0.5 * scaleY * (1 - unit)
      );
      gl.uniform1f(gl.getUniformLocation(program, "uAspect"), aspect);
    };

    const render = (time) => {
      const moving =
        Math.abs(pointer.tx - pointer.x) + Math.abs(pointer.ty - pointer.y) > 0.002 ||
        Math.abs(pointer.target - pointer.power) > 0.01;
      if (time - previousTime >= (moving ? 15 : 32)) {
        previousTime = time;
        pointer.x += (pointer.tx - pointer.x) * 0.1;
        pointer.y += (pointer.ty - pointer.y) * 0.1;
        pointer.power += (pointer.target - pointer.power) * 0.04;
        gl.uniform3f(sunLocation, pointer.x, pointer.y, pointer.power);
        gl.uniform1f(timeLocation, time / 1000);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      frame = visible ? requestAnimationFrame(render) : 0;
    };

    const onPointerMove = (event) => {
      const bounds = canvas.getBoundingClientRect();
      const inside = event.clientY >= bounds.top && event.clientY <= bounds.bottom;
      pointer.tx = (event.clientX - bounds.left) / bounds.width;
      pointer.ty = (event.clientY - bounds.top) / bounds.height;
      pointer.target = Number(inside);
    };
    const onPointerLeave = () => {
      pointer.target = 0;
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (visible && textures.length && !frame) frame = requestAnimationFrame(render);
    });
    intersectionObserver.observe(canvas);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);

    const load = async () => {
      if (!image.complete) {
        await new Promise((resolve) => image.addEventListener("load", resolve, { once: true }));
      }
      const images = await Promise.all([
        loadImage(image.currentSrc || image.src),
        loadImage("/media/clouds-depth.webp"),
      ]).catch(() => null);
      if (!active || !images) return;
      textures = images;
      gl.uniform1i(gl.getUniformLocation(program, "uImage"), 0);
      gl.uniform1i(gl.getUniformLocation(program, "uDepth"), 1);
      glTextures = [createTexture(gl, images[0], 0), createTexture(gl, images[1], 1)];
      resize();
      setReady(true);
      if (visible && !frame) frame = requestAnimationFrame(render);
    };
    load();

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      glTextures.forEach((texture) => gl.deleteTexture(texture));
    };
  }, []);

  return (
    <div data-clouds="true" className="absolute inset-x-0 bottom-0 h-[48vh] min-h-[300px]">
      <div className="absolute inset-0 [mask-image:linear-gradient(180deg,transparent_12%,black_50%)]">
        <img
          ref={imageRef}
          alt=""
          src="/media/clouds.webp"
          className="scale-[1.06] object-cover object-[50%_70%]"
          style={{
            position: "absolute",
            height: "100%",
            width: "100%",
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            color: "transparent",
          }}
        />
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`absolute inset-0 size-full transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`}
        />
      </div>
    </div>
  );
}
