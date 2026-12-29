/**
 * Pure 3D Gaussian Splatting (3DGS) binary parser, encoder, 3D covariance
 * math, zero-GC O(N) 16-bit counting radix depth sorter, and WebGL2 EWA
 * instanced Gaussian shaders (GLSL 3.00 ES).
 *
 * Supports BOTH industry-standard capture/export formats with zero extra deps:
 *  1. Standard 32-byte `.splat` (Luma AI, Polycam, SuperSplat, antimatter15)
 *  2. Standard binary little-endian 3DGS `.ply` (INRIA 3DGS, PostShot, Nerfstudio, Scaniverse)
 */

export type SplatUpAxis = "y" | "z" | "-y";

export interface SplatParseOptions {
  /** Source coordinate up-axis. COLMAP/OpenCV/INRIA 3DGS uses "-y"; Three.js uses "y"; Blender/CAD uses "z". */
  upAxis?: SplatUpAxis;
  /** Uniform scene scale multiplier (default 1). */
  scale?: number;
  /** World-space translation offset `[x, y, z]` applied after rotation & scale. */
  offset?: readonly [number, number, number];
  /** Additional Euler rotation in degrees: single Y-yaw or `[rx, ry, rz]` for leveling phone/COLMAP scans. */
  rotationDeg?: number | readonly [number, number, number];
  /** Maximum splat count to keep (decimates uniformly if source exceeds cap). */
  maxSplats?: number;
}

export interface SplatBounds {
  min: [number, number, number];
  max: [number, number, number];
  center: [number, number, number];
  radius: number;
}

export interface SplatCloudData {
  count: number;
  positions: Float32Array;
  cov3d: Float32Array;
  colors: Uint8Array;
  bounds: SplatBounds;
}

export interface RawSplatEntry {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  r: number;
  g: number;
  b: number;
  a: number;
  qw?: number;
  qx?: number;
  qy?: number;
  qz?: number;
}

export interface SplatSortScratch {
  capacity: number;
  depths: Float32Array;
  keys: Uint16Array;
  indices: Uint32Array;
  tmpIndices: Uint32Array;
  tmpKeys: Uint16Array;
  counts: Uint32Array;
}

export const SH_C0 = 0.28209479177387814;
export const SPLAT_RECORD_BYTES = 32;

export function buildSplatBasisMatrix(
  upAxis: SplatUpAxis = "y",
  rotationDeg: number | readonly [number, number, number] = 0,
): readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
] {
  let a00 = 1,
    a01 = 0,
    a02 = 0;
  let a10 = 0,
    a11 = 1,
    a12 = 0;
  let a20 = 0,
    a21 = 0,
    a22 = 1;

  if (upAxis === "-y") {
    a11 = -1;
    a22 = -1;
  } else if (upAxis === "z") {
    a11 = 0;
    a12 = 1;
    a21 = -1;
    a22 = 0;
  }

  const rxDeg = Array.isArray(rotationDeg) ? rotationDeg[0] : 0;
  const ryDeg = Array.isArray(rotationDeg)
    ? rotationDeg[1]
    : (rotationDeg as number);
  const rzDeg = Array.isArray(rotationDeg) ? rotationDeg[2] : 0;

  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  const rz = (rzDeg * Math.PI) / 180;

  const cx = Math.cos(rx),
    sx = Math.sin(rx);
  const cy = Math.cos(ry),
    sy = Math.sin(ry);
  const cz = Math.cos(rz),
    sz = Math.sin(rz);

  const r00 = cz * cy;
  const r01 = cz * sy * sx - sz * cx;
  const r02 = cz * sy * cx + sz * sx;
  const r10 = sz * cy;
  const r11 = sz * sy * sx + cz * cx;
  const r12 = sz * sy * cx - cz * sx;
  const r20 = -sy;
  const r21 = cy * sx;
  const r22 = cy * cx;

  return [
    r00 * a00 + r01 * a10 + r02 * a20,
    r00 * a01 + r01 * a11 + r02 * a21,
    r00 * a02 + r01 * a12 + r02 * a22,
    r10 * a00 + r11 * a10 + r12 * a20,
    r10 * a01 + r11 * a11 + r12 * a21,
    r10 * a02 + r11 * a12 + r12 * a22,
    r20 * a00 + r21 * a10 + r22 * a20,
    r20 * a01 + r21 * a11 + r22 * a21,
    r20 * a02 + r21 * a12 + r22 * a22,
  ];
}

