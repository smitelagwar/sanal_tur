import type { MeshBufferData } from "./sofa-geometry";

export type HeroMaterialSlot =
  | "boucle"
  | "piping"
  | "velvet"
  | "marble"
  | "walnut"
  | "oak"
  | "brass"
  | "ceramic"
  | "lampShade"
  | "lampCore"
  | "bookCoverA"
  | "bookCoverB"
  | "bookPages";

export type HeroMeshPart = {
  material: HeroMaterialSlot;
  mesh: MeshBufferData;
};

export type HeroGeometryBundle = {
  parts: HeroMeshPart[];
};

export type HeroCategory =
  | "diningChair"
  | "kitchenChair"
  | "nestingCoffeeTable"
  | "kitchenTable"
  | "pouf"
  | "bedsideLamp"
  | "deskLamp"
  | "coffeeBooks"
  | "consoleBooks"
  | "sculpturalVase";

/**
 * Maps a furniture label (Turkish or English, universal across TourPacks)
 * to a sculpted high-poly hero furniture category, or null if untouched.
 */
export function classifyHeroFurnitureLabel(label: string): HeroCategory | null {
  const s = label.trim().toLocaleLowerCase("tr-TR");
  if (s === "yemek sandalyesi" || s === "dining chair") return "diningChair";
  if (s === "mutfak sandalyesi" || s === "kitchen chair") return "kitchenChair";
  if (s === "sehpa takımı" || s === "coffee table set") return "nestingCoffeeTable";
  if (s === "mutfak masası" || s === "kitchen table") return "kitchenTable";
  if (s === "puf" || s === "pouf" || s === "ottoman") return "pouf";
  if (s === "abajur" || s === "bedside lamp") return "bedsideLamp";
  if (s === "masa lambası" || s === "desk lamp") return "deskLamp";
  if (s === "sehpa kitapları") return "coffeeBooks";
  if (s === "kitaplar") return "consoleBooks";
  if (s === "tv vazosu") return "sculpturalVase";
  return null;
}

class MeshBuilder {
  private pos: number[] = [];
  private uv: number[] = [];
  private ao: number[] = [];
  private idx: number[] = [];

  addVertex(x: number, y: number, z: number, u: number, v: number, aoVal = 1.0): number {
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    this.ao.push(Math.max(0.25, Math.min(1.0, aoVal)));
    return id;
  }

  addTri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  addQuad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  /**
   * Builds a smooth surface of revolution around the Z axis centered at (cx, cy).
   * Profile points are ordered from bottom to top: `[radius, z, ao]`.
   * Optional `ribAmp` + `ribCount` sculpts vertical fluting/pleating smoothly.
   */
  addLathe(opts: {
    cx?: number;
    cy?: number;
    profile: readonly (readonly [number, number, number])[];
    radialSegments: number;
    ribCount?: number;
    ribAmp?: number;
    ribPhase?: number;
    capBottom?: boolean;
    capTop?: boolean;
    uvScaleU?: number;
    uvScaleV?: number;
  }) {
    const cx = opts.cx ?? 0;
    const cy = opts.cy ?? 0;
    const segs = Math.max(8, opts.radialSegments);
    const prof = opts.profile;
    const ribCount = opts.ribCount ?? 0;
    const ribAmp = opts.ribAmp ?? 0;
    const ribPhase = opts.ribPhase ?? 0;
    const uvU = opts.uvScaleU ?? 1;
    const uvV = opts.uvScaleV ?? 1;

    // Cumulative arc-length for distortion-free V coordinates
    const arcLen: number[] = [0];
    for (let j = 1; j < prof.length; j++) {
      const dr = prof[j][0] - prof[j - 1][0];
      const dz = prof[j][1] - prof[j - 1][1];
      arcLen.push(arcLen[j - 1] + Math.hypot(dr, dz));
    }
    const totalArc = Math.max(1e-5, arcLen[arcLen.length - 1]);

    const rings: number[][] = [];
    for (let j = 0; j < prof.length; j++) {
      const [baseR, z, baseAo] = prof[j];
      const vCoord = (arcLen[j] / totalArc) * uvV;
      const ring: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const theta = t * Math.PI * 2;
        let r = baseR;
        let aoVal = baseAo;
        if (ribCount > 0 && ribAmp !== 0 && baseR > 0.005) {
          const wave = Math.cos(theta * ribCount + ribPhase);
          r = Math.max(0.002, baseR + ribAmp * wave);
          aoVal = Math.max(0.32, Math.min(1, baseAo * (0.91 + 0.09 * wave)));
        }
        ring.push(
          this.addVertex(
            cx + Math.cos(theta) * r,
            cy + Math.sin(theta) * r,
            z,
            t * uvU,
            vCoord,
            aoVal,
          ),
        );
      }
      rings.push(ring);
    }

    for (let j = 0; j < prof.length - 1; j++) {
      const r0 = rings[j];
      const r1 = rings[j + 1];
      for (let i = 0; i < segs; i++) {
        // Outward normal: (i -> i+1) CCW around +Z, (j -> j+1) upward +Z
        this.addQuad(r0[i], r0[i + 1], r1[i + 1], r1[i]);
      }
    }

