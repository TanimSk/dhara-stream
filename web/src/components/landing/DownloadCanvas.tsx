import { useEffect, useRef } from "react";

import { cx } from "../ui";

/**
 * Backdrop for the download panel: strands of golden light fall from above and bend into one
 * glowing point at the bottom, with bright packets streaming down them, like a download pouring
 * into your computer. The point brightens as packets land.
 * Pauses offscreen and in background tabs; draws one still frame for reduced motion.
 */

type Strand = { x0: number; c1x: number; c2x: number; width: number; alpha: number; teal: boolean };
type Packet = { s: number; t: number; v: number; len: number; bright: number };

const GOLD = "255,179,107";
const WARM = "255,226,190";
const TEAL = "103,183,164";

export default function DownloadCanvas({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const strandsLayer = document.createElement("canvas");
    const sctx = strandsLayer.getContext("2d")!;

    let w = 0, h = 0, dpr = 1, fx = 0, fy = 0;
    let strands: Strand[] = [];
    let packets: Packet[] = [];
    let pulse = 0, raf = 0, last = performance.now(), visible = true, onScreen = true;

    const rand = (a: number, b: number) => a + Math.random() * (b - a);

    /** Point on strand s at t (0 = top, 1 = focal point). */
    function at(st: Strand, t: number): [number, number] {
      const u = 1 - t;
      const y0 = -30, c1y = h * 0.5, c2y = h * 0.8;
      const x = u * u * u * st.x0 + 3 * u * u * t * st.c1x + 3 * u * t * t * st.c2x + t * t * t * fx;
      const y = u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * fy;
      return [x, y];
    }

    function spawn(initial = false): Packet {
      return {
        s: (Math.random() * strands.length) | 0,
        t: initial ? rand(0, 0.95) : rand(-0.25, 0),
        v: rand(0.1, 0.2),
        len: rand(0.05, 0.11),
        bright: Math.random() < 0.18 ? 1 : rand(0.4, 0.7),
      };
    }

    function setup() {
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const c of [canvas, strandsLayer]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fx = w / 2;
      fy = h + 6;

      const n = Math.max(36, Math.min(90, Math.round(w / 13)));
      strands = Array.from({ length: n }, (_, i) => {
        const u = (i / (n - 1)) * 2 - 1; // -1 … 1 across the width
        const spread = Math.sign(u) * Math.pow(Math.abs(u), 0.85);
        const x0 = fx + spread * w * 0.62 + rand(-6, 6);
        return {
          x0,
          c1x: x0 + rand(-10, 10),
          c2x: fx + (x0 - fx) * rand(0.08, 0.22),
          width: rand(0.5, 1.25),
          alpha: rand(0.07, 0.2) * (1 - Math.abs(u) * 0.35),
          teal: Math.random() < 0.16,
        };
      });

      // The strands themselves never move: draw them once per size.
      sctx.clearRect(0, 0, w, h);
      sctx.globalCompositeOperation = "lighter";
      for (const st of strands) {
        const g = sctx.createLinearGradient(0, 0, 0, h);
        const c = st.teal ? TEAL : GOLD;
        g.addColorStop(0, `rgba(${c},0)`);
        g.addColorStop(0.45, `rgba(${c},${st.alpha * 0.6})`);
        g.addColorStop(1, `rgba(${c},${st.alpha * 1.8})`);
        sctx.strokeStyle = g;
        sctx.lineWidth = st.width;
        sctx.beginPath();
        sctx.moveTo(st.x0, -30);
        sctx.bezierCurveTo(st.c1x, h * 0.5, st.c2x, h * 0.8, fx, fy);
        sctx.stroke();
      }

      packets = Array.from({ length: Math.round(n * 0.7) }, () => spawn(true));
    }

    function draw(dt: number) {
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);

      // Warm floor glow under the focal point.
      const floor = ctx.createRadialGradient(fx, fy, 0, fx, fy, Math.max(w, h) * 0.75);
      floor.addColorStop(0, `rgba(${GOLD},${0.2 + pulse * 0.12})`);
      floor.addColorStop(0.35, `rgba(${GOLD},0.05)`);
      floor.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = floor;
      ctx.fillRect(0, 0, w, h);

      ctx.drawImage(strandsLayer, 0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";

      for (const p of packets) {
        // Packets speed up as they fall, like they're being pulled in.
        p.t += dt * p.v * (0.45 + Math.max(0, p.t) * 1.5);
        if (p.t >= 1) {
          pulse = Math.min(1, pulse + 0.05 * p.bright);
          Object.assign(p, spawn());
          continue;
        }
        if (p.t <= 0) continue;
        const st = strands[p.s];
        const tail = Math.max(0, p.t - p.len);
        const [hx, hy] = at(st, p.t);
        const [tx, ty] = at(st, tail);
        const [mx, my] = at(st, (p.t + tail) / 2);
        const c = st.teal ? TEAL : GOLD;
        const fade = Math.min(1, p.t * 4);
        const g = ctx.createLinearGradient(tx, ty, hx, hy);
        g.addColorStop(0, `rgba(${c},0)`);
        g.addColorStop(1, `rgba(${WARM},${0.85 * p.bright * fade})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.1 + p.bright * 0.9;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(mx, my, hx, hy);
        ctx.stroke();
        const r = 2.5 + p.bright * 4;
        const head = ctx.createRadialGradient(hx, hy, 0, hx, hy, r);
        head.addColorStop(0, `rgba(${WARM},${0.9 * p.bright * fade})`);
        head.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = head;
        ctx.fillRect(hx - r, hy - r, r * 2, r * 2);
      }

      // The landing point: a bright core and a thin horizon line.
      const core = ctx.createRadialGradient(fx, fy, 0, fx, fy, 150 + pulse * 40);
      core.addColorStop(0, `rgba(${WARM},${0.55 + pulse * 0.35})`);
      core.addColorStop(0.25, `rgba(${GOLD},${0.22 + pulse * 0.18})`);
      core.addColorStop(1, `rgba(${GOLD},0)`);
      ctx.fillStyle = core;
      ctx.fillRect(fx - 220, fy - 220, 440, 440);
      const line = ctx.createLinearGradient(0, 0, w, 0);
      line.addColorStop(0, `rgba(${GOLD},0)`);
      line.addColorStop(0.5, `rgba(${WARM},${0.5 + pulse * 0.3})`);
      line.addColorStop(1, `rgba(${GOLD},0)`);
      ctx.fillStyle = line;
      ctx.fillRect(w * 0.15, fy - 7, w * 0.7, 1);

      pulse *= Math.pow(0.25, dt);
    }

    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(dt);
      raf = visible && onScreen ? requestAnimationFrame(frame) : 0;
    }

    function resume() {
      if (reduced || raf || !visible || !onScreen) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }

    setup();
    if (reduced) draw(0);
    else resume();

    const ro = new ResizeObserver(() => {
      setup();
      if (reduced) draw(0);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      resume();
    });
    io.observe(canvas);
    const onVis = () => {
      visible = document.visibilityState === "visible";
      resume();
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={ref} className={cx("absolute inset-0 h-full w-full", className)} aria-hidden />;
}
