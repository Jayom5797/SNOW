import { useEffect, useRef } from "react";

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const randomBetween = (min, max) => min + Math.random() * (max - min);

function pointOnCurve(flight, t) {
  const [fromX, fromY] = flight.from;
  const [bendX, bendY] = flight.bend;
  const [toX, toY] = flight.to;
  const inverse = 1 - t;
  return [
    inverse * inverse * fromX + 2 * inverse * t * bendX + t * t * toX,
    inverse * inverse * fromY + 2 * inverse * t * bendY + t * t * toY,
  ];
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

export default function SkyFlight() {
  const canvasRef = useRef(null);
  const glowRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const root = canvas?.closest("footer, [data-sky]");
    const clouds = root?.querySelector("[data-clouds]");
    const glowCanvas = glowRef.current;
    if (!canvas || !context || !root || !clouds || !glowCanvas) return undefined;

    const glowContext = glowCanvas.getContext("2d");
    if (!glowContext) return undefined;

    glowCanvas.width = 240;
    glowCanvas.height = 240;
    const [red, green, blue] = readColor("--color-core").map(
      (value, index) => (value + readColor("--color-flame")[index]) / 2
    );
    const glowImage = glowContext.createImageData(240, 240);
    for (let y = 0; y < 240; y += 1) {
      for (let x = 0; x < 240; x += 1) {
        const distance = ((x - 120) * 2) ** 2 + ((y - 120) * 2) ** 2;
        const alpha =
          0.85 * Math.exp(-distance / 36) +
          0.26 * Math.exp(-distance / 576) +
          0.09 * Math.exp(-distance / 6084);
        const core = Math.exp(-distance / 14);
        const offset = (240 * y + x) * 4;
        glowImage.data[offset] = red + (255 - red) * core;
        glowImage.data[offset + 1] = green + (255 - green) * core;
        glowImage.data[offset + 2] = blue + (255 - blue) * core;
        glowImage.data[offset + 3] = Math.min(255, 255 * alpha);
      }
    }
    glowContext.putImageData(glowImage, 0, 0);

    const [coreColor, heatColor, emberColor] = [
      "--color-core",
      "--color-heat",
      "--color-ember",
    ].map((name) => readColor(name).join(", "));

    const stars = [];
    const asteroids = [];
    let ratio = 1;
    let width = 0;
    let height = 0;
    let frame = 0;
    let previousTime = 0;
    let starTimer;
    let inView = false;
    let started = false;
    const timers = [];
    const pointer = { x: 0, y: 0, tx: 0, ty: 0, power: 0, target: 0 };

    const surfaceY = () => clouds.offsetTop + 0.46 * clouds.offsetHeight;
    const resize = () => {
      ratio = 1;
      width = canvas.offsetWidth;
      height = canvas.offsetHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    };

    const requestFrame = () => {
      if (!frame) {
        previousTime = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };

    const addStar = (
      x = Math.random() > 0.5
        ? randomBetween(0.04 * width, 0.26 * width)
        : randomBetween(0.74 * width, 0.96 * width),
      y = randomBetween(0.04 * height, 0.6 * surfaceY())
    ) => {
      const angle = Math.random() > 0.2 ? randomBetween(0.08, 0.8) : randomBetween(0.9, 1.25);
      stars.push({
        x,
        y,
        dx: -Math.cos(angle),
        dy: Math.sin(angle),
        speed: randomBetween(140, 300),
        age: 0,
        life: randomBetween(0.9, 2.6),
        peak: randomBetween(0.15, 0.55),
        size: randomBetween(0.8, 1.7),
        glow: randomBetween(0.5, 1),
      });
      requestFrame();
    };

    const addAsteroid = (x, y) => {
      const target = [x + (width / 2 - x) * 0.55 + randomBetween(-140, 140), surfaceY() + randomBetween(12, 36)];
      const bend = [
        (x + target[0]) / 2 + randomBetween(-90, 90),
        Math.min(y, surfaceY()) - randomBetween(70, 150),
      ];
      asteroids.push({
        from: [x, y],
        bend,
        to: target,
        age: 0,
        life: randomBetween(3.6, 4.4),
        size: randomBetween(24, 30),
        roll: randomBetween(-0.4, 0.4),
        trail: [],
      });
      requestFrame();
    };

    const drawStar = (star) => {
      const progress = clamp01(star.age / star.life);
      const envelope =
        progress < star.peak
          ? Math.pow(progress / star.peak, 1.4)
          : Math.pow(clamp01(1 - (progress - star.peak) / (1 - star.peak)), 1.8);
      const alpha =
        envelope * star.glow * Math.min(1, Math.max(0, (surfaceY() - star.y) / 60));
      const distance = star.speed * star.age;
      const x = star.x + star.dx * distance;
      const y = star.y + star.dy * distance;
      const length = Math.min(distance, 50 + 110 * star.size * envelope);
      if (![x, y, length, alpha].every(Number.isFinite)) return;

      const trail = context.createLinearGradient(x, y, x - star.dx * length, y - star.dy * length);
      trail.addColorStop(0, `rgba(${coreColor}, ${alpha})`);
      trail.addColorStop(0.3, `rgba(${heatColor}, ${0.45 * alpha})`);
      trail.addColorStop(1, `rgba(${heatColor}, 0)`);
      context.strokeStyle = trail;
      context.lineWidth = star.size;
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x - star.dx * length, y - star.dy * length);
      context.stroke();

      const glow = context.createRadialGradient(x, y, 0, x, y, 4 + 3 * star.size);
      glow.addColorStop(0, `rgba(${coreColor}, ${alpha})`);
      glow.addColorStop(1, `rgba(${heatColor}, 0)`);
      context.fillStyle = glow;
      context.fillRect(x - 10, y - 10, 20, 20);
    };

    const drawAsteroid = (asteroid) => {
      const progress = 1 - Math.pow(1 - asteroid.age / asteroid.life, 1.7);
      const [x, y] = pointOnCurve(asteroid, progress);
      const [nextX, nextY] = pointOnCurve(asteroid, Math.min(1, progress + 0.01));
      const size = asteroid.size * (1 - 0.9 * Math.pow(progress, 0.8));
      const fade = Math.max(0, (progress - 0.72) / 0.28);
      const alpha = Math.min(1, asteroid.age / 0.25) * (1 - fade);

      asteroid.trail.push([x, y]);
      if (asteroid.trail.length > 46) asteroid.trail.shift();
      context.lineCap = "round";
      asteroid.trail.forEach(([trailX, trailY], index) => {
        if (index === 0) return;
        const [previousX, previousY] = asteroid.trail[index - 1];
        const trailAlpha = (index / asteroid.trail.length) * alpha * 0.35;
        context.strokeStyle = `rgba(${coreColor}, ${trailAlpha})`;
        context.lineWidth = Math.max(0.6, 0.06 * size);
        context.beginPath();
        context.moveTo(previousX, previousY);
        context.lineTo(trailX, trailY);
        context.stroke();
      });

      context.save();
      context.translate(x, y);
      context.rotate(Math.atan2(nextY - y, nextX - x));
      context.scale(size, size * Math.cos(asteroid.roll + 0.35 * Math.sin(2.4 * asteroid.age)));
      context.globalAlpha = alpha;

      const triangle = (points, fill) => {
        context.beginPath();
        points.forEach(([pointX, pointY], index) => {
          if (index === 0) context.moveTo(pointX, pointY);
          else context.lineTo(pointX, pointY);
        });
        context.closePath();
        context.fillStyle = fill;
        context.fill();
      };

      triangle(
        [
          [1, 0],
          [-0.72, 0],
          [-0.84, 0.22],
        ],
        `rgba(${emberColor}, 0.7)`
      );
      triangle(
        [
          [1, 0],
          [-0.72, 0],
          [-1, 0.5],
        ],
        `rgb(${heatColor})`
      );
      triangle(
        [
          [1, 0],
          [-1, -0.62],
          [-0.72, 0],
        ],
        `rgb(${coreColor})`
      );
      context.strokeStyle = `rgba(${emberColor}, 0.45)`;
      context.lineWidth = 0.05;
      context.beginPath();
      context.moveTo(1, 0);
      context.lineTo(-0.72, 0);
      context.stroke();
      context.restore();
      context.globalAlpha = 1;
    };

    function draw(time) {
      if (time - previousTime < 15) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const delta = Math.min(0.05, (time - previousTime) / 1000 || 0.016);
      previousTime = time;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);

      for (const collection of [stars, asteroids]) {
        for (let index = collection.length - 1; index >= 0; index -= 1) {
          collection[index].age += delta;
          if (collection[index].age >= collection[index].life) collection.splice(index, 1);
        }
      }

      stars.forEach(drawStar);
      asteroids.forEach(drawAsteroid);
      pointer.x += (pointer.tx - pointer.x) * 0.18;
      pointer.y += (pointer.ty - pointer.y) * 0.18;
      pointer.power += (pointer.target - pointer.power) * 0.08;
      glowCanvas.style.transform = `translate(${pointer.x - 240}px, ${pointer.y - 240}px)`;
      glowCanvas.style.opacity = pointer.power.toFixed(3);

      const settled =
        Math.abs(pointer.target - pointer.power) < 0.01 &&
        Math.abs(pointer.tx - pointer.x) < 0.3 &&
        Math.abs(pointer.ty - pointer.y) < 0.3;
      frame = stars.length || asteroids.length || !settled ? requestAnimationFrame(draw) : 0;
    }

    const scheduleStars = () => {
      window.clearTimeout(starTimer);
      if (inView) {
        starTimer = window.setTimeout(() => {
          addStar();
          scheduleStars();
        }, randomBetween(900, 2200));
      }
    };

    const onClick = (event) => {
      if (event.target.closest("a, button, input, form")) return;
      const bounds = root.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      if (y < surfaceY()) addStar(x, y);
      else addAsteroid(x, y);
    };

    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);

    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        const wasVisible = inView;
        inView = Boolean(entry?.isIntersecting);
        if (inView && !wasVisible) timers.push(window.setTimeout(() => addStar(), 500));
        scheduleStars();
        if (inView && !started) {
          started = true;
          timers.push(window.setTimeout(() => addAsteroid(0.22 * width, height - 90), 1200));
        }
      },
      { threshold: 0.35 }
    );
    intersectionObserver.observe(clouds);

    const onPointerMove = (event) => {
      const bounds = root.getBoundingClientRect();
      pointer.tx = event.clientX - bounds.left;
      pointer.ty = event.clientY - bounds.top;
      const amount = Math.min(1, Math.max(0, (pointer.ty - surfaceY() + 180) / 160));
      pointer.target = event.pointerType === "mouse" ? amount : 0;
      if (pointer.power < 0.01) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
      }
      requestFrame();
    };
    const onPointerLeave = () => {
      pointer.target = 0;
      requestFrame();
    };

    root.addEventListener("click", onClick);
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerleave", onPointerLeave);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(starTimer);
      timers.forEach((timer) => window.clearTimeout(timer));
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      root.removeEventListener("click", onClick);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[5] size-full"
      />
      <canvas
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 z-[6] opacity-0 [mix-blend-mode:plus-lighter] will-change-transform"
        style={{ width: 480, height: 480 }}
      />
    </>
  );
}
