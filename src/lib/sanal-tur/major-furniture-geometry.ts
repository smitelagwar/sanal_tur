import type { MeshBufferData } from "./sofa-geometry";
import type { MajorMaterialSlot } from "@/app/sanal-tur/hero-furniture-materials";

export type MajorCategory =
  | "doubleBed"
  | "singleBed"
  | "curtain"
  | "diningTable"
  | "studyDesk"
  | "vanityTable"
  | "fridge"
  | "dishwasher"
  | "kitchenCounter"
  | "ovenCabinet"
  | "boilerCabinet"
  | "tvUnit"
  | "oledTv"
  | "bathroomVanity"
  | "nightstand"
  | "wardrobe";

export type MajorMeshPart = {
  material: MajorMaterialSlot;
  mesh: MeshBufferData;
};

export type MajorGeometryBundle = {
  parts: MajorMeshPart[];
};

export type CounterLegRect = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

/**
 * Classifies a furniture label (Turkish or English, portable across all TourPacks)
 * into a sculpted major architectural furniture category, or null if untouched.
 */
export function classifyMajorFurnitureLabel(label: string): MajorCategory | null {
  const s = label.trim().toLocaleLowerCase("tr-TR");
  if (s === "çift kişilik yatak" || s === "double bed" || s === "king bed") return "doubleBed";
  if (s === "tek kişilik yatak" || s === "single bed") return "singleBed";
  if (s === "perde" || s === "curtain" || s === "drape") return "curtain";
  if (s === "yemek masası" || s === "dining table") return "diningTable";
  if (s === "çalışma masası" || s === "study desk" || s === "desk") return "studyDesk";
  if (s === "makyaj masası" || s === "vanity table" || s === "dressing table") return "vanityTable";
  if (s === "buzdolabı" || s === "refrigerator" || s === "fridge") return "fridge";
  if (s === "bulaşık makinesi" || s === "dishwasher") return "dishwasher";
  if (s === "mutfak tezgâhı" || s === "mutfak tezgahı" || s === "kitchen counter") return "kitchenCounter";
  if (s === "fırın dolabı" || s === "oven cabinet") return "ovenCabinet";
  if (s === "kombi dolabı" || s === "boiler cabinet") return "boilerCabinet";
  if (s === "tv ünitesi" || s === "tv unit" || s === "media console") return "tvUnit";
  if (s === "televizyon" || s === "television" || s === "tv") return "oledTv";
  if (s === "lavabo ve dolap" || s === "bathroom vanity" || s === "vanity unit") return "bathroomVanity";
  if (s === "komodin" || s === "nightstand" || s === "bedside table") return "nightstand";
  if (s === "gardırop" || s === "wardrobe" || s === "closet") return "wardrobe";
  return null;
}

/**
 * Returns true if the category uses a non-destructive architectural overlay
 * rather than replacing original CAD triangles (preserves L-counter & appliance cutouts).
 */
export function isOverlayMajorCategory(cat: MajorCategory): boolean {
  return cat === "kitchenCounter" || cat === "ovenCabinet" || cat === "boilerCabinet";
}