export function writeSplatCovariance3D(
  basis: readonly number[],
  scaleFactor: number,
  sx: number,
  sy: number,
  sz: number,
  qw: number,
  qx: number,
  qy: number,
  qz: number,
  out: Float32Array,
  outOffset: number,
): void {
  const qLen = Math.hypot(qw, qx, qy, qz);
  const invQ = qLen > 1e-8 ? 1 / qLen : 1;
  const w = qLen > 1e-8 ? qw * invQ : 1;
  const x = qLen > 1e-8 ? qx * invQ : 0;
  const y = qLen > 1e-8 ? qy * invQ : 0;
  const z = qLen > 1e-8 ? qz * invQ : 0;

  const r00 = 1 - 2 * (y * y + z * z);
  const r01 = 2 * (x * y - w * z);
  const r02 = 2 * (x * z + w * y);
  const r10 = 2 * (x * y + w * z);
  const r11 = 1 - 2 * (x * x + z * z);
  const r12 = 2 * (y * z - w * x);
  const r20 = 2 * (x * z - w * y);
  const r21 = 2 * (y * z + w * x);
  const r22 = 1 - 2 * (x * x + y * y);

  const fx = Math.max(1e-5, Math.min(25, Math.abs(sx))) * scaleFactor;
  const fy = Math.max(1e-5, Math.min(25, Math.abs(sy))) * scaleFactor;
  const fz = Math.max(1e-5, Math.min(25, Math.abs(sz))) * scaleFactor;

  const l00 = r00 * fx,
    l01 = r01 * fy,
    l02 = r02 * fz;
  const l10 = r10 * fx,
    l11 = r11 * fy,
    l12 = r12 * fz;
  const l20 = r20 * fx,
    l21 = r21 * fy,
    l22 = r22 * fz;

  const b00 = basis[0],
    b01 = basis[1],
    b02 = basis[2];
  const b10 = basis[3],
    b11 = basis[4],
    b12 = basis[5];
  const b20 = basis[6],
    b21 = basis[7],
    b22 = basis[8];

  const m00 = b00 * l00 + b01 * l10 + b02 * l20;
  const m01 = b00 * l01 + b01 * l11 + b02 * l21;
  const m02 = b00 * l02 + b01 * l12 + b02 * l22;

  const m10 = b10 * l00 + b11 * l10 + b12 * l20;
  const m11 = b10 * l01 + b11 * l11 + b12 * l21;
  const m12 = b10 * l02 + b11 * l12 + b12 * l22;

  const m20 = b20 * l00 + b21 * l10 + b22 * l20;
  const m21 = b20 * l01 + b21 * l11 + b22 * l21;
  const m22 = b20 * l02 + b21 * l12 + b22 * l22;

  out[outOffset] = m00 * m00 + m01 * m01 + m02 * m02;
  out[outOffset + 1] = m00 * m10 + m01 * m11 + m02 * m12;
  out[outOffset + 2] = m00 * m20 + m01 * m21 + m02 * m22;
  out[outOffset + 3] = m10 * m10 + m11 * m11 + m12 * m12;
  out[outOffset + 4] = m10 * m20 + m11 * m21 + m12 * m22;
  out[outOffset + 5] = m20 * m20 + m21 * m21 + m22 * m22;
}

function finalizeBounds(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  count: number,
): SplatBounds {
  if (count === 0 || !Number.isFinite(minX)) {
    return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 1 };
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    center: [cx, cy, cz],
    radius: Math.max(0.5, Math.hypot(maxX - cx, maxY - cy, maxZ - cz)),
  };
}

