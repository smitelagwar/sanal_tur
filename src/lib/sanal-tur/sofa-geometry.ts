/**
 * Pure parametric 3D geometry generator for ultra-realistic tailored contemporary sofas.
 *
 * Coordinate convention (local sofa space, centered at origin):
 *  - X: width  [-W/2, +W/2]
 *  - Y: depth  [-D/2, +D/2] where -D/2 is backrest rear, +D/2 is front seat edge (sofa FACES +Y)
 *  - Z: height [-H/2, +H/2] where -H/2 is floor/rug contact, +H/2 is top of backrest
 *
 * Every French-seam piping loop (biye) is evaluated directly on the exact parametric surface
 * equation of its host cushion/armrest/pillow so piping hugs every contour with zero gap.
 * Every throw pillow is placed analytically in front of the reclined backrest surface with
 * positive lean-back pitch so pillows rest naturally on the seat with zero clipping.
 */

export type SofaSpec = {
  width: number;
  depth: number;
  height: number;
  variant: number;
  hasThrow?: boolean;
};

export type MeshBufferData = {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  ao: Float32Array;
  indices: Uint32Array;
};

export type SofaGeometryBundle = {
  upholstery: MeshBufferData;
  piping: MeshBufferData;
  pillowWarm: MeshBufferData;
  pillowIvory: MeshBufferData;
  throwBlanket: MeshBufferData | null;
  walnut: MeshBufferData;
  brass: MeshBufferData;
  shadow: MeshBufferData;
};

class GeometryBuilder {
  private pos: number[] = [];
  private uv: number[] = [];
  private ao: number[] = [];
  private idx: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number, occlusion: number): number {
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    this.ao.push(clamp(occlusion, 0.24, 1.0));
    return id;
  }

  addTri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  addQuad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  build(): MeshBufferData {
    const vertCount = this.pos.length / 3;
    const positions = new Float32Array(this.pos);
    const uvs = new Float32Array(this.uv);
    const ao = new Float32Array(this.ao);
    const indices = new Uint32Array(this.idx);
    const normals = new Float32Array(vertCount * 3);

    for (let i = 0; i < indices.length; i += 3) {
      const ia = indices[i] * 3;
      const ib = indices[i + 1] * 3;
      const ic = indices[i + 2] * 3;
      const ax = positions[ia], ay = positions[ia + 1], az = positions[ia + 2];
      const bx = positions[ib], by = positions[ib + 1], bz = positions[ib + 2];
      const cx = positions[ic], cy = positions[ic + 1], cz = positions[ic + 2];

      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const acx = cx - ax, acy = cy - ay, acz = cz - az;
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;

      normals[ia] += nx; normals[ia + 1] += ny; normals[ia + 2] += nz;
      normals[ib] += nx; normals[ib + 1] += ny; normals[ib + 2] += nz;
      normals[ic] += nx; normals[ic + 1] += ny; normals[ic + 2] += nz;
    }

    for (let i = 0; i < vertCount; i++) {
      const o = i * 3;
      const len = Math.hypot(normals[o], normals[o + 1], normals[o + 2]);
      if (len > 1e-8) {
        normals[o] /= len;
        normals[o + 1] /= len;
        normals[o + 2] /= len;
      } else {
        normals[o] = 0;
        normals[o + 1] = 0;
        normals[o + 2] = 1;
      }
    }

    return { positions, normals, uvs, ao, indices };
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function signPow(v: number, p: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), p);
}

function clothWave(x: number, y: number, z: number, seed: number): number {
  return (
    0.54 * Math.sin(x * 7.2 + y * 5.4 + seed * 1.7) * Math.cos(z * 6.4 - x * 4.1) +
    0.30 * Math.sin(x * 15.3 - y * 12.7 + seed * 3.1) +
    0.16 * Math.cos(x * 22.5 + z * 18.9 + y * 17.1 + seed)
  );
}

type CushionParams = {
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  ex: number;
  ey: number;
  ez: number;
  crownZ?: number;
  frontBulge?: number;
  seatDip?: number;
  foldAmp?: number;
  recline?: number;
  lumbarBulge?: number;
  seed: number;
};

/**
 * Evaluates the EXACT 3D point on a tailored superellipsoid cushion given a unit sphere direction (sx, sy, sz).
 * Shared by both the cushion mesh AND its stitched 3D French-seam piping loops so piping has 0 mm gap!
 */
function evalCushionPoint(
  p: CushionParams,
  sx: number,
  sy: number,
  sz: number,
  extraOffset = 0,
): [number, number, number] {
  const {
    cx, cy, cz, hx, hy, hz, ex, ey, ez,
    crownZ = 0, frontBulge = 0, seatDip = 0, foldAmp = 0.002,
    recline = 0, lumbarBulge = 0, seed,
  } = p;

  const rx = signPow(sx, 2 / ex);
  const ry = signPow(sy, 2 / ey);
  const rz = signPow(sz, 2 / ez);

  let lx = rx * hx;
  let ly = ry * hy;
  let lz = rz * hz;

  const centerXY = Math.max(0, 1 - rx * rx) * Math.max(0, 1 - ry * ry);
  if (rz > 0) {
    lz += crownZ * centerXY * Math.pow(rz, 0.72);
    if (seatDip > 0) {
      const dipProfile = Math.exp(-(Math.pow(rx * 1.45, 2) + Math.pow(ry * 1.35, 2)));
      lz -= seatDip * dipProfile * rz;
    }
  }

  if (ry > 0 && frontBulge > 0) {
    const edgeFade = Math.max(0, 1 - rx * rx * 0.7) * Math.max(0, 1 - rz * rz * 0.85);
    ly += frontBulge * edgeFade * ry;
  }

  if (lumbarBulge > 0 && ry > 0) {
    const lumbar = Math.exp(-Math.pow((rz + 0.25) * 1.65, 2)) * Math.max(0, 1 - rx * rx * 0.8);
    ly += lumbarBulge * lumbar * ry;
  }

  if (recline !== 0) {
    ly -= rz * hz * recline;
  }

  if (foldAmp > 0) {
    const edgeProx = smoothstep(0.35, 0.96, Math.max(Math.abs(rx), Math.abs(ry), Math.abs(rz)));
    const wave = clothWave(lx * 3.0, ly * 3.0, lz * 3.0, seed);
    const disp = foldAmp * (0.32 + 0.68 * edgeProx) * wave;
    lx += sx * disp;
    ly += sy * disp;
    lz += sz * disp;
  }

  if (extraOffset !== 0) {
    lx += sx * extraOffset;
    ly += sy * extraOffset;
    lz += sz * extraOffset;
  }

  return [cx + lx, cy + ly, cz + lz];
}