class MajorMeshBuilder {
  private pos: number[] = [];
  private uv: number[] = [];
  private ao: number[] = [];
  private idx: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number, aoVal = 1.0): number {
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    this.ao.push(Math.max(0.24, Math.min(1.0, aoVal)));
    return id;
  }

  addTri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  addQuad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  /**
   * Crisp 12-triangle axis-aligned architectural box (24 vertices so 90-deg edges stay razor sharp).
   * Ideal for straight wood slats, flutes, LED strips, brass lip pulls, tracks, and backing panels.
   */
  addBox(opts: {
    cx?: number;
    cy?: number;
    width: number;
    depth: number;
    zMin: number;
    zMax: number;
    aoBottom?: number;
    aoTop?: number;
  }) {
    const cx = opts.cx ?? 0;
    const cy = opts.cy ?? 0;
    const hw = Math.max(0.002, opts.width) * 0.5;
    const hd = Math.max(0.002, opts.depth) * 0.5;
    const z0 = opts.zMin;
    const z1 = Math.max(z0 + 0.002, opts.zMax);
    const aoB = opts.aoBottom ?? 0.68;
    const aoT = opts.aoTop ?? 0.98;
    const x0 = cx - hw;
    const x1 = cx + hw;
    const y0 = cy - hd;
    const y1 = cy + hd;
    const uW = Math.max(0.2, opts.width * 1.4);
    const uD = Math.max(0.2, opts.depth * 1.4);
    const vH = Math.max(0.2, (z1 - z0) * 1.4);

    // +Y front
    this.addQuad(
      this.addVertex(x0, y1, z0, 0, 0, aoB),
      this.addVertex(x1, y1, z0, uW, 0, aoB),
      this.addVertex(x1, y1, z1, uW, vH, aoT),
      this.addVertex(x0, y1, z1, 0, vH, aoT),
    );
    // -Y back
    this.addQuad(
      this.addVertex(x1, y0, z0, 0, 0, aoB),
      this.addVertex(x0, y0, z0, uW, 0, aoB),
      this.addVertex(x0, y0, z1, uW, vH, aoT),
      this.addVertex(x1, y0, z1, 0, vH, aoT),
    );
    // +X right
    this.addQuad(
      this.addVertex(x1, y1, z0, 0, 0, aoB),
      this.addVertex(x1, y0, z0, uD, 0, aoB),
      this.addVertex(x1, y0, z1, uD, vH, aoT),
      this.addVertex(x1, y1, z1, 0, vH, aoT),
    );
    // -X left
    this.addQuad(
      this.addVertex(x0, y0, z0, 0, 0, aoB),
      this.addVertex(x0, y1, z0, uD, 0, aoB),
      this.addVertex(x0, y1, z1, uD, vH, aoT),
      this.addVertex(x0, y0, z1, 0, vH, aoT),
    );
    // +Z top
    this.addQuad(
      this.addVertex(x0, y0, z1, 0, 0, aoT),
      this.addVertex(x1, y0, z1, uW, 0, aoT),
      this.addVertex(x1, y1, z1, uW, uD, aoT),
      this.addVertex(x0, y1, z1, 0, uD, aoT),
    );
    // -Z bottom
    this.addQuad(
      this.addVertex(x0, y1, z0, 0, 0, aoB * 0.8),
      this.addVertex(x1, y1, z0, uW, 0, aoB * 0.8),
      this.addVertex(x1, y0, z0, uW, uD, aoB * 0.8),
      this.addVertex(x0, y0, z0, 0, uD, aoB * 0.8),
    );
  }

  /**
   * Builds a smooth bullnose-beveled rounded rectangle slab with optional top crown.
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
    const w = Math.max(0.004, opts.width);
    const d = Math.max(0.004, opts.depth);
    const hw = w * 0.5;
    const hd = d * 0.5;
    const h = Math.max(0.004, opts.zMax - opts.zMin);
    const cr = Math.max(0.001, Math.min(opts.cornerRadius, hw * 0.92, hd * 0.92));
    const bev = Math.max(0.0008, Math.min(opts.bevel, h * 0.45, cr * 0.82));
    const cSegs = Math.max(2, opts.cornerSegs ?? 3);
    const bSegs = Math.max(2, opts.bevelSegs ?? 2);
    const crown = opts.crown ?? 0;
    const rot = opts.rotZ ?? 0;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const aoB = opts.aoBottom ?? 0.66;
    const aoT = opts.aoTop ?? 1.0;

    const perimeter: [number, number, number, number][] = [];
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

    const zLevels: [number, number, number][] = [];
    for (let k = 0; k <= bSegs; k++) {
      const t = k / bSegs;
      const a = -Math.PI * 0.5 + t * Math.PI * 0.5;
      zLevels.push([
        bev * (1 - Math.cos(a)),
        opts.zMin + bev + Math.sin(a) * bev,
        aoB + (0.86 - aoB) * t,
      ]);
    }
    for (let k = 0; k <= bSegs; k++) {
      const t = k / bSegs;
      const a = t * Math.PI * 0.5;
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

    const perimScale = Math.max(1.0, (w + d) * 1.2);
    const rings: number[][] = [];
    for (let j = 0; j < zLevels.length; j++) {
      const [inset, z, aoVal] = zLevels[j];
      const vCoord = ((z - opts.zMin) / h) * Math.max(0.4, h * 1.4);
      const ring: number[] = [];
      for (let i = 0; i <= perimLen; i++) {
        const [px, py, nx, ny] = perimeter[i % perimLen];
        const lx = px - nx * inset;
        const ly = py - ny * inset;
        const [wx, wy] = xform(lx, ly);
        ring.push(this.addVertex(wx, wy, z, (i / perimLen) * perimScale, vCoord, aoVal));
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

    // Bottom cap
    const botCenter = this.addVertex(cx, cy, opts.zMin, 0.5, 0.5, aoB * 0.78);
    const botCap: number[] = [];
    for (let i = 0; i <= perimLen; i++) {
      const [px, py, nx, ny] = perimeter[i % perimLen];
      const lx = px - nx * bev;
      const ly = py - ny * bev;
      const [wx, wy] = xform(lx, ly);
      botCap.push(this.addVertex(wx, wy, opts.zMin, lx / w + 0.5, ly / d + 0.5, aoB));
    }
    for (let i = 0; i < perimLen; i++) {
      this.addTri(botCenter, botCap[i + 1], botCap[i]);
    }

    // Top cap
    const topOuter: number[] = [];
    const topMid: number[] = [];
    const topCenter = this.addVertex(cx, cy, opts.zMax + crown, 0.5, 0.5, aoT);
    for (let i = 0; i <= perimLen; i++) {
      const [px, py, nx, ny] = perimeter[i % perimLen];
      const lx = px - nx * bev;
      const ly = py - ny * bev;
      const [wx, wy] = xform(lx, ly);
      topOuter.push(this.addVertex(wx, wy, opts.zMax, lx / w + 0.5, ly / d + 0.5, aoT));
      const mx = lx * 0.55;
      const my = ly * 0.55;
      const [wmx, wmy] = xform(mx, my);
      topMid.push(
        this.addVertex(wmx, wmy, opts.zMax + crown * 0.78, mx / w + 0.5, my / d + 0.5, aoT),
      );
    }
    for (let i = 0; i < perimLen; i++) {
      this.addQuad(topOuter[i], topOuter[i + 1], topMid[i + 1], topMid[i]);
      this.addTri(topCenter, topMid[i], topMid[i + 1]);
    }
  }

  /**
   * Smooth surface of revolution around Z with optional vertical architectural fluting.
   */
  addLathe(opts: {
    cx?: number;
    cy?: number;
    profile: readonly (readonly [number, number, number])[];
    radialSegments: number;
    ribCount?: number;
    ribAmp?: number;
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
    const uvU = opts.uvScaleU ?? 1;
    const uvV = opts.uvScaleV ?? 1;

    const arcLen: number[] = [0];
    for (let j = 1; j < prof.length; j++) {
      arcLen.push(arcLen[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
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
          const wave = Math.cos(theta * ribCount);
          r = Math.max(0.002, baseR + ribAmp * wave);
          aoVal = Math.max(0.32, Math.min(1, baseAo * (0.90 + 0.10 * wave)));
        }
        ring.push(
          this.addVertex(cx + Math.cos(theta) * r, cy + Math.sin(theta) * r, z, t * uvU, vCoord, aoVal),
        );
      }
      rings.push(ring);
    }

    for (let j = 0; j < prof.length - 1; j++) {
      const r0 = rings[j];
      const r1 = rings[j + 1];
      for (let i = 0; i < segs; i++) {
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
      for (let i = 0; i < segs; i++) this.addTri(center, capRing[i + 1], capRing[i]);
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
      for (let i = 0; i < segs; i++) this.addTri(center, capRing[i], capRing[i + 1]);
    }
  }

  /**
   * Smooth tapered circular leg / bar from A to B.
   */
  addTubeSegment(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    rA: number,
    rB: number,
    segs = 12,
    aoA = 0.68,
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

    const refX = Math.abs(tz) < 0.9 ? 0 : 1;
    const refZ = Math.abs(tz) < 0.9 ? 1 : 0;
    let ux = -refZ * ty;
    let uy = refZ * tx - refX * tz;
    let uz = refX * ty;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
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
   * Sculpted plump pillow with pinched seams, subtle center loft & organic fabric creases.
   * Tilted around X by `tiltX` (positive leans top back toward -Y).
   */
  addSculptedPillow(opts: {
    cx: number;
    cy: number;
    cz: number;
    width: number;
    height: number;
    thickness: number;
    tiltX?: number;
    rotZ?: number;
    uSegs?: number;
    vSegs?: number;
  }) {
    const uSegs = opts.uSegs ?? 16;
    const vSegs = opts.vSegs ?? 10;
    const hw = opts.width * 0.5;
    const hh = opts.height * 0.5;
    const ht = opts.thickness * 0.5;
    const tilt = opts.tiltX ?? 0;
    const rotZ = opts.rotZ ?? 0;
    const cosX = Math.cos(tilt);
    const sinX = Math.sin(tilt);
    const cosZ = Math.cos(rotZ);
    const sinZ = Math.sin(rotZ);

    const grid: number[][] = [];
    for (let iv = 0; iv <= vSegs; iv++) {
      const fv = iv / vSegs;
      const phi = (fv - 0.5) * Math.PI; // -PI/2 .. +PI/2
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const row: number[] = [];

      for (let iu = 0; iu <= uSegs; iu++) {
        const fu = iu / uSegs;
        const theta = fu * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        // Superellipsoid pillow shape (plump front/back, softly pinched corners & seam)
        const sCosT = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.72);
        const sSinT = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.85);
        const sCosP = Math.pow(Math.max(0, cosP), 0.72);
        const sSinP = Math.sign(sinP) * Math.pow(Math.abs(sinP), 0.74);

        const lx0 = sCosP * sCosT * hw;
        const ly0 = sCosP * sSinT * ht;
        const lz0 = sSinP * hh;

        // Subtle organic pinch along perimeter & slight center loft crease
        const edgeMask = 1 - Math.abs(sSinT);
        const wrinkle =
          Math.sin(lx0 * 18 + lz0 * 11) * 0.0045 * (0.4 + 0.6 * edgeMask) +
          Math.cos(lz0 * 15 - lx0 * 9) * 0.003;
        const ly1 = ly0 + Math.sign(sinT || 1) * wrinkle;

        // Rotate around X (tilt against headboard), then Z
        const yT = ly1 * cosX - lz0 * sinX;
        const zT = ly1 * sinX + lz0 * cosX;
        const wx = opts.cx + lx0 * cosZ - yT * sinZ;
        const wy = opts.cy + lx0 * sinZ + yT * cosZ;
        const wz = opts.cz + zT;

        const aoVal = 0.68 + 0.32 * (0.5 + 0.5 * sSinP) * (0.78 + 0.22 * Math.max(0, sinT));
        row.push(this.addVertex(wx, wy, wz, fu * 2.0, fv, aoVal));
      }
      grid.push(row);
    }

    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        this.addQuad(grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]);
      }
    }
  }

  /**
   * Sculpted draped duvet / throw blanket over a mattress top & overhanging down sides/foot.
   * Built as a smooth closed organic cloth shell with multi-frequency natural linen waves.
   */
  addDrapedBedCloth(opts: {
    width: number;
    yStart: number;
    yEnd: number;
    topZ: number;
    sideDrop: number;
    footDrop: number;
    thickness: number;
    wrinkleAmp: number;
    uSegs?: number;
    vSegs?: number;
    seed?: number;
  }) {
    const uSegs = opts.uSegs ?? 20;
    const vSegs = opts.vSegs ?? 15;
    const hw = opts.width * 0.5;
    const yLen = opts.yEnd - opts.yStart;
    const seed = opts.seed ?? 0;

    // Parametric surface spanning left drop -> top surface -> right drop (u in [0..1])
    // and head edge -> foot drop (v in [0..1])
    const sideFrac = 0.17;
    const footFrac = 0.16;

    const evalPoint = (fu: number, fv: number): [number, number, number, number] => {
      // X & side-drop Z
      let x: number;
      let zSideDrop = 0;
      let sideMask = 0;
      if (fu < sideFrac) {
        const s = 1 - fu / sideFrac; // 0 at edge -> 1 at bottom hem
        const curve = Math.sin(s * Math.PI * 0.5);
        x = -hw - 0.018 * Math.sin(s * Math.PI * 0.65) - 0.012 * s;
        zSideDrop = opts.sideDrop * curve;
        sideMask = s;
      } else if (fu > 1 - sideFrac) {
        const s = (fu - (1 - sideFrac)) / sideFrac;
        const curve = Math.sin(s * Math.PI * 0.5);
        x = hw + 0.018 * Math.sin(s * Math.PI * 0.65) + 0.012 * s;
        zSideDrop = opts.sideDrop * curve;
        sideMask = s;
      } else {
        const t = (fu - sideFrac) / (1 - 2 * sideFrac); // 0..1 across top
        x = (t * 2 - 1) * hw;
      }

      // Y & foot-drop Z
      let y: number;
      let zFootDrop = 0;
      let footMask = 0;
      if (fv > 1 - footFrac) {
        const s = (fv - (1 - footFrac)) / footFrac;
        const curve = Math.sin(s * Math.PI * 0.5);
        y = opts.yEnd + 0.016 * Math.sin(s * Math.PI * 0.65) + 0.010 * s;
        zFootDrop = opts.footDrop * curve;
        footMask = s;
      } else {
        const t = fv / (1 - footFrac);
        y = opts.yStart + t * yLen;
      }

      // Corner blending so draped corners fold smoothly instead of poking out
      const drop = Math.max(zSideDrop, zFootDrop);
      const topCrown =
        (1 - Math.max(sideMask, footMask)) *
        (0.014 * Math.sin(((x / Math.max(0.1, hw)) * 0.5 + 0.5) * Math.PI));

      // Multi-harmonic organic linen folds & gentle diagonal drape ripples
      const w1 = Math.sin(x * 7.2 + y * 5.8 + seed) * 0.55;
      const w2 = Math.cos(x * 13.5 - y * 9.2 + seed * 1.7) * 0.28;
      const w3 = Math.sin((x - y) * 19.0 + seed * 2.3) * 0.17;
      const edgeFlare = Math.sin(fu * Math.PI * 10 + seed) * 0.008 * Math.max(sideMask, footMask);

      const z = opts.topZ + topCrown - drop + (w1 + w2 + w3) * opts.wrinkleAmp;
      const xOut = x + Math.sign(x || 1) * edgeFlare * sideMask;
      const yOut = y + edgeFlare * footMask;

      const aoVal =
        0.58 +
        0.42 * (1 - Math.max(sideMask, footMask) * 0.62) +
        (w1 + w2) * 0.04;
      return [xOut, yOut, Math.max(0.06, z), aoVal];
    };

    const topGrid: number[][] = [];
    const botGrid: number[][] = [];
    for (let iv = 0; iv <= vSegs; iv++) {
      const fv = iv / vSegs;
      const tRow: number[] = [];
      const bRow: number[] = [];
      for (let iu = 0; iu <= uSegs; iu++) {
        const fu = iu / uSegs;
        const [x, y, z, aoVal] = evalPoint(fu, fv);
        tRow.push(this.addVertex(x, y, z + opts.thickness * 0.5, fu * 2.4, fv * 2.2, aoVal));
        bRow.push(
          this.addVertex(
            x * 0.992,
            y - (fv > 1 - footFrac ? 0.010 : 0),
            z - opts.thickness * 0.5,
            fu * 2.4,
            fv * 2.2,
            aoVal * 0.72,
          ),
        );
      }
      topGrid.push(tRow);
      botGrid.push(bRow);
    }

    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        // Outward top surface (+Z)
        this.addQuad(
          topGrid[iv][iu],
          topGrid[iv][iu + 1],
          topGrid[iv + 1][iu + 1],
          topGrid[iv + 1][iu],
        );
        // Underside (-Z)
        this.addQuad(
          botGrid[iv][iu],
          botGrid[iv + 1][iu],
          botGrid[iv + 1][iu + 1],
          botGrid[iv][iu + 1],
        );
      }
    }

    // Stitch perimeter hems cleanly so the duvet has plush real thickness!
    for (let iu = 0; iu < uSegs; iu++) {
      this.addQuad(topGrid[0][iu + 1], topGrid[0][iu], botGrid[0][iu], botGrid[0][iu + 1]);
      this.addQuad(
        topGrid[vSegs][iu],
        topGrid[vSegs][iu + 1],
        botGrid[vSegs][iu + 1],
        botGrid[vSegs][iu],
      );
    }
    for (let iv = 0; iv < vSegs; iv++) {
      this.addQuad(topGrid[iv][0], topGrid[iv + 1][0], botGrid[iv + 1][0], botGrid[iv][0]);
      this.addQuad(
        topGrid[iv + 1][uSegs],
        topGrid[iv][uSegs],
        botGrid[iv][uSegs],
        botGrid[iv + 1][uSegs],
      );
    }
  }

  /**
   * Sinusoidal Ripplefold / pleated drapery sheet spanning x in [xMin..xMax], z in [zMin..zMax].
   * Natural gravity deepens the pleat wave gently toward the floor hem.
   */
  addCurtainPanel(opts: {
    xMin: number;
    xMax: number;
    yCenter: number;
    zMin: number;
    zMax: number;
    pleatCount: number;
    pleatDepth: number;
    uSegs?: number;
    vSegs?: number;
    phase?: number;
  }) {
    const uSegs = opts.uSegs ?? Math.max(24, Math.round(opts.pleatCount * 6));
    const vSegs = opts.vSegs ?? 14;
    const span = opts.xMax - opts.xMin;
    const h = opts.zMax - opts.zMin;
    const phase = opts.phase ?? 0;

    const grid: number[][] = [];
    for (let iv = 0; iv <= vSegs; iv++) {
      const fv = iv / vSegs; // 0 = floor hem, 1 = ceiling track
      const z = opts.zMin + fv * h;
      // Deeper relaxed drape near the floor, tighter pinch at the ceiling hooks
      const gravityAmp = opts.pleatDepth * (1.14 - 0.34 * Math.pow(fv, 1.35));
      const row: number[] = [];

      for (let iu = 0; iu <= uSegs; iu++) {
        const fu = iu / uSegs;
        const xBase = opts.xMin + fu * span;
        const ang = fu * opts.pleatCount * Math.PI * 2 + phase;
        const primary = Math.sin(ang);
        const harmonic = 0.16 * Math.sin(ang * 2.0 + 0.65) + 0.08 * Math.cos(fv * Math.PI * 2 + fu * 5.0);
        const y = opts.yCenter + (primary + harmonic) * gravityAmp;
        // Subtle lateral pinch near the top heading
        const xPinch = Math.cos(ang) * gravityAmp * 0.16 * (0.4 + 0.6 * fv);
        const x = xBase + xPinch;

        // Ambient occlusion naturally darker inside concave fold troughs
        const troughAo = 0.72 + 0.28 * (0.5 + 0.5 * primary);
        const heightAo = 0.80 + 0.20 * Math.sin(fv * Math.PI * 0.8 + 0.15);
        row.push(this.addVertex(x, y, z, fu * Math.max(1.2, span * 1.4), fv * 2.2, troughAo * heightAo));
      }
      grid.push(row);
    }

    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        this.addQuad(grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]);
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
      normals[ia] += nx; normals[ia + 1] += ny; normals[ia + 2] += nz;
      normals[ib] += nx; normals[ib + 1] += ny; normals[ib + 2] += nz;
      normals[ic] += nx; normals[ic + 1] += ny; normals[ic + 2] += nz;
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