export function encodeSplatBuffer(entries: readonly RawSplatEntry[]): ArrayBuffer {
  const buf = new ArrayBuffer(entries.length * SPLAT_RECORD_BYTES);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const base = i * SPLAT_RECORD_BYTES;
    view.setFloat32(base, e.x, true);
    view.setFloat32(base + 4, e.y, true);
    view.setFloat32(base + 8, e.z, true);
    view.setFloat32(base + 12, Math.max(1e-5, e.sx), true);
    view.setFloat32(base + 16, Math.max(1e-5, e.sy), true);
    view.setFloat32(base + 20, Math.max(1e-5, e.sz), true);

    bytes[base + 24] = Math.max(0, Math.min(255, Math.round(e.r)));
    bytes[base + 25] = Math.max(0, Math.min(255, Math.round(e.g)));
    bytes[base + 26] = Math.max(0, Math.min(255, Math.round(e.b)));
    bytes[base + 27] = Math.max(0, Math.min(255, Math.round(e.a)));

    const qw = e.qw ?? 1;
    const qx = e.qx ?? 0;
    const qy = e.qy ?? 0;
    const qz = e.qz ?? 0;
    const len = Math.hypot(qw, qx, qy, qz) || 1;
    bytes[base + 28] = Math.max(0, Math.min(255, Math.round((qw / len) * 128 + 128)));
    bytes[base + 29] = Math.max(0, Math.min(255, Math.round((qx / len) * 128 + 128)));
    bytes[base + 30] = Math.max(0, Math.min(255, Math.round((qy / len) * 128 + 128)));
    bytes[base + 31] = Math.max(0, Math.min(255, Math.round((qz / len) * 128 + 128)));
  }

  return buf;
}

export function parseSplatBuffer(
  buffer: ArrayBuffer,
  options: SplatParseOptions = {},
): SplatCloudData {
  const rawCount = Math.floor(buffer.byteLength / SPLAT_RECORD_BYTES);
  if (rawCount === 0) {
    return {
      count: 0,
      positions: new Float32Array(0),
      cov3d: new Float32Array(0),
      colors: new Uint8Array(0),
      bounds: finalizeBounds(0, 0, 0, 0, 0, 0, 0),
    };
  }

  const maxCap =
    options.maxSplats && options.maxSplats > 0
      ? Math.min(rawCount, options.maxSplats)
      : rawCount;
  const strideStep = rawCount > maxCap ? rawCount / maxCap : 1;
  const count = rawCount > maxCap ? maxCap : rawCount;

  const basis = buildSplatBasisMatrix(
    options.upAxis ?? "y",
    options.rotationDeg ?? 0,
  );
  const scaleFactor = Math.max(0.001, options.scale ?? 1);
  const ox = options.offset?.[0] ?? 0;
  const oy = options.offset?.[1] ?? 0;
  const oz = options.offset?.[2] ?? 0;

  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const positions = new Float32Array(count * 3);
  const cov3d = new Float32Array(count * 6);
  const colors = new Uint8Array(count * 4);

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  let outIdx = 0;
  for (let i = 0; i < count; i++) {
    const srcIndex = Math.min(rawCount - 1, Math.floor(i * strideStep));
    const base = srcIndex * SPLAT_RECORD_BYTES;

    const px = view.getFloat32(base, true);
    const py = view.getFloat32(base + 4, true);
    const pz = view.getFloat32(base + 8, true);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
      continue;
    }

    const sx = view.getFloat32(base + 12, true);
    const sy = view.getFloat32(base + 16, true);
    const sz = view.getFloat32(base + 20, true);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz)) {
      continue;
    }

    const wx = (basis[0] * px + basis[1] * py + basis[2] * pz) * scaleFactor + ox;
    const wy = (basis[3] * px + basis[4] * py + basis[5] * pz) * scaleFactor + oy;
    const wz = (basis[6] * px + basis[7] * py + basis[8] * pz) * scaleFactor + oz;

    positions[outIdx * 3] = wx;
    positions[outIdx * 3 + 1] = wy;
    positions[outIdx * 3 + 2] = wz;

    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    if (wz > maxZ) maxZ = wz;

    colors[outIdx * 4] = bytes[base + 24];
    colors[outIdx * 4 + 1] = bytes[base + 25];
    colors[outIdx * 4 + 2] = bytes[base + 26];
    colors[outIdx * 4 + 3] = bytes[base + 27];

    const qw = (bytes[base + 28] - 128) / 128;
    const qx = (bytes[base + 29] - 128) / 128;
    const qy = (bytes[base + 30] - 128) / 128;
    const qz = (bytes[base + 31] - 128) / 128;

    writeSplatCovariance3D(
      basis,
      scaleFactor,
      sx,
      sy,
      sz,
      qw,
      qx,
      qy,
      qz,
      cov3d,
      outIdx * 6,
    );
    outIdx++;
  }

  return {
    count: outIdx,
    positions: outIdx === count ? positions : positions.subarray(0, outIdx * 3),
    cov3d: outIdx === count ? cov3d : cov3d.subarray(0, outIdx * 6),
    colors: outIdx === count ? colors : colors.subarray(0, outIdx * 4),
    bounds: finalizeBounds(minX, minY, minZ, maxX, maxY, maxZ, outIdx),
  };
}