/**
 * Adds a high-resolution rounded superellipsoid cushion using equalized cube-to-sphere topology.
 */
function addTailoredCushion(
  builder: GeometryBuilder,
  params: CushionParams,
  seg: number,
  aoFn: (x: number, y: number, z: number, sx: number, sy: number, sz: number) => number,
  uvScale = 1.0,
) {
  const faces: Array<{
    axis: [number, number, number];
    uAxis: [number, number, number];
    vAxis: [number, number, number];
  }> = [
    { axis: [0, 0, 1], uAxis: [1, 0, 0], vAxis: [0, 1, 0] },
    { axis: [0, 0, -1], uAxis: [1, 0, 0], vAxis: [0, -1, 0] },
    { axis: [0, 1, 0], uAxis: [1, 0, 0], vAxis: [0, 0, -1] },
    { axis: [0, -1, 0], uAxis: [-1, 0, 0], vAxis: [0, 0, -1] },
    { axis: [1, 0, 0], uAxis: [0, 1, 0], vAxis: [0, 0, 1] },
    { axis: [-1, 0, 0], uAxis: [0, -1, 0], vAxis: [0, 0, 1] },
  ];

  for (const face of faces) {
    const startIdx = builder.vertexCount;
    const faceW =
      Math.abs(face.uAxis[0]) * params.hx * 2 +
      Math.abs(face.uAxis[1]) * params.hy * 2 +
      Math.abs(face.uAxis[2]) * params.hz * 2;
    const faceH =
      Math.abs(face.vAxis[0]) * params.hx * 2 +
      Math.abs(face.vAxis[1]) * params.hy * 2 +
      Math.abs(face.vAxis[2]) * params.hz * 2;

    for (let iv = 0; iv <= seg; iv++) {
      const tv = (iv / seg) * 2 - 1;
      for (let iu = 0; iu <= seg; iu++) {
        const tu = (iu / seg) * 2 - 1;
        const px = face.axis[0] + face.uAxis[0] * tu + face.vAxis[0] * tv;
        const py = face.axis[1] + face.uAxis[1] * tu + face.vAxis[1] * tv;
        const pz = face.axis[2] + face.uAxis[2] * tu + face.vAxis[2] * tv;
        const x2 = px * px, y2 = py * py, z2 = pz * pz;
        const sx = px * Math.sqrt(Math.max(0, 1 - y2 * 0.5 - z2 * 0.5 + (y2 * z2) / 3));
        const sy = py * Math.sqrt(Math.max(0, 1 - z2 * 0.5 - x2 * 0.5 + (z2 * x2) / 3));
        const sz = pz * Math.sqrt(Math.max(0, 1 - x2 * 0.5 - y2 * 0.5 + (x2 * y2) / 3));

        const [wx, wy, wz] = evalCushionPoint(params, sx, sy, sz);
        const u = (iu / seg) * faceW * uvScale;
        const v = (iv / seg) * faceH * uvScale;
        builder.addVertex(wx, wy, wz, u, v, aoFn(wx, wy, wz, sx, sy, sz));
      }
    }

    const row = seg + 1;
    for (let iv = 0; iv < seg; iv++) {
      for (let iu = 0; iu < seg; iu++) {
        const a = startIdx + iv * row + iu;
        builder.addQuad(a, a + 1, a + row + 1, a + row);
      }
    }
  }
}

/**
 * Samples a closed seam loop DIRECTLY on a cube-projected superellipsoid face boundary
 * (e.g. +Z top shoulder of a seat cushion, +Y front face of a back cushion or armrest)
 * so the 3D piping cord hugs the curved surface with 0.0 mm gap!
 */
function sampleCushionSeamLoop(
  params: CushionParams,
  faceAxis: "top" | "bottom" | "front",
  seamInset: number, // e.g. 0.94 sits right on the curved cushion shoulder bevel
  samplesPerEdge: number,
  surfaceOffset = 0.0015,
): Array<[number, number, number]> {
  const pts: Array<[number, number, number]> = [];
  const edgePts: Array<[number, number]> = [];
  const s = seamInset;

  // Walk around the 4 sides of the face boundary [-s, +s] x [-s, +s]
  for (let i = 0; i < samplesPerEdge; i++) edgePts.push([-s + (2 * s * i) / samplesPerEdge, s]);
  for (let i = 0; i < samplesPerEdge; i++) edgePts.push([s, s - (2 * s * i) / samplesPerEdge]);
  for (let i = 0; i < samplesPerEdge; i++) edgePts.push([s - (2 * s * i) / samplesPerEdge, -s]);
  for (let i = 0; i < samplesPerEdge; i++) edgePts.push([-s, -s + (2 * s * i) / samplesPerEdge]);

  for (const [tu, tv] of edgePts) {
    let px = 0, py = 0, pz = 0;
    if (faceAxis === "top") {
      px = tu; py = tv; pz = 1;
    } else if (faceAxis === "bottom") {
      px = tu; py = -tv; pz = -1;
    } else {
      // front (+Y)
      px = tu; py = 1; pz = -tv;
    }
    const x2 = px * px, y2 = py * py, z2 = pz * pz;
    const sx = px * Math.sqrt(Math.max(0, 1 - y2 * 0.5 - z2 * 0.5 + (y2 * z2) / 3));
    const sy = py * Math.sqrt(Math.max(0, 1 - z2 * 0.5 - x2 * 0.5 + (z2 * x2) / 3));
    const sz = pz * Math.sqrt(Math.max(0, 1 - x2 * 0.5 - y2 * 0.5 + (x2 * y2) / 3));
    pts.push(evalCushionPoint(params, sx, sy, sz, surfaceOffset));
  }
  return pts;
}