function finalizeParts(entries: [MajorMaterialSlot, MajorMeshBuilder][]): MajorGeometryBundle {
  const parts: MajorMeshPart[] = [];
  for (const [material, builder] of entries) {
    if (builder.vertexCount > 0) {
      parts.push({ material, mesh: builder.build() });
    }
  }
  return { parts };
}

/* ============================================================================
 * STEP 3 BUILDERS: BEDS, CURTAINS, DINING TABLES, STUDY DESKS, VANITY TABLES
 * ============================================================================ */

/**
 * 1. Sculpted Boutique Hotel Upholstered Bed (`Çift kişilik yatak` / `Tek kişilik yatak`).
 * Headboard is along -Y, foot of bed faces +Y, grounded at z = 0.
 */
export function buildSculptedBedBundle(params: {
  width: number;
  depth: number;
  height: number;
  isDouble: boolean;
}): MajorGeometryBundle {
  const w = Math.max(0.95, params.width);
  const d = Math.max(1.85, params.depth);
  const h = Math.max(0.90, params.height);
  const isDouble = params.isDouble;

  const headboard = new MajorMeshBuilder();
  const walnut = new MajorMeshBuilder();
  const sheet = new MajorMeshBuilder();
  const duvet = new MajorMeshBuilder();
  const throwBlanket = new MajorMeshBuilder();
  const velvet = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();

  const plinthH = 0.068;
  const frameTop = 0.29;
  const mattressTop = 0.49;
  const hbDepth = 0.115;
  const hbY = -d * 0.5 + hbDepth * 0.5;

  // Recessed smoked-walnut floating plinth base
  walnut.addRoundedSlab({
    cx: 0,
    cy: 0.02,
    width: w - 0.14,
    depth: d - 0.16,
    zMin: 0,
    zMax: plinthH + 0.015,
    cornerRadius: 0.04,
    bevel: 0.008,
    aoBottom: 0.44,
    aoTop: 0.72,
  });

  // Upholstered wraparound bed base frame
  headboard.addRoundedSlab({
    cx: 0,
    cy: hbDepth * 0.45,
    width: w,
    depth: d - hbDepth * 0.85,
    zMin: plinthH,
    zMax: frameTop,
    cornerRadius: 0.055,
    bevel: 0.022,
    aoBottom: 0.58,
    aoTop: 0.90,
  });

  // Architectural walnut backing frame for headboard + delicate brass inlay strip
  walnut.addRoundedSlab({
    cx: 0,
    cy: -d * 0.5 + 0.022,
    width: w + 0.04,
    depth: 0.042,
    zMin: plinthH,
    zMax: h,
    cornerRadius: 0.022,
    bevel: 0.010,
    aoBottom: 0.54,
    aoTop: 0.96,
  });
  brass.addBox({
    cx: 0,
    cy: -d * 0.5 + 0.044,
    width: w + 0.015,
    depth: 0.008,
    zMin: h - 0.036,
    zMax: h - 0.024,
    aoBottom: 0.88,
    aoTop: 1.0,
  });

  // Vertical channel-tufted plump upholstered headboard panels
  const channelCount = isDouble ? 9 : 6;
  const innerW = w - 0.04;
  const chW = innerW / channelCount;
  for (let i = 0; i < channelCount; i++) {
    const cx = -innerW * 0.5 + (i + 0.5) * chW;
    headboard.addRoundedSlab({
      cx,
      cy: hbY + 0.022,
      width: chW - 0.006,
      depth: 0.082,
      zMin: frameTop - 0.02,
      zMax: h - 0.038,
      cornerRadius: Math.min(0.032, chW * 0.28),
      bevel: 0.026,
      cornerSegs: 3,
      bevelSegs: 2,
      aoBottom: 0.64,
      aoTop: 0.98,
    });
  }

  // Tailored crisp-linen fitted mattress
  const matW = w - 0.065;
  const matD = d - hbDepth - 0.06;
  const matCy = hbDepth * 0.5;
  sheet.addRoundedSlab({
    cx: 0,
    cy: matCy,
    width: matW,
    depth: matD,
    zMin: frameTop - 0.02,
    zMax: mattressTop,
    cornerRadius: 0.065,
    bevel: 0.036,
    crown: 0.018,
    aoBottom: 0.68,
    aoTop: 1.0,
  });

  // Organically draped linen duvet covering the front 72% of the mattress
  const duvetYStart = matCy - matD * 0.22;
  const duvetYEnd = matCy + matD * 0.50;
  duvet.addDrapedBedCloth({
    width: matW + 0.02,
    yStart: duvetYStart,
    yEnd: duvetYEnd,
    topZ: mattressTop + 0.038,
    sideDrop: 0.23,
    footDrop: 0.21,
    thickness: 0.042,
    wrinkleAmp: 0.014,
    uSegs: 20,
    vSegs: 15,
    seed: 1.3,
  });

  // Crisp folded-back top duvet cuff (editorial hotel styling!)
  sheet.addRoundedSlab({
    cx: 0,
    cy: duvetYStart + 0.08,
    width: matW + 0.045,
    depth: 0.19,
    zMin: mattressTop + 0.024,
    zMax: mattressTop + 0.082,
    cornerRadius: 0.045,
    bevel: 0.024,
    crown: 0.012,
    aoBottom: 0.72,
    aoTop: 1.0,
  });

  // Textured woven throw runner draped cleanly over the foot third of the duvet (zero Z-clipping)
  throwBlanket.addDrapedBedCloth({
    width: matW + 0.092,
    yStart: duvetYEnd - 0.56,
    yEnd: duvetYEnd - 0.12,
    topZ: mattressTop + 0.076,
    sideDrop: 0.25,
    footDrop: 0.035,
    thickness: 0.016,
    wrinkleAmp: 0.008,
    uSegs: 18,
    vSegs: 10,
    seed: 1.3,
  });

  // Layered plump pillows leaning naturally against the headboard
  const euroY = -d * 0.5 + hbDepth + 0.13;
  const sleepY = euroY + 0.16;
  const accentY = sleepY + 0.14;
  if (isDouble) {
    const pW = Math.min(0.68, matW * 0.43);
    const px = matW * 0.24;
    for (const side of [-1, 1]) {
      duvet.addSculptedPillow({
        cx: side * px,
        cy: euroY,
        cz: mattressTop + 0.20,
        width: pW,
        height: 0.44,
        thickness: 0.16,
        tiltX: 0.34,
        rotZ: -side * 0.04,
      });
      sheet.addSculptedPillow({
        cx: side * (px * 0.96),
        cy: sleepY,
        cz: mattressTop + 0.15,
        width: pW * 0.94,
        height: 0.36,
        thickness: 0.15,
        tiltX: 0.58,
        rotZ: side * 0.05,
      });
    }
    velvet.addSculptedPillow({
      cx: 0,
      cy: accentY,
      cz: mattressTop + 0.115,
      width: Math.min(0.62, matW * 0.38),
      height: 0.26,
      thickness: 0.13,
      tiltX: 0.44,
      rotZ: 0.02,
    });
  } else {
    const pW = Math.min(0.66, matW * 0.68);
    duvet.addSculptedPillow({
      cx: 0,
      cy: euroY,
      cz: mattressTop + 0.19,
      width: pW,
      height: 0.42,
      thickness: 0.15,
      tiltX: 0.34,
    });
    sheet.addSculptedPillow({
      cx: 0.02,
      cy: sleepY,
      cz: mattressTop + 0.14,
      width: pW * 0.92,
      height: 0.34,
      thickness: 0.14,
      tiltX: 0.58,
      rotZ: -0.04,
    });
    velvet.addSculptedPillow({
      cx: -0.02,
      cy: accentY,
      cz: mattressTop + 0.105,
      width: pW * 0.62,
      height: 0.24,
      thickness: 0.12,
      tiltX: 0.44,
      rotZ: 0.05,
    });
  }

  return finalizeParts([
    ["bedHeadboard", headboard],
    ["walnut", walnut],
    ["bedSheet", sheet],
    ["duvetLinen", duvet],
    ["bedThrow", throwBlanket],
    ["velvet", velvet],
    ["brass", brass],
  ]);
}

