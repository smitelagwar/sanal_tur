import * as T from "three/src/Three.js";
import { walls } from "../layout-data";
import { roomAt } from "../../../lib/canli-tur/validate";
import type { Snapshot } from "../../../lib/canli-tur/document";

export type NearestHit = {
  world: [number, number, number];
  direction: T.Vector3;
  normal: [number, number, number];
  object: T.Object3D;
};

export function nearest(
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  scene: T.Scene,
  x: number,
  y: number,
): NearestHit | undefined {
  const r = canvas.getBoundingClientRect(),
    w = Math.min(r.width, r.height * camera.aspect),
    h = w / camera.aspect;
  const ndc = new T.Vector2(
    ((x - r.left - r.width / 2) * 2) / w,
    ((r.top + r.height / 2 - y) * 2) / h,
  );
  if (Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) > 1) return;
  const ray = new T.Raycaster();
  ray.setFromCamera(ndc, camera);
  const meshes: T.Object3D[] = [];
  scene.traverseVisible((o) => {
    if (!(o instanceof T.Mesh) || o.userData.mark) return;
    if (o.geometry?.type === "SphereGeometry") {
      const params = (o.geometry as unknown as { parameters?: { radius?: number } }).parameters;
      if (params && typeof params.radius === "number" && params.radius > 30) return;
    }
    let p = o.parent;
    while (p) {
      if (p.userData.mark) return;
      p = p.parent;
    }
    meshes.push(o);
  });
  const hit = ray.intersectObjects(meshes, false)[0];
  if (!hit || hit.distance > 55) return;

  const nVec = new T.Vector3(0, 0, 1);
  if (hit.face) {
    const normalMat = new T.Matrix3().getNormalMatrix(hit.object.matrixWorld);
    nVec.copy(hit.face.normal).applyMatrix3(normalMat).normalize();
    if (nVec.dot(ray.ray.direction) > 0) nVec.negate();
  } else {
    nVec.copy(ray.ray.direction).negate().normalize();
  }

  return {
    world: hit.point.toArray() as [number, number, number],
    direction: ray.ray.direction,
    normal: [nVec.x, nVec.y, nVec.z],
    object: hit.object,
  };
}

export function anchorFromWorld(
  worldInput: [number, number, number],
  roomId: number,
  direction?: T.Vector3,
  normalHint?: [number, number, number],
): Snapshot["annotations"][number]["anchor"] | undefined {
  const world: [number, number, number] = [...worldInput];

  // 1. Exact architectural wall snap (highest precision & backward compatible)
  const wallTol = 0.028;
  for (const b of walls) {
    if (!world.every((v, i) => v >= b[i] - wallTol && v <= b[i + 3] + wallTol)) continue;
    for (const axis of [0, 1] as const) {
      for (const sign of [-1, 1] as const) {
        const plane = b[axis + (sign > 0 ? 3 : 0)];
        if (Math.abs(world[axis] - plane) > wallTol) continue;
        if (direction && direction.getComponent(axis) * sign >= 0) continue;
        if (
          !direction &&
          normalHint &&
          normalHint[axis] * sign < 0.25 &&
          Math.abs(normalHint[2]) < 0.5
        ) {
          continue;
        }
        const snapped: [number, number, number] = [
          Math.max(b[0], Math.min(b[3], world[0])),
          Math.max(b[1], Math.min(b[4], world[1])),
          Math.max(b[2], Math.min(b[5], world[2])),
        ];
        snapped[axis] = plane;
        const normal: [number, number, number] = [0, 0, 0];
        normal[axis] = sign;
        const hitRoom =
          roomAt(snapped[0] + normal[0] * 0.12, snapped[1] + normal[1] * 0.12) ||
          roomId;
        if (hitRoom !== roomId && roomAt(snapped[0] + normal[0] * 0.24, snapped[1] + normal[1] * 0.24) !== roomId) {
          continue;
        }
        const faceKey = b.join(",") + "/" + (axis ? "y" : "x") + (sign > 0 ? "+" : "-");
        return {
          world: snapped,
          normal,
          faceKey,
          surface: "wall",
        };
      }
    }
  }

  // 2. Floor surface
  if (
    world[2] >= -0.06 &&
    world[2] <= 0.35 &&
    (!normalHint || normalHint[2] > 0.45)
  ) {
    const resolvedRoom = roomAt(world[0], world[1]) || roomId;
    if (resolvedRoom === roomId) {
      return {
        world,
        normal: [0, 0, 1],
        faceKey: "floor/" + roomId,
        surface: "floor",
      };
    }
  }

  // 3. Ceiling / beam underside surface
  if (
    world[2] >= 1.9 &&
    world[2] <= 2.95 &&
    (!normalHint || normalHint[2] < -0.45)
  ) {
    const resolvedRoom = roomAt(world[0], world[1]) || roomId;
    if (resolvedRoom === roomId) {
      return {
        world,
        normal: [0, 0, -1],
        faceKey: "ceiling/" + roomId,
        surface: "ceiling",
      };
    }
  }

  return undefined;
}

export function hitTest(
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  scene: T.Scene,
  x: number,
  y: number,
  activeRoomId?: number,
) {
  const hit = nearest(canvas, camera, scene, x, y);
  if (!hit) return;
  const resolvedRoom =
    activeRoomId ??
    roomAt(hit.world[0] + hit.normal[0] * 0.1, hit.world[1] + hit.normal[1] * 0.1) ??
    roomAt(hit.world[0], hit.world[1]);
  return anchorFromWorld(hit.world, resolvedRoom, hit.direction, hit.normal);
}
