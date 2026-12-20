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

export function draw(scene: T.Scene, marks: Snapshot["annotations"]) {
  const group = new T.Group();
  const cleanup: Array<() => void> = [];
  for (const a of marks) {
    const color = { electrical: 0xffbb22, site: 0xf05a64, decor: 0x31dbcf }[
      a.layer
    ];
    const hexColor = "#" + color.toString(16).padStart(6, "0");
    const offset = new T.Vector3(...a.anchor.normal).multiplyScalar(0.011);
    const dot = new T.Mesh(
      new T.SphereGeometry(0.04),
      new T.MeshBasicMaterial({ color }),
    );
    dot.position.set(...a.anchor.world).add(offset);
    markAll(dot);
    group.add(dot);

    const hasSub = Boolean(a.text?.trim());
    const badge = document.createElement("canvas");
    badge.width = 384;
    badge.height = hasSub ? 96 : 64;
    const ctx = badge.getContext("2d")!;
    ctx.fillStyle = "rgba(15, 29, 38, 0.94)";
    ctx.beginPath();
    ctx.roundRect(4, 4, badge.width - 8, badge.height - 8, 12);
    ctx.fill();
    ctx.strokeStyle = hexColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(4, 4, badge.width - 8, badge.height - 8, 12);
    ctx.stroke();

    ctx.fillStyle = hexColor;
    ctx.font = "bold 32px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(a.code, badge.width / 2, hasSub ? 38 : 44, badge.width - 24);
    if (hasSub) {
      ctx.fillStyle = "#f1f5f9";
      ctx.font = "600 22px system-ui";
      ctx.fillText(a.text.trim().slice(0, 28), badge.width / 2, 74, badge.width - 24);
    }

    const texture = new T.CanvasTexture(badge);
    texture.colorSpace = T.SRGBColorSpace;
    const label = new T.Sprite(
      new T.SpriteMaterial({
        map: texture,
        depthTest: true,
        depthWrite: false,
      }),
    );

    if (a.kind === "measure" && a.points && a.points.length >= 2) {
      const p0 = a.points[0];
      const p1 = a.points[a.points.length - 1];
      label.position
        .set((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2)
        .addScaledVector(new T.Vector3(...a.anchor.normal), 0.07);
      label.position.z += 0.09;
    } else {
      label.position.copy(dot.position);
      label.position.z += a.anchor.surface === "ceiling" ? -0.12 : 0.12;
    }

    label.scale.set(0.42, hasSub ? 0.105 : 0.075, 1);
    markAll(label);
    group.add(label);
    cleanup.push(() => {
      label.material.dispose();
      texture.dispose();
      dot.geometry.dispose();
      dot.material.dispose();
    });

    // Subtle elevation drop-line when annotation notes elevation (Kot)
    if (
      a.anchor.world[2] > 0.15 &&
      a.anchor.surface !== "floor" &&
      (a.text.includes("Kot") || a.kind === "socket" || a.kind === "socket-double" || a.kind === "switch")
    ) {
      const bottom = new T.Vector3(
        a.anchor.world[0] + offset.x,
        a.anchor.world[1] + offset.y,
        0.008,
      );
      addThickSegment(group, bottom, dot.position.clone(), 0.0022, color, cleanup);
    }

    if (a.points && a.points.length >= 2) {
      const pts = a.points.map((p) => new T.Vector3(...p).add(offset));
      for (let i = 1; i < pts.length; i++) {
        addThickSegment(group, pts[i - 1], pts[i], 0.0038, color, cleanup);
      }

      if (a.kind === "measure") {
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
      }
    }
  }
  markAll(group);
  scene.add(group);
  return () => {
    scene.remove(group);
    cleanup.forEach((fn) => fn());
  };
}