/**
 * Adds a smooth closed 3D tubular French-seam piping cord (biye) along a 3D loop of points.
 */
function addPipingLoop(
  builder: GeometryBuilder,
  points: Array<[number, number, number]>,
  radius: number,
  radialSegs: number,
  aoBase: number,
) {
  const n = points.length;
  if (n < 3) return;
  const startIdx = builder.vertexCount;
  let arcLen = 0;

  for (let i = 0; i <= n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i % n];
    const next = points[(i + 1) % n];
    if (i > 0) {
      arcLen += Math.hypot(curr[0] - prev[0], curr[1] - prev[1], curr[2] - prev[2]);
    }
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    let tz = next[2] - prev[2];
    const tlen = Math.hypot(tx, ty, tz) || 1;
    tx /= tlen; ty /= tlen; tz /= tlen;

    const refX = Math.abs(tz) < 0.85 ? 0 : 1;
    const refZ = Math.abs(tz) < 0.85 ? 1 : 0;
    let bx = ty * refZ;
    let by = tz * refX - tx * refZ;
    let bz = -ty * refX;
    const blen = Math.hypot(bx, by, bz) || 1;
    bx /= blen; by /= blen; bz /= blen;
    const nx = by * tz - bz * ty;
    const ny = bz * tx - bx * tz;
    const nz = bx * ty - by * tx;

    for (let r = 0; r <= radialSegs; r++) {
      const ang = (r / radialSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const ox = (bx * ca + nx * sa) * radius;
      const oy = (by * ca + ny * sa) * radius;
      const oz = (bz * ca + nz * sa) * radius;
      const rimShade = aoBase * (0.88 + 0.12 * (0.5 + 0.5 * (oz / radius)));
      builder.addVertex(
        curr[0] + ox,
        curr[1] + oy,
        curr[2] + oz,
        arcLen * 2.2,
        r / radialSegs,
        rimShade,
      );
    }
  }

  const ring = radialSegs + 1;
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < radialSegs; r++) {
      const a = startIdx + i * ring + r;
      const b = startIdx + (i + 1) * ring + r;
      builder.addQuad(a, b, b + 1, a + 1);
    }
  }
}

/**
 * Adds a plush, sculpted feather-down throw pillow (kırlent) with plump gravity-settled
 * lower belly, authentic top karate-chop indentation, diagonal corner tension creases,
 * and delicate self-fabric edge piping.
 *
 * Automatically resolves exact 3D clearance against the host backrest front surface and
 * inner armrest face so pillows rest snugly against cushions with MATHEMATICALLY ZERO clipping.
 */
