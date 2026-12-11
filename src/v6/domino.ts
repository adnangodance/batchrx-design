/* The row of slabs behind "Get started", as a row of dominoes.
   Drag a slab sideways and it tips; past its balance point it falls and takes the rest of
   the row with it. A moment after the row settles, the slabs stand back up.

   The slabs live in the same isometric space the page draws them in at build time:
   slab k stands at x = k * STEP - 9, is THICK deep along x, WIDE along y and grows taller
   with k. Each one turns about the bottom edge on the side it falls towards. */

const C = 0.866;
const U = 30;
const N = 15;
const STEP = 1.25;
const THICK = 0.42;
const WIDE = 2.6;
const HALF = Math.PI / 2;

const GRAVITY = 85; // how hard a tipped slab is pulled over
const DRAG = 0.5; // air: takes a little speed off every second
const PASS = 0.9; // share of its speed a slab hands to the one it hits
const KEEP = 0.72; // share it keeps for itself

type Pt = [number, number];

export class Chain {
  /** +1: the row falls towards the tall end. -1: towards the short end. */
  dir = 1;
  th = new Array<number>(N).fill(0);
  om = new Array<number>(N).fill(0);
  readonly h = Array.from({ length: N }, (_, k) => 0.7 + k * 0.26);
  readonly x0 = Array.from({ length: N }, (_, k) => k * STEP - 9);
  readonly y0 = Array.from({ length: N }, (_, k) => -k * STEP + 9);
  /** the angle past which a slab no longer falls back upright */
  readonly crit = this.h.map((h) => Math.atan(THICK / h) * 0.7);

  /** hinge position along the fall direction */
  private hu(i: number) {
    return this.dir > 0 ? this.x0[i] + THICK : -this.x0[i];
  }

  /** the slab's side view (fall axis, height) at angle a */
  private rect(i: number, a: number): Pt[] {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const hu = this.hu(i);
    const h = this.h[i];
    return [
      [hu, 0],
      [hu + h * s, h * c],
      [hu - THICK * c + h * s, THICK * s + h * c],
      [hu - THICK * c, THICK * s],
    ];
  }

