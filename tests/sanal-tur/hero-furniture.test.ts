import test from "node:test";
import assert from "node:assert/strict";
import {
  buildArtBookStackBundle,
  buildBedsideLampBundle,
  buildDeskLampBundle,
  buildKitchenTableBundle,
  buildNestingCoffeeTableBundle,
  buildSculptedChairBundle,
  buildSculptedPoufBundle,
  buildSculpturalVaseBundle,
  classifyHeroFurnitureLabel,
  type HeroGeometryBundle,
} from "../../src/lib/sanal-tur/hero-furniture-geometry";

function inspectBundle(bundle: HeroGeometryBundle) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let totalTris = 0;

  assert.ok(bundle.parts.length >= 2, "bundle should have multi-material parts");
  for (const part of bundle.parts) {
    const { positions, normals, uvs, ao, indices } = part.mesh;
    const vCount = positions.length / 3;
    assert.ok(vCount > 8, `${part.material} should have geometry`);
    assert.equal(normals.length, vCount * 3);
    assert.equal(uvs.length, vCount * 2);
    assert.equal(ao.length, vCount);
    assert.ok(indices.length > 0 && indices.length % 3 === 0);

    for (let i = 0; i < indices.length; i++) {
      assert.ok(indices[i] < vCount, `index out of bounds in ${part.material}`);
    }
    for (let v = 0; v < vCount; v++) {
      const x = positions[v * 3];
      const y = positions[v * 3 + 1];
      const z = positions[v * 3 + 2];
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;

      const nx = normals[v * 3];
      const ny = normals[v * 3 + 1];
      const nz = normals[v * 3 + 2];
      const nLen = Math.hypot(nx, ny, nz);
      assert.ok(nLen > 0.98 && nLen < 1.02, `unit normal expected in ${part.material}`);
      assert.ok(ao[v] >= 0.25 && ao[v] <= 1.0);
    }
    totalTris += indices.length / 3;
  }

  return { minX, maxX, minY, maxY, minZ, maxZ, totalTris };
}

test("classifyHeroFurnitureLabel matches Turkish and English hero furniture cleanly", () => {
  assert.equal(classifyHeroFurnitureLabel("Yemek sandalyesi"), "diningChair");
  assert.equal(classifyHeroFurnitureLabel("Mutfak sandalyesi"), "kitchenChair");
  assert.equal(classifyHeroFurnitureLabel("Sehpa takımı"), "nestingCoffeeTable");
  assert.equal(classifyHeroFurnitureLabel("Mutfak masası"), "kitchenTable");
  assert.equal(classifyHeroFurnitureLabel("Puf"), "pouf");
  assert.equal(classifyHeroFurnitureLabel("Abajur"), "bedsideLamp");
  assert.equal(classifyHeroFurnitureLabel("Masa lambası"), "deskLamp");
  assert.equal(classifyHeroFurnitureLabel("Sehpa kitapları"), "coffeeBooks");
  assert.equal(classifyHeroFurnitureLabel("Kitaplar"), "consoleBooks");
  assert.equal(classifyHeroFurnitureLabel("TV vazosu"), "sculpturalVase");
  assert.equal(classifyHeroFurnitureLabel("Priz"), null);
  assert.equal(classifyHeroFurnitureLabel("Kanepe"), null);
});

test("Sculpted dining & kitchen chairs produce valid smooth geometry within resting bounds", () => {
  const dining = inspectBundle(
    buildSculptedChairBundle({ width: 0.55, depth: 0.59, height: 0.82, style: "dining" }),
  );
  assert.ok(dining.minZ >= -0.005 && dining.minZ <= 0.005);
  assert.ok(Math.abs(dining.maxZ - 0.82) < 0.03);
  assert.ok(dining.totalTris > 800 && dining.totalTris < 6000);

  const kitchen = inspectBundle(
    buildSculptedChairBundle({ width: 0.51, depth: 0.54, height: 0.75, style: "kitchen" }),
  );
  assert.ok(kitchen.minZ >= -0.005 && kitchen.minZ <= 0.005);
  assert.ok(Math.abs(kitchen.maxZ - 0.75) < 0.03);
  assert.ok(kitchen.totalTris > 800 && kitchen.totalTris < 6000);
});

test("Nesting marble coffee table and kitchen table preserve exact tabletop heights for flush accessories", () => {
  const coffee = inspectBundle(
    buildNestingCoffeeTableBundle({
      primary: { cx: -0.05, cy: -0.01, radius: 0.40, height: 0.370 },
      secondary: { cx: 0.29, cy: 0.26, radius: 0.155, height: 0.298 },
    }),
  );
  assert.ok(Math.abs(coffee.minZ) < 0.002, "feet should touch z=0");
  assert.ok(Math.abs(coffee.maxZ - 0.370) < 0.002, "marble top must match exact height");

  const table = inspectBundle(
    buildKitchenTableBundle({ width: 1.38, depth: 0.76, height: 0.743 }),
  );
  assert.ok(Math.abs(table.minZ) < 0.002);
  assert.ok(Math.abs(table.maxZ - 0.743) < 0.002, "kitchen marble top must match exact height");
});

test("Pleated velvet pouf, glowing bedside/desk lamps, art-book stacks, and ribbed vase build cleanly", () => {
  const pouf = inspectBundle(buildSculptedPoufBundle({ radius: 0.21, height: 0.428 }));
  assert.ok(Math.abs(pouf.minZ) < 0.002);
  assert.ok(Math.abs(pouf.maxZ - 0.428) < 0.01);

  const lamp = inspectBundle(buildBedsideLampBundle({ radius: 0.16, height: 0.438 }));
  assert.ok(Math.abs(lamp.minZ) < 0.002);
  assert.ok(Math.abs(lamp.maxZ - 0.438) < 0.01);

  const deskLamp = inspectBundle(buildDeskLampBundle({ radius: 0.08, height: 0.39 }));
  assert.ok(Math.abs(deskLamp.minZ) < 0.002);
  assert.ok(Math.abs(deskLamp.maxZ - 0.39) < 0.01);

  const books = inspectBundle(
    buildArtBookStackBundle({ width: 0.34, depth: 0.28, height: 0.057, withBrassSphere: true }),
  );
  assert.ok(Math.abs(books.minZ) < 0.002);
  assert.ok(books.maxZ > 0.057 && books.maxZ < 0.12);

  const vase = inspectBundle(buildSculpturalVaseBundle({ radius: 0.065, height: 0.255 }));
  assert.ok(Math.abs(vase.minZ) < 0.002);
  assert.ok(Math.abs(vase.maxZ - 0.255) < 0.005);
});