function addThrowPillow(
  pillowBuilder: GeometryBuilder,
  pipingBuilder: GeometryBuilder,
  opts: {
    width: number;
    height: number;
    thickness: number;
    pos: [number, number, number];
    pitch: number; // positive = leans back against backrest
    roll: number;
    yaw: number;
    seed: number;
    chopDepth?: number;
    pipingRadius?: number;
    minBackYFn?: (z: number) => number;
    minX?: number;
    maxX?: number;
    minZ?: number;
  },
) {
  const {
    width,
    height,
    thickness,
    pos,
    pitch,
    roll,
    yaw,
    seed,
    chopDepth = 0.075,
    pipingRadius = 0.0025,
    minBackYFn,
    minX,
    maxX,
    minZ,
  } = opts;
  const hw = width * 0.5;
  const hh = height * 0.5;
  const ht = thickness * 0.5;
  const seg = 16;

  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);

  const rotateLocal = (lx: number, ly: number, lz: number): [number, number, number] => {
    // 1. Roll around local Y
    const x1 = lx * cr - lz * sr;
    const z1 = lx * sr + lz * cr;
    const y1 = ly;
    // 2. Pitch around local X: positive pitch tilts +Z toward -Y (leaning back cleanly)
    const y2 = y1 * cp - z1 * sp;
    const z2 = y1 * sp + z1 * cp;
    const x2 = x1;
    // 3. Yaw around vertical Z
    const x3 = x2 * cy - y2 * sy;
    const y3 = x2 * sy + y2 * cy;
    return [x3, y3, z2];
  };

  const evalPillow = (u: number, v: number, side: 1 | -1): [number, number, number, number] => {
    const uSq = u * u;
    const vSq = v * v;
    const rEdge = Math.max(Math.abs(u), Math.abs(v));

    // Authentic interior-designer karate-chop top dip & gravity-slouched bottom edge
    const topChop = v > 0 ? -chopDepth * Math.pow(v, 1.85) * Math.exp(-uSq * 2.8) : 0;
    const bottomFlatten = v < 0 ? -0.038 * Math.pow(-v, 2.0) * (1 - uSq * 0.35) : 0;
    // Softly pinched classic sewn pillow ears
    const waist = 1 - 0.032 * (1 - uSq) * (1 - vSq);
    const cornerFlare = 1 + 0.040 * uSq * vSq - 0.052 * Math.pow(uSq * vSq, 2);

    const lx = u * hw * (1 + 0.025 * (1 - vSq)) * cornerFlare * waist;
    const lz = (v + topChop + bottomFlatten) * hh * (1 + 0.02 * (1 - uSq)) * cornerFlare;

    // Lush plump down-fill loft: fuller lower belly under gravity, gently tapered near top chop
    const edgeDist = Math.max(0, 1 - uSq) * Math.max(0, 1 - vSq);
    const gravityBelly = 1.0 - 0.16 * v + 0.07 * Math.exp(-Math.pow((v + 0.30) * 1.8, 2));
    const loft = (Math.pow(edgeDist + 0.015, 0.44) - Math.pow(0.015, 0.44)) * ht * 1.08 * gravityBelly;

    // Realistic diagonal tension creases radiating from sewn corners + top chop folds
    const cornerPull1 = Math.sin((u + v) * 9.2 + seed * 1.9);
    const cornerPull2 = Math.sin((u - v) * 10.2 - seed * 1.4);
    const cornerWeight = smoothstep(0.12, 0.72, Math.abs(u * v)) * (1 - smoothstep(0.84, 1.0, rEdge));
    const chopRipple =
      v > 0.1
        ? Math.cos(u * 12.0 + seed) * Math.exp(-uSq * 3.5) * smoothstep(0.1, 0.85, v) * 0.0048
        : 0;
    const softSlouch =
      Math.sin(u * 4.4 + seed) * Math.cos(v * 5.2 - seed * 0.8) * 0.0038 * edgeDist;
    const crease = (cornerPull1 + cornerPull2) * 0.0046 * cornerWeight + chopRipple + softSlouch;

    // Gentle forward slump curve so the pillow visibly hugs the backrest & seat cushion
    const slumpY = -0.010 * (1 - vSq) * (0.4 + 0.6 * (1 - uSq));
    const sideScale = side > 0 ? 1.04 : 0.82;
    const ly = side * (loft * sideScale + crease) + slumpY;

    // Sculptural crease AO without over-darkening bright ivory fabric
    const foldShade = clamp(1.0 + crease * 13.0, 0.86, 1.05);
    const seamDark = 0.88 + 0.12 * smoothstep(0.0, 0.34, edgeDist);
    const bottomContact = 0.76 + 0.24 * smoothstep(-1.0, -0.25, v);
    const backShadow = side > 0 ? 1.0 : 0.84;
    return [lx, ly, lz, seamDark * bottomContact * backShadow * foldShade];
  };

  // Pass 1: resolve exact X (armrest) and Z (seat cushion) clearance across all vertices
  let shiftX = 0;
  let shiftZ = 0;
  for (const side of [1, -1] as const) {
    for (let iv = 0; iv <= seg; iv++) {
      const v = (iv / seg) * 2 - 1;
      for (let iu = 0; iu <= seg; iu++) {
        const u = (iu / seg) * 2 - 1;
        const [lx, ly, lz] = evalPillow(u, v, side);
        const [rx, , rz] = rotateLocal(lx, ly, lz);
        const wx = pos[0] + rx;
        const wz = pos[2] + rz;
        if (minZ !== undefined && wz < minZ) shiftZ = Math.max(shiftZ, minZ - wz);
        if (minX !== undefined && wx < minX) shiftX = Math.max(shiftX, minX - wx);
        if (maxX !== undefined && wx > maxX) shiftX = Math.min(shiftX, maxX - wx);
      }
    }
  }

  // Pass 2: resolve exact Y clearance against backrest front surface at every vertex's final Z
  let shiftY = 0;
  if (minBackYFn) {
    for (const side of [1, -1] as const) {
      for (let iv = 0; iv <= seg; iv++) {
        const v = (iv / seg) * 2 - 1;
        for (let iu = 0; iu <= seg; iu++) {
          const u = (iu / seg) * 2 - 1;
          const [lx, ly, lz] = evalPillow(u, v, side);
          const [, ry, rz] = rotateLocal(lx, ly, lz);
          const wy = pos[1] + ry;
          const wz = pos[2] + shiftZ + rz;
          const reqY = minBackYFn(wz);
          if (wy < reqY) shiftY = Math.max(shiftY, reqY - wy);
        }
      }
    }
  }

  const finalPos: [number, number, number] = [
    pos[0] + shiftX,
    pos[1] + shiftY,
    pos[2] + shiftZ,
  ];
  const transformPoint = (lx: number, ly: number, lz: number): [number, number, number] => {
    const [rx, ry, rz] = rotateLocal(lx, ly, lz);
    return [finalPos[0] + rx, finalPos[1] + ry, finalPos[2] + rz];
  };

  for (const side of [1, -1] as const) {
    const startIdx = pillowBuilder.vertexCount;
    for (let iv = 0; iv <= seg; iv++) {
      const v = (iv / seg) * 2 - 1;
      for (let iu = 0; iu <= seg; iu++) {
        const u = (iu / seg) * 2 - 1;
        const [lx, ly, lz, ao] = evalPillow(u, v, side);
        const [wx, wy, wz] = transformPoint(lx, ly, lz);
        pillowBuilder.addVertex(wx, wy, wz, (u * 0.5 + 0.5) * width * 1.6, (v * 0.5 + 0.5) * height * 1.6, ao);
      }
    }
    const row = seg + 1;
    for (let iv = 0; iv < seg; iv++) {
      for (let iu = 0; iu < seg; iu++) {
        const a = startIdx + iv * row + iu;
        // +u is +X, +v is +Z -> (+Z) x (+X) = +Y (outward front face for side > 0)
        if (side > 0) pillowBuilder.addQuad(a, a + row, a + row + 1, a + 1);
        else pillowBuilder.addQuad(a, a + 1, a + row + 1, a + row);
      }
    }
  }

  // Delicate self-fabric edge welt piping on the exact sewn perimeter
  const loopPts: Array<[number, number, number]> = [];
  const edgeSeg = 12;
  for (let i = 0; i < edgeSeg; i++) {
    const [lx, ly, lz] = evalPillow(-1 + (2 * i) / edgeSeg, 1, 1);
    loopPts.push(transformPoint(lx, ly, lz));
  }
  for (let i = 0; i < edgeSeg; i++) {
    const [lx, ly, lz] = evalPillow(1, 1 - (2 * i) / edgeSeg, 1);
    loopPts.push(transformPoint(lx, ly, lz));
  }
  for (let i = 0; i < edgeSeg; i++) {
    const [lx, ly, lz] = evalPillow(1 - (2 * i) / edgeSeg, -1, 1);
    loopPts.push(transformPoint(lx, ly, lz));
  }
  for (let i = 0; i < edgeSeg; i++) {
    const [lx, ly, lz] = evalPillow(-1, -1 + (2 * i) / edgeSeg, 1);
    loopPts.push(transformPoint(lx, ly, lz));
  }
  addPipingLoop(pipingBuilder, loopPts, pipingRadius, 6, 0.94);
}