type PlyPropType =
  | "float"
  | "double"
  | "uchar"
  | "char"
  | "ushort"
  | "short"
  | "uint"
  | "int";

function plyTypeByteSize(rawType: string): { type: PlyPropType; size: number } | null {
  switch (rawType) {
    case "float":
    case "float32":
      return { type: "float", size: 4 };
    case "double":
    case "float64":
      return { type: "double", size: 8 };
    case "uchar":
    case "uint8":
      return { type: "uchar", size: 1 };
    case "char":
    case "int8":
      return { type: "char", size: 1 };
    case "ushort":
    case "uint16":
      return { type: "ushort", size: 2 };
    case "short":
    case "int16":
      return { type: "short", size: 2 };
    case "uint":
    case "uint32":
      return { type: "uint", size: 4 };
    case "int":
    case "int32":
      return { type: "int", size: 4 };
    default:
      return null;
  }
}

function readPlyProp(view: DataView, offset: number, type: PlyPropType): number {
  switch (type) {
    case "float":
      return view.getFloat32(offset, true);
    case "double":
      return view.getFloat64(offset, true);
    case "uchar":
      return view.getUint8(offset);
    case "char":
      return view.getInt8(offset);
    case "ushort":
      return view.getUint16(offset, true);
    case "short":
      return view.getInt16(offset, true);
    case "uint":
      return view.getUint32(offset, true);
    case "int":
      return view.getInt32(offset, true);
  }
}