    if (opts.capBottom && prof[0][0] > 0.002) {
      const [rB, zB, aoB] = prof[0];
      const center = this.addVertex(cx, cy, zB, 0.5, 0.5, aoB * 0.72);
      const capRing: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const theta = (i / segs) * Math.PI * 2;
        capRing.push(
          this.addVertex(
            cx + Math.cos(theta) * rB,
            cy + Math.sin(theta) * rB,
            zB,
            0.5 + 0.5 * Math.cos(theta),
            0.5 + 0.5 * Math.sin(theta),
            aoB * 0.85,
          ),
        );
      }
      for (let i = 0; i < segs; i++) {
        this.addTri(center, capRing[i + 1], capRing[i]);
      }
    }

    if (opts.capTop && prof[prof.length - 1][0] > 0.002) {
      const [rT, zT, aoT] = prof[prof.length - 1];
      const center = this.addVertex(cx, cy, zT, 0.5, 0.5, aoT);
      const capRing: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const theta = (i / segs) * Math.PI * 2;
        capRing.push(
          this.addVertex(
            cx + Math.cos(theta) * rT,
            cy + Math.sin(theta) * rT,
            zT,
            0.5 + 0.5 * Math.cos(theta),
            0.5 + 0.5 * Math.sin(theta),
            aoT,
          ),
        );
      }
      for (let i = 0; i < segs; i++) {
        this.addTri(center, capRing[i], capRing[i + 1]);
      }
    }
  }

  /**
   * Builds a smooth tapered circular strut / leg from point A to point B.
   */
  addTubeSegment(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    rA: number,
    rB: number,
    segs = 14,
    aoA = 0.72,
    aoB = 0.94,
    capEnds = true,
  ) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) return;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;

    // Pick stable perpendicular basis (uAxis, vAxis)
    const refX = Math.abs(tz) < 0.9 ? 0 : 1;
    const refY = 0;
    const refZ = Math.abs(tz) < 0.9 ? 1 : 0;
    // u = normalize(cross(ref, t))
    let ux = refY * tz - refZ * ty;
    let uy = refZ * tx - refX * tz;
    let uz = refX * ty - refY * tx;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
    // v = cross(t, u)
    const vx = ty * uz - tz * uy;
    const vy = tz * ux - tx * uz;
    const vz = tx * uy - ty * ux;

    const ringA: number[] = [];
    const ringB: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const th = f * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const nx = ux * c + vx * s;
      const ny = uy * c + vy * s;
      const nz = uz * c + vz * s;
      ringA.push(this.addVertex(a[0] + nx * rA, a[1] + ny * rA, a[2] + nz * rA, f, 0, aoA));
      ringB.push(this.addVertex(b[0] + nx * rB, b[1] + ny * rB, b[2] + nz * rB, f, len * 3, aoB));
    }

    for (let i = 0; i < segs; i++) {
      this.addQuad(ringA[i], ringA[i + 1], ringB[i + 1], ringB[i]);
    }

    if (capEnds) {
      const cA = this.addVertex(a[0], a[1], a[2], 0.5, 0.5, aoA * 0.8);
      const cB = this.addVertex(b[0], b[1], b[2], 0.5, 0.5, aoB);
      for (let i = 0; i < segs; i++) {
        this.addTri(cA, ringA[i + 1], ringA[i]);
        this.addTri(cB, ringB[i], ringB[i + 1]);
      }
    }
  }

  /**
   * Sweeps a smooth circular tube along a 3D polyline (for curved chair frames & lamp stems).
   */
  addSweptTube(
    points: readonly (readonly [number, number, number])[],
    radius: number,
    segs = 12,
    aoVal = 0.92,
    closed = false,
  ) {
    if (points.length < 2) return;
    const n = points.length;
    const rings: number[][] = [];
    let prevU: [number, number, number] | null = null;
    let distAcc = 0;

    for (let p = 0; p < n; p++) {
      const prev = points[p === 0 ? (closed ? n - 1 : 0) : p - 1];
      const next = points[p === n - 1 ? (closed ? 0 : n - 1) : p + 1];
      let tx = next[0] - prev[0];
      let ty = next[1] - prev[1];
      let tz = next[2] - prev[2];
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      if (p > 0) {
        distAcc += Math.hypot(
          points[p][0] - points[p - 1][0],
          points[p][1] - points[p - 1][1],
          points[p][2] - points[p - 1][2],
        );
      }

      let ux: number;
      let uy: number;
      let uz: number;
      if (!prevU) {
        const refX = Math.abs(tz) < 0.85 ? 0 : 1;
        const refY = 0;
        const refZ = Math.abs(tz) < 0.85 ? 1 : 0;
        ux = refY * tz - refZ * ty;
        uy = refZ * tx - refX * tz;
        uz = refX * ty - refY * tx;
      } else {
        // Parallel transport previous frame normal to avoid twisting
        const dot = prevU[0] * tx + prevU[1] * ty + prevU[2] * tz;
        ux = prevU[0] - dot * tx;
        uy = prevU[1] - dot * ty;
        uz = prevU[2] - dot * tz;
      }
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;
      prevU = [ux, uy, uz];

      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;

      const ring: number[] = [];
      const pt = points[p];
      for (let i = 0; i <= segs; i++) {
        const f = i / segs;
        const th = f * Math.PI * 2;
        const c = Math.cos(th);
        const s = Math.sin(th);
        ring.push(
          this.addVertex(
            pt[0] + (ux * c + vx * s) * radius,
            pt[1] + (uy * c + vy * s) * radius,
            pt[2] + (uz * c + vz * s) * radius,
            f,
            distAcc * 4,
            aoVal,
          ),
        );
      }
      rings.push(ring);
    }

    const segCount = closed ? n : n - 1;
    for (let p = 0; p < segCount; p++) {
      const r0 = rings[p];
      const r1 = rings[(p + 1) % n];
      for (let i = 0; i < segs; i++) {
        this.addQuad(r0[i], r0[i + 1], r1[i + 1], r1[i]);
      }
    }
  }

  /**
   * Builds a smooth bullnose-beveled rounded rectangle slab (tabletops, hardcover books, aprons).
   * Exact height is `[zMin, zMax]`. Optional `rotZ` rotates around (cx, cy).
   */
  addRoundedSlab(opts: {
    cx?: number;
    cy?: number;
    width: number;
    depth: number;
    zMin: number;
    zMax: number;
    cornerRadius: number;
    bevel: number;
    cornerSegs?: number;
    bevelSegs?: number;
    crown?: number;
    rotZ?: number;
    aoBottom?: number;
    aoTop?: number;
  }) {
    const cx = opts.cx ?? 0;
    const cy = opts.cy ?? 0;
    const hw = opts.width * 0.5;
    const hd = opts.depth * 0.5;
    const cr = Math.min(opts.cornerRadius, hw * 0.92, hd * 0.92);
    const h = Math.max(0.004, opts.zMax - opts.zMin);
    const bev = Math.min(opts.bevel, h * 0.46, cr * 0.8);
    const cSegs = Math.max(3, opts.cornerSegs ?? 7);
    const bSegs = Math.max(2, opts.bevelSegs ?? 4);
    const crown = opts.crown ?? 0;
    const rot = opts.rotZ ?? 0;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const aoB = opts.aoBottom ?? 0.66;
    const aoT = opts.aoTop ?? 1.0;

    // Generate 2D perimeter unit-inset loop around rounded rectangle (CCW)
    const perimeter: [number, number, number, number][] = []; // [x, y, nx, ny]
    const corners: [number, number, number][] = [
      [hw - cr, hd - cr, 0],
      [-(hw - cr), hd - cr, Math.PI * 0.5],
      [-(hw - cr), -(hd - cr), Math.PI],
      [hw - cr, -(hd - cr), Math.PI * 1.5],
    ];
    for (let c = 0; c < 4; c++) {
      const [ox, oy, a0] = corners[c];
      for (let s = 0; s <= cSegs; s++) {
        const a = a0 + (s / cSegs) * (Math.PI * 0.5);
        const nx = Math.cos(a);
        const ny = Math.sin(a);
        perimeter.push([ox + nx * cr, oy + ny * cr, nx, ny]);
      }
    }
    const perimLen = perimeter.length;

    // Build vertical bevel rings from zMin to zMax
    const zLevels: [number, number, number][] = []; // [inset, z, ao]
    for (let k = 0; k <= bSegs; k++) {
      const t = k / bSegs;
      const a = -Math.PI * 0.5 + t * Math.PI * 0.5; // -90deg -> 0deg
      zLevels.push([
        bev * (1 - Math.cos(a)),
        opts.zMin + bev + Math.sin(a) * bev,
        aoB + (0.86 - aoB) * t,
      ]);
    }
    for (let k = 0; k <= bSegs; k++) {
      const t = k / bSegs;
      const a = t * Math.PI * 0.5; // 0deg -> +90deg
      zLevels.push([
        bev * (1 - Math.cos(a)),
        opts.zMax - bev + Math.sin(a) * bev,
        0.86 + (aoT - 0.86) * t,
      ]);
    }

    const xform = (lx: number, ly: number): [number, number] => [
      cx + lx * cosR - ly * sinR,
      cy + lx * sinR + ly * cosR,
    ];

    const rings: number[][] = [];
    for (let j = 0; j < zLevels.length; j++) {
      const [inset, z, aoVal] = zLevels[j];
      const vCoord = (z - opts.zMin) / h;
      const ring: number[] = [];
      for (let i = 0; i <= perimLen; i++) {
        const [px, py, nx, ny] = perimeter[i % perimLen];
        const lx = px - nx * inset;
        const ly = py - ny * inset;
        const [wx, wy] = xform(lx, ly);
        ring.push(this.addVertex(wx, wy, z, (i / perimLen) * 2.5, vCoord, aoVal));
      }
      rings.push(ring);
    }

    for (let j = 0; j < zLevels.length - 1; j++) {
      const r0 = rings[j];
      const r1 = rings[j + 1];
      for (let i = 0; i < perimLen; i++) {
        this.addQuad(r0[i], r0[i + 1], r1[i + 1], r1[i]);
      }
    }

    // Bottom cap (flat)
    const botCenter = this.addVertex(cx, cy, opts.zMin, 0.5, 0.5, aoB * 0.78);
    const botCap: number[] = [];
    for (let i = 0; i <= perimLen; i++) {
      const [px, py, nx, ny] = perimeter[i % perimLen];
      const lx = px - nx * bev;
      const ly = py - ny * bev;
      const [wx, wy] = xform(lx, ly);
      botCap.push(
        this.addVertex(wx, wy, opts.zMin, lx / opts.width + 0.5, ly / opts.depth + 0.5, aoB),
      );
    }
    for (let i = 0; i < perimLen; i++) {
      this.addTri(botCenter, botCap[i + 1], botCap[i]);
    }

    // Top cap (supports gentle cushion crown via concentric ring!)
    const topMidRing: number[] = [];
    const topOuterRing: number[] = [];
    const topCenter = this.addVertex(cx, cy, opts.zMax + crown, 0.5, 0.5, aoT);
    for (let i = 0; i <= perimLen; i++) {
      const [px, py, nx, ny] = perimeter[i % perimLen];
      const lx = px - nx * bev;
      const ly = py - ny * bev;
      const [wx, wy] = xform(lx, ly);
      topOuterRing.push(
        this.addVertex(wx, wy, opts.zMax, lx / opts.width + 0.5, ly / opts.depth + 0.5, aoT),
      );
      const mx = lx * 0.55;
      const my = ly * 0.55;
      const [wmx, wmy] = xform(mx, my);
      topMidRing.push(
        this.addVertex(
          wmx,
          wmy,
          opts.zMax + crown * 0.78,
          mx / opts.width + 0.5,
          my / opts.depth + 0.5,
          aoT,
        ),
      );
    }
    for (let i = 0; i < perimLen; i++) {
      this.addQuad(topOuterRing[i], topOuterRing[i + 1], topMidRing[i + 1], topMidRing[i]);
      this.addTri(topCenter, topMidRing[i], topMidRing[i + 1]);
    }
  }

  /**
   * Builds a smooth curved upholstered barrel-chair backrest crescent (+Y is front, -Y is back).
   */
  addCurvedBackrest(opts: {
    width: number;
    depth: number;
    zBottom: number;
    zTop: number;
    thickness: number;
    arcSpanRad: number;
    uSegs?: number;
    vSegs?: number;
  }) {
    const uSegs = opts.uSegs ?? 24;
    const vSegs = opts.vSegs ?? 10;
    const halfSpan = opts.arcSpanRad * 0.5;
    const rx = opts.width * 0.48;
    const ry = opts.depth * 0.46;
    const centerY = opts.depth * 0.04;
    const h = opts.zTop - opts.zBottom;
    const halfT = opts.thickness * 0.5;

    // Closed cross-section ellipse around the curved backrest shell:
    // we sweep (u = along arc, s = around cushion cross-section 0..2PI)
    const crossSegs = vSegs * 2;
    const rings: number[][] = [];

    for (let iu = 0; iu <= uSegs; iu++) {
      const fu = iu / uSegs; // 0..1 from left armrest tip -> center back -> right armrest tip
      const angle = -Math.PI * 0.5 - halfSpan + fu * opts.arcSpanRad; // centered at -Y (back)
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      // Taper gently toward the armrest tips (wrap-around lounge feel!)
      const tipFade = Math.sin(fu * Math.PI);
      const endSoft = Math.pow(Math.max(0.08, tipFade), 0.34);
      const localZBot = opts.zBottom + (1 - endSoft) * h * 0.16;
      const localZTop = opts.zTop - (1 - endSoft) * h * 0.24;
      const midZ = (localZBot + localZTop) * 0.5;
      const halfH = Math.max(0.03, (localZTop - localZBot) * 0.5);
      const localT = halfT * (0.68 + 0.32 * endSoft);

      // Outward radial unit vector on the ellipse
      const rawNx = cosA / rx;
      const rawNy = sinA / ry;
      const nLen = Math.hypot(rawNx, rawNy) || 1;
      const rnx = rawNx / nLen;
      const rny = rawNy / nLen;

      // Subtle lumbar rake (tilts gently backward at top)
      const baseX = cosA * rx;
      const baseY = centerY + sinA * ry;

      const ring: number[] = [];
      for (let iv = 0; iv <= crossSegs; iv++) {
        const fv = iv / crossSegs;
        const phi = fv * Math.PI * 2;
        // Superellipse plump cross-section (soft rounded crown, never sharp box)
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        const sCos = Math.sign(cosP) * Math.pow(Math.abs(cosP), 0.72);
        const sSin = Math.sign(sinP) * Math.pow(Math.abs(sinP), 0.76);

        const dz = sSin * halfH;
        const rake = ((dz + halfH) / Math.max(0.01, halfH * 2)) * 0.038;
        const radialOffset = sCos * localT + rake;

        // Subtle vertical stitching channels on inner lumbar face
        const innerMask = Math.max(0, -cosP);
        const channel = Math.sin(fu * Math.PI * 5) * 0.004 * innerMask * endSoft;

        const px = baseX + rnx * (radialOffset + channel);
        const py = baseY + rny * (radialOffset + channel);
        const pz = midZ + dz;

        const aoVal =
          0.66 +
          0.34 * ((pz - opts.zBottom) / Math.max(0.01, h)) * (0.86 + 0.14 * Math.max(0, cosP));

        ring.push(this.addVertex(px, py, pz, fu * 2.2, fv * 1.4, aoVal));
      }
      rings.push(ring);
    }

    for (let iu = 0; iu < uSegs; iu++) {
      const r0 = rings[iu];
      const r1 = rings[iu + 1];
      for (let iv = 0; iv < crossSegs; iv++) {
        this.addQuad(r0[iv], r0[iv + 1], r1[iv + 1], r1[iv]);
      }
    }

    // Soft rounded end-caps at both tips of the curved backrest
    for (const endIdx of [0, uSegs]) {
      const rEnd = rings[endIdx];
      let mx = 0;
      let my = 0;
      let mz = 0;
      for (let iv = 0; iv < crossSegs; iv++) {
        const vi = rEnd[iv] * 3;
        mx += this.pos[vi];
        my += this.pos[vi + 1];
        mz += this.pos[vi + 2];
      }
      mx /= crossSegs;
      my /= crossSegs;
      mz /= crossSegs;
      const center = this.addVertex(mx, my, mz, endIdx === 0 ? 0 : 1, 0.5, 0.88);
      for (let iv = 0; iv < crossSegs; iv++) {
        if (endIdx === 0) {
          this.addTri(center, rEnd[iv + 1], rEnd[iv]);
        } else {
          this.addTri(center, rEnd[iv], rEnd[iv + 1]);
        }
      }
    }
  }

  build(): MeshBufferData {
    const vCount = this.pos.length / 3;
    const positions = new Float32Array(this.pos);
    const uvs = new Float32Array(this.uv);
    const ao = new Float32Array(this.ao);
    const indices = new Uint32Array(this.idx);
    const normals = new Float32Array(vCount * 3);

    // Area-weighted smooth vertex normals
    for (let i = 0; i < indices.length; i += 3) {
      const ia = indices[i] * 3;
      const ib = indices[i + 1] * 3;
      const ic = indices[i + 2] * 3;
      const abx = positions[ib] - positions[ia];
      const aby = positions[ib + 1] - positions[ia + 1];
      const abz = positions[ib + 2] - positions[ia + 2];
      const acx = positions[ic] - positions[ia];
      const acy = positions[ic + 1] - positions[ia + 1];
      const acz = positions[ic + 2] - positions[ia + 2];
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;

      normals[ia] += nx;
      normals[ia + 1] += ny;
      normals[ia + 2] += nz;
      normals[ib] += nx;
      normals[ib + 1] += ny;
      normals[ib + 2] += nz;
      normals[ic] += nx;
      normals[ic + 1] += ny;
      normals[ic + 2] += nz;
    }

    for (let v = 0; v < vCount; v++) {
      const o = v * 3;
      const len = Math.hypot(normals[o], normals[o + 1], normals[o + 2]);
      if (len > 1e-8) {
        normals[o] /= len;
        normals[o + 1] /= len;
        normals[o + 2] /= len;
      } else {
        normals[o + 2] = 1;
      }
    }

    return { positions, normals, uvs, ao, indices };
  }
}