/**
 * 2. Sculpted Ripplefold Sheer Voile & Tailored Linen Side Drapes (`Perde`).
 * Spans `width` along X, `depth` along Y (window side -Y, room side +Y), height `0..height`.
 */
export function buildSculptedCurtainBundle(params: {
  width: number;
  depth: number;
  height: number;
}): MajorGeometryBundle {
  const w = Math.max(0.70, params.width);
  const d = Math.max(0.08, Math.min(0.24, params.depth));
  const h = Math.max(1.80, params.height);

  const track = new MajorMeshBuilder();
  const sheer = new MajorMeshBuilder();
  const drape = new MajorMeshBuilder();

  // Recessed dark anodized double-channel ceiling rail
  track.addBox({
    cx: 0,
    cy: 0,
    width: w + 0.02,
    depth: Math.min(0.065, d * 0.72),
    zMin: h - 0.024,
    zMax: h,
    aoBottom: 0.52,
    aoTop: 0.70,
  });

  // Continuous sunlit S-wave translucent sheer voile spanning window
  const sheerPleats = Math.max(8, Math.min(18, Math.round(w * 6.0)));
  sheer.addCurtainPanel({
    xMin: -w * 0.48,
    xMax: w * 0.48,
    yCenter: -d * 0.14,
    zMin: 0.016,
    zMax: h - 0.022,
    pleatCount: sheerPleats,
    pleatDepth: Math.min(0.032, d * 0.30),
    uSegs: sheerPleats * 4,
    vSegs: 8,
    phase: 0.4,
  });

  // Tailored left & right pleated linen side drapes framing the window
  const sideW = Math.max(0.24, Math.min(0.52, w * 0.22));
  const sidePleats = Math.max(4, Math.round(sideW * 11));
  const drapeY = d * 0.22;
  const drapeAmp = Math.min(0.044, d * 0.40);

  drape.addCurtainPanel({
    xMin: -w * 0.50,
    xMax: -w * 0.50 + sideW,
    yCenter: drapeY,
    zMin: 0.006,
    zMax: h - 0.020,
    pleatCount: sidePleats,
    pleatDepth: drapeAmp,
    uSegs: sidePleats * 4,
    vSegs: 10,
    phase: 0.0,
  });
  drape.addCurtainPanel({
    xMin: w * 0.50 - sideW,
    xMax: w * 0.50,
    yCenter: drapeY,
    zMin: 0.006,
    zMax: h - 0.020,
    pleatCount: sidePleats,
    pleatDepth: drapeAmp,
    uSegs: sidePleats * 4,
    vSegs: 10,
    phase: 1.5,
  });

  return finalizeParts([
    ["curtainTrack", track],
    ["curtainSheer", sheer],
    ["curtainDrape", drape],
  ]);
}

/**
 * 3. Sculpted Calacatta Gold Marble & Fluted Walnut Double-Pedestal Dining Table (`Yemek masası`).
 * Top surface is locked STRICTLY to `topHeight` so mounted vases/tableware sit 100% flush!
 */
export function buildDiningTableBundle(params: {
  width: number;
  depth: number;
  topHeight: number;
}): MajorGeometryBundle {
  const w = Math.max(1.20, params.width);
  const d = Math.max(0.72, params.depth);
  const h = Math.max(0.70, params.topHeight);

  const marble = new MajorMeshBuilder();
  const walnut = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();

  const slabThick = 0.038;

  // Bullnose Calacatta Gold marble tabletop (exact top at h!)
  marble.addRoundedSlab({
    width: w,
    depth: d,
    zMin: h - slabThick,
    zMax: h,
    cornerRadius: Math.min(w, d) * 0.16,
    bevel: 0.015,
    cornerSegs: 8,
    bevelSegs: 4,
    aoBottom: 0.72,
    aoTop: 1.0,
  });

  // Recessed chamfered smoked-walnut under-apron
  const apronBot = h - slabThick - 0.048;
  walnut.addRoundedSlab({
    width: w - 0.22,
    depth: d - 0.20,
    zMin: apronBot,
    zMax: h - slabThick + 0.004,
    cornerRadius: Math.min(w, d) * 0.12,
    bevel: 0.010,
    aoBottom: 0.56,
    aoTop: 0.76,
  });

  // Two sculptural vertically-fluted smoked-walnut architectural columns with brass collars
  const colOffset = w * 0.27;
  const colR = Math.min(0.165, d * 0.20);
  const plinthH = 0.034;

  for (const side of [-1, 1]) {
    const cx = side * colOffset;
    // Brushed champagne-brass floor plinth collar
    brass.addLathe({
      cx,
      cy: 0,
      radialSegments: 28,
      capBottom: true,
      capTop: true,
      profile: [
        [colR * 1.12, 0.0, 0.56],
        [colR * 1.14, 0.010, 0.80],
        [colR * 1.08, plinthH, 0.94],
        [colR * 0.96, plinthH + 0.006, 0.74],
      ],
    });
    // 20-flute solid walnut architectural pedestal shaft
    walnut.addLathe({
      cx,
      cy: 0,
      radialSegments: 48,
      ribCount: 20,
      ribAmp: 0.006,
      capBottom: false,
      capTop: true,
      uvScaleU: 2.5,
      uvScaleV: 1.5,
      profile: [
        [colR * 0.98, plinthH, 0.64],
        [colR, plinthH + 0.06, 0.82],
        [colR * 0.96, (plinthH + apronBot) * 0.5, 0.90],
        [colR * 0.98, apronBot - 0.03, 0.86],
        [colR * 0.94, apronBot + 0.006, 0.74],
      ],
    });
    // Upper champagne-brass reveal collar
    brass.addLathe({
      cx,
      cy: 0,
      radialSegments: 24,
      capBottom: false,
      capTop: false,
      profile: [
        [colR * 1.01, apronBot - 0.026, 0.76],
        [colR * 1.02, apronBot - 0.008, 0.94],
      ],
    });
  }

  // Subtle walnut connecting stretcher beam linking the two columns
  walnut.addRoundedSlab({
    cx: 0,
    cy: 0,
    width: colOffset * 2,
    depth: colR * 0.55,
    zMin: 0.042,
    zMax: 0.095,
    cornerRadius: 0.016,
    bevel: 0.008,
    aoBottom: 0.54,
    aoTop: 0.76,
  });

  return finalizeParts([
    ["marble", marble],
    ["walnut", walnut],
    ["brass", brass],
  ]);
}

/**
 * 4. Sculpted Honed-Oak & Brass Architectural Study Desk (`Çalışma masası`).
 * Desktop surface is locked STRICTLY to `topHeight` (0.75 m) so desk lamp & books sit flush!
 */
