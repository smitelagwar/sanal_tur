import test from "node:test";
import assert from "node:assert/strict";
import { buildSofaMeshData, type MeshBufferData } from "../../src/lib/sanal-tur/sofa-geometry";

function inspectMesh(mesh: MeshBufferData) {
  const vCount = mesh.positions.length / 3;
  assert.equal(mesh.normals.length, vCount * 3);
  assert.equal(mesh.uvs.length, vCount * 2);
  assert.equal(mesh.ao.length, vCount);
  assert.ok(mesh.indices.length > 0 && mesh.indices.length % 3 === 0);

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let minAo = Infinity, maxAo = -Infinity;

  for (let i = 0; i < vCount; i++) {
    const x = mesh.positions[i * 3];
    const y = mesh.positions[i * 3 + 1];
    const z = mesh.positions[i * 3 + 2];
    const nx = mesh.normals[i * 3];
    const ny = mesh.normals[i * 3 + 1];
    const nz = mesh.normals[i * 3 + 2];
    const ao = mesh.ao[i];

    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), "finite position");
    const nlen = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(nlen - 1) < 0.02, `unit normal expected, got ${nlen}`);
    assert.ok(ao >= 0.15 && ao <= 1.001, `ao out of range: ${ao}`);

    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    if (ao < minAo) minAo = ao; if (ao > maxAo) maxAo = ao;
  }

  for (let i = 0; i < mesh.indices.length; i++) {
    assert.ok(mesh.indices[i] < vCount, "index in bounds");
  }

  return { vCount, tris: mesh.indices.length / 3, minX, maxX, minY, maxY, minZ, maxZ, minAo, maxAo };
}

test("All real apartment sofa sizes stay within tight collision bounds and face +Y", () => {
  const realSizes: Array<[number, number, number]> = [
    [2.026, 0.676, 0.79],
    [1.92, 0.79, 0.79],
    [1.915, 0.753, 0.79],
    [1.9, 0.705, 0.79],
    [1.8, 0.676, 0.79],
    [1.79, 0.71, 0.79],
  ];

  realSizes.forEach(([width, depth, height], idx) => {
    const bundle = buildSofaMeshData({
      width,
      depth,
      height,
      variant: idx,
      hasThrow: idx % 2 === 0,
    });

    const uph = inspectMesh(bundle.upholstery);
    const pip = inspectMesh(bundle.piping);
    const warm = inspectMesh(bundle.pillowWarm);
    const ivory = inspectMesh(bundle.pillowIvory);
    const walnut = inspectMesh(bundle.walnut);
    const brass = inspectMesh(bundle.brass);
    inspectMesh(bundle.shadow);

    // Rigid sofa upholstery stays cleanly within original footprint (+15 mm plush tolerance)
    assert.ok(uph.minX >= -width / 2 - 0.015 && uph.maxX <= width / 2 + 0.015, `width overflow on ${width}`);
    assert.ok(uph.minY >= -depth / 2 - 0.015 && uph.maxY <= depth / 2 + 0.015, `depth overflow on ${depth}`);
    assert.ok(uph.minZ >= -height / 2 + 0.06, "upholstery clears legs above floor");
    assert.ok(uph.maxZ <= height / 2 + 0.015, "height stays within original sofa height");

    // Brass ferrules touch floor cleanly
    assert.ok(brass.minZ >= -height / 2 - 0.002 && brass.minZ <= -height / 2 + 0.005, "legs grounded on floor");
    assert.ok(walnut.minZ > brass.minZ, "walnut legs sit above brass ferrules");

    // Backrest sits at -Y (high vertices have negative average Y -> sofa faces +Y)
    let hiY = 0, hiN = 0;
    for (let i = 0; i < bundle.upholstery.positions.length; i += 3) {
      if (bundle.upholstery.positions[i + 2] > height / 2 - 0.14) {
        hiY += bundle.upholstery.positions[i + 1];
        hiN++;
      }
    }
    assert.ok(hiN > 50 && hiY / hiN < -depth * 0.12, "backrest faces +Y");

    // Crevice AO provides meaningful contrast (dark seams vs bright crowns)
    assert.ok(uph.minAo < 0.55 && uph.maxAo > 0.9, `crevice AO range [${uph.minAo}, ${uph.maxAo}]`);
    assert.ok(pip.tris > 500, "3D French-seam piping present");
    assert.ok(warm.tris > 1000 && ivory.tris > 800, "sculpted throw pillows present");

    // Throw pillows must NEVER penetrate the backrest cushion at the same height or overhang front seat
    const armWEst = Math.min(Math.max(width * 0.092, 0.155), 0.184);
    const zBins = new Map<number, number>();
    for (let i = 0; i < bundle.upholstery.positions.length; i += 3) {
      const ux = bundle.upholstery.positions[i];
      const uy = bundle.upholstery.positions[i + 1];
      const uz = bundle.upholstery.positions[i + 2];
      // Backrest cushion vertices strictly between armrests and above seat top
      if (Math.abs(ux) < width * 0.5 - armWEst - 0.02 && uz > -height * 0.5 + 0.45) {
        const bin = Math.round(uz * 25); // 4 cm vertical bands
        const prev = zBins.get(bin) ?? -Infinity;
        if (uy > prev) zBins.set(bin, uy);
      }
    }
    for (const [label, mesh, stats] of [
      ["warm", bundle.pillowWarm, warm],
      ["ivory", bundle.pillowIvory, ivory],
    ] as const) {
      let frontCount = 0;
      let frontNySum = 0;
      for (let i = 0; i < mesh.positions.length; i += 3) {
        const py = mesh.positions[i + 1];
        const pz = mesh.positions[i + 2];
        const bin = Math.round(pz * 25);
        const backY = zBins.get(bin);
        if (backY !== undefined) {
          assert.ok(py >= backY - 0.008, `${label} pillow clips backrest at z=${pz.toFixed(3)} (${py.toFixed(3)} < ${backY.toFixed(3)})`);
        }
        if (py > stats.maxY - 0.035) {
          frontNySum += mesh.normals[i + 1];
          frontCount++;
        }
      }
      assert.ok(frontCount > 10 && frontNySum / frontCount > 0.3, `${label} pillow front face must have outward +Y normal`);
    }
    assert.ok(warm.maxY <= depth * 0.5 + 0.025 && ivory.maxY <= depth * 0.5 + 0.025, "pillows stay inside seat depth");

    if (idx % 2 === 0) {
      assert.ok(bundle.throwBlanket !== null);
      const thr = inspectMesh(bundle.throwBlanket!);
      assert.ok(thr.tris > 800);
    } else {
      assert.equal(bundle.throwBlanket, null);
    }
  });
});

test("Triangle budget per sofa remains well under the old 22,500-tri low-poly mesh", () => {
  const b = buildSofaMeshData({ width: 2.026, depth: 0.676, height: 0.79, variant: 0, hasThrow: true });
  const totalTris =
    (b.upholstery.indices.length +
      b.piping.indices.length +
      b.pillowWarm.indices.length +
      b.pillowIvory.indices.length +
      (b.throwBlanket?.indices.length ?? 0) +
      b.walnut.indices.length +
      b.brass.indices.length +
      b.shadow.indices.length) / 3;
  assert.ok(totalTris > 8000 && totalTris < 26000, `unexpected triangle budget: ${totalTris}`);
});