/**
 * 1. Sculpted Italian Curved Barrel-Back Dining / Kitchen Chair (facing +Y, z in [0..height]).
 */
export function buildSculptedChairBundle(params: {
  width: number;
  depth: number;
  height: number;
  style: "dining" | "kitchen";
}): HeroGeometryBundle {
  const w = Math.max(0.42, params.width);
  const d = Math.max(0.44, params.depth);
  const h = Math.max(0.68, params.height);
  const isDining = params.style === "dining";

  const seatTop = h * (isDining ? 0.57 : 0.61);
  const seatThick = 0.088;
  const seatBot = seatTop - seatThick;

  const boucle = new MeshBuilder();
  const piping = new MeshBuilder();
  const frameMat: HeroMaterialSlot = isDining ? "brass" : "walnut";
  const frame = new MeshBuilder();
  const brassAccents = new MeshBuilder();

  // Plump rounded Italian bouclé seat cushion with subtle ergonomic crown
  boucle.addRoundedSlab({
    cx: 0,
    cy: d * 0.03,
    width: w * 0.88,
    depth: d * 0.84,
    zMin: seatBot,
    zMax: seatTop - 0.014,
    cornerRadius: Math.min(w, d) * 0.24,
    bevel: 0.028,
    cornerSegs: 7,
    bevelSegs: 4,
    crown: 0.016,
    aoBottom: 0.56,
    aoTop: 1.0,
  });

  // Tailored French-seam perimeter piping ring around seat edge
  const pipePts: [number, number, number][] = [];
  const pSegs = 32;
  const pw = w * 0.435;
  const pd = d * 0.415;
  for (let i = 0; i < pSegs; i++) {
    const th = (i / pSegs) * Math.PI * 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const sx = Math.sign(c) * Math.pow(Math.abs(c), 0.68) * pw;
    const sy = d * 0.03 + Math.sign(s) * Math.pow(Math.abs(s), 0.68) * pd;
    pipePts.push([sx, sy, seatTop - 0.018]);
  }
  piping.addSweptTube(pipePts, 0.0065, 8, 0.94, true);

  // Curved wraparound cushioned barrel backrest
  boucle.addCurvedBackrest({
    width: w * 0.95,
    depth: d * 0.90,
    zBottom: seatTop - 0.02,
    zTop: h,
    thickness: isDining ? 0.072 : 0.064,
    arcSpanRad: isDining ? Math.PI * 1.12 : Math.PI * 0.96,
    uSegs: 24,
    vSegs: 8,
  });

  // Four gracefully splayed tubular legs
  const legSpreadX = w * 0.38;
  const legSpreadY = d * 0.36;
  const topInset = 0.84;
  const legRBot = isDining ? 0.011 : 0.013;
  const legRTop = isDining ? 0.014 : 0.018;
  const legCoords: [number, number][] = [
    [-legSpreadX, legSpreadY],
    [legSpreadX, legSpreadY],
    [-legSpreadX, -legSpreadY],
    [legSpreadX, -legSpreadY],
  ];

  for (const [bx, by] of legCoords) {
    const tx = bx * topInset;
    const ty = by * topInset + d * 0.02;
    const footSplitZ = 0.055;
    const fx = bx + (tx - bx) * (footSplitZ / Math.max(0.1, seatBot));
    const fy = by + (ty - by) * (footSplitZ / Math.max(0.1, seatBot));

    if (isDining) {
      // Full satin brushed-brass tubular legs
      frame.addTubeSegment([bx, by, 0], [tx, ty, seatBot + 0.015], legRBot, legRTop, 12, 0.66, 0.94);
    } else {
      // Tapered smoked-walnut legs with spun brass ankle ferrules
      brassAccents.addTubeSegment([bx, by, 0], [fx, fy, footSplitZ], legRBot, legRBot * 1.12, 10, 0.65, 0.90);
      frame.addTubeSegment([fx, fy, footSplitZ], [tx, ty, seatBot + 0.015], legRBot * 1.12, legRTop, 12, 0.78, 0.94);
    }
  }

  // Architectural under-seat cross-frame / dining U-runner + sculptural brass back-support halo
  const crossZ = seatBot - 0.012;
  frame.addTubeSegment([-legSpreadX * topInset, legSpreadY * topInset, crossZ], [legSpreadX * topInset, -legSpreadY * topInset, crossZ], 0.011, 0.011, 10, 0.72, 0.72, false);
  frame.addTubeSegment([legSpreadX * topInset, legSpreadY * topInset, crossZ], [-legSpreadX * topInset, -legSpreadY * topInset, crossZ], 0.011, 0.011, 10, 0.72, 0.72, false);

  if (isDining) {
    // Sleek designer brass outer backrest bar + bottom sled connector (elevates iconic dining look!)
    const backHaloPts: [number, number, number][] = [];
    const backSpan = Math.PI * 1.06;
    const haloZ = seatTop + (h - seatTop) * 0.42;
    for (let i = 0; i <= 18; i++) {
      const a = -Math.PI * 0.5 - backSpan * 0.5 + (i / 18) * backSpan;
      backHaloPts.push([
        Math.cos(a) * w * 0.485,
        d * 0.04 + Math.sin(a) * d * 0.455,
        haloZ,
      ]);
    }
    frame.addSweptTube(backHaloPts, 0.011, 10, 0.95, false);

    // Subtle brass vertical uprights tying outer halo down into rear legs
    for (const side of [-1, 1]) {
      const ang = -Math.PI * 0.5 + side * backSpan * 0.34;
      const hx = Math.cos(ang) * w * 0.48;
      const hy = d * 0.04 + Math.sin(ang) * d * 0.45;
      frame.addTubeSegment([side * legSpreadX * 0.88, -legSpreadY * 0.88, seatBot], [hx, hy, haloZ], 0.010, 0.010, 10, 0.82, 0.95);
    }

    // Sleek brass sled base bar connecting left/right front-to-back legs at floor level
    frame.addTubeSegment([-legSpreadX, legSpreadY, 0.012], [-legSpreadX, -legSpreadY, 0.012], 0.010, 0.010, 10, 0.62, 0.62);
    frame.addTubeSegment([legSpreadX, legSpreadY, 0.012], [legSpreadX, -legSpreadY, 0.012], 0.010, 0.010, 10, 0.62, 0.62);
    frame.addTubeSegment([-legSpreadX, -legSpreadY, 0.012], [legSpreadX, -legSpreadY, 0.012], 0.010, 0.010, 10, 0.62, 0.62);
  } else {
    // Warm brushed-brass rear spine bracket on kitchen chair
    brassAccents.addTubeSegment(
      [0, -legSpreadY * 0.84, seatBot],
      [0, -d * 0.44, seatTop + (h - seatTop) * 0.45],
      0.012,
      0.010,
      10,
      0.82,
      0.94,
    );
  }

  const parts: HeroMeshPart[] = [
    { material: "boucle", mesh: boucle.build() },
    { material: "piping", mesh: piping.build() },
    { material: frameMat, mesh: frame.build() },
  ];
  if (!isDining) {
    parts.push({ material: "brass", mesh: brassAccents.build() });
  }
  return { parts };
}