export function buildStudyDeskBundle(params: {
  width: number;
  depth: number;
  topHeight: number;
  totalHeight: number;
}): MajorGeometryBundle {
  const w = Math.max(0.85, params.width);
  const d = Math.max(0.45, params.depth);
  const topH = Math.max(0.68, params.topHeight);
  const totalH = Math.max(topH, params.totalHeight);

  const oak = new MajorMeshBuilder();
  const walnut = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();

  const topThick = 0.034;
  const drawerBot = topH - 0.125;

  // Beveled honed warm-oak desktop (exact top at topH!)
  oak.addRoundedSlab({
    width: w,
    depth: d,
    zMin: topH - topThick,
    zMax: topH,
    cornerRadius: 0.032,
    bevel: 0.010,
    aoBottom: 0.70,
    aoTop: 1.0,
  });

  // Under-desk dual drawer carcass
  oak.addRoundedSlab({
    cx: 0,
    cy: -0.015,
    width: w - 0.08,
    depth: d - 0.09,
    zMin: drawerBot,
    zMax: topH - topThick + 0.004,
    cornerRadius: 0.018,
    bevel: 0.008,
    aoBottom: 0.58,
    aoTop: 0.80,
  });

  // Two beveled drawer front faces + brushed brass minimalist bar pulls on +Y face
  const drawW = (w - 0.14) * 0.5 - 0.006;
  const frontY = (d - 0.09) * 0.5 - 0.015;
  for (const side of [-1, 1]) {
    const dx = side * (drawW * 0.5 + 0.006);
    oak.addRoundedSlab({
      cx: dx,
      cy: frontY + 0.008,
      width: drawW,
      depth: 0.016,
      zMin: drawerBot + 0.008,
      zMax: topH - topThick - 0.006,
      cornerRadius: 0.006,
      bevel: 0.004,
      aoBottom: 0.72,
      aoTop: 0.94,
    });
    brass.addBox({
      cx: dx,
      cy: frontY + 0.022,
      width: Math.min(0.14, drawW * 0.34),
      depth: 0.012,
      zMin: (drawerBot + topH - topThick) * 0.5 - 0.006,
      zMax: (drawerBot + topH - topThick) * 0.5 + 0.006,
      aoBottom: 0.86,
      aoTop: 1.0,
    });
  }

  // 4 gracefully splayed tapered smoked-walnut legs with brass ankle ferrules
  const bx = w * 0.5 - 0.075;
  const by = d * 0.5 - 0.070;
  const tx = w * 0.5 - 0.105;
  const ty = d * 0.5 - 0.095;
  const ferrZ = 0.068;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const x0 = sx * bx;
    const y0 = sy * by;
    const x1 = sx * tx;
    const y1 = sy * ty;
    const f = ferrZ / Math.max(0.2, drawerBot);
    const xf = x0 + (x1 - x0) * f;
    const yf = y0 + (y1 - y0) * f;
    brass.addTubeSegment([x0, y0, 0], [xf, yf, ferrZ], 0.015, 0.017, 12, 0.62, 0.90);
    walnut.addTubeSegment([xf, yf, ferrZ], [x1, y1, drawerBot + 0.018], 0.017, 0.024, 12, 0.74, 0.92);
  }

  // Slim architectural back organizer ledge if CAD totalHeight rises above topH
  if (totalH > topH + 0.14) {
    const shelfH = Math.min(totalH, topH + 0.34);
    const shelfD = Math.min(0.12, d * 0.21);
    const shelfY = -d * 0.5 + shelfD * 0.5 + 0.008;
    oak.addRoundedSlab({
      cx: 0,
      cy: shelfY,
      width: w - 0.04,
      depth: shelfD,
      zMin: shelfH - 0.022,
      zMax: shelfH,
      cornerRadius: 0.012,
      bevel: 0.006,
      aoBottom: 0.78,
      aoTop: 1.0,
    });
    for (const side of [-1, 1]) {
      const ux = side * (w * 0.5 - 0.07);
      brass.addTubeSegment([ux, shelfY, topH - 0.002], [ux, shelfY, shelfH - 0.018], 0.009, 0.009, 10, 0.80, 0.96);
    }
  }

  return finalizeParts([
    ["oak", oak],
    ["walnut", walnut],
    ["brass", brass],
  ]);
}

/**
 * 5. Sculpted Fluted-Oak & Backlit Architectural Mirror Vanity Table (`Makyaj masası`).
 */
export function buildVanityTableBundle(params: {
  width: number;
  depth: number;
  totalHeight: number;
}): MajorGeometryBundle {
  const w = Math.max(0.75, params.width);
  const d = Math.max(0.36, params.depth);
  const totalH = Math.max(1.20, params.totalHeight);

  const oak = new MajorMeshBuilder();
  const marble = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();
  const mirror = new MajorMeshBuilder();
  const led = new MajorMeshBuilder();

  const deskH = 0.76;
  const topThick = 0.026;
  const bodyBot = deskH - 0.15;

  // Calacatta Gold beveled vanity top
  marble.addRoundedSlab({
    width: w,
    depth: d,
    zMin: deskH - topThick,
    zMax: deskH,
    cornerRadius: 0.036,
    bevel: 0.010,
    aoBottom: 0.74,
    aoTop: 1.0,
  });

  // Fluted warm-oak floating vanity drawer carcass
  oak.addRoundedSlab({
    width: w - 0.04,
    depth: d - 0.04,
    zMin: bodyBot,
    zMax: deskH - topThick + 0.004,
    cornerRadius: 0.024,
    bevel: 0.008,
    aoBottom: 0.62,
    aoTop: 0.84,
  });

  // Subtle brass drawer pulls on front +Y face
  const pullY = (d - 0.04) * 0.5 + 0.008;
  for (const side of [-1, 1]) {
    brass.addBox({
      cx: side * (w * 0.22),
      cy: pullY,
      width: 0.11,
      depth: 0.010,
      zMin: (bodyBot + deskH - topThick) * 0.5 - 0.005,
      zMax: (bodyBot + deskH - topThick) * 0.5 + 0.005,
      aoBottom: 0.88,
      aoTop: 1.0,
    });
  }

  // Slender brushed-brass legs + horizontal side stretchers
  const lx = w * 0.5 - 0.06;
  const ly = d * 0.5 - 0.055;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    brass.addTubeSegment([sx * lx, sy * ly, 0], [sx * lx, sy * ly, bodyBot + 0.015], 0.012, 0.013, 12, 0.66, 0.94);
  }
  brass.addTubeSegment([-lx, -ly, 0.18], [-lx, ly, 0.18], 0.008, 0.008, 10, 0.72, 0.72);
  brass.addTubeSegment([lx, -ly, 0.18], [lx, ly, 0.18], 0.008, 0.008, 10, 0.72, 0.72);

  // Tall rounded architectural brass-framed mirror along -Y back edge with warm LED halo
  const mirW = Math.min(w * 0.74, 0.78);
  const mirBot = deskH + 0.045;
  const mirTop = Math.max(mirBot + 0.55, totalH - 0.02);
  const mirY = -d * 0.5 + 0.032;

  brass.addRoundedSlab({
    cx: 0,
    cy: mirY,
    width: mirW,
    depth: 0.026,
    zMin: mirBot,
    zMax: mirTop,
    cornerRadius: mirW * 0.34,
    bevel: 0.008,
    cornerSegs: 10,
    bevelSegs: 3,
    aoBottom: 0.84,
    aoTop: 1.0,
  });
  mirror.addRoundedSlab({
    cx: 0,
    cy: mirY + 0.012,
    width: mirW - 0.030,
    depth: 0.010,
    zMin: mirBot + 0.015,
    zMax: mirTop - 0.015,
    cornerRadius: (mirW - 0.030) * 0.34,
    bevel: 0.003,
    cornerSegs: 10,
    bevelSegs: 2,
    aoBottom: 0.94,
    aoTop: 1.0,
  });
  // Warm rear backlit LED halo peeking cleanly behind the mirror
  led.addRoundedSlab({
    cx: 0,
    cy: mirY - 0.014,
    width: mirW - 0.05,
    depth: 0.008,
    zMin: mirBot + 0.03,
    zMax: mirTop - 0.03,
    cornerRadius: (mirW - 0.05) * 0.32,
    bevel: 0.002,
    cornerSegs: 8,
    bevelSegs: 2,
    aoBottom: 1.0,
    aoTop: 1.0,
  });
  // Two brass mounting posts linking mirror frame cleanly to vanity top
  for (const side of [-1, 1]) {
    brass.addTubeSegment(
      [side * mirW * 0.24, mirY, deskH - 0.002],
      [side * mirW * 0.24, mirY, mirBot + 0.02],
      0.009,
      0.009,
      10,
      0.80,
      0.95,
    );
  }

  return finalizeParts([
    ["oak", oak],
    ["marble", marble],
    ["brass", brass],
    ["mirrorGlass", mirror],
    ["ledStrip", led],
  ]);
}

/* ============================================================================
 * STEP 4 BUILDERS: APPLIANCES, KITCHEN TRIM, TV WALLS, BATHROOM, STORAGE
 * ============================================================================ */

/**
 * 6. Sculpted Brushed Dark-Inox Built-In Refrigerator (`Buzdolabı`).
 */
export function buildFridgeBundle(params: {
  width: number;
  depth: number;
  height: number;
}): MajorGeometryBundle {
  const w = Math.max(0.55, params.width);
  const d = Math.max(0.55, params.depth);
  const h = Math.max(1.65, params.height);

  const dark = new MajorMeshBuilder();
  const brushed = new MajorMeshBuilder();
  const led = new MajorMeshBuilder();

  const plinthH = 0.045;
  const doorDepth = 0.058;
  const splitZ = h * 0.37;

  // Recessed dark stainless plinth
  dark.addRoundedSlab({
    cx: 0,
    cy: -0.02,
    width: w - 0.04,
    depth: d - 0.06,
    zMin: 0,
    zMax: plinthH + 0.01,
    cornerRadius: 0.008,
    bevel: 0.004,
    aoBottom: 0.44,
    aoTop: 0.68,
  });

  // Main appliance body carcass
  dark.addRoundedSlab({
    cx: 0,
    cy: -doorDepth * 0.5,
    width: w - 0.008,
    depth: d - doorDepth,
    zMin: plinthH,
    zMax: h - 0.004,
    cornerRadius: 0.014,
    bevel: 0.008,
    aoBottom: 0.58,
    aoTop: 0.94,
  });

  // Lower beveled freezer door & upper beveled fresh-food door (+Y front face)
  const doorY = d * 0.5 - doorDepth * 0.5;
  dark.addRoundedSlab({
    cx: 0,
    cy: doorY,
    width: w - 0.004,
    depth: doorDepth,
    zMin: plinthH + 0.006,
    zMax: splitZ - 0.006,
    cornerRadius: 0.014,
    bevel: 0.010,
    aoBottom: 0.66,
    aoTop: 0.94,
  });
  dark.addRoundedSlab({
    cx: 0,
    cy: doorY,
    width: w - 0.004,
    depth: doorDepth,
    zMin: splitZ + 0.006,
    zMax: h - 0.006,
    cornerRadius: 0.014,
    bevel: 0.010,
    aoBottom: 0.78,
    aoTop: 0.98,
  });

  // Brushed satin-inox architectural vertical pocket handle accents on +Y front face
  const handleX = -w * 0.5 + 0.055;
  const handleY = d * 0.5 + 0.018;
  brushed.addTubeSegment([handleX, handleY, splitZ + 0.08], [handleX, handleY, h * 0.72], 0.010, 0.010, 12, 0.84, 0.96);
  brushed.addTubeSegment([handleX, handleY - 0.022, splitZ + 0.11], [handleX, handleY, splitZ + 0.11], 0.007, 0.007, 8, 0.80, 0.92);
  brushed.addTubeSegment([handleX, handleY - 0.022, h * 0.70], [handleX, handleY, h * 0.70], 0.007, 0.007, 8, 0.80, 0.92);

  // Horizontal brushed inox accent bar on lower freezer drawer
  brushed.addTubeSegment([-w * 0.30, handleY, splitZ - 0.055], [w * 0.30, handleY, splitZ - 0.055], 0.009, 0.009, 12, 0.84, 0.94);

  // Minimalist warm digital temperature display strip
  led.addBox({
    cx: w * 0.18,
    cy: d * 0.5 + 0.002,
    width: 0.072,
    depth: 0.004,
    zMin: h * 0.68,
    zMax: h * 0.68 + 0.016,
    aoBottom: 1.0,
    aoTop: 1.0,
  });

  return finalizeParts([
    ["inoxDark", dark],
    ["inoxBrushed", brushed],
    ["ledStrip", led],
  ]);
}