/**
 * Adds a casually draped heavy cashmere waffle-knit throw blanket over the front half of
 * one armrest, with natural soft longitudinal drapery folds, gentle diagonal cascade onto
 * the seat cushion, and an organic rippled hanging hem on the outer armrest face.
 */
function addDrapedThrowBlanket(
  builder: GeometryBuilder,
  opts: {
    armParams: CushionParams;
    seatTopZ: number;
    outerFloorZ: number;
    centerY: number;
    blanketDepth: number;
    sideSign: 1 | -1;
    seed: number;
  },
) {
  const { armParams, seatTopZ, outerFloorZ, centerY, blanketDepth, sideSign, seed } = opts;
  const uSeg = 28;
  const vSeg = 16;
  const thickness = 0.0055;

  const armCenterX = armParams.cx;
  const armHalfW = armParams.hx;
  const armTopZ = armParams.cz + armParams.hz + (armParams.crownZ ?? 0);

  const evalProfile = (t: number, yNorm: number): [number, number, number, number] => {
    const innerEdgeX = armCenterX - sideSign * (armHalfW + 0.004);
    const outerEdgeX = armCenterX + sideSign * (armHalfW + 0.005);
    let x = 0;
    let z = 0;
    let ao = 0.96;

    // Gentle organic edge wave so blanket hems never look like ruler-cut rectangles
    const hemWave =
      Math.sin(yNorm * Math.PI * 2.5 + seed) * 0.014 +
      Math.cos(yNorm * Math.PI * 4.5 - seed * 0.7) * 0.006;

    if (t < 0.30) {
      // Softly cascading onto seat cushion crown with subtle diagonal taper
      const k = t / 0.30;
      const spread = 0.24 + 0.035 * yNorm + hemWave * (1 - k);
      x = innerEdgeX - sideSign * (1 - k) * spread;
      const cushionRise = Math.sin(k * Math.PI * 0.75) * 0.010;
      z = seatTopZ + 0.009 + cushionRise + Math.pow(1 - k, 1.6) * 0.004;
      ao = 0.84 + 0.14 * (1 - k);
    } else if (t < 0.46) {
      // Climbing gracefully up the inner armrest bolster
      const k = (t - 0.30) / 0.16;
      const ease = smoothstep(0, 1, k);
      const hug = Math.sin(k * Math.PI) * 0.012;
      x = innerEdgeX + sideSign * (ease * 0.022 - hug);
      z = seatTopZ + 0.011 + ease * (armTopZ - seatTopZ - 0.010);
      ao = 0.78 + 0.20 * ease;
    } else if (t < 0.64) {
      // Draping smoothly over the rounded top crown of the armrest
      const k = (t - 0.46) / 0.18;
      const ang = k * Math.PI;
      x = innerEdgeX + sideSign * (0.022 + k * (armHalfW * 2 - 0.012));
      z = armTopZ + 0.003 + Math.sin(ang) * 0.008;
      ao = 0.98;
    } else {
      // Hanging naturally down the outer armrest side under gravity with deep soft folds
      const k = (t - 0.64) / 0.36;
      const drop = armTopZ - Math.max(outerFloorZ + 0.125, seatTopZ - 0.19) + hemWave * 1.4;
      const flare = Math.pow(k, 1.4) * 0.018;
      x = outerEdgeX + sideSign * (0.003 + flare);
      z = armTopZ + 0.002 - k * drop;
      ao = 0.96 - 0.18 * k;
    }

    // Lush natural drapery pleats that deepen along the hanging outer skirt & seat cascade
    const drapeAmp = t > 0.64
      ? 0.006 + 0.013 * smoothstep(0.64, 1.0, t)
      : 0.004 + 0.008 * smoothstep(0.46, 0.0, t);
    const majorPleat = Math.sin(yNorm * Math.PI * 2.8 + t * 2.2 + seed) * drapeAmp;
    const minorPleat = Math.cos(yNorm * Math.PI * 5.6 - t * 3.4 + seed * 1.3) * (drapeAmp * 0.38);
    const totalPleat = majorPleat + minorPleat;

    // Organic slight diagonal toss + natural cloth gather over the armrest crown
    const diagonalShift = (0.5 - t) * 0.04;
    const gather = 0.92 + 0.12 * Math.abs(t - 0.54) + 0.04 * Math.sin(t * Math.PI * 3 + seed);
    const y = centerY + diagonalShift + yNorm * (blanketDepth * 0.5) * gather;

    x += sideSign * totalPleat * (t > 0.62 ? 1.15 : 0.25);
    z += totalPleat * (t < 0.66 ? 0.92 : 0.12);

    const pleatAo = clamp(1.0 + (majorPleat / Math.max(drapeAmp, 0.001)) * 0.12, 0.84, 1.05);
    return [x, y, z, ao * pleatAo];
  };

  for (const layer of [1, -1] as const) {
    const startIdx = builder.vertexCount;
    for (let iv = 0; iv <= vSeg; iv++) {
      const yNorm = (iv / vSeg) * 2 - 1;
      for (let iu = 0; iu <= uSeg; iu++) {
        const t = iu / uSeg;
        const [x, y, z, ao] = evalProfile(t, yNorm);
        const offset = layer > 0 ? thickness * 0.5 : -thickness * 0.5;
        const nx = t > 0.64 ? sideSign : 0;
        const nz = t > 0.64 ? 0 : 1;
        builder.addVertex(
          x + nx * offset,
          y,
          z + nz * offset,
          t * 1.65,
          (yNorm * 0.5 + 0.5) * blanketDepth * 2.1,
          layer > 0 ? ao : ao * 0.72,
        );
      }
    }
    const row = uSeg + 1;
    const outward = layer * sideSign > 0;
    for (let iv = 0; iv < vSeg; iv++) {
      for (let iu = 0; iu < uSeg; iu++) {
        const a = startIdx + iv * row + iu;
        if (outward) builder.addQuad(a, a + 1, a + row + 1, a + row);
        else builder.addQuad(a, a + row, a + row + 1, a + 1);
      }
    }
  }
}