export type NestingTableSpec = {
  cx: number;
  cy: number;
  radius: number;
  height: number;
};

/**
 * 2. Sculpted Multi-Tier Calacatta Marble & Smoked-Walnut Nesting Coffee Table Set.
 * Matches exact live `(cx, cy, radius, height)` of both nesting tables so books & vases sit 100% flush!
 */
export function buildNestingCoffeeTableBundle(params: {
  primary: NestingTableSpec;
  secondary?: NestingTableSpec | null;
}): HeroGeometryBundle {
  const marble = new MeshBuilder();
  const walnut = new MeshBuilder();
  const brass = new MeshBuilder();

  // --- Primary Round Calacatta Marble Coffee Table ---
  const p = params.primary;
  const topH = Math.max(0.28, p.height);
  const slabThick = 0.032;
  const rTop = Math.max(0.22, p.radius);

  // 64-segment smooth bullnose Calacatta marble tabletop (top EXACT at topH!)
  marble.addLathe({
    cx: p.cx,
    cy: p.cy,
    radialSegments: 56,
    capBottom: true,
    capTop: true,
    uvScaleU: 1.5,
    uvScaleV: 1.5,
    profile: [
      [rTop - 0.014, topH - slabThick, 0.68],
      [rTop - 0.004, topH - slabThick + 0.006, 0.80],
      [rTop, topH - slabThick * 0.5, 0.94],
      [rTop - 0.003, topH - 0.005, 0.98],
      [rTop - 0.012, topH, 1.0],
    ],
  });

  // Recessed brushed-brass architectural collar ring hugging beneath the marble edge
  const collarR = rTop - 0.022;
  brass.addLathe({
    cx: p.cx,
    cy: p.cy,
    radialSegments: 48,
    capBottom: true,
    capTop: false,
    profile: [
      [collarR - 0.006, topH - slabThick - 0.024, 0.64],
      [collarR, topH - slabThick - 0.020, 0.86],
      [collarR, topH - slabThick + 0.002, 0.92],
    ],
  });

  // Warm floating smoked-walnut lower gallery tray + subtle brass rim ring (z ~ 0.075 m)
  const shelfZ = Math.min(0.088, topH * 0.24);
  const shelfR = rTop * 0.72;
  walnut.addLathe({
    cx: p.cx,
    cy: p.cy,
    radialSegments: 48,
    capBottom: true,
    capTop: true,
    profile: [
      [shelfR - 0.008, shelfZ - 0.018, 0.56],
      [shelfR, shelfZ - 0.010, 0.74],
      [shelfR, shelfZ, 0.86],
      [shelfR - 0.008, shelfZ + 0.004, 0.88],
    ],
  });
  brass.addLathe({
    cx: p.cx,
    cy: p.cy,
    radialSegments: 48,
    capBottom: false,
    capTop: false,
    profile: [
      [shelfR + 0.003, shelfZ - 0.016, 0.76],
      [shelfR + 0.005, shelfZ - 0.002, 0.94],
      [shelfR + 0.001, shelfZ + 0.010, 0.96],
    ],
  });

  // 3 sculpted architectural brushed-brass legs with subtle outward taper & dark walnut feet
  const legRingR = rTop * 0.74;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const lx = p.cx + Math.cos(a) * legRingR;
    const ly = p.cy + Math.sin(a) * legRingR;
    const lxTop = p.cx + Math.cos(a) * (legRingR * 0.94);
    const lyTop = p.cy + Math.sin(a) * (legRingR * 0.94);
    walnut.addTubeSegment([lx, ly, 0], [lx, ly, 0.022], 0.014, 0.013, 12, 0.58, 0.76);
    brass.addTubeSegment([lx, ly, 0.020], [lxTop, lyTop, topH - slabThick - 0.008], 0.012, 0.014, 14, 0.74, 0.95);
  }

  // --- Secondary Nesting Smoked-Walnut Side Table ---
  if (params.secondary && params.secondary.radius > 0.08) {
    const s = params.secondary;
    const sH = Math.max(0.20, s.height);
    const sR = s.radius;
    const sThick = 0.026;

    // Chamfered smoked walnut tabletop with delicate raised lip (top EXACT at sH!)
    walnut.addLathe({
      cx: s.cx,
      cy: s.cy,
      radialSegments: 44,
      capBottom: true,
      capTop: true,
      profile: [
        [sR - 0.014, sH - sThick, 0.66],
        [sR - 0.003, sH - sThick + 0.007, 0.84],
        [sR, sH - 0.008, 0.95],
        [sR - 0.004, sH, 1.0],
        [sR - 0.014, sH, 0.98],
      ],
    });

    // Sleek brass lower stretch ring + 3 slender tapered legs
    const sLegR = sR * 0.72;
    const ringPts: [number, number, number][] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ringPts.push([s.cx + Math.cos(a) * sLegR, s.cy + Math.sin(a) * sLegR, 0.048]);
    }
    brass.addSweptTube(ringPts, 0.0065, 8, 0.80, true);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 1.1;
      const lx = s.cx + Math.cos(a) * sLegR;
      const ly = s.cy + Math.sin(a) * sLegR;
      brass.addTubeSegment([lx, ly, 0], [lx, ly, 0.045], 0.009, 0.009, 10, 0.64, 0.86);
      walnut.addTubeSegment([lx, ly, 0.043], [lx, ly, sH - sThick + 0.002], 0.010, 0.012, 12, 0.74, 0.92);
    }
  }

  return {
    parts: [
      { material: "marble", mesh: marble.build() },
      { material: "walnut", mesh: walnut.build() },
      { material: "brass", mesh: brass.build() },
    ],
  };
}