/**
 * 7. Sculpted Brushed-Inox Architectural Dishwasher (`Bulaşık makinesi`).
 */
export function buildDishwasherBundle(params: {
  width: number;
  depth: number;
  height: number;
}): MajorGeometryBundle {
  const w = Math.max(0.44, params.width);
  const d = Math.max(0.50, params.depth);
  const h = Math.max(0.76, params.height);

  const brushed = new MajorMeshBuilder();
  const dark = new MajorMeshBuilder();
  const led = new MajorMeshBuilder();

  const plinthH = 0.095;
  const ctrlH = 0.115;

  // Dark recessed toe-kick plinth
  dark.addRoundedSlab({
    cx: 0,
    cy: -0.03,
    width: w - 0.03,
    depth: d - 0.06,
    zMin: 0,
    zMax: plinthH + 0.01,
    cornerRadius: 0.006,
    bevel: 0.003,
    aoBottom: 0.44,
    aoTop: 0.66,
  });

  // Rear appliance housing
  dark.addRoundedSlab({
    cx: 0,
    cy: -0.02,
    width: w - 0.008,
    depth: d - 0.04,
    zMin: plinthH,
    zMax: h - 0.004,
    cornerRadius: 0.010,
    bevel: 0.006,
    aoBottom: 0.58,
    aoTop: 0.90,
  });

  // Brushed stainless beveled front door panel
  brushed.addRoundedSlab({
    cx: 0,
    cy: d * 0.5 - 0.018,
    width: w - 0.006,
    depth: 0.036,
    zMin: plinthH + 0.005,
    zMax: h - ctrlH - 0.006,
    cornerRadius: 0.009,
    bevel: 0.007,
    aoBottom: 0.68,
    aoTop: 0.96,
  });

  // Dark inox top control fascia + recessed pocket grip & minimal status indicator
  dark.addRoundedSlab({
    cx: 0,
    cy: d * 0.5 - 0.018,
    width: w - 0.006,
    depth: 0.036,
    zMin: h - ctrlH,
    zMax: h - 0.006,
    cornerRadius: 0.008,
    bevel: 0.006,
    aoBottom: 0.80,
    aoTop: 0.96,
  });
  brushed.addBox({
    cx: 0,
    cy: d * 0.5 + 0.003,
    width: w * 0.42,
    depth: 0.010,
    zMin: h - ctrlH * 0.52,
    zMax: h - ctrlH * 0.34,
    aoBottom: 0.86,
    aoTop: 1.0,
  });
  led.addBox({
    cx: w * 0.28,
    cy: d * 0.5 + 0.002,
    width: 0.036,
    depth: 0.003,
    zMin: h - ctrlH * 0.50,
    zMax: h - ctrlH * 0.40,
    aoBottom: 1.0,
    aoTop: 1.0,
  });

  return finalizeParts([
    ["inoxBrushed", brushed],
    ["inoxDark", dark],
    ["ledStrip", led],
  ]);
}

/**
 * 8. Sculpted Floating Architectural TV Media Console + Vertical Fluted Wood Wall (`TV ünitesi`).
 * Console top is locked STRICTLY to `topHeight` (0.525 m) so vases & books sit flush!
 */
export function buildTvUnitBundle(params: {
  width: number;
  depth: number;
  topHeight: number;
  totalHeight: number;
}): MajorGeometryBundle {
  const w = Math.max(1.20, params.width);
  const d = Math.max(0.32, params.depth);
  const topH = Math.max(0.38, params.topHeight);
  const totalH = Math.max(topH, params.totalHeight);

  const lacquer = new MajorMeshBuilder();
  const travertine = new MajorMeshBuilder();
  const darkOak = new MajorMeshBuilder();
  const walnut = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();
  const led = new MajorMeshBuilder();

  const plinthH = 0.095;
  const slabThick = 0.030;

  // Recessed shadow-gap dark walnut plinth (floating illusion)
  walnut.addRoundedSlab({
    cx: 0,
    cy: -0.04,
    width: w - 0.16,
    depth: d - 0.10,
    zMin: 0,
    zMax: plinthH + 0.015,
    cornerRadius: 0.014,
    bevel: 0.006,
    aoBottom: 0.42,
    aoTop: 0.66,
  });

  // Warm ambient LED strip tucked beneath the floating console front edge
  led.addBox({
    cx: 0,
    cy: d * 0.5 - 0.05,
    width: w - 0.18,
    depth: 0.012,
    zMin: plinthH - 0.008,
    zMax: plinthH + 0.004,
    aoBottom: 1.0,
    aoTop: 1.0,
  });

  // Main matte-lacquer media console body
  lacquer.addRoundedSlab({
    cx: 0,
    cy: -0.005,
    width: w,
    depth: d - 0.018,
    zMin: plinthH,
    zMax: topH - slabThick + 0.004,
    cornerRadius: 0.016,
    bevel: 0.008,
    aoBottom: 0.64,
    aoTop: 0.90,
  });

  // Beveled honed travertine stone console top slab (exact top at topH!)
  travertine.addRoundedSlab({
    cx: 0,
    cy: 0,
    width: w + 0.012,
    depth: d + 0.008,
    zMin: topH - slabThick,
    zMax: topH,
    cornerRadius: 0.016,
    bevel: 0.009,
    aoBottom: 0.78,
    aoTop: 1.0,
  });

  // 3 or 4 crisp beveled matte-lacquer drawer fronts with brass lip pulls
  const bays = w > 2.0 ? 4 : 3;
  const bayGap = 0.008;
  const bayW = (w - 0.04 - bayGap * (bays - 1)) / bays;
  const frontY = d * 0.5 - 0.005;
  for (let i = 0; i < bays; i++) {
    const bx = -w * 0.5 + 0.02 + bayW * 0.5 + i * (bayW + bayGap);
    lacquer.addRoundedSlab({
      cx: bx,
      cy: frontY,
      width: bayW,
      depth: 0.018,
      zMin: plinthH + 0.012,
      zMax: topH - slabThick - 0.010,
      cornerRadius: 0.006,
      bevel: 0.004,
      aoBottom: 0.74,
      aoTop: 0.96,
    });
    brass.addBox({
      cx: bx,
      cy: frontY + 0.012,
      width: Math.min(0.18, bayW * 0.34),
      depth: 0.009,
      zMin: topH - slabThick - 0.032,
      zMax: topH - slabThick - 0.022,
      aoBottom: 0.90,
      aoTop: 1.0,
    });
  }

  // Full-height architectural vertical slatted wood wall feature behind TV
  if (totalH > topH + 0.35) {
    const panelY = -d * 0.5 + 0.018;
    // Recessed dark acoustic felt / walnut shadow backing
    walnut.addBox({
      cx: 0,
      cy: panelY - 0.008,
      width: w,
      depth: 0.014,
      zMin: topH - 0.02,
      zMax: totalH,
      aoBottom: 0.52,
      aoTop: 0.78,
    });

    // Vertically fluted architectural dark-oak slats (crisp 12-tri architectural battens)
    const slatCount = Math.max(18, Math.min(34, Math.round(w * 14)));
    const slatStep = (w - 0.04) / slatCount;
    const slatW = slatStep * 0.62;
    for (let i = 0; i < slatCount; i++) {
      const sx = -w * 0.5 + 0.02 + (i + 0.5) * slatStep;
      darkOak.addBox({
        cx: sx,
        cy: panelY + 0.012,
        width: slatW,
        depth: 0.024,
        zMin: topH - 0.01,
        zMax: totalH - 0.008,
        aoBottom: 0.68,
        aoTop: 0.96,
      });
    }

    // Soft vertical warm LED cove glow strips framing left & right edges of the wall panel
    for (const side of [-1, 1]) {
      led.addBox({
        cx: side * (w * 0.5 - 0.008),
        cy: panelY - 0.004,
        width: 0.008,
        depth: 0.008,
        zMin: topH + 0.06,
        zMax: totalH - 0.06,
        aoBottom: 1.0,
        aoTop: 1.0,
      });
    }
  }

  return finalizeParts([
    ["matteLacquer", lacquer],
    ["travertineStone", travertine],
    ["darkOak", darkOak],
    ["walnut", walnut],
    ["brass", brass],
    ["ledStrip", led],
  ]);
}

/**
 * 9. Ultra-Slim Anodized-Aluminum & High-Clearcoat OLED TV (`Televizyon`).
 * Screen faces +Y, wall-mount rear at -Y.
 */