  private hit(i: number, ai: number, j: number, aj: number) {
    const A = this.rect(i, ai);
    const B = this.rect(j, aj);
    for (const a of [ai, aj]) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (const [nx, ny] of [[c, -s], [s, c]]) {
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (const p of A) {
          const d = p[0] * nx + p[1] * ny;
          a0 = Math.min(a0, d);
          a1 = Math.max(a1, d);
        }
        for (const p of B) {
          const d = p[0] * nx + p[1] * ny;
          b0 = Math.min(b0, d);
          b1 = Math.max(b1, d);
        }
        if (a1 - b0 < 1e-4 || b1 - a0 < 1e-4) return false;
      }
    }
    return true;
  }

  /** how far slab i can lean before it rests on the next one (or on the floor) */
  private limit(i: number) {
    const j = i + this.dir;
    if (j < 0 || j >= N || !this.hit(i, HALF, j, this.th[j])) return HALF;
    let lo = 0;
    let hi = HALF;
    for (let n = 0; n < 14; n++) {
      const mid = (lo + hi) / 2;
      if (this.hit(i, mid, j, this.th[j])) hi = mid;
      else lo = mid;
    }
    return lo;
  }

  /** how far slab j has to lean to be clear of slab i behind it */
  private clear(i: number, j: number) {
    if (this.hit(i, this.th[i], j, HALF)) return HALF;
    let lo = this.th[j];
    let hi = HALF;
    for (let n = 0; n < 14; n++) {
      const mid = (lo + hi) / 2;
      if (this.hit(i, this.th[i], j, mid)) lo = mid;
      else hi = mid;
    }
    return hi;
  }

  /** advance by dt seconds; `held` is the slab under the pointer, if any */
  step(dt: number, held = -1) {
    const { th, om, dir } = this;
    for (let i = 0; i < N; i++) {
      if (i === held) continue;
      om[i] += (GRAVITY * Math.sin(th[i] - this.crit[i]) * dt) / Math.sqrt(this.h[i]);
      om[i] *= 1 - DRAG * dt;
      th[i] += om[i] * dt;
      if (th[i] <= 0) {
        th[i] = 0;
        om[i] = 0;
      }
    }
    const first = dir > 0 ? 0 : N - 1;
    // a leaning slab pushes the next one out of its way
    for (let n = 0, i = first; n < N - 1; n++, i += dir) {
      const j = i + dir;
      if (th[i] <= 0 || !this.hit(i, th[i], j, th[j])) continue;
      // it can only shove the next one past its balance point; from there that slab falls
      // under its own weight, and this one waits on it
      const to = Math.min(this.clear(i, j), Math.max(th[j], this.crit[j] + 0.32));
      if (to > th[j]) {
        // a taller slab is heavier, so it picks up less of the turn
        const give = om[i] * PASS * Math.min(1, this.h[i] / this.h[j]);
        if (give > om[j]) {
          om[j] = give;
          if (i !== held) om[i] *= KEEP;
        }
        th[j] = to;
      }
    }
    // and none can lean further than what is in front of it allows
    for (let n = 0, i = first + dir * (N - 1); n < N; n++, i -= dir) {
      const max = this.limit(i);
      if (th[i] > max) {
        th[i] = max;
        if (om[i] > 0) om[i] = 0;
      }
    }
  }

  get moving() {
    return this.om.some((o) => Math.abs(o) > 0.015);
  }
  get fallen() {
    return this.th.some((a) => a > 0.002);
  }

  /** the faces of slab i that can be seen, as screen polygons with a role each */
  faces(i: number) {
    const a = this.th[i];
    const c = Math.cos(a);
    const s = Math.sin(a);
    const d = this.dir;
    const hu = this.hu(i);
    const h = this.h[i];
    const ya = this.y0[i];
    const yb = ya + WIDE;
    const at = (p: number, q: number, y: number): Pt => {
      const x = d * (hu + p * c + q * s);
      const z = -p * s + q * c;
      return [+((x - y) * C * U).toFixed(1), +((x + y) * 0.5 * U - z * U).toFixed(1)];
    };
    const quad = (pts: Pt[]) => pts.map((p) => p.join(',')).join(' ');
    const out: { role: 'face' | 'top' | 'under' | 'side'; pts: string }[] = [];
    // seen from (1, 1, 1): a face shows when its normal points that way
    const seen = (nu: number, nz: number) => d * nu + nz > 1e-4;
    if (seen(c, -s)) out.push({ role: 'face', pts: quad([at(0, 0, ya), at(0, h, ya), at(0, h, yb), at(0, 0, yb)]) });
    if (seen(-c, s)) out.push({ role: 'face', pts: quad([at(-THICK, 0, ya), at(-THICK, h, ya), at(-THICK, h, yb), at(-THICK, 0, yb)]) });
    if (seen(s, c)) out.push({ role: 'top', pts: quad([at(-THICK, h, ya), at(0, h, ya), at(0, h, yb), at(-THICK, h, yb)]) });
    if (seen(-s, -c)) out.push({ role: 'under', pts: quad([at(-THICK, 0, ya), at(0, 0, ya), at(0, 0, yb), at(-THICK, 0, yb)]) });
    out.push({ role: 'side', pts: quad([at(-THICK, 0, yb), at(0, 0, yb), at(0, h, yb), at(-THICK, h, yb)]) });
    return out;
  }
}