/**
 * 3. Sculpted Rounded-Corner Calacatta Marble & Warm-Oak Kitchen Dining Table.
 * Exact top at `height` so fruit bowls & tableware sit flush with 0.0 mm gap!
 */
export function buildKitchenTableBundle(params: {
  width: number;
  depth: number;
  height: number;
}): HeroGeometryBundle {
  const w = Math.max(0.70, params.width);
  const d = Math.max(0.55, params.depth);
  const h = Math.max(0.68, params.height);
  const topThick = 0.036;

  const marble = new MeshBuilder();
  const oak = new MeshBuilder();
  const brass = new MeshBuilder();

  // Smooth bullnose rounded-rectangle Calacatta marble top (exact top at h!)
  marble.addRoundedSlab({
    width: w,
    depth: d,
    zMin: h - topThick,
    zMax: h,
    cornerRadius: Math.min(w, d) * 0.16,
    bevel: 0.014,
    cornerSegs: 8,
    bevelSegs: 4,
    aoBottom: 0.70,
    aoTop: 1.0,
  });

  // Recessed chamfered warm-oak architectural under-apron
  const apronBot = h - topThick - 0.052;
  oak.addRoundedSlab({
    width: w - 0.14,
    depth: d - 0.12,
    zMin: apronBot,
    zMax: h - topThick + 0.004,
    cornerRadius: Math.min(w, d) * 0.12,
    bevel: 0.010,
    cornerSegs: 6,
    bevelSegs: 3,
    aoBottom: 0.56,
    aoTop: 0.78,
  });

  // 4 sculpted splayed tapered oak legs with brushed-brass ankle ferrules
  const bx = w * 0.5 - 0.11;
  const by = d * 0.5 - 0.10;
  const tx = w * 0.5 - 0.16;
  const ty = d * 0.5 - 0.15;
  const ferruleZ = 0.075;
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (const [sx, sy] of corners) {
    const x0 = sx * bx;
    const y0 = sy * by;
    const x1 = sx * tx;
    const y1 = sy * ty;
    const frac = ferruleZ / Math.max(0.2, apronBot);
    const xf = x0 + (x1 - x0) * frac;
    const yf = y0 + (y1 - y0) * frac;

    brass.addTubeSegment([x0, y0, 0], [xf, yf, ferruleZ], 0.017, 0.019, 14, 0.62, 0.90);
    oak.addTubeSegment([xf, yf, ferruleZ], [x1, y1, apronBot + 0.02], 0.019, 0.028, 14, 0.76, 0.92);
  }

  return {
    parts: [
      { material: "marble", mesh: marble.build() },
      { material: "oak", mesh: oak.build() },
      { material: "brass", mesh: brass.build() },
    ],
  };
}