export function buildOledTvBundle(params: {
  width: number;
  depth: number;
  height: number;
}): MajorGeometryBundle {
  const w = Math.max(0.80, params.width);
  const d = Math.max(0.035, Math.min(0.11, params.depth));
  const h = Math.max(0.48, params.height);

  const bezel = new MajorMeshBuilder();
  const screen = new MajorMeshBuilder();
  const led = new MajorMeshBuilder();

  // Slim rear wall-mount electronics chassis
  bezel.addRoundedSlab({
    cx: 0,
    cy: -d * 0.22,
    width: w * 0.64,
    depth: Math.max(0.022, d * 0.52),
    zMin: h * 0.14,
    zMax: h * 0.82,
    cornerRadius: 0.012,
    bevel: 0.006,
    aoBottom: 0.52,
    aoTop: 0.78,
  });

  // Razor-thin anodized outer frame
  bezel.addRoundedSlab({
    cx: 0,
    cy: d * 0.22,
    width: w,
    depth: 0.018,
    zMin: 0,
    zMax: h,
    cornerRadius: 0.008,
    bevel: 0.004,
    aoBottom: 0.74,
    aoTop: 0.96,
  });

  // High-gloss dark OLED glass panel (+Y front face)
  screen.addRoundedSlab({
    cx: 0,
    cy: d * 0.22 + 0.009,
    width: w - 0.016,
    depth: 0.006,
    zMin: 0.008,
    zMax: h - 0.008,
    cornerRadius: 0.004,
    bevel: 0.0015,
    aoBottom: 0.94,
    aoTop: 1.0,
  });

  // Subtle warm rear ambient bias light strip
  led.addBox({
    cx: 0,
    cy: -d * 0.34,
    width: w * 0.72,
    depth: 0.006,
    zMin: h * 0.24,
    zMax: h * 0.76,
    aoBottom: 1.0,
    aoTop: 1.0,
  });

  return finalizeParts([
    ["inoxDark", bezel],
    ["oledGlass", screen],
    ["ledStrip", led],
  ]);
}

/**
 * 10. Sculpted Fluted-Oak & Ceramic Bathroom Vanity (`Lavabo ve dolap`).
 * Counter top is locked STRICTLY to `topHeight` so mounted faucets & soap sit 100% flush!
 */
export function buildBathroomVanityBundle(params: {
  width: number;
  depth: number;
  topHeight: number;
  isFloorStanding: boolean;
}): MajorGeometryBundle {
  const w = Math.max(0.40, params.width);
  const d = Math.max(0.30, params.depth);
  const topH = Math.max(0.38, params.topHeight);

  const oak = new MajorMeshBuilder();
  const ceramic = new MajorMeshBuilder();
  const walnut = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();
  const led = new MajorMeshBuilder();

  const topThick = 0.044;
  const plinthH = params.isFloorStanding ? 0.095 : 0.0;
  const bodyBot = plinthH;
  const bodyTop = topH - topThick;

  if (params.isFloorStanding) {
    walnut.addRoundedSlab({
      cx: 0,
      cy: -0.025,
      width: w - 0.06,
      depth: d - 0.06,
      zMin: 0,
      zMax: plinthH + 0.012,
      cornerRadius: 0.010,
      bevel: 0.005,
      aoBottom: 0.44,
      aoTop: 0.68,
    });
  } else {
    // Floating wall-hung warm under-vanity LED strip
    led.addBox({
      cx: 0,
      cy: -d * 0.12,
      width: w - 0.10,
      depth: 0.012,
      zMin: 0.002,
      zMax: 0.012,
      aoBottom: 1.0,
      aoTop: 1.0,
    });
  }

  // Main oak vanity carcass
  oak.addRoundedSlab({
    cx: 0,
    cy: -0.008,
    width: w - 0.012,
    depth: d - 0.024,
    zMin: bodyBot + 0.008,
    zMax: bodyTop + 0.004,
    cornerRadius: 0.014,
    bevel: 0.007,
    aoBottom: 0.62,
    aoTop: 0.90,
  });

  // Two vertically-stacked fluted drawer fronts on +Y face with champagne-brass bar pulls
  const drawSpan = Math.max(0.18, bodyTop - bodyBot - 0.024);
  const midZ = bodyBot + 0.012 + drawSpan * 0.5;
  const frontY = d * 0.5 - 0.012;
  const fluteCount = Math.max(7, Math.min(18, Math.round(w * 20)));
  const fluteStep = (w - 0.04) / fluteCount;

  for (const [z0, z1] of [
    [bodyBot + 0.014, midZ - 0.005],
    [midZ + 0.005, bodyTop - 0.008],
  ] as const) {
    if (z1 - z0 < 0.06) continue;
    for (let i = 0; i < fluteCount; i++) {
      const fx = -w * 0.5 + 0.02 + (i + 0.5) * fluteStep;
      oak.addBox({
        cx: fx,
        cy: frontY + 0.006,
        width: fluteStep * 0.72,
        depth: 0.014,
        zMin: z0,
        zMax: z1,
        aoBottom: 0.74,
        aoTop: 0.94,
      });
    }
    brass.addBox({
      cx: 0,
      cy: frontY + 0.016,
      width: Math.min(0.18, w * 0.34),
      depth: 0.009,
      zMin: z1 - 0.022,
      zMax: z1 - 0.012,
      aoBottom: 0.88,
      aoTop: 1.0,
    });
  }

  // Crisp glossy ceramic integrated vanity top slab (exact top at topH!)
  ceramic.addRoundedSlab({
    cx: 0,
    cy: 0,
    width: w + 0.008,
    depth: d + 0.008,
    zMin: bodyTop,
    zMax: topH,
    cornerRadius: 0.016,
    bevel: 0.009,
    aoBottom: 0.80,
    aoTop: 1.0,
  });

  // Subtle architectural brushed-brass basin trim surround inset cleanly forward of rear faucet deck
  brass.addRoundedSlab({
    cx: 0,
    cy: d * 0.08,
    width: w * 0.56,
    depth: d * 0.44,
    zMin: topH - 0.002,
    zMax: topH + 0.003,
    cornerRadius: Math.min(w, d) * 0.10,
    bevel: 0.002,
    aoBottom: 0.84,
    aoTop: 1.0,
  });

  return finalizeParts([
    ["oak", oak],
    ["ceramic", ceramic],
    ["walnut", walnut],
    ["brass", brass],
    ["ledStrip", led],
  ]);
}

/**
 * 11. Sculpted Fluted-Oak & Calacatta Marble Nightstand (`Komodin`).
 * Top surface is locked STRICTLY to `topHeight` (0.425–0.471 m) so bedside lamps sit 100% flush!
 */
export function buildNightstandBundle(params: {
  width: number;
  depth: number;
  topHeight: number;
  totalHeight: number;
}): MajorGeometryBundle {
  const w = Math.max(0.42, params.width);
  const d = Math.max(0.32, params.depth);
  const topH = Math.max(0.36, params.topHeight);
  const totalH = Math.max(topH, params.totalHeight);

  const oak = new MajorMeshBuilder();
  const marble = new MajorMeshBuilder();
  const walnut = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();

  const legH = Math.min(0.11, topH * 0.24);
  const topThick = 0.024;
  const bodyTop = topH - topThick;

  // Four slender tapered walnut legs with brass tips
  const lx = w * 0.5 - 0.055;
  const ly = d * 0.5 - 0.050;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    brass.addTubeSegment([sx * lx, sy * ly, 0], [sx * lx, sy * ly, legH * 0.42], 0.011, 0.012, 10, 0.60, 0.88);
    walnut.addTubeSegment([sx * lx, sy * ly, legH * 0.40], [sx * lx, sy * ly, legH + 0.015], 0.012, 0.016, 10, 0.72, 0.90);
  }

  // Main oak nightstand carcass
  oak.addRoundedSlab({
    cx: 0,
    cy: -0.006,
    width: w - 0.012,
    depth: d - 0.020,
    zMin: legH,
    zMax: bodyTop + 0.004,
    cornerRadius: 0.022,
    bevel: 0.008,
    aoBottom: 0.64,
    aoTop: 0.90,
  });

  // Two beveled drawer fronts + brushed-brass linear pulls on +Y face
  const midZ = (legH + bodyTop) * 0.5;
  const frontY = d * 0.5 - 0.008;
  for (const [z0, z1] of [
    [legH + 0.010, midZ - 0.004],
    [midZ + 0.004, bodyTop - 0.008],
  ] as const) {
    oak.addRoundedSlab({
      cx: 0,
      cy: frontY + 0.006,
      width: w - 0.040,
      depth: 0.014,
      zMin: z0,
      zMax: z1,
      cornerRadius: 0.008,
      bevel: 0.004,
      aoBottom: 0.74,
      aoTop: 0.96,
    });
    brass.addBox({
      cx: 0,
      cy: frontY + 0.016,
      width: Math.min(0.12, w * 0.28),
      depth: 0.009,
      zMin: (z0 + z1) * 0.5 - 0.004,
      zMax: (z0 + z1) * 0.5 + 0.004,
      aoBottom: 0.88,
      aoTop: 1.0,
    });
  }

  // Beveled Calacatta Gold marble tabletop (exact top at topH!)
  marble.addRoundedSlab({
    cx: 0,
    cy: 0,
    width: w,
    depth: d,
    zMin: bodyTop,
    zMax: topH,
    cornerRadius: 0.024,
    bevel: 0.008,
    aoBottom: 0.80,
    aoTop: 1.0,
  });

  // Subtle low 4cm smoked-walnut architectural backsplash curb along rear edge (never obstructs wall sockets)
  if (totalH > topH + 0.08) {
    walnut.addBox({
      cx: 0,
      cy: -d * 0.5 + 0.011,
      width: w - 0.012,
      depth: 0.018,
      zMin: topH - 0.004,
      zMax: topH + 0.042,
      aoBottom: 0.72,
      aoTop: 0.96,
    });
  }

  return finalizeParts([
    ["oak", oak],
    ["marble", marble],
    ["walnut", walnut],
    ["brass", brass],
  ]);
}

/**
 * 12. Sculpted Architectural Floor-to-Ceiling Wardrobe (`Gardırop`).
 */