export function initDominoes(svg: SVGSVGElement) {
  const groups = [...svg.querySelectorAll<SVGGElement>('g')];
  if (groups.length !== N) return;
  const chain = new Chain();
  const paint = groups.map((g) => {
    const [side, face, top] = [...g.querySelectorAll('polygon')].map((p) => p.getAttribute('fill')!);
    return { side, face, top, under: '#b4c4ac' };
  });
  const draw = () =>
    groups.forEach((g, i) => {
      const polys = g.querySelectorAll('polygon');
      const faces = chain.faces(i);
      polys.forEach((p, n) => {
        const f = faces[n];
        if (!f) return p.setAttribute('points', '');
        p.setAttribute('points', f.pts);
        p.setAttribute('fill', paint[i][f.role]);
        p.setAttribute('data-role', f.role); // the dark theme recolours the faces by role
      });
    });

  let held = -1;
  let raf = 0;
  let last = 0;
  let calm = 0; // seconds the row has been still
  let rising: { from: number[]; t: number; order: number[] } | null = null;
  const GAP = 0.055; // seconds between one slab standing up and the next
  const RISE = 0.6;

  const standUp = () => {
    const order = chain.th.map((_, i) => i).filter((i) => chain.th[i] > 0);
    if (chain.dir < 0) order.reverse();
    rising = { from: [...chain.th], t: 0, order };
    chain.om.fill(0);
  };

  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (rising) {
      rising.t += dt;
      let done = true;
      rising.order.forEach((i, n) => {
        const p = Math.min(1, Math.max(0, (rising!.t - n * GAP) / RISE));
        if (p < 1) done = false;
        // ease out, with a small rock back past upright
        const e = 1 - Math.pow(1 - p, 3);
        chain.th[i] = Math.max(0, rising!.from[i] * (1 - e) + Math.sin(p * Math.PI) * 0.03 * (1 - p));
      });
      if (done) {
        chain.th.fill(0);
        rising = null;
      }
    } else {
      for (let n = 0; n < 4; n++) chain.step(dt / 4, held);
      calm = chain.moving || held >= 0 ? 0 : calm + dt;
    }
    draw();
    if (!rising && held < 0 && calm > 0.3) {
      if (!chain.fallen) return (raf = 0);
      if (calm > 2.4) standUp();
    }
    raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    calm = 0;
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  // ---- pointer: drag a slab sideways to tip it ----
  let startX = 0;
  let moved = 0;
  let prev = { a: 0, t: 0 };
  const unit = () => (svg.getScreenCTM()?.a ?? 1) * C * U; // screen pixels per unit along x

  groups.forEach((g, i) => {
    g.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (rising) return;
      // a row that is lying down stands back up at a touch
      if (chain.fallen && !chain.moving) {
        standUp();
        return wake();
      }
      if (chain.fallen) return;
      held = i;
      startX = e.clientX;
      moved = 0;
      prev = { a: 0, t: performance.now() };
      g.setPointerCapture(e.pointerId);
      svg.classList.add('is-held');
      wake();
    });
    g.addEventListener('pointermove', (e) => {
      if (held !== i) return;
      const dx = e.clientX - startX;
      moved = Math.max(moved, Math.abs(dx));
      const others = chain.th.some((a, n) => n !== i && a > 0.002);
      if (!others && Math.abs(dx) > 2) chain.dir = dx > 0 ? 1 : -1;
      const along = Math.max(0, (dx * chain.dir) / unit());
      const a = Math.asin(Math.min(0.985, along / chain.h[i]));
      const now = performance.now();
      const dt = Math.max(0.008, (now - prev.t) / 1000);
      chain.om[i] = Math.max(-6, Math.min(6, (a - prev.a) / dt));
      chain.th[i] = a;
      prev = { a, t: now };
    });
    const drop = (e: PointerEvent) => {
      if (held !== i) return;
      held = -1;
      svg.classList.remove('is-held');
      if (g.hasPointerCapture(e.pointerId)) g.releasePointerCapture(e.pointerId);
      // a plain click tips the slab towards the tall end
      if (moved < 4 && e.type === 'pointerup') {
        chain.dir = i === N - 1 ? -1 : 1;
        chain.th[i] = chain.crit[i] + 0.06;
        chain.om[i] = 1.6;
      } else if (performance.now() - prev.t > 90) chain.om[i] = 0;
      wake();
    };
    g.addEventListener('pointerup', drop);
    g.addEventListener('pointercancel', drop);
  });
  svg.classList.add('is-live');
}