/**
 * 4. Sculpted Vertical-Channel Pleated Cognac-Velvet Designer Pouf / Ottoman.
 */
export function buildSculptedPoufBundle(params: {
  radius: number;
  height: number;
}): HeroGeometryBundle {
  const r = Math.max(0.16, params.radius);
  const h = Math.max(0.32, params.height);
  const plinthH = 0.048;

  const velvet = new MeshBuilder();
  const piping = new MeshBuilder();
  const brass = new MeshBuilder();

  // Spun brushed-brass recessed architectural plinth base
  brass.addLathe({
    radialSegments: 44,
    capBottom: true,
    capTop: false,
    profile: [
      [r * 0.87, 0.0, 0.56],
      [r * 0.89, 0.008, 0.78],
      [r * 0.89, plinthH, 0.92],
      [r * 0.84, plinthH + 0.008, 0.70],
    ],
  });

  // Sculpted 24-channel pleated velvet cylinder body + soft domed plush seat crown
  const cushionTop = h - 0.022;
  velvet.addLathe({
    radialSegments: 72,
    ribCount: 24,
    ribAmp: 0.0065,
    capBottom: true,
    capTop: false,
    uvScaleU: 3.0,
    uvScaleV: 1.5,
    profile: [
      [r * 0.88, plinthH, 0.58],
      [r * 0.985, plinthH + 0.022, 0.76],
      [r, plinthH + (cushionTop - plinthH) * 0.5, 0.92],
      [r * 0.99, cushionTop - 0.026, 0.96],
      [r * 0.94, cushionTop - 0.004, 0.92],
    ],
  });

  // Smooth plush domed velvet top cushion (zero harsh rim!)
  velvet.addLathe({
    radialSegments: 48,
    capBottom: false,
    capTop: true,
    uvScaleU: 2.0,
    uvScaleV: 1.5,
    profile: [
      [r * 0.955, cushionTop - 0.010, 0.90],
      [r * 0.92, cushionTop + 0.008, 0.97],
      [r * 0.72, cushionTop + 0.019, 1.0],
      [r * 0.36, h, 1.0],
      [0.004, h + 0.002, 1.0],
    ],
  });

  // Tailored perimeter welt piping seam between pleated side & domed top
  const pipePts: [number, number, number][] = [];
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    pipePts.push([Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96, cushionTop - 0.006]);
  }
  piping.addSweptTube(pipePts, 0.0065, 8, 0.95, true);

  return {
    parts: [
      { material: "velvet", mesh: velvet.build() },
      { material: "piping", mesh: piping.build() },
      { material: "brass", mesh: brass.build() },
    ],
  };
}