export function parsePlySplatBuffer(
  buffer: ArrayBuffer,
  options: SplatParseOptions = {},
): SplatCloudData {
  const bytes = new Uint8Array(buffer);
  const headerScanLimit = Math.min(bytes.byteLength, 32768);
  const marker = "end_header";
  const headerTextRaw = new TextDecoder("ascii").decode(
    bytes.subarray(0, headerScanLimit),
  );
  const markerPos = headerTextRaw.indexOf(marker);
  if (markerPos < 0) {
    throw new Error("Geçersiz PLY dosyası: end_header bulunamadı.");
  }
  const nlPos = headerTextRaw.indexOf("\n", markerPos);
  const headerEnd = nlPos >= 0 ? nlPos + 1 : markerPos + marker.length;

  const lines = headerTextRaw
    .slice(0, headerEnd)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines[0] !== "ply") {
    throw new Error("Geçersiz PLY başlığı.");
  }

  let isBinaryLE = false;
  let vertexCount = 0;
  let inVertexElement = false;
  let rowStride = 0;
  const props = new Map<string, { offset: number; type: PlyPropType }>();

  for (const line of lines) {
    if (line.startsWith("format ")) {
      if (line.includes("binary_little_endian")) {
        isBinaryLE = true;
      } else {
        throw new Error(`Desteklenmeyen PLY formatı: ${line} (yalnızca binary_little_endian).`);
      }
    } else if (line.startsWith("element ")) {
      const parts = line.split(/\s+/);
      if (parts[1] === "vertex") {
        vertexCount = Number.parseInt(parts[2] ?? "0", 10);
        inVertexElement = true;
      } else {
        inVertexElement = false;
      }
    } else if (line.startsWith("property ") && inVertexElement) {
      const parts = line.split(/\s+/);
      if (parts[1] === "list") continue;
      const spec = plyTypeByteSize(parts[1] ?? "");
      const name = parts[2];
      if (!spec || !name) continue;
      props.set(name, { offset: rowStride, type: spec.type });
      rowStride += spec.size;
    }
  }

  if (!isBinaryLE || vertexCount <= 0 || rowStride <= 0) {
    throw new Error("PLY dosyasında geçerli vertex tanımı bulunamadı.");
  }

  const availableRows = Math.floor((buffer.byteLength - headerEnd) / rowStride);
  const rawCount = Math.min(vertexCount, availableRows);
  if (rawCount <= 0) {
    return {
      count: 0,
      positions: new Float32Array(0),
      cov3d: new Float32Array(0),
      colors: new Uint8Array(0),
      bounds: finalizeBounds(0, 0, 0, 0, 0, 0, 0),
    };
  }

  const pX = props.get("x");
  const pY = props.get("y");
  const pZ = props.get("z");
  if (!pX || !pY || !pZ) {
    throw new Error("PLY dosyasında x/y/z koordinatları eksik.");
  }

  const pS0 = props.get("scale_0");
  const pS1 = props.get("scale_1");
  const pS2 = props.get("scale_2");
  const pR0 = props.get("rot_0");
  const pR1 = props.get("rot_1");
  const pR2 = props.get("rot_2");
  const pR3 = props.get("rot_3");
  const pOp = props.get("opacity");
  const pDc0 = props.get("f_dc_0");
  const pDc1 = props.get("f_dc_1");
  const pDc2 = props.get("f_dc_2");
  const pRed = props.get("red");
  const pGreen = props.get("green");
  const pBlue = props.get("blue");

  const maxCap =
    options.maxSplats && options.maxSplats > 0
      ? Math.min(rawCount, options.maxSplats)
      : rawCount;
  const strideStep = rawCount > maxCap ? rawCount / maxCap : 1;
  const count = rawCount > maxCap ? maxCap : rawCount;

  const basis = buildSplatBasisMatrix(
    options.upAxis ?? "-y",
    options.rotationDeg ?? 0,
  );
  const scaleFactor = Math.max(0.001, options.scale ?? 1);
  const ox = options.offset?.[0] ?? 0;
  const oy = options.offset?.[1] ?? 0;
  const oz = options.offset?.[2] ?? 0;

  const view = new DataView(buffer);
  const positions = new Float32Array(count * 3);
  const cov3d = new Float32Array(count * 6);
  const colors = new Uint8Array(count * 4);

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  let outIdx = 0;
  for (let i = 0; i < count; i++) {
    const srcIndex = Math.min(rawCount - 1, Math.floor(i * strideStep));
    const base = headerEnd + srcIndex * rowStride;

    const px = readPlyProp(view, base + pX.offset, pX.type);
    const py = readPlyProp(view, base + pY.offset, pY.type);
    const pz = readPlyProp(view, base + pZ.offset, pZ.type);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
      continue;
    }

    const wx = (basis[0] * px + basis[1] * py + basis[2] * pz) * scaleFactor + ox;
    const wy = (basis[3] * px + basis[4] * py + basis[5] * pz) * scaleFactor + oy;
    const wz = (basis[6] * px + basis[7] * py + basis[8] * pz) * scaleFactor + oz;

    positions[outIdx * 3] = wx;
    positions[outIdx * 3 + 1] = wy;
    positions[outIdx * 3 + 2] = wz;

    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    if (wz > maxZ) maxZ = wz;

    let rByte = 210;
    let gByte = 205;
    let bByte = 198;
    if (pDc0 && pDc1 && pDc2) {
      const r = 0.5 + SH_C0 * readPlyProp(view, base + pDc0.offset, pDc0.type);
      const g = 0.5 + SH_C0 * readPlyProp(view, base + pDc1.offset, pDc1.type);
      const b = 0.5 + SH_C0 * readPlyProp(view, base + pDc2.offset, pDc2.type);
      rByte = Math.max(0, Math.min(255, Math.round(r * 255)));
      gByte = Math.max(0, Math.min(255, Math.round(g * 255)));
      bByte = Math.max(0, Math.min(255, Math.round(b * 255)));
    } else if (pRed && pGreen && pBlue) {
      rByte = Math.max(0, Math.min(255, Math.round(readPlyProp(view, base + pRed.offset, pRed.type))));
      gByte = Math.max(0, Math.min(255, Math.round(readPlyProp(view, base + pGreen.offset, pGreen.type))));
      bByte = Math.max(0, Math.min(255, Math.round(readPlyProp(view, base + pBlue.offset, pBlue.type))));
    }

    const alphaFloat = pOp
      ? 1 / (1 + Math.exp(-readPlyProp(view, base + pOp.offset, pOp.type)))
      : 1;
    colors[outIdx * 4] = rByte;
    colors[outIdx * 4 + 1] = gByte;
    colors[outIdx * 4 + 2] = bByte;
    colors[outIdx * 4 + 3] = Math.max(0, Math.min(255, Math.round(alphaFloat * 255)));

    const sx = pS0 ? Math.exp(Math.max(-12, Math.min(4, readPlyProp(view, base + pS0.offset, pS0.type)))) : 0.025;
    const sy = pS1 ? Math.exp(Math.max(-12, Math.min(4, readPlyProp(view, base + pS1.offset, pS1.type)))) : 0.025;
    const sz = pS2 ? Math.exp(Math.max(-12, Math.min(4, readPlyProp(view, base + pS2.offset, pS2.type)))) : 0.025;

    const qw = pR0 ? readPlyProp(view, base + pR0.offset, pR0.type) : 1;
    const qx = pR1 ? readPlyProp(view, base + pR1.offset, pR1.type) : 0;
    const qy = pR2 ? readPlyProp(view, base + pR2.offset, pR2.type) : 0;
    const qz = pR3 ? readPlyProp(view, base + pR3.offset, pR3.type) : 0;

    writeSplatCovariance3D(
      basis,
      scaleFactor,
      sx,
      sy,
      sz,
      qw,
      qx,
      qy,
      qz,
      cov3d,
      outIdx * 6,
    );
    outIdx++;
  }

  return {
    count: outIdx,
    positions: outIdx === count ? positions : positions.subarray(0, outIdx * 3),
    cov3d: outIdx === count ? cov3d : cov3d.subarray(0, outIdx * 6),
    colors: outIdx === count ? colors : colors.subarray(0, outIdx * 4),
    bounds: finalizeBounds(minX, minY, minZ, maxX, maxY, maxZ, outIdx),
  };
}

