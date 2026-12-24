import * as T from "three/src/Three.js";
import type { Snapshot } from "../../../lib/canli-tur/document";
import { buildDimensionTicks } from "../../../lib/sanal-tur/laser-math";

function markAll(obj: T.Object3D) {
  obj.userData.mark = true;
  obj.traverse((c) => {
    c.userData.mark = true;
  });
}

function addThickSegment(
  group: T.Group,
  a: T.Vector3,
  b: T.Vector3,
  radius: number,
  color: number,
  cleanup: Array<() => void>,
) {
  const dir = new T.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.002) return;
  const geo = new T.CylinderGeometry(radius, radius, len, 8, 1, false);
  const mat = new T.MeshBasicMaterial({ color });
  const mesh = new T.Mesh(geo, mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
  markAll(mesh);
  group.add(mesh);
  cleanup.push(() => {
    geo.dispose();
    mat.dispose();
  });
}

function makeCanliLabel(
  text: string,
  accent: string,
  world: [number, number, number],
  normal: [number, number, number],
  boxless: boolean,
  cleanup: Array<() => void>,
): T.Object3D {
  const probe = document.createElement("canvas").getContext("2d")!;
  const font = boxless ? "700 58px system-ui" : "700 28px system-ui";
  probe.font = font;
  const label = text.trim().slice(0, 34);
  const textW = Math.ceil(probe.measureText(label).width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(120, Math.min(860, textW + 48));
  canvas.height = boxless ? 96 : 54;
  const ctx = canvas.getContext("2d")!;

  if (boxless) {
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
    ctx.lineWidth = 10;
    ctx.strokeText(label, canvas.width / 2, canvas.height / 2, canvas.width - 24);
    ctx.fillStyle = accent;
    ctx.fillText(label, canvas.width / 2, canvas.height / 2, canvas.width - 24);
  } else {
    ctx.fillStyle = "rgba(12, 18, 22, 0.88)";
    ctx.beginPath();
    ctx.roundRect(3, 3, canvas.width - 6, canvas.height - 6, 12);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(3, 3, canvas.width - 6, canvas.height - 6, 12);
    ctx.stroke();
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 1, canvas.width - 24);
  }

  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const n = new T.Vector3(...normal).normalize();
  const worldH = boxless ? 0.165 : 0.105;
  const worldW = worldH * (canvas.width / canvas.height);

  if (boxless && Math.abs(n.z) <= 0.85) {
    const right = new T.Vector3().crossVectors(new T.Vector3(0, 0, 1), n).normalize();
    const up = new T.Vector3().crossVectors(n, right).normalize();
    const basis = new T.Matrix4().makeBasis(right, up, n);
    const geo = new T.PlaneGeometry(worldW, worldH);
    const mat = new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(world[0] + n.x * 0.015, world[1] + n.y * 0.015, world[2] + n.z * 0.015);
    mesh.quaternion.setFromRotationMatrix(basis);
    mesh.renderOrder = 25;
    markAll(mesh);
    cleanup.push(() => {
      geo.dispose();
      mat.dispose();
      texture.dispose();
    });
    return mesh;
  }

  const mat = new T.SpriteMaterial({
    map: texture,
    depthTest: true,
    depthWrite: false,
    transparent: true,
  });
  const sprite = new T.Sprite(mat);
  sprite.position.set(
    world[0] + n.x * 0.16,
    world[1] + n.y * 0.16,
    world[2] + n.z * 0.16 + (normal[2] < -0.8 ? -0.09 : 0.09),
  );
  sprite.scale.set(worldW, worldH, 1);
  sprite.renderOrder = 30;
  markAll(sprite);
  cleanup.push(() => {
    mat.dispose();
    texture.dispose();
  });
  return sprite;
}

export function draw(scene: T.Scene, marks: Snapshot["annotations"]) {
  const group = new T.Group();
  const cleanup: Array<() => void> = [];
  for (const a of marks) {
    const color = { electrical: 0xffbb22, site: 0xf05a64, decor: 0x31dbcf }[
      a.layer
    ];
    const hexColor = "#" + color.toString(16).padStart(6, "0");
    const offset = new T.Vector3(...a.anchor.normal).multiplyScalar(0.011);
    const isDrawing =
      a.kind === "pen" ||
      a.kind === "arrow" ||
      a.kind === "line" ||
      a.kind === "circle";

    // Pure strokes/arrows/shapes: render ONLY the clean line, no dot and no code box!
    if (isDrawing && a.points && a.points.length >= 2) {
      const pts = a.points.map((p) => new T.Vector3(...p).add(offset));
      for (let i = 1; i < pts.length; i++) {
        addThickSegment(group, pts[i - 1], pts[i], 0.004, color, cleanup);
      }
      continue;
    }

    // Measurement: crisp line + ticks + compact numeric pill (no giant code box)
    if (a.kind === "measure" && a.points && a.points.length >= 2) {
      const pts = a.points.map((p) => new T.Vector3(...p).add(offset));
      for (let i = 1; i < pts.length; i++) {
        addThickSegment(group, pts[i - 1], pts[i], 0.0038, color, cleanup);
      }
      const ticks = buildDimensionTicks(
        a.points[0],
        a.points[a.points.length - 1],
        a.anchor.normal,
        0.055,
      );
      for (const [ta, tb] of ticks) {
        addThickSegment(
          group,
          new T.Vector3(...ta).add(offset),
          new T.Vector3(...tb).add(offset),
          0.0034,
          color,
          cleanup,
        );
      }
      const p0 = a.points[0];
      const p1 = a.points[a.points.length - 1];
      const mid: [number, number, number] = [
        (p0[0] + p1[0]) / 2,
        (p0[1] + p1[1]) / 2,
        (p0[2] + p1[2]) / 2,
      ];
      group.add(
        makeCanliLabel(
          a.text?.trim() || a.code,
          hexColor,
          mid,
          a.anchor.normal,
          false,
          cleanup,
        ),
      );
      continue;
    }

    // Wall note with custom text -> clean boxless text on wall
    if (a.kind === "note" && a.text?.trim()) {
      group.add(
        makeCanliLabel(
          a.text,
          "#111827",
          a.anchor.world,
          a.anchor.normal,
          true,
          cleanup,
        ),
      );
      continue;
    }

    // Standard point pins (socket, switch, furniture, etc.): clean pin dot only (no giant box!)
    const dotGeo = new T.SphereGeometry(0.032, 12, 10);
    const dotMat = new T.MeshBasicMaterial({ color });
    const dot = new T.Mesh(dotGeo, dotMat);
    dot.position.set(...a.anchor.world).add(offset);
    markAll(dot);
    group.add(dot);
    cleanup.push(() => {
      dotGeo.dispose();
      dotMat.dispose();
    });
  }
  markAll(group);
  scene.add(group);
  return () => {
    scene.remove(group);
    cleanup.forEach((fn) => fn());
  };
}