/**
 * 5. Boutique Hotel Fluted Ceramic & Glowing Pleated-Linen Bedside Table Lamp (`Abajur`).
 */
export function buildBedsideLampBundle(params: {
  radius: number;
  height: number;
}): HeroGeometryBundle {
  const r = Math.max(0.09, params.radius);
  const h = Math.max(0.24, params.height);

  const ceramic = new MeshBuilder();
  const brass = new MeshBuilder();
  const shade = new MeshBuilder();
  const core = new MeshBuilder();

  const footH = h * 0.045;
  const bodyTop = h * 0.52;
  const shadeBot = h * 0.46;
  const shadeTop = h * 0.965;
  const bodyR = r * 0.64;

  // Spun brushed-brass circular pedestal foot
  brass.addLathe({
    radialSegments: 36,
    capBottom: true,
    capTop: true,
    profile: [
      [bodyR * 0.76, 0.0, 0.56],
      [bodyR * 0.78, footH * 0.5, 0.84],
      [bodyR * 0.70, footH, 0.94],
    ],
  });

  // Sculpted 18-flute matte alabaster ceramic gourd amphora base
  ceramic.addLathe({
    radialSegments: 54,
    ribCount: 18,
    ribAmp: bodyR * 0.036,
    capBottom: false,
    capTop: true,
    profile: [
      [bodyR * 0.64, footH, 0.70],
      [bodyR * 0.92, footH + (bodyTop - footH) * 0.25, 0.88],
      [bodyR * 1.0, footH + (bodyTop - footH) * 0.50, 0.96],
      [bodyR * 0.82, footH + (bodyTop - footH) * 0.78, 0.98],
      [bodyR * 0.34, bodyTop, 0.84],
    ],
  });

  // Turned brushed-brass neck collar, inner stem, top spider ring & finial
  brass.addLathe({
    radialSegments: 24,
    capBottom: false,
    capTop: true,
    profile: [
      [bodyR * 0.36, bodyTop - 0.005, 0.86],
      [bodyR * 0.28, bodyTop + h * 0.035, 0.94],
      [bodyR * 0.14, bodyTop + h * 0.055, 0.92],
      [bodyR * 0.10, shadeBot + (shadeTop - shadeBot) * 0.5, 0.88],
    ],
  });
  // Delicate brass finial button crowning the top
  brass.addLathe({
    radialSegments: 16,
    capBottom: false,
    capTop: true,
    profile: [
      [0.008, shadeTop - 0.006, 0.90],
      [0.013, shadeTop + 0.006, 0.98],
      [0.008, h, 1.0],
      [0.002, h + 0.002, 1.0],
    ],
  });

  // Warm pleated translucent linen tapered drum shade (double-walled rim so looking down looks real!)
  const rShadeBot = r;
  const rShadeTop = r * 0.84;
  shade.addLathe({
    radialSegments: 64,
    ribCount: 32,
    ribAmp: r * 0.016,
    capBottom: false,
    capTop: false,
    uvScaleU: 4.0,
    uvScaleV: 1.0,
    profile: [
      [rShadeBot - 0.005, shadeBot + 0.002, 0.84],
      [rShadeBot, shadeBot, 0.92],
      [rShadeBot * 0.5 + rShadeTop * 0.5, (shadeBot + shadeTop) * 0.5, 1.0],
      [rShadeTop, shadeTop, 0.98],
      [rShadeTop - 0.006, shadeTop - 0.003, 0.86],
    ],
  });

  // Warm glowing opal bulb diffuser core inside the shade (emits gentle bloom at night!)
  const bulbR = Math.min(0.036, r * 0.28);
  const bulbZ = shadeBot + (shadeTop - shadeBot) * 0.44;
  core.addLathe({
    radialSegments: 18,
    capBottom: true,
    capTop: true,
    profile: [
      [bulbR * 0.4, bulbZ - bulbR, 1.0],
      [bulbR, bulbZ - bulbR * 0.2, 1.0],
      [bulbR * 0.92, bulbZ + bulbR * 0.55, 1.0],
      [bulbR * 0.35, bulbZ + bulbR, 1.0],
    ],
  });

  return {
    parts: [
      { material: "ceramic", mesh: ceramic.build() },
      { material: "brass", mesh: brass.build() },
      { material: "lampShade", mesh: shade.build() },
      { material: "lampCore", mesh: core.build() },
    ],
  };
}

/**
 * 6. Mid-Century Brushed-Brass Dome Architectural Study Desk Lamp (`Masa lambası`).
 */
export function buildDeskLampBundle(params: {
  radius: number;
  height: number;
}): HeroGeometryBundle {
  const r = Math.max(0.075, params.radius);
  const h = Math.max(0.28, params.height);

  const walnut = new MeshBuilder();
  const brass = new MeshBuilder();
  const core = new MeshBuilder();

  // Weighted chamfered smoked-walnut base disc
  walnut.addLathe({
    radialSegments: 36,
    capBottom: true,
    capTop: true,
    profile: [
      [r * 0.82, 0.0, 0.58],
      [r * 0.86, 0.008, 0.82],
      [r * 0.84, 0.022, 0.94],
      [r * 0.76, 0.028, 0.98],
    ],
  });

  // Slender architectural brushed-brass stem
  brass.addTubeSegment([0, 0, 0.025], [0, 0, h * 0.78], 0.009, 0.008, 12, 0.78, 0.96);

  // Spun satin-brass mushroom dome shade
  const domeBot = h * 0.68;
  brass.addLathe({
    radialSegments: 44,
    capBottom: false,
    capTop: true,
    profile: [
      [r * 0.96, domeBot + 0.005, 0.84],
      [r * 1.0, domeBot, 0.94],
      [r * 0.96, domeBot + (h - domeBot) * 0.35, 0.98],
      [r * 0.72, domeBot + (h - domeBot) * 0.76, 1.0],
      [r * 0.28, h - 0.005, 1.0],
      [0.004, h, 1.0],
    ],
  });

  // Warm glowing opal diffuser tucked cleanly inside dome underside
  core.addLathe({
    radialSegments: 24,
    capBottom: true,
    capTop: false,
    profile: [
      [0.004, domeBot - 0.006, 1.0],
      [r * 0.45, domeBot - 0.002, 1.0],
      [r * 0.86, domeBot + 0.012, 1.0],
    ],
  });

  return {
    parts: [
      { material: "walnut", mesh: walnut.build() },
      { material: "brass", mesh: brass.build() },
      { material: "lampCore", mesh: core.build() },
    ],
  };
}

/**
 * 7. Sculpted Architectural Hardcover Art-Book Stack (`Sehpa kitapları` & `Kitaplar`).
 */