export function parseSplatAuto(
  buffer: ArrayBuffer,
  filenameOrUrl = "",
  options: SplatParseOptions = {},
): SplatCloudData {
  const bytes = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  const hasPlyMagic =
    bytes.length >= 4 &&
    bytes[0] === 0x70 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x79 &&
    (bytes[3] === 0x0a || bytes[3] === 0x0d);

  const lower = filenameOrUrl.split("?")[0]?.toLowerCase() ?? "";
  if (hasPlyMagic || lower.endsWith(".ply")) {
    return parsePlySplatBuffer(buffer, options);
  }
  return parseSplatBuffer(buffer, options);
}

export function createSplatSortScratch(capacity: number): SplatSortScratch {
  const safeCap = Math.max(1, capacity);
  return {
    capacity: safeCap,
    depths: new Float32Array(safeCap),
    keys: new Uint16Array(safeCap),
    indices: new Uint32Array(safeCap),
    tmpIndices: new Uint32Array(safeCap),
    tmpKeys: new Uint16Array(safeCap),
    counts: new Uint32Array(256),
  };
}

export function sortSplatsByDepth(
  positions: Float32Array,
  count: number,
  viewMatrixElements: ArrayLike<number>,
  outOrder: Float32Array,
  scratch: SplatSortScratch,
  nearClip = 0.06,
): number {
  if (count <= 0) return 0;

  const m2 = viewMatrixElements[2];
  const m6 = viewMatrixElements[6];
  const m10 = viewMatrixElements[10];
  const m14 = viewMatrixElements[14];

  const { depths, keys, indices, tmpIndices, tmpKeys, counts } = scratch;
  const clipThreshold = -Math.abs(nearClip);

  let visible = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const z =
      m2 * positions[o] +
      m6 * positions[o + 1] +
      m10 * positions[o + 2] +
      m14;
    if (z >= clipThreshold) continue;
    depths[visible] = z;
    indices[visible] = i;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    visible++;
  }

  if (visible === 0) return 0;

  const span = maxZ - minZ;
  const invSpan = span > 1e-6 ? 65535 / span : 0;

  counts.fill(0);
  for (let i = 0; i < visible; i++) {
    const k = Math.max(0, Math.min(65535, Math.round((depths[i] - minZ) * invSpan)));
    keys[i] = k;
    counts[k & 0xff]++;
  }

  let sum = 0;
  for (let b = 0; b < 256; b++) {
    const c = counts[b];
    counts[b] = sum;
    sum += c;
  }

  for (let i = 0; i < visible; i++) {
    const k = keys[i];
    const dest = counts[k & 0xff]++;
    tmpIndices[dest] = indices[i];
    tmpKeys[dest] = k;
  }

  counts.fill(0);
  for (let i = 0; i < visible; i++) {
    counts[tmpKeys[i] >> 8]++;
  }

  sum = 0;
  for (let b = 0; b < 256; b++) {
    const c = counts[b];
    counts[b] = sum;
    sum += c;
  }

  for (let i = 0; i < visible; i++) {
    const dest = counts[tmpKeys[i] >> 8]++;
    outOrder[dest] = tmpIndices[i];
  }

  return visible;
}