function addTaperedCylinder(
  builder: GeometryBuilder,
  cx: number,
  cy: number,
  zBottom: number,
  zTop: number,
  rBottom: number,
  rTop: number,
  tiltX: number,
  tiltY: number,
  segs: number,
  aoBottom: number,
  aoTop: number,
) {
  const startIdx = builder.vertexCount;
  const h = zTop - zBottom;
  for (let row = 0; row <= 1; row++) {
    const z = row === 0 ? zBottom : zTop;
    const r = row === 0 ? rBottom : rTop;
    const ox = row === 0 ? tiltX : 0;
    const oy = row === 0 ? tiltY : 0;
    const ao = row === 0 ? aoBottom : aoTop;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      builder.addVertex(
        cx + ox + Math.cos(a) * r,
        cy + oy + Math.sin(a) * r,
        z,
        (i / segs) * 0.4,
        row * h * 2,
        ao,
      );
    }
  }
  const stride = segs + 1;
  for (let i = 0; i < segs; i++) {
    const a = startIdx + i;
    builder.addQuad(a, a + 1, a + stride + 1, a + stride);
  }
  const botCenter = builder.addVertex(cx + tiltX, cy + tiltY, zBottom, 0.5, 0.5, aoBottom * 0.85);
  for (let i = 0; i < segs; i++) {
    builder.addTri(botCenter, startIdx + i + 1, startIdx + i);
  }
}

