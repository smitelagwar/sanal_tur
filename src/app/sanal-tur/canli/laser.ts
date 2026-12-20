import * as T from "three/src/Three.js";
import type { Tour } from "../tour";
import { nearest } from "./hit-test";
import { formatCm, round1 } from "../../../lib/sanal-tur/laser-math";

export type Laser = {
  world: [number, number, number];
  roomId: number;
  poseSeq: number;
  normal?: [number, number, number];
  surface?: "wall" | "floor" | "ceiling" | "object";
  kotCm?: number;
};

export type ActiveLaserEvent = Laser & {
  sender: string;
  label: string;
  at: number;
};

export function laserLayer(
  app: Tour,
  canvas: HTMLCanvasElement,
  onLaser?: (event: ActiveLaserEvent | null) => void,
) {
  const active = new Map<string, () => void>();
  const last = new Map<string, number>();
  const { camera, scene } = app.projection();

  function target(x: number, y: number, poseSeq: number): Laser | undefined {
    const hit = nearest(canvas, camera, scene, x, y);
    if (!hit) return;
    const kotCm = round1(Math.max(0, hit.world[2]) * 100);
    const surface: Laser["surface"] =
      hit.normal[2] > 0.55 && hit.world[2] < 0.35
        ? "floor"
        : hit.normal[2] < -0.55 && hit.world[2] > 1.9
          ? "ceiling"
          : "wall";
    return {
      world: hit.world,
      roomId: app.cameraState().roomId,
      poseSeq,
      normal: hit.normal,
      surface,
      kotCm,
    };
  }

  function show(sender: string, label: string, p: Laser, current: number) {
    const now = performance.now();
    if (
      p.roomId !== app.cameraState().roomId ||
      (current > 0 && (p.poseSeq > current || current - p.poseSeq > 15)) ||
      now - (last.get(sender) ?? -Infinity) < 120
    )
      return;
    last.set(sender, now);
    active.get(sender)?.();

    const kotCm = p.kotCm ?? round1(Math.max(0, p.world[2]) * 100);
    const badge = document.createElement("canvas");
    badge.width = 320;
    badge.height = 112;
    const ctx = badge.getContext("2d")!;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(17, 29, 38, 0.94)";
    ctx.beginPath();
    ctx.roundRect(6, 4, 308, 62, 12);
    ctx.fill();
    ctx.strokeStyle = "#ff5722";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 4, 308, 62, 12);
    ctx.stroke();

    ctx.font = "bold 24px system-ui";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label.slice(0, 18), 160, 31, 290);
    ctx.font = "600 20px system-ui";
    ctx.fillStyle = "#4ade80";
    ctx.fillText(`Kot +${formatCm(kotCm)} cm`, 160, 56, 290);

    ctx.strokeStyle = "#ff5722";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(160, 88, 12, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(160, 88, 4, 0, 2 * Math.PI);
    ctx.fill();

    const map = new T.CanvasTexture(badge);
    map.colorSpace = T.SRGBColorSpace;
    const sprite = new T.Sprite(
      new T.SpriteMaterial({ map, depthTest: true, depthWrite: false }),
    );
    sprite.position.set(...p.world);
    sprite.position.lerp(camera.position, 0.008);
    sprite.scale.set(0.68, 0.24, 1);
    sprite.userData.mark = true;
    scene.add(sprite);
    app.redraw();

    onLaser?.({ ...p, kotCm, sender, label, at: Date.now() });

    const clear = () => {
      clearTimeout(timer);
      scene.remove(sprite);
      map.dispose();
      sprite.material.dispose();
      active.delete(sender);
      app.redraw();
    };
    const timer = setTimeout(clear, 4500);
    active.set(sender, clear);
  }

  return {
    target,
    show,
    clear: () => {
      for (const stop of active.values()) stop();
      last.clear();
      onLaser?.(null);
    },
  };
}