export const SPLAT_TEX_WIDTH = 1024;
export const SPLAT_TEX_MASK = SPLAT_TEX_WIDTH - 1;
export const SPLAT_TEX_SHIFT = 10;

export const SPLAT_VERTEX_SHADER = /* glsl */ `
precision highp float;
precision highp int;

in float aSplatIndex;

uniform sampler2D uTexPos;
uniform sampler2D uTexCovA;
uniform sampler2D uTexCovB;
uniform sampler2D uTexColor;
uniform vec2 uViewport;
uniform float uSplatScale;
uniform float uMaxRadiusPx;

out vec4 vColor;
out vec2 vConicCoord;

void main() {
  int idx = int(aSplatIndex + 0.5);
  ivec2 tc = ivec2(idx & 1023, idx >> 10);

  vec3 center = texelFetch(uTexPos, tc, 0).xyz;
  vec4 cam = viewMatrix * vec4(center, 1.0);
  if (cam.z > -0.08) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vConicCoord = vec2(9.0);
    return;
  }

  vec4 clip = projectionMatrix * cam;
  float clipLim = clip.w * 1.3;
  if (abs(clip.x) > clipLim || abs(clip.y) > clipLim) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vConicCoord = vec2(9.0);
    return;
  }

  vec4 covA = texelFetch(uTexCovA, tc, 0);
  vec2 covB = texelFetch(uTexCovB, tc, 0).xy;

  mat3 SigmaW = mat3(
    covA.x, covA.y, covA.z,
    covA.y, covA.w, covB.x,
    covA.z, covB.x, covB.y
  );

  mat3 W = mat3(viewMatrix);
  mat3 SigmaCam = W * SigmaW * transpose(W);

  float fx = projectionMatrix[0][0] * uViewport.x * 0.5;
  float fy = projectionMatrix[1][1] * uViewport.y * 0.5;

  float tanX = 1.3 / max(0.001, projectionMatrix[0][0]);
  float tanY = 1.3 / max(0.001, projectionMatrix[1][1]);
  float tx = clamp(cam.x / cam.z, -tanX, tanX) * cam.z;
  float ty = clamp(cam.y / cam.z, -tanY, tanY) * cam.z;

  float invZ = 1.0 / cam.z;
  float invZ2 = invZ * invZ;

  vec3 j0 = vec3(fx * invZ, 0.0, -fx * tx * invZ2);
  vec3 j1 = vec3(0.0, fy * invZ, -fy * ty * invZ2);

  vec3 c0 = SigmaCam * j0;
  vec3 c1 = SigmaCam * j1;

  float a = dot(j0, c0) + 0.3;
  float b = dot(j0, c1);
  float c = dot(j1, c1) + 0.3;

  float mid = 0.5 * (a + c);
  float diff = 0.5 * (a - c);
  float disc = sqrt(max(0.0001, diff * diff + b * b));
  float lambda1 = mid + disc;
  float lambda2 = max(0.1, mid - disc);

  vec2 majorDir = abs(b) < 1e-5
    ? (a >= c ? vec2(1.0, 0.0) : vec2(0.0, 1.0))
    : normalize(vec2(b, lambda1 - a));
  vec2 minorDir = vec2(-majorDir.y, majorDir.x);

  float sigmaMult = 2.4 * uSplatScale;
  float r1 = min(sqrt(lambda1) * sigmaMult, uMaxRadiusPx);
  float r2 = min(sqrt(lambda2) * sigmaMult, uMaxRadiusPx);

  vec2 ndcCenter = clip.xy / clip.w;
  vec2 ndcOffset = (position.x * r1 * majorDir + position.y * r2 * minorDir) * (2.0 / uViewport);

  gl_Position = vec4(ndcCenter + ndcOffset, clip.z / clip.w, 1.0);
  vConicCoord = position.xy * 2.4;
  vColor = texelFetch(uTexColor, tc, 0);
}
`;