export function buildArtBookStackBundle(params: {
  width: number;
  depth: number;
  height: number;
  withBrassSphere: boolean;
}): HeroGeometryBundle {
  const w = Math.max(0.16, params.width);
  const d = Math.max(0.14, params.depth);
  const h = Math.max(0.036, params.height);

  const coverA = new MeshBuilder();
  const coverB = new MeshBuilder();
  const pages = new MeshBuilder();
  const brass = new MeshBuilder();

  const b1H = h * 0.54;
  const b2H = h * 0.46;

  // Bottom monograph (slightly larger, warm sand-linen cloth hardcover)
  coverA.addRoundedSlab({
    width: w,
    depth: d,
    zMin: 0,
    zMax: 0.0045,
    cornerRadius: 0.006,
    bevel: 0.0018,
    cornerSegs: 4,
    bevelSegs: 2,
    aoBottom: 0.52,
    aoTop: 0.88,
  });
  coverA.addRoundedSlab({
    width: w,
    depth: d,
    zMin: b1H - 0.0045,
    zMax: b1H,
    cornerRadius: 0.006,
    bevel: 0.0018,
    cornerSegs: 4,
    bevelSegs: 2,
    aoBottom: 0.80,
    aoTop: 0.98,
  });
  // Curved linen spine along -X edge
  coverA.addRoundedSlab({
    cx: -w * 0.5 + 0.004,
    cy: 0,
    width: 0.009,
    depth: d,
    zMin: 0.001,
    zMax: b1H - 0.001,
    cornerRadius: 0.004,
    bevel: 0.002,
    cornerSegs: 3,
    bevelSegs: 2,
    aoBottom: 0.64,
    aoTop: 0.92,
  });
  // Recessed cream page block
  pages.addRoundedSlab({
    cx: 0.003,
    cy: 0,
    width: w - 0.011,
    depth: d - 0.010,
    zMin: 0.004,
    zMax: b1H - 0.004,
    cornerRadius: 0.003,
    bevel: 0.001,
    cornerSegs: 3,
    bevelSegs: 2,
    aoBottom: 0.72,
    aoTop: 0.86,
  });

  // Top art book (terracotta-cognac cloth cover, artistically rotated ~7 deg!)
  const w2 = w * 0.86;
  const d2 = d * 0.86;
  const rot2 = 0.12;
  const z2Min = b1H;
  const z2Max = b1H + b2H;

  coverB.addRoundedSlab({
    width: w2,
    depth: d2,
    zMin: z2Min,
    zMax: z2Min + 0.004,
    cornerRadius: 0.005,
    bevel: 0.0016,
    cornerSegs: 4,
    bevelSegs: 2,
    rotZ: rot2,
    aoBottom: 0.62,
    aoTop: 0.90,
  });
  coverB.addRoundedSlab({
    width: w2,
    depth: d2,
    zMin: z2Max - 0.004,
    zMax: z2Max,
    cornerRadius: 0.005,
    bevel: 0.0016,
    cornerSegs: 4,
    bevelSegs: 2,
    rotZ: rot2,
    aoBottom: 0.84,
    aoTop: 1.0,
  });
  coverB.addRoundedSlab({
    cx: Math.cos(rot2) * (-w2 * 0.5 + 0.004),
    cy: Math.sin(rot2) * (-w2 * 0.5 + 0.004),
    width: 0.0085,
    depth: d2,
    zMin: z2Min + 0.001,
    zMax: z2Max - 0.001,
    cornerRadius: 0.004,
    bevel: 0.002,
    cornerSegs: 3,
    bevelSegs: 2,
    rotZ: rot2,
    aoBottom: 0.68,
    aoTop: 0.94,
  });
  pages.addRoundedSlab({
    cx: Math.cos(rot2) * 0.003,
    cy: Math.sin(rot2) * 0.003,
    width: w2 - 0.010,
    depth: d2 - 0.010,
    zMin: z2Min + 0.0035,
    zMax: z2Max - 0.0035,
    cornerRadius: 0.0025,
    bevel: 0.001,
    cornerSegs: 3,
    bevelSegs: 2,
    rotZ: rot2,
    aoBottom: 0.78,
    aoTop: 0.90,
  });

  // Subtle gold-foil embossed title band on top book cover
  brass.addRoundedSlab({
    cx: 0,
    cy: 0,
    width: w2 * 0.44,
    depth: d2 * 0.14,
    zMin: z2Max - 0.0005,
    zMax: z2Max + 0.0012,
    cornerRadius: 0.002,
    bevel: 0.0004,
    cornerSegs: 3,
    bevelSegs: 2,
    rotZ: rot2,
    aoBottom: 0.92,
    aoTop: 1.0,
  });

  if (params.withBrassSphere) {
    // Designer brushed-brass sculptural orb paperweight resting naturally on corner of top book
    const orbR = Math.min(0.024, Math.min(w2, d2) * 0.11);
    const ox = w2 * 0.22;
    const oy = -d2 * 0.18;
    const orbProf: [number, number, number][] = [];
    const steps = 12;
    for (let k = 0; k <= steps; k++) {
      const a = -Math.PI * 0.5 + (k / steps) * Math.PI;
      orbProf.push([
        Math.max(0.002, Math.cos(a) * orbR),
        z2Max + orbR + Math.sin(a) * orbR,
        0.72 + 0.28 * (k / steps),
      ]);
    }
    brass.addLathe({
      cx: ox,
      cy: oy,
      radialSegments: 22,
      profile: orbProf,
    });
  }

  return {
    parts: [
      { material: "bookCoverA", mesh: coverA.build() },
      { material: "bookCoverB", mesh: coverB.build() },
      { material: "bookPages", mesh: pages.build() },
      { material: "brass", mesh: brass.build() },
    ],
  };
}

/**
 * 8. Sculpted Artisan Ribbed Matte-Ceramic Amphora Vase (`TV vazosu`).
 */
export function buildSculpturalVaseBundle(params: {
  radius: number;
  height: number;
}): HeroGeometryBundle {
  const r = Math.max(0.045, params.radius);
  const h = Math.max(0.14, params.height);

  const ceramic = new MeshBuilder();
  const brass = new MeshBuilder();

  ceramic.addLathe({
    radialSegments: 48,
    ribCount: 20,
    ribAmp: r * 0.045,
    capBottom: true,
    capTop: false,
    profile: [
      [r * 0.58, 0.0, 0.56],
      [r * 0.88, h * 0.20, 0.82],
      [r * 1.0, h * 0.44, 0.95],
      [r * 0.84, h * 0.68, 0.98],
      [r * 0.48, h * 0.84, 0.94],
      [r * 0.56, h * 0.97, 1.0],
      [r * 0.52, h, 0.98],
      [r * 0.42, h - 0.008, 0.62],
      [r * 0.36, h * 0.78, 0.32],
    ],
  });

  // Delicate brushed-brass accent collar ring around the narrow neck
  brass.addLathe({
    radialSegments: 32,
    capBottom: false,
    capTop: false,
    profile: [
      [r * 0.48, h * 0.815, 0.82],
      [r * 0.515, h * 0.835, 0.98],
      [r * 0.485, h * 0.855, 0.92],
    ],
  });

  return {
    parts: [
      { material: "ceramic", mesh: ceramic.build() },
      { material: "brass", mesh: brass.build() },
    ],
  };
}