export function buildWardrobeBundle(params: {
  width: number;
  depth: number;
  height: number;
}): MajorGeometryBundle {
  const w = Math.max(0.80, params.width);
  const d = Math.max(0.45, params.depth);
  const h = Math.max(1.90, params.height);

  const lacquer = new MajorMeshBuilder();
  const warmLacquer = new MajorMeshBuilder();
  const walnut = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();

  const plinthH = 0.065;
  const doorThick = 0.024;

  // Dark recessed architectural toe-kick plinth
  walnut.addRoundedSlab({
    cx: 0,
    cy: -0.025,
    width: w - 0.05,
    depth: d - 0.06,
    zMin: 0,
    zMax: plinthH + 0.010,
    cornerRadius: 0.008,
    bevel: 0.004,
    aoBottom: 0.44,
    aoTop: 0.68,
  });

  // Main outer carcass
  lacquer.addRoundedSlab({
    cx: 0,
    cy: -doorThick * 0.5,
    width: w,
    depth: d - doorThick,
    zMin: plinthH,
    zMax: h,
    cornerRadius: 0.010,
    bevel: 0.006,
    aoBottom: 0.62,
    aoTop: 0.94,
  });

  // Beveled architectural door leaves with shadow gaps & full-height brass/walnut pulls
  const doors = w > 1.55 ? 3 : 2;
  const gap = 0.008;
  const doorW = (w - 0.016 - gap * (doors - 1)) / doors;
  const doorY = d * 0.5 - doorThick * 0.5;

  for (let i = 0; i < doors; i++) {
    const dx = -w * 0.5 + 0.008 + doorW * 0.5 + i * (doorW + gap);
    warmLacquer.addRoundedSlab({
      cx: dx,
      cy: doorY,
      width: doorW,
      depth: doorThick,
      zMin: plinthH + 0.008,
      zMax: h - 0.010,
      cornerRadius: 0.007,
      bevel: 0.005,
      aoBottom: 0.72,
      aoTop: 0.96,
    });

    // Long slender brushed-brass architectural handle bar near meeting stile
    const handleSide = i % 2 === 0 ? 1 : -1;
    const hx = dx + handleSide * (doorW * 0.5 - 0.042);
    const hy = d * 0.5 + 0.015;
    brass.addTubeSegment([hx, hy, h * 0.34], [hx, hy, h * 0.64], 0.0085, 0.0085, 10, 0.84, 0.98);
    brass.addTubeSegment([hx, hy - 0.018, h * 0.37], [hx, hy, h * 0.37], 0.006, 0.006, 8, 0.78, 0.92);
    brass.addTubeSegment([hx, hy - 0.018, h * 0.61], [hx, hy, h * 0.61], 0.006, 0.006, 8, 0.78, 0.92);
  }

  return finalizeParts([
    ["matteLacquer", lacquer],
    ["warmLacquer", warmLacquer],
    ["walnut", walnut],
    ["brass", brass],
  ]);
}

/**
 * 13. Non-Destructive Precision Architectural Trim Overlay for L-Shaped Kitchen Counter (`Mutfak tezgâhı`).
 * Never replaces or moves CAD counter geometry; adds beveled Calacatta Gold front-edge fascia flush at `topZ`,
 * warm recessed under-cabinet LED task lighting at `upperCabZ`, and champagne-brass recessed lip pulls.
 */
export function buildKitchenCounterOverlayBundle(params: {
  legs: readonly CounterLegRect[];
  topZ: number;
  upperCabZ: number;
}): MajorGeometryBundle {
  const marble = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();
  const led = new MajorMeshBuilder();

  const fasciaH = 0.038;
  const topZ = params.topZ;
  const ledZ = params.upperCabZ;

  // Compute overall L-counter bounding center to identify room-facing vs wall-facing edges cleanly
  let oMinX = Infinity, oMaxX = -Infinity, oMinY = Infinity, oMaxY = -Infinity;
  for (const r of params.legs) {
    if (r.minX < oMinX) oMinX = r.minX;
    if (r.maxX > oMaxX) oMaxX = r.maxX;
    if (r.minY < oMinY) oMinY = r.minY;
    if (r.maxY > oMaxY) oMaxY = r.maxY;
  }

  for (const r of params.legs) {
    const rw = r.maxX - r.minX;
    const rd = r.maxY - r.minY;
    const cx = (r.minX + r.maxX) * 0.5;
    const cy = (r.minY + r.maxY) * 0.5;
    if (rw < 0.15 || rd < 0.15) continue;

    // Beveled Calacatta Gold outer fascia lip hugging exact counter rim at `topZ` (+2.5 mm proud)
    const isLongY = rd > rw;
    const lipThick = 0.014;
    if (isLongY) {
      // Determine which X face is the room-facing front (the one further from outer bounding wall)
      const leftDist = Math.abs(r.minX - oMinX);
      const rightDist = Math.abs(oMaxX - r.maxX);
      const frontX = leftDist < rightDist ? r.maxX : r.minX;
      const sign = leftDist < rightDist ? 1 : -1;
      const wallX = leftDist < rightDist ? r.minX : r.maxX;

      marble.addRoundedSlab({
        cx: frontX + sign * 0.002,
        cy,
        width: lipThick,
        depth: rd + 0.008,
        zMin: topZ - fasciaH,
        zMax: topZ + 0.001,
        cornerRadius: 0.004,
        bevel: 0.004,
        aoBottom: 0.78,
        aoTop: 1.0,
      });
      brass.addBox({
        cx: frontX + sign * 0.003,
        cy,
        width: 0.008,
        depth: Math.max(0.4, rd - 0.16),
        zMin: topZ - fasciaH - 0.022,
        zMax: topZ - fasciaH - 0.010,
        aoBottom: 0.84,
        aoTop: 1.0,
      });
      // Warm under-cabinet task LED bar tucked beneath upper wall cabinets!
      led.addBox({
        cx: wallX + sign * 0.14,
        cy,
        width: 0.016,
        depth: Math.max(0.4, rd - 0.24),
        zMin: ledZ - 0.008,
        zMax: ledZ + 0.004,
        aoBottom: 1.0,
        aoTop: 1.0,
      });
    } else {
      const botDist = Math.abs(r.minY - oMinY);
      const topDist = Math.abs(oMaxY - r.maxY);
      const frontY = botDist < topDist ? r.maxY : r.minY;
      const sign = botDist < topDist ? 1 : -1;
      const wallY = botDist < topDist ? r.minY : r.maxY;

      marble.addRoundedSlab({
        cx,
        cy: frontY + sign * 0.002,
        width: rw + 0.008,
        depth: lipThick,
        zMin: topZ - fasciaH,
        zMax: topZ + 0.001,
        cornerRadius: 0.004,
        bevel: 0.004,
        aoBottom: 0.78,
        aoTop: 1.0,
      });
      brass.addBox({
        cx,
        cy: frontY + sign * 0.003,
        width: Math.max(0.4, rw - 0.16),
        depth: 0.008,
        zMin: topZ - fasciaH - 0.022,
        zMax: topZ - fasciaH - 0.010,
        aoBottom: 0.84,
        aoTop: 1.0,
      });
      led.addBox({
        cx,
        cy: wallY + sign * 0.14,
        width: Math.max(0.4, rw - 0.24),
        depth: 0.016,
        zMin: ledZ - 0.008,
        zMax: ledZ + 0.004,
        aoBottom: 1.0,
        aoTop: 1.0,
      });
    }
  }

  return finalizeParts([
    ["marble", marble],
    ["brass", brass],
    ["ledStrip", led],
  ]);
}

/**
 * 14. Non-Destructive Architectural Frame & Brushed-Brass Pull Overlay for Tall Kitchen Cabinets
 * (`Fırın dolabı` / `Kombi dolabı`). Preserves CAD oven/boiler cutout 100% untouched!
 */
export function buildTallCabinetOverlayBundle(params: {
  width: number;
  depth: number;
  height: number;
  isBoiler: boolean;
}): MajorGeometryBundle {
  const w = Math.max(0.45, params.width);
  const d = Math.max(0.32, params.depth);
  const h = Math.max(1.50, params.height);

  const lacquer = new MajorMeshBuilder();
  const brass = new MajorMeshBuilder();
  const frontY = d * 0.5 + 0.004;

  // Crisp top architectural shadow-reveal crown trim
  lacquer.addRoundedSlab({
    cx: 0,
    cy: 0,
    width: w + 0.010,
    depth: d + 0.010,
    zMin: h - 0.026,
    zMax: h + 0.002,
    cornerRadius: 0.006,
    bevel: 0.004,
    aoBottom: 0.78,
    aoTop: 0.96,
  });

  // Left & right slender vertical architectural edge pilasters along front face
  for (const side of [-1, 1]) {
    lacquer.addBox({
      cx: side * (w * 0.5 - 0.006),
      cy: frontY - 0.002,
      width: 0.016,
      depth: 0.012,
      zMin: 0.06,
      zMax: h - 0.024,
      aoBottom: 0.68,
      aoTop: 0.92,
    });
  }

  // Brushed champagne-brass cabinet pulls positioned safely above/below any built-in oven cavity
  // (Boiler niches are open cavities in Selvi kitchens, so omit any floating door handle there.)
  if (!params.isBoiler) {
    // Lower drawer pull + upper storage door pull (avoids oven/microwave zone 0.72..1.68 m)
    brass.addBox({
      cx: 0,
      cy: frontY + 0.010,
      width: Math.min(0.24, w * 0.42),
      depth: 0.010,
      zMin: 0.62,
      zMax: 0.634,
      aoBottom: 0.86,
      aoTop: 1.0,
    });
    if (h > 1.85) {
      brass.addBox({
        cx: 0,
        cy: frontY + 0.010,
        width: Math.min(0.24, w * 0.42),
        depth: 0.010,
        zMin: h - 0.34,
        zMax: h - 0.326,
        aoBottom: 0.86,
        aoTop: 1.0,
      });
    }
  }

  return finalizeParts([
    ["warmLacquer", lacquer],
    ["brass", brass],
  ]);
}