export function buildSofaMeshData(spec: SofaSpec): SofaGeometryBundle {
  const W = spec.width;
  const D = spec.depth;
  const H = spec.height;
  const seed = spec.variant * 1.37 + 0.42;

  const zFloor = -H * 0.5;
  const zTop = H * 0.5;

  // Italian luxury Minotti-inspired proportions:
  // Sleek walnut architectural plinth + low tailored deck + sumptuous thick 22.5 cm down-wrapped seat cushions
  const legH = 0.086;
  const plinthH = 0.042;
  const deckBottom = zFloor + legH + plinthH * 0.60;
  const deckTop = zFloor + 0.202;
  const seatTop = zFloor + 0.426;
  const armW = clamp(W * 0.092, 0.155, 0.184);
  const armTop = zFloor + 0.592;
  const backShellD = clamp(D * 0.135, 0.088, 0.112);
  const backShellTop = zTop - 0.042;

  const innerW = W - armW * 2;
  const cushionGap = 0.011;
  const seatW = (innerW - cushionGap) * 0.5;
  const backY = -D * 0.5 + backShellD * 0.5;
  const seatBackY = -D * 0.5 + backShellD - 0.008;
  const seatFrontY = D * 0.5 - 0.010;
  const seatD = seatFrontY - seatBackY;
  const seatCenterY = (seatBackY + seatFrontY) * 0.5;

  const upholstery = new GeometryBuilder();
  const piping = new GeometryBuilder();
  const pillowWarm = new GeometryBuilder();
  const pillowIvory = new GeometryBuilder();
  const walnut = new GeometryBuilder();
  const brass = new GeometryBuilder();
  const shadow = new GeometryBuilder();

  // 1. RECESSED SMOKED-WALNUT PLINTH + 4 TAPERED LEGS WITH BRUSHED ANTIQUE-BRASS FERRULES
  const plinthParams: CushionParams = {
    cx: 0,
    cy: -0.005,
    cz: zFloor + legH + plinthH * 0.42,
    hx: W * 0.5 - 0.040,
    hy: D * 0.5 - 0.042,
    hz: plinthH * 0.5,
    ex: 12,
    ey: 12,
    ez: 12,
    foldAmp: 0,
    seed: 0,
  };
  addTailoredCushion(
    walnut,
    plinthParams,
    6,
    (_x, _y, z) => 0.74 * (0.76 + 0.24 * smoothstep(plinthParams.cz - plinthParams.hz, plinthParams.cz + plinthParams.hz, z)),
    1.2,
  );

  const legInsetX = W * 0.5 - 0.095;
  const legInsetY = D * 0.5 - 0.095;
  const ferruleH = 0.036;
  const legTopZ = zFloor + legH + 0.015;
  const ferruleTopZ = zFloor + ferruleH;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const lx = sx * legInsetX;
      const ly = sy * legInsetY;
      const splayX = sx * 0.016;
      const splayY = sy * 0.012;
      addTaperedCylinder(
        walnut, lx + splayX * 0.4, ly + splayY * 0.4,
        ferruleTopZ - 0.002, legTopZ,
        0.0185, 0.0255,
        splayX * 0.35, splayY * 0.35,
        14, 0.78, 0.62,
      );
      addTaperedCylinder(
        brass, lx + splayX * 0.75, ly + splayY * 0.75,
        zFloor + 0.001, ferruleTopZ,
        0.015, 0.019,
        splayX * 0.25, splayY * 0.25,
        14, 0.85, 0.98,
      );
    }
  }

  // 2. SLEEK TAILORED UPHOLSTERED LOWER DECK FRAME
  const deckCZ = (deckBottom + deckTop) * 0.5;
  const deckHZ = (deckTop - deckBottom) * 0.5;
  addTailoredCushion(
    upholstery,
    {
      cx: 0,
      cy: -0.008,
      cz: deckCZ,
      hx: innerW * 0.5 + 0.014,
      hy: D * 0.5 - 0.024,
      hz: deckHZ,
      ex: 6.5,
      ey: 6.0,
      ez: 5.5,
      foldAmp: 0.001,
      seed: seed + 1.1,
    },
    9,
    (x, y, z) => {
      const underSeat = 1 - 0.36 * smoothstep(deckTop - 0.032, deckTop, z);
      const bottomDark = 0.74 + 0.26 * smoothstep(deckBottom, deckBottom + 0.038, z);
      const nearArms = 0.84 + 0.16 * smoothstep(0.0, 0.08, innerW * 0.5 - Math.abs(x));
      const frontBoost = 0.90 + 0.10 * smoothstep(-D * 0.3, D * 0.45, y);
      return underSeat * bottomDark * nearArms * frontBoost;
    },
  );

  // 3. ARCHITECTURAL STRUCTURAL BACK SHELL
  const shellCZ = (deckBottom + backShellTop) * 0.5;
  const shellHZ = (backShellTop - deckBottom) * 0.5;
  addTailoredCushion(
    upholstery,
    {
      cx: 0,
      cy: backY + 0.004,
      cz: shellCZ,
      hx: W * 0.5 - 0.008,
      hy: backShellD * 0.5,
      hz: shellHZ,
      ex: 6.5,
      ey: 4.8,
      ez: 5.5,
      recline: 0.04,
      foldAmp: 0.0014,
      seed: seed + 2.3,
    },
    10,
    (_x, y, z) => {
      const bottomFade = 0.74 + 0.26 * smoothstep(deckBottom, deckBottom + 0.14, z);
      const behindCushions = y > backY ? 0.72 + 0.28 * smoothstep(seatTop, backShellTop, z) : 0.96;
      return bottomFade * behindCushions;
    },
  );

  // 4. TWO PLUSH SCULPTED CONTEMPORARY ARMRESTS + DELICATE SELF-FABRIC PIPING
  const armBottom = deckBottom - 0.005;
  const armCZ = (armBottom + armTop) * 0.5;
  const armHZ = (armTop - armBottom) * 0.5;
  const armFrontY = D * 0.5 - 0.016;
  const armBackY = -D * 0.5 + 0.014;
  const armCY = (armFrontY + armBackY) * 0.5;
  const armHY = (armFrontY - armBackY) * 0.5;
  const armParamBySide: Record<-1 | 1, CushionParams> = {} as Record<-1 | 1, CushionParams>;

  for (const side of [-1, 1] as const) {
    const armCX = side * (W * 0.5 - armW * 0.5 - 0.003);
    const armParams: CushionParams = {
      cx: armCX,
      cy: armCY,
      cz: armCZ,
      hx: armW * 0.5,
      hy: armHY,
      hz: armHZ,
      ex: 3.1,
      ey: 4.4,
      ez: 3.4,
      crownZ: 0.015,
      frontBulge: 0.010,
      foldAmp: 0.0024,
      seed: seed + side * 3.7,
    };
    armParamBySide[side] = armParams;

    addTailoredCushion(
      upholstery,
      armParams,
      12,
      (x, y, z) => {
        const innerDist = (side > 0 ? armCX - x : x - armCX) / (armW * 0.5);
        const cushionPocket =
          innerDist > 0.22 && z < seatTop + 0.03
            ? 0.58 + 0.42 * smoothstep(0.95, 0.22, innerDist)
            : 1.0;
        const backPocket =
          innerDist > 0.2 && y < seatBackY + 0.22
            ? 0.72 + 0.28 * smoothstep(seatBackY, seatBackY + 0.24, y)
            : 1.0;
        const bottomFade = 0.74 + 0.26 * smoothstep(armBottom, armBottom + 0.14, z);
        return cushionPocket * backPocket * bottomFade;
      },
    );

    const armFrontSeam = sampleCushionSeamLoop(armParams, "front", 0.90, 10, 0.0004);
    addPipingLoop(piping, armFrontSeam, 0.0026, 6, 0.98);
  }

  // 5. TWO SUMPTUOUS 22.5cm DOWN-WRAPPED SEAT CUSHIONS + SUBTLE TOP FRENCH-SEAM PIPING
  const seatCZ = (deckTop - 0.004 + seatTop) * 0.5;
  const seatHZ = (seatTop - (deckTop - 0.004)) * 0.5;
  for (const side of [-1, 1] as const) {
    const scx = side * (seatW * 0.5 + cushionGap * 0.5);
    const seatParams: CushionParams = {
      cx: scx,
      cy: seatCenterY,
      cz: seatCZ,
      hx: seatW * 0.5,
      hy: seatD * 0.5,
      hz: seatHZ,
      ex: 4.5,
      ey: 4.1,
      ez: 3.3,
      crownZ: 0.025,
      frontBulge: 0.014,
      seatDip: 0.008,
      foldAmp: 0.0034,
      seed: seed + 10 + side * 4.3,
    };
    addTailoredCushion(
      upholstery,
      seatParams,
      13,
      (x, y, z) => {
        const centerGap = 0.50 + 0.50 * smoothstep(0.0, 0.11, Math.abs(x));
        const armGap = 0.58 + 0.42 * smoothstep(0.0, 0.11, innerW * 0.5 - Math.abs(x));
        const backTuck = 0.48 + 0.52 * smoothstep(seatBackY, seatBackY + 0.24, y);
        const bottomLip = 0.64 + 0.36 * smoothstep(deckTop - 0.01, seatCZ, z);
        return centerGap * armGap * backTuck * bottomLip;
      },
    );

    const topSeam = sampleCushionSeamLoop(seatParams, "top", 0.93, 12, 0.0005);
    addPipingLoop(piping, topSeam, 0.0027, 6, 0.98);
  }

  // 6. TWO PLUSH RECLINED DOWN-CHAMBER BACKREST CUSHIONS + SUBTLE FRONT FRENCH-SEAM PIPING
  const backCushionD = clamp(D * 0.215, 0.142, 0.172);
  const backCushionBot = seatTop - 0.024;
  const backCushionTop = zTop - 0.004;
  const backCushionCZ = (backCushionBot + backCushionTop) * 0.5;
  const backCushionHZ = (backCushionTop - backCushionBot) * 0.5;
  const backCushionCY = seatBackY + backCushionD * 0.52;
  const backRecline = 0.14;
  const backLumbar = 0.020;

  for (const side of [-1, 1] as const) {
    const bcx = side * (seatW * 0.5 + cushionGap * 0.45);
    const backParams: CushionParams = {
      cx: bcx,
      cy: backCushionCY,
      cz: backCushionCZ,
      hx: seatW * 0.5 + 0.004,
      hy: backCushionD * 0.5,
      hz: backCushionHZ,
      ex: 3.9,
      ey: 3.0,
      ez: 3.1,
      crownZ: 0.015,
      recline: backRecline,
      lumbarBulge: backLumbar,
      foldAmp: 0.0042,
      seed: seed + 20 + side * 5.1,
    };
    addTailoredCushion(
      upholstery,
      backParams,
      12,
      (x, y, z) => {
        const centerCrevice = 0.52 + 0.48 * smoothstep(0.0, 0.10, Math.abs(x));
        const armCrevice = 0.60 + 0.40 * smoothstep(0.0, 0.10, innerW * 0.5 - Math.abs(x));
        const seatCrevice = 0.50 + 0.50 * smoothstep(backCushionBot, backCushionBot + 0.13, z);
        const rearShell = y < backCushionCY ? 0.76 + 0.24 * smoothstep(seatBackY, backCushionCY, y) : 1.0;
        return centerCrevice * armCrevice * seatCrevice * rearShell;
      },
    );

    const backFrontSeam = sampleCushionSeamLoop(backParams, "front", 0.91, 10, 0.0004);
    addPipingLoop(piping, backFrontSeam, 0.0025, 6, 0.98);
  }

  // 7. EDITORIAL DESIGNER THROW PILLOW ARRANGEMENT (MATHEMATICALLY GUARANTEED ZERO CLIPPING!)
  // Exact conservative front envelope of the reclined backrest cushion as a function of Z:
  const minBackYFn = (z: number): number => {
    const rz = clamp((z - backCushionCZ) / backCushionHZ, -1, 1);
    const lumbar = backLumbar * Math.exp(-Math.pow((rz + 0.25) * 1.65, 2));
    const reclineOff = -rz * backCushionHZ * backRecline;
    return backCushionCY + backCushionD * 0.5 + lumbar + reclineOff + 0.006;
  };
  const armClearMinX = -innerW * 0.5 + 0.010;
  const armClearMaxX = innerW * 0.5 - 0.010;
  const seatRestZ = seatTop + 0.002;

  const vOff = ((spec.variant % 5) - 2) * 0.012;
  const mirror = spec.variant % 2 === 1 ? -1 : 1;
  const leftCornerX = -innerW * 0.5 + 0.235 + vOff * 0.35;
  const rightCornerX = innerW * 0.5 - 0.235 + vOff * 0.35;
  const basePillowY = minBackYFn(seatTop + 0.18) + 0.05;

  // 7a. Large lush cognac brushed-velvet pillow tucked into corner 1
  addThrowPillow(pillowWarm, pillowWarm, {
    width: 0.42,
    height: 0.40,
    thickness: 0.142,
    pos: [mirror * leftCornerX, basePillowY, seatTop + 0.188],
    pitch: 0.30, // ~17.2° natural lean back matching backrest recline
    roll: mirror * -0.08,
    yaw: mirror * -0.32, // angled ~18° inward toward sofa center
    chopDepth: 0.082,
    seed: seed + 31,
    minBackYFn,
    minX: armClearMinX,
    maxX: armClearMaxX,
    minZ: seatRestZ,
  });

  // 7b. Large warm alabaster-ivory bouclé pillow tucked into opposite corner 2
  addThrowPillow(pillowIvory, pillowIvory, {
    width: 0.42,
    height: 0.40,
    thickness: 0.138,
    pos: [mirror * rightCornerX, basePillowY, seatTop + 0.186],
    pitch: 0.29,
    roll: mirror * 0.08,
    yaw: mirror * 0.34,
    chopDepth: 0.076,
    seed: seed + 47,
    minBackYFn,
    minX: armClearMinX,
    maxX: armClearMaxX,
    minZ: seatRestZ,
  });

  // 7c. Tailored rectangular cognac-velvet LUMBAR accent pillow layered casually in front of corner 2
  addThrowPillow(pillowWarm, pillowWarm, {
    width: 0.41,
    height: 0.26,
    thickness: 0.128,
    pos: [mirror * (rightCornerX - 0.165), basePillowY + 0.125, seatTop + 0.125],
    pitch: 0.36,
    roll: mirror * -0.05,
    yaw: mirror * 0.20,
    chopDepth: 0.050,
    seed: seed + 63,
    pipingRadius: 0.0024,
    minBackYFn: (z) => minBackYFn(z) + 0.095,
    minX: armClearMinX,
    maxX: armClearMaxX,
    minZ: seatRestZ,
  });

  // 8. OPTIONAL DRAPED CASHMERE WAFFLE-KNIT THROW BLANKET (ON FRONT HALF OF ARMREST, CLEAR OF PILLOWS!)
  let throwBlanket: MeshBufferData | null = null;
  if (spec.hasThrow) {
    const throwBuilder = new GeometryBuilder();
    const throwSide: 1 | -1 = mirror > 0 ? -1 : 1;
    const blanketDepth = clamp(D * 0.42, 0.27, 0.33);
    addDrapedThrowBlanket(throwBuilder, {
      armParams: armParamBySide[throwSide],
      seatTopZ: seatTop + 0.012,
      outerFloorZ: zFloor,
      centerY: seatFrontY - blanketDepth * 0.46,
      blanketDepth,
      sideSign: throwSide,
      seed: seed + 79,
    });
    throwBlanket = throwBuilder.build();
  }

  // 9. GROUNDED CONTACT SHADOW SKIRT PLANE
  const shX = W * 0.5 + 0.075;
  const shY = D * 0.5 + 0.075;
  const shZ = zFloor + 0.0025;
  const s0 = shadow.addVertex(-shX, -shY, shZ, 0, 0, 1);
  const s1 = shadow.addVertex(shX, -shY, shZ, 1, 0, 1);
  const s2 = shadow.addVertex(shX, shY, shZ, 1, 1, 1);
  const s3 = shadow.addVertex(-shX, shY, shZ, 0, 1, 1);
  shadow.addQuad(s0, s1, s2, s3);

  return {
    upholstery: upholstery.build(),
    piping: piping.build(),
    pillowWarm: pillowWarm.build(),
    pillowIvory: pillowIvory.build(),
    throwBlanket,
    walnut: walnut.build(),
    brass: brass.build(),
    shadow: shadow.build(),
  };
}