export const SPLAT_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uExposure;
uniform float uWarmth;
uniform float uSaturation;
uniform float uContrast;
uniform float uNightTint;

in vec4 vColor;
in vec2 vConicCoord;

out vec4 fragColor;

vec3 acesSoft(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  float r2 = dot(vConicCoord, vConicCoord);
  if (r2 > 5.76) discard;

  float weight = exp(-0.5 * r2);
  float alpha = vColor.a * weight;
  if (alpha < 0.006) discard;

  vec3 col = vColor.rgb;
  vec3 lin = pow(max(col, vec3(0.0)), vec3(2.2)) * uExposure;

  vec3 tint = vec3(1.0 + uWarmth * 0.10, 1.0 + uWarmth * 0.02, 1.0 - uWarmth * 0.09);
  vec3 nightGrade = mix(vec3(1.0), vec3(0.86, 0.89, 1.02), uNightTint);
  lin *= tint * nightGrade;

  vec3 mapped = mix(clamp(lin, 0.0, 1.0), acesSoft(lin), 0.28);
  vec3 srgb = pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2));

  float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
  srgb = mix(vec3(luma), srgb, uSaturation);
  srgb = clamp((srgb - 0.5) * uContrast + 0.5, 0.0, 1.0);

  fragColor = vec4(srgb, alpha);
}
`;
