"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Call } from "./call";
import type { Selection } from "../editor";
import Link from "next/link";
import { useBelgeAccountOptional } from "@/components/belge-hesap/account-provider";
import {
  begin,
  sceneVersion,
  type Meeting,
  type Snapshot,
} from "../../../lib/canli-tur/document";
import {
  furnitureAnchor,
  furnitureUpdates,
} from "../../../lib/canli-tur/furniture";
import { validate, limit, roomAt } from "../../../lib/canli-tur/validate";
import { stroke } from "../../../lib/canli-tur/stroke";
import { differences } from "../../../lib/canli-tur/differences";
import rooms from "../../../../public/selvi-8ee10db5/rooms.json";
import { Library } from "../library";
import type { Tour } from "../tour";
import {
  findPieceAtPoint,
  LaserEngine,
} from "../laser-engine";
import {
  computeElevation,
  computeMeasurement,
  formatCm,
  LEVEL_PRESETS_CM,
  SURFACE_LABELS,
  type LevelLaserColor,
  type LevelLaserMode,
  type LevelLaserState,
} from "../../../lib/sanal-tur/laser-math";
import { anchorFromWorld, hitTest } from "./hit-test";
import { draw } from "./annotation-layer";
import type { ActiveLaserEvent } from "./laser";
import { assetReader } from "./assets";
import css from "./studio.module.css";

function FloorPlan({
  grid,
  units,
  current,
  go,
}: {
  grid: Uint8Array;
  units: number[];
  current: number;
  go: (room: (typeof rooms)[number]) => void;
}) {
  const map = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = map.current!.getContext("2d")!,
      image = ctx.createImageData(1190, 590);
    for (let i = 0; i < grid.length; i++) {
      const id = grid[i] & 127,
        r = rooms[id - 1];
      if (!r || !units.includes(r.unit)) continue;
      const n = ((589 - Math.floor(i / 1190)) * 1190 + (i % 1190)) * 4;
      image.data.set(
        id === current ? [245, 187, 88, 255] : [76, 142, 146, 255],
        n,
      );
    }
    ctx.putImageData(image, 0, 0);
    ctx.font = "bold 13px system-ui";
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    for (const r of rooms)
      if (units.includes(r.unit))
        ctx.fillText(r.label, r.x * 25, 589 - r.y * 25, 78);
  }, [grid, units, current]);
  return (
    <canvas
      ref={map}
      width={1190}
      height={590}
      style={{ height: "auto", cursor: "pointer" }}
      aria-label="Kat planından oda seç"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const x = Math.floor(((e.clientX - box.left) * 1190) / box.width),
          y = 589 - Math.floor(((e.clientY - box.top) * 590) / box.height);
        const r = rooms[(grid[y * 1190 + x] & 127) - 1];
        if (r && units.includes(r.unit)) go(r);
      }}
    />
  );
}
type State = {
  members?: { user_id: string; username: string; review_access: boolean }[];
  document: Meeting;
  owner: boolean;
  state: "live" | "closed";
  policy: string;
  revision: number;
  epoch: number;
};
type Mark = Snapshot["annotations"][number];
const layers = { electrical: "Elektrik", decor: "Dekorasyon", site: "Şantiye" };
const tools = {
  electrical: {
    socket: "Tekli priz",
    "socket-double": "İkili priz",
    "socket-triple": "Üçlü priz",
    switch: "Anahtar",
    "two-way": "Vavien",
    tv: "TV",
    data: "İnternet",
    light: "Aydınlatma",
    panel: "Pano",
    ac: "Klima",
    line: "Kablo",
  },
  decor: {
    cabinet: "Dolap",
    counter: "Tezgâh",
    tile: "Seramik",
    paint: "Boya",
    ceiling: "Tavan",
  },
  site: {
    missing: "Eksik",
    defect: "Hatalı",
    remove: "Söküm",
    repair: "Tamir",
    check: "Kontrol",
  },
};
async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(
    "/api/sanal-tur/canli" + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!r.ok)
    throw Object.assign(
      Error(
        r.status === 409
          ? "Sürüm değişti. Taslağı koruyun."
          : r.status === 404
            ? "Erişim kapalı."
            : "İşlem tamamlanamadı (" + r.status + ")",
      ),
      { status: r.status },
    );
  return r.json();
}
function download(d: Meeting) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(validate(d))], { type: "application/json" }),
  );
  a.download =
    "selvi-D" +
    d.scope.units.join("-D") +
    "-" +
    d.startedAt.slice(0, 10) +
    "-gorusme.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export default function Studio() {
  const account = useBelgeAccountOptional()!;
  return (
    <main className={css.studio}>
      <Link prefetch={false} href="/sanal-tur?sekme=gorusmelerim">
        ← Sanal Tur
      </Link>
      <Workspace
        key={account.user?.id ?? "guest"}
        user={account.user?.id}
        login={account.openDialog}
      />
    </main>
  );
}
function Workspace({ user, login }: { user?: string; login: () => void }) {
  const [plan, setPlan] = useState(false),
    [grid, setGrid] = useState<Uint8Array>();
  const [controller, setController] = useState(false);
  const [selection, selectPiece] = useState<Selection>();
  const library = selection?.library;
  const refreshNow = useRef(() => {});
  const [locked, setLocked] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const bindCanvas = useCallback((el: HTMLCanvasElement | null) => {
    canvas.current = el;
    setCanvasEl(el);
  }, []);
  useEffect(() => {
    const update = () =>
      setLocked(document.pointerLockElement === canvas.current);
    document.addEventListener("pointerlockchange", update);
    return () => document.removeEventListener("pointerlockchange", update);
  }, []);
  const [personal, setPersonal] = useState<Snapshot["layout"]>();
  const [message, msg] = useState(""),
    [title, setTitle] = useState("Selvi · Yerinde inceleme");
  const [units, setUnits] = useState([10]),
    [shared, setShared] = useState(Object.keys(layers) as Mark["layer"][]);
  const [list, setList] = useState<
    {
      id: string;
      title: string;
      state: string;
      started_at: string;
      owner: boolean;
    }[]
  >([]);
  const [id, setId] = useState(""),
    [state, setState] = useState<State>(),
    [preview, setPreview] = useState<Meeting>();
  const [busy, setBusy] = useState(false),
    [policy, setPolicy] = useState("private");
  const [before, setBefore] = useState(false),
    [app, setApp] = useState<Tour>(),
    [room, setRoom] = useState(0);
  const [layer, setLayer] = useState<Mark["layer"]>("electrical"),
    [kind, setKind] = useState<Mark["kind"]>("socket-double");
  const [text, setText] = useState(""),
    [editing, setEditing] = useState(false),
    [marking, setMarking] = useState(false);
  const [hostLaser, setHostLaser] = useState(false);
  const [activeLaser, setActiveLaser] = useState<ActiveLaserEvent | null>(null);
  const [levelMode, setLevelMode] = useState<LevelLaserMode>("off");
  const [levelColor, setLevelColor] = useState<LevelLaserColor>("green");
  const [levelKotCm, setLevelKotCm] = useState(110);
  const [levelOriginXY, setLevelOriginXY] = useState<[number, number] | null>(
    null,
  );
  const [levelYaw, setLevelYaw] = useState(0);
  const [remoteLevel, setRemoteLevel] = useState<LevelLaserState | null>(null);
  const [computedLevel, setComputedLevel] = useState<LevelLaserState | null>(
    null,
  );
  const [hasPendingDraw, setHasPendingDraw] = useState(false);
  const laserEngine = useRef<LaserEngine | null>(null);
  const lastHoverAt = useRef(0);
  const lastPenPreviewAt = useRef(0);
  const point = useRef<Mark["anchor"] | null>(null);
  const pen = useRef<Mark["anchor"][]>([]);
  const markDown = useRef<{ id: number; x: number; y: number } | null>(null);
  const importId = useRef("");
  const pending = useRef<unknown>(null);
  const [undo, setUndo] = useState<Snapshot[]>([]),
    [redo, setRedo] = useState<Snapshot[]>([]);
  const policyRef = useRef(false);
  const [retry, setRetry] = useState(false);
  const [confirmTakeover, setConfirmTakeover] = useState(false);
  const [confirmEndLive, setConfirmEndLive] = useState(false);
  const [confirmResetDraft, setConfirmResetDraft] = useState(false);
  const [confirmRemoveAnnId, setConfirmRemoveAnnId] = useState<string | null>(null);
  const [editingAnn, setEditingAnn] = useState<{ id: string; text: string } | null>(null);
  const [editingNote, setEditingNote] = useState<{ id: string; text: string } | null>(null);
  const d = state?.document,
    s = d?.[before ? "before" : "after"];
  const live = state?.state === "live",
    host = !!state?.owner && live,
    viewer = !state?.owner && (live || state?.policy === "places");
  const writable = host && controller && !before && !busy && !retry;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    msg("");
    try {
      await fn();
    } catch (e) {
      msg(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const key = new URLSearchParams(location.search).get("id");
    if (key && /^[a-f0-9-]{36}$/i.test(key)) {
      queueMicrotask(() => {
        if (!cancelled) setId(key);
      });
      return () => {
        cancelled = true;
      };
    }
    api<typeof list>("")
      .then((items) => {
        if (!cancelled) setList(items);
      })
      .catch(() => {
        if (!cancelled) msg("Görüşme listesi alınamadı.");
      });
    return () => {
      cancelled = true;
    };
  }, [user]);
  useEffect(() => {
    if (!id || !user) return;
    let stopped = false,
      timer: ReturnType<typeof setTimeout>;
    let refreshing = false;
    let epoch: number | undefined;
    async function refresh() {
      if (refreshing || stopped) return;
      clearTimeout(timer);
      refreshing = true;
      try {
        const next = await api<State>("/" + id + "/state");
        if (stopped) return;
        next.document = validate(next.document);
        if (epoch !== undefined && epoch !== next.epoch)
          sessionStorage.removeItem("host-" + id);
        epoch = next.epoch;
        setController(!!sessionStorage.getItem("host-" + id));
        setLayer((l) =>
          next.document.scope.layers.includes(l)
            ? l
            : next.document.scope.layers[0],
        );
        setState((old) =>
          old && old.revision > next.revision
            ? old
            : old?.revision === next.revision &&
                old.epoch === next.epoch &&
                old.policy === next.policy &&
                old.state === next.state &&
                JSON.stringify(old.members) === JSON.stringify(next.members)
              ? old
              : next,
        );
        if (!next.owner || next.state === "live")
          timer = setTimeout(refresh, next.owner ? 15000 : 5000);
      } catch (e) {
        if (stopped) return;
        if (
          [401, 403, 404, 410].includes((e as { status?: number }).status ?? 0)
        ) {
          setState(undefined);
          msg("Görüşme sona erdi veya erişim kapandı.");
        } else {
          msg("Bağlantı kesildi. Tekrar deneniyor…");
          timer = setTimeout(refresh, 3000);
        }
      } finally {
        refreshing = false;
      }
    }
    refreshNow.current = () => void refresh();
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, user]);
  useEffect(() => {
    if (!d || !host) return;
    let cancelled = false;
    const allowed = Object.keys(tools[layer]);
    queueMicrotask(() => {
      if (cancelled) return;
      setKind((k) =>
        allowed.includes(k) ||
        ["measure", "line", "arrow", "circle", "pen"].includes(k)
          ? k
          : (allowed[0] as Mark["kind"]),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [d, host, layer]);
  const scope = d?.scope.units.join(",");
  useEffect(() => {
    if (!scope || !canvas.current) return;
    const units = scope.split(",").map(Number),
      first = rooms.find((r) => units.includes(r.unit))!;
    const abort = new AbortController(),
      view = canvas.current;
    queueMicrotask(() => {
      if (!abort.signal.aborted) setRoom(first.id);
    });
    const fail = () => {
      if (!abort.signal.aborted)
        msg("Kayıtlı sahne sürümü yüklenemedi. Başka sürüme geçilmedi.");
    };
    import("../tour")
      .then(({ createTour }) =>
        createTour(
          view,
          rooms,
          first,
          abort.signal,
          (r) => {
            setRoom(r.id);
            point.current = null;
            pen.current = [];
            setHasPendingDraw(false);
          },
          () => {},
          setGrid,
          () => {},
          fail,
          {
            units,
            read: assetReader(abort.signal),
            mode: viewer ? "viewer" : host ? "host" : "review",
          },
        ),
      )
      .then((t) => {
        if (!abort.signal.aborted) setApp(t);
      })
      .catch(fail);
    return () => {
      abort.abort();
      setApp(undefined);
    };
  }, [scope, viewer, host, id]);
  async function save(batch: unknown[], finish = false, history = false) {
    if (!host || !state || !id || !controller) return;
    if (pending.current && !retry) return;
    const changes = batch[0] as
      { type: string; value: Snapshot["layout"] } | undefined;
    if (!history && changes?.type === "layout.replace")
      batch.push(
        ...furnitureUpdates(state.document.after, changes.value, roomAt),
      );
    const path = "/" + id + (finish ? "/finish" : "/changes");
    const body = pending.current ?? {
      host: sessionStorage.getItem("host-" + id),
      operationId: crypto.randomUUID(),
      baseRevision: state.revision,
      epoch: state.epoch,
      policy,
      batch,
    };
    policyRef.current = finish;
    pending.current = body;
    try {
      sessionStorage.setItem(
        "draft-" + user + "-" + id,
        JSON.stringify({ body, finish }),
      );
    } catch {}
    await run(async () => {
      try {
        await api(path, body);
        const next = await api<State>("/" + id + "/state");
        if (!history && !finish) {
          setUndo((old) => [...old.slice(-19), state.document.after]);
          setRedo([]);
        }
        setState(next);
        pending.current = null;
        sessionStorage.removeItem("draft-" + user + "-" + id);
        setRetry(false);
        if (finish) setEditing(false);
        if (finish) {
          sessionStorage.removeItem("host-" + id);
          setMarking(false);
          setText("");
        }
      } catch (e) {
        setRetry(true);
        throw e;
      }
    });
  }
  useEffect(() => {
    if (!id || !user) return;
    const key = "draft-" + user + "-" + id;
    if (state?.state === "closed") {
      sessionStorage.removeItem(key);
      return;
    }
    if (!host) return;
    const stored = sessionStorage.getItem(key);
    if (stored) {
      const draft = JSON.parse(stored);
      pending.current = draft.body;
      policyRef.current = draft.finish;
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled) return;
        setRetry(true);
        msg("Kaydedilmemiş işlem var. Tekrar deneyin.");
      });
      return () => {
        cancelled = true;
      };
    }
  }, [id, user, host, state?.state]);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  const layout = JSON.stringify(s?.layout);
  useEffect(() => {
    if (!app || !layout) return;
    app.editor.load(JSON.parse(layout), (next) => {
      if (host && !before)
        void saveRef.current([{ type: "layout.replace", value: next }]);
    });
    laserEngine.current?.invalidateCache();
    app.redraw();
  }, [app, layout, host, before]);
  useEffect(() => app?.editor.subscribe(selectPiece), [app]);
  useEffect(() => {
    app?.editor.enable(editing && writable);
  }, [app, editing, writable]);
  useEffect(() => {
    if (!app || !s) return;
    if (app.cameraState().night !== (s.lighting === "night")) app.toggle();
    const cleanup = draw(
      app.projection().scene,
      s.annotations.filter((a) => a.roomId === room && a.layer === layer),
    );
    app.redraw();
    return cleanup;
  }, [app, s, room, layer]);

  // Mount LaserEngine inside Canlı Tur for 360° Kot Lazeri and live elevation/distance preview
  useEffect(() => {
    if (!app || !canvas.current) return;
    const engine = new LaserEngine(app, canvas.current);
    laserEngine.current = engine;
    return () => {
      engine.dispose();
      laserEngine.current = null;
    };
  }, [app]);

  // Auto-recenter 360° laser and invalidate mesh cache when walking into another room
  const prevRoomRef = useRef(room);
  useEffect(() => {
    if (prevRoomRef.current !== room && room > 0) {
      prevRoomRef.current = room;
      laserEngine.current?.invalidateCache();
      const target = rooms[room - 1];
      if (target && levelMode !== "off") {
        const rafId = window.requestAnimationFrame(() => {
          setLevelOriginXY([target.x, target.y]);
        });
        return () => window.cancelAnimationFrame(rafId);
      }
    }
  }, [room, levelMode]);

  const activeLevel =
    live && viewer ? remoteLevel : levelMode === "off" ? null : computedLevel;

  // Compute and render 360° Kot Lazeri with real floor elevation coalesced via rAF
  useEffect(() => {
    const engine = laserEngine.current;
    if (!engine) return;
    if (live && viewer) {
      engine.setLevelLaser(remoteLevel);
      return;
    }
    if (levelMode === "off" || !app) {
      engine.setLevelLaser(null);
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      const cam = app.cameraState();
      const ox = levelOriginXY ? levelOriginXY[0] : cam.x;
      const oy = levelOriginXY ? levelOriginXY[1] : cam.y;
      const floorZ = engine.sampleFloorZ(ox, oy, 1.0);
      const nextLevel: LevelLaserState = {
        mode: levelMode,
        color: levelColor,
        origin: [ox, oy, floorZ + levelKotCm / 100],
        yaw: levelYaw,
        floorZ,
        roomId: room,
      };
      setComputedLevel(nextLevel);
      engine.setLevelLaser(nextLevel);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    app,
    live,
    viewer,
    remoteLevel,
    levelMode,
    levelColor,
    levelKotCm,
    levelOriginXY,
    levelYaw,
    room,
  ]);

  // Clear 3D preview when both marking and hostLaser are inactive
  useEffect(() => {
    if (!marking && !hostLaser) {
      laserEngine.current?.setPreview(null);
    }
  }, [marking, hostLaser]);

  // Allow Escape key to cancel an in-progress multi-point mark or freehand stroke
  useEffect(() => {
    if (!marking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (point.current || pen.current.length) {
        point.current = null;
        pen.current = [];
        setHasPendingDraw(false);
        laserEngine.current?.setPreview(null);
        msg("İşlem iptal edildi.");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [marking]);
  async function start(doc: Meeting, copy = false) {
    const result = await api<{ id: string; host?: string }>(
      copy ? "/import" : "",
      copy ? { document: doc, operationId: importId.current } : doc,
    );
    if (result.host) sessionStorage.setItem("host-" + result.id, result.host);
    location.assign("/sanal-tur/canli?id=" + result.id);
  }
  async function file(f: File) {
    if (f.size > limit) throw Error("Dosya 2 MiB sınırını aşıyor.");
    let raw;
    try {
      raw = JSON.parse(await f.text());
    } catch {
      throw Error("JSON okunamadı.");
    }
    if (raw?.schema === "selvi-layout-v1")
      throw Error("Kişisel yerleşim dosyası.");
    if (raw?.sceneVersion !== sceneVersion)
      throw Error("Gerekli sahne sürümü bulunamadı.");
    try {
      const doc = validate(raw);
      if (!doc.endedAt) throw Error();
      importId.current = crypto.randomUUID();
      setPreview(doc);
    } catch {
      throw Error("Belge eksik veya geçersiz. Oda ve yüzeyleri kontrol edin.");
    }
  }
  function place(annotationId?: string) {
    const { roomId, x, y, z, yaw, pitch, fovDeg, aspect } = app!.cameraState();
    return {
      type: "place.upsert",
      value: {
        id: crypto.randomUUID(),
        title: text.trim() || rooms[roomId - 1].label,
        roomId,
        annotationId,
        pose: { x, y, z, yaw, pitch, fovDeg, aspect },
      },
    };
  }
  function restore(target: Snapshot) {
    if (!s) return;
    const batch: unknown[] = [];
    for (const key of ["notes", "places", "annotations"] as const) {
      const name = key.slice(0, -1);
      for (const item of s[key])
        if (!target[key].some((v) => v.id === item.id))
          batch.push({ type: name + ".remove", value: item.id });
      for (const item of target[key])
        if (!s[key].some((v) => JSON.stringify(v) === JSON.stringify(item)))
          batch.push({ type: name + ".upsert", value: item });
    }
    batch.push(
      { type: "lighting.set", value: target.lighting },
      { type: "layout.replace", value: target.layout },
    );
    return save(batch, false, true);
  }
  function nextCode(targetLayer: Mark["layer"]) {
    const prefix = { electrical: "P", decor: "D", site: "S" }[targetLayer] + "-";
    let index = 1;
    while (
      d?.after.annotations.some(
        (a) => a.code === prefix + String(index).padStart(2, "0"),
      )
    )
      index++;
    return prefix + String(index).padStart(2, "0");
  }
  function pinFromLaser() {
    if (!writable || !app || !d || !activeLaser) return;
    const floorZ =
      laserEngine.current?.sampleFloorZ(
        activeLaser.world[0],
        activeLaser.world[1],
        Math.min(1.1, activeLaser.world[2] + 0.15),
      ) ?? 0;
    const kot =
      activeLaser.kotCm ?? computeElevation(activeLaser.world, floorZ).heightCm;
    const targetRoom = rooms[activeLaser.roomId - 1];
    const anchor = anchorFromWorld(
      activeLaser.world,
      activeLaser.roomId,
      undefined,
      activeLaser.normal,
    );
    const markId = crypto.randomUUID();
    let mark: Mark | undefined;

    if (anchor) {
      const markText =
        text.trim() ||
        `${SURFACE_LABELS[anchor.surface]} · Kot +${formatCm(kot)} cm (${activeLaser.label})`;
      const pinKind: Mark["kind"] =
        ["line", "measure", "arrow", "circle", "pen", "furniture"].includes(kind)
          ? "note"
          : kind;
      mark = {
        id: markId,
        code: nextCode(layer),
        layer,
        kind: pinKind,
        anchor,
        roomId: activeLaser.roomId,
        unit: targetRoom.unit,
        status: "open",
        text: markText,
      };
    } else if (targetRoom) {
      const hitPiece = findPieceAtPoint(
        app,
        targetRoom.unit,
        activeLaser.world,
      );
      if (hitPiece) {
        const fAnchor = furnitureAnchor(hitPiece.id, d.after.layout);
        if (fAnchor) {
          const fRoomId =
            roomAt(fAnchor.world[0], fAnchor.world[1]) || activeLaser.roomId;
          mark = {
            id: markId,
            code: "E-" + markId.slice(0, 6),
            layer,
            kind: "furniture",
            anchor: fAnchor,
            roomId: fRoomId,
            unit: hitPiece.unit,
            status: "open",
            text:
              text.trim() ||
              `${hitPiece.label} · Kot +${formatCm(kot)} cm (${activeLaser.label})`,
          };
        }
      }
    }

    if (!mark) {
      msg(
        "Lazer noktası geçerli bir duvar, tavan, zemin veya eşyaya oturtulamadı.",
      );
      return;
    }

    try {
      validate({
        ...d,
        after: { ...d.after, annotations: [...d.after.annotations, mark] },
      });
    } catch {
      msg("Lazer noktası kapsam dışında.");
      return;
    }
    setActiveLaser(null);
    msg(
      mark.kind === "furniture"
        ? "Lazer noktası eşya işareti olarak sabitlendi."
        : "Lazer noktası kalıcı işaret olarak sabitlendi.",
    );
    void save([
      { type: "annotation.upsert", value: mark },
      ...(mark.roomId === room ? [place(markId)] : []),
    ]);
  }
  function annotate(x: number, y: number, finishPen = false) {
    if (!writable || !marking || !app || !d || !canvas.current) return;
    const { camera, scene } = app.projection();
    const hit = hitTest(canvas.current, camera, scene, x, y, room);
    if (!hit) {
      if (finishPen) {
        pen.current = [];
        setHasPendingDraw(false);
        laserEngine.current?.setPreview(null);
      } else {
        msg("Görünür bir duvar, tavan veya zemin seçin.");
      }
      return;
    }
    if (kind === "pen" && !finishPen) {
      if (pen.current.length) {
        if (pen.current[0].faceKey !== hit.faceKey) return;
        const last = pen.current[pen.current.length - 1].world;
        const step = Math.hypot(
          hit.world[0] - last[0],
          hit.world[1] - last[1],
          hit.world[2] - last[2],
        );
        if (step < 0.02 || step > 0.95) return;
      }
      if (pen.current.length < 255) {
        pen.current.push(hit);
        setHasPendingDraw(true);
        const now = performance.now();
        if (pen.current.length >= 2 && now - lastPenPreviewAt.current >= 65) {
          lastPenPreviewAt.current = now;
          const floorZ =
            laserEngine.current?.sampleFloorZ(hit.world[0], hit.world[1], 1.0) ??
            0;
          laserEngine.current?.setPreview({
            pick: {
              world: hit.world,
              normal: hit.normal,
              surface: hit.surface,
              floorZ,
              elevationCm: computeElevation(hit.world, floorZ).heightCm,
              roomId: room,
              unit: rooms[room - 1].unit,
              faceKey: hit.faceKey,
            },
            color: "#38bdf8",
            showDropLine: false,
            penPoints: pen.current.map((p) => p.world),
          });
        }
      }
      return;
    }
    if (kind === "pen" && !pen.current.length) return;
    const multi = ["line", "measure", "arrow", "circle"].includes(kind);
    if (multi && !point.current) {
      point.current = hit;
      setHasPendingDraw(true);
      const floorZ =
        laserEngine.current?.sampleFloorZ(hit.world[0], hit.world[1], 1.0) ?? 0;
      const elev = computeElevation(hit.world, floorZ);
      msg(
        `Aynı yüzeyde (${SURFACE_LABELS[hit.surface]} · ${elev.label}) ikinci noktayı seçin.`,
      );
      return;
    }
    const anchor = kind === "pen" ? pen.current[0] : (point.current ?? hit);

    if (kind === "pen") {
      const pts =
        anchor.faceKey === hit.faceKey
          ? [...pen.current.map((p) => p.world), hit.world]
          : pen.current.map((p) => p.world);
      let strokeLen = 0;
      for (let i = 1; i < pts.length; i++) {
        strokeLen += Math.hypot(
          pts[i][0] - pts[i - 1][0],
          pts[i][1] - pts[i - 1][1],
          pts[i][2] - pts[i - 1][2],
        );
      }
      pen.current = [];
      setHasPendingDraw(false);
      laserEngine.current?.setPreview(null);
      if (pts.length < 2 || strokeLen < 0.02) {
        msg("Çizim çok kısa (< 2 cm). Sürükleyerek çizin.");
        return;
      }
      const floorZ =
        laserEngine.current?.sampleFloorZ(
          anchor.world[0],
          anchor.world[1],
          1.0,
        ) ?? 0;
      const elev = computeElevation(anchor.world, floorZ);
      const markId = crypto.randomUUID();
      const mark: Mark = {
        id: markId,
        code: nextCode(layer),
        layer,
        kind: "pen",
        anchor,
        roomId: room,
        unit: rooms[room - 1].unit,
        status: "open",
        text: text.trim() || `${SURFACE_LABELS[anchor.surface]} · ${elev.label}`,
        points: pts,
      };
      try {
        validate({
          ...d,
          after: { ...d.after, annotations: [...d.after.annotations, mark] },
        });
      } catch {
        msg("Yüzey veya kapsam geçersiz.");
        return;
      }
      void save([{ type: "annotation.upsert", value: mark }, place(markId)]);
      return;
    }

    if (multi && anchor.faceKey !== hit.faceKey) {
      msg("Aynı yüzeyi seçin (Esc ile iptal).");
      return;
    }

    if (multi) {
      const span = Math.hypot(
        hit.world[0] - anchor.world[0],
        hit.world[1] - anchor.world[1],
        hit.world[2] - anchor.world[2],
      );
      if (span < 0.015) {
        msg(
          "İki nokta birbirine çok yakın (< 1,5 cm). Farklı bir ikinci nokta seçin.",
        );
        return;
      }
    }

    point.current = null;
    setHasPendingDraw(false);
    laserEngine.current?.setPreview(null);

    const floorZ =
      laserEngine.current?.sampleFloorZ(
        anchor.world[0] + anchor.normal[0] * 0.15,
        anchor.world[1] + anchor.normal[1] * 0.15,
        Math.min(1.1, anchor.world[2] + 0.15),
      ) ?? 0;
    const markId = crypto.randomUUID();
    const code = nextCode(layer);
    const mInfo = computeMeasurement(anchor.world, hit.world, floorZ, true);
    const elev = computeElevation(anchor.world, floorZ);
    const custom = text.trim();
    const mark: Mark = {
      id: markId,
      code,
      layer,
      kind,
      anchor,
      roomId: room,
      unit: rooms[room - 1].unit,
      status: "open",
      text:
        kind === "measure"
          ? custom
            ? `${custom} · Model ölçüsü ${mInfo.summary} (${mInfo.detail})`
            : `Model ölçüsü ${mInfo.summary} (${mInfo.detail})`
          : custom || `${SURFACE_LABELS[anchor.surface]} · ${elev.label}`,
      points: multi ? stroke(kind, anchor, hit.world) : undefined,
    };
    try {
      validate({
        ...d,
        after: { ...d.after, annotations: [...d.after.annotations, mark] },
      });
    } catch {
      msg("Yüzey veya kapsam geçersiz.");
      return;
    }
    void save([{ type: "annotation.upsert", value: mark }, place(markId)]);
  }
  return (
    <section>
      <h1>Canlı Tur</h1>
      <p role="status">{message}</p>
      {!user && <button onClick={login}>Giriş yap / Kayıt ol</button>}
      {!d && (
        <>
          {user && (
            <fieldset disabled={busy}>
              <input
                aria-label="Başlık"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <div>
                {[0, 10, 11, 12, 13, 14, 15].map((u) => (
                  <button
                    key={u}
                    aria-pressed={units.includes(u)}
                    onClick={() =>
                      setUnits(
                        units.includes(u)
                          ? units.filter((i) => i !== u)
                          : [...units, u],
                      )
                    }
                  >
                    {u ? "D" + u : "Hol"}
                  </button>
                ))}
              </div>
              {Object.entries(layers).map(([k, v]) => (
                <button
                  key={k}
                  aria-pressed={shared.some((x) => x === k)}
                  onClick={() =>
                    setShared(
                      shared.some((x) => x === k)
                        ? shared.filter((x) => x !== k)
                        : [...shared, k as Mark["layer"]],
                    )
                  }
                >
                  {v}
                </button>
              ))}
              <p>
                Mikrofon başlangıçta kapalıdır. Sesli görüşmeye istediğiniz
                zaman katılabilirsiniz.
              </p>
              <button
                onClick={() =>
                  run(async () => {
                    if (personal) {
                      setPersonal(undefined);
                      return;
                    }
                    const r = await fetch("/api/sanal-tur", {
                      cache: "no-store",
                    });
                    if (!r.ok) throw Error("Düzen alınamadı.");
                    const data = await r.json();
                    if (data.owner !== user) throw Error("Hesap değişti.");
                    setPersonal(data.layout);
                  })
                }
              >
                {personal
                  ? "Varsayılan düzene dön"
                  : "Son kayıtlı kişisel düzeni önizle"}
              </button>
              {personal && (
                <details open>
                  <summary>Paylaşılacak değişiklikler</summary>
                  {Object.keys(
                    begin(title, { units, layers: shared }, personal).before
                      .layout,
                  ).map((key) => (
                    <p key={key}>
                      {key} · {personal[key].join(", ")}
                    </p>
                  ))}
                </details>
              )}
              <button
                disabled={!units.length || !shared.length || !title.trim()}
                onClick={() =>
                  run(() =>
                    start(
                      begin(title, { units, layers: shared }, personal ?? {}),
                    ),
                  )
                }
              >
                Başlat
              </button>
              <h2>Görüşmelerim</h2>
              {list.map((item) => (
                <div key={item.id}>
                  <Link href={"/sanal-tur/canli?id=" + item.id}>
                    {item.started_at.slice(0, 10)} · {item.title} ·{" "}
                    {item.state === "live" ? "Açık" : "Arşiv"} ·{" "}
                    {item.owner ? "Mühendis" : "Katılımcı"}
                  </Link>
                  {item.owner && item.state === "closed" && (
                    <button
                      onClick={() =>
                        run(async () =>
                          download(
                            (await api<State>("/" + item.id + "/state"))
                              .document,
                          ),
                        )
                      }
                    >
                      Görüşme JSON indir
                    </button>
                  )}
                </div>
              ))}
            </fieldset>
          )}
          <h2>JSON içe aktar</h2>
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setPreview(undefined);
              if (f) void run(() => file(f));
            }}
          />
          {preview && (
            <>
              <p>
                {preview.title} · {preview.startedAt.slice(0, 10)} ·{" "}
                {preview.sceneVersion} · D{preview.scope.units.join(", D")} ·{" "}
                {preview.after.notes.length} not ·{" "}
                {preview.after.annotations.length} işaret ·{" "}
                {preview.after.places.length} yer ·{" "}
                {differences(preview).length} değişiklik
              </p>
              <button
                onClick={() => (
                  setLayer(preview.scope.layers[0]),
                  setState({
                    document: preview,
                    owner: true,
                    state: "closed",
                    policy: "private",
                    revision: 0,
                    epoch: 0,
                  })
                )}
              >
                Dosyadan gez
              </button>
              {user && (
                <button
                  disabled={busy}
                  onClick={() => run(() => start(preview, true))}
                >
                  Yeni özel görüşme olarak içe aktar
                </button>
              )}
              <button onClick={() => setPreview(undefined)}>İptal</button>
            </>
          )}
        </>
      )}
      {d && s && (
        <>
          <h2>
            {d.title} ·{" "}
            {live
              ? host
                ? controller
                  ? "Yönetici"
                  : "Diğer sekme yönetiyor"
                : "Canlı izleme"
              : "Salt okunur"}
          </h2>
          {live && app && canvasEl && (!host || controller) && (
            <Call
              app={app}
              canvas={canvasEl}
              id={id}
              epoch={state!.epoch}
              host={host}
              revision={state!.revision}
              doc={d}
              layer={layer}
              select={setLayer}
              refresh={() => refreshNow.current()}
              post={api}
              levelLaser={host ? activeLevel : undefined}
              onRemoteLevel={setRemoteLevel}
              onActiveLaser={setActiveLaser}
              hostLaserActive={host && hostLaser}
            />
          )}
          <p>
            {rooms[room - 1]?.label} · {layers[layer]} ·{" "}
            {busy
              ? "Kaydediliyor…"
              : retry
                ? "Kaydedilmedi"
                : "Sürüm " + state!.revision}
          </p>
          {writable && activeLaser && (
            <div role="status">
              <strong>
                Aktif lazer ({activeLaser.label} · Kot +
                {formatCm(activeLaser.kotCm ?? 0)} cm)
              </strong>{" "}
              <button type="button" onClick={pinFromLaser}>
                Lazerden kalıcı işaret sabitle
              </button>{" "}
              <button type="button" onClick={() => setActiveLaser(null)}>
                Gizle
              </button>
            </div>
          )}
          <div
            className={css.stage}
            data-crosshair={marking || hostLaser ? "true" : "false"}
          >
            <canvas
              ref={bindCanvas}
              aria-label="Görüşme sahnesi"
              onPointerMoveCapture={(e) => {
                if (kind === "pen" && pen.current.length && e.buttons) {
                  e.stopPropagation();
                  const now = performance.now();
                  if (now - lastHoverAt.current < 45) return;
                  lastHoverAt.current = now;
                  annotate(e.clientX, e.clientY);
                  return;
                }
                // Only run live 2-point preview when an anchor point is already placed (zero idle hover lag)
                if (
                  marking &&
                  point.current &&
                  !e.buttons &&
                  laserEngine.current
                ) {
                  const now = performance.now();
                  if (now - lastHoverAt.current < 120) return;
                  lastHoverAt.current = now;
                  const pick = laserEngine.current.pickSurface(
                    e.clientX,
                    e.clientY,
                  );
                  if (pick) {
                    const anchorPick = {
                      world: point.current.world,
                      normal: point.current.normal,
                      surface: point.current.surface,
                      floorZ: pick.floorZ,
                      elevationCm: computeElevation(
                        point.current.world,
                        pick.floorZ,
                      ).heightCm,
                      roomId: room,
                      unit: rooms[room - 1].unit,
                      faceKey: point.current.faceKey,
                    };
                    const isShape =
                      kind === "line" || kind === "arrow" || kind === "circle";
                    laserEngine.current.setPreview({
                      pick,
                      color: "#38bdf8",
                      showDropLine: false,
                      measureFrom: kind === "measure" ? anchorPick : null,
                      drawFrom: isShape ? anchorPick : null,
                      drawShape: isShape ? kind : undefined,
                    });
                  } else {
                    laserEngine.current.setPreview(null);
                  }
                }
              }}
              onPointerUpCapture={(e) => {
                if (kind === "pen" && pen.current.length) {
                  e.stopPropagation();
                  annotate(e.clientX, e.clientY, true);
                  return;
                }
                const down = markDown.current;
                markDown.current = null;
                if (
                  marking &&
                  writable &&
                  down &&
                  down.id === e.pointerId &&
                  e.button === 0 &&
                  Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 6
                ) {
                  try {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  } catch {
                    // ignore capture release error
                  }
                  e.currentTarget.dispatchEvent(
                    new PointerEvent("lostpointercapture", {
                      pointerId: e.pointerId,
                    }),
                  );
                  e.stopPropagation();
                  e.preventDefault();
                  annotate(e.clientX, e.clientY);
                }
              }}
              onPointerCancel={() => {
                markDown.current = null;
                if (pen.current.length) {
                  pen.current = [];
                  setHasPendingDraw(false);
                  laserEngine.current?.setPreview(null);
                }
              }}
              onLostPointerCapture={() => {
                markDown.current = null;
              }}
              onPointerDownCapture={(e) => {
                if (marking && writable && e.button === 0) {
                  if (kind === "pen") {
                    e.stopPropagation();
                    e.preventDefault();
                    pen.current = [];
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const r = e.currentTarget.getBoundingClientRect();
                    const fps = document.pointerLockElement === e.currentTarget;
                    annotate(
                      fps ? r.left + r.width / 2 : e.clientX,
                      fps ? r.top + r.height / 2 : e.clientY,
                    );
                    return;
                  }
                  if (document.pointerLockElement === e.currentTarget) {
                    e.stopPropagation();
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    annotate(r.left + r.width / 2, r.top + r.height / 2);
                    return;
                  }
                  markDown.current = {
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                  };
                }
              }}
            />
            {locked && <span className={css.aim}>+</span>}
            {!viewer && app && (
              <button
                className={css.walk}
                aria-label="Yürü"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  app.stick(0, 1);
                }}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  app.stick(
                    Math.max(
                      -1,
                      Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1),
                    ),
                    Math.max(
                      -1,
                      Math.min(1, 1 - ((e.clientY - r.top) / r.height) * 2),
                    ),
                  );
                }}
                onLostPointerCapture={() => app.stick(0, 0)}
              >
                ↑
              </button>
            )}
          </div>
          {!viewer && app && grid && (
            <>
              <button onClick={() => setPlan(!plan)}>Kat planı</button>
              {plan && (
                <FloorPlan
                  grid={grid}
                  units={d.scope.units}
                  current={room}
                  go={(r) => {
                    setPlan(false);
                    void app.go(r);
                  }}
                />
              )}
            </>
          )}
          {!viewer && app && (
            <>
              <button onClick={app.captureMouse}>FPS</button>
              <button onClick={app.changeWide}>Geniş açı</button>
            </>
          )}
          {!viewer && (
            <select
              aria-label="Oda"
              value={room}
              onChange={(e) => app?.go(rooms[Number(e.target.value) - 1])}
            >
              {rooms
                .filter((r) => d.scope.units.includes(r.unit))
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    D{r.unit} · {r.label}
                  </option>
                ))}
            </select>
          )}
          {!live && (
            <button aria-pressed={before} onClick={() => setBefore(!before)}>
              {before ? "Sonrayı göster" : "Önceyi göster"}
            </button>
          )}
          {!(live && viewer) &&
            d.scope.layers.map((l) => (
              <button
                key={l}
                aria-pressed={layer === l}
                onClick={() => {
                  setLayer(l);
                  setKind(Object.keys(tools[l])[0] as Mark["kind"]);
                  point.current = null;
                  pen.current = [];
                  setHasPendingDraw(false);
                }}
              >
                {layers[l]}
              </button>
            ))}
          {host && !controller && (
            confirmTakeover ? (
              <span>
                Diğer sekmenin yönetimi kapanacak.{" "}
                <button
                  disabled={busy}
                  onClick={() => {
                    setConfirmTakeover(false);
                    void run(async () => {
                      const next = await api<{ host: string }>(
                        "/" + id + "/takeover",
                        {
                          epoch: state!.epoch,
                        },
                      );
                      sessionStorage.setItem("host-" + id, next.host);
                      location.reload();
                    });
                  }}
                >
                  Devralmayı onayla
                </button>
                <button disabled={busy} onClick={() => setConfirmTakeover(false)}>
                  Vazgeç
                </button>
              </span>
            ) : (
              <button disabled={busy} onClick={() => setConfirmTakeover(true)}>
                Yönetimi devral
              </button>
            )
          )}
          {id && state?.owner && (!live || controller) && (
            <details>
              <summary>Katılımcılar ve erişim</summary>
              <button
                onClick={() =>
                  run(async () =>
                    setState(await api<State>("/" + id + "/state")),
                  )
                }
              >
                Listeyi yenile
              </button>
              {state.members?.map((m) => (
                <p key={m.user_id}>
                  {m.username}
                  <button
                    onClick={() =>
                      run(async () => {
                        await api("/" + id + "/members", {
                          userId: m.user_id,
                          host: live
                            ? sessionStorage.getItem("host-" + id)
                            : undefined,
                          revoke: true,
                          review: false,
                        });
                        setState(await api<State>("/" + id + "/state"));
                      })
                    }
                  >
                    Erişimi kaldır
                  </button>
                  {!live && !m.review_access && (
                    <button
                      onClick={() =>
                        run(async () => {
                          await api("/" + id + "/members", {
                            userId: m.user_id,
                            revoke: false,
                            review: true,
                            policy:
                              state.policy === "private" ? "free" : undefined,
                          });
                          setState(await api<State>("/" + id + "/state"));
                        })
                      }
                    >
                      İnceleme izni ver
                    </button>
                  )}
                </p>
              ))}
              <p>İndirilen dosyalar geri çağrılamaz.</p>
            </details>
          )}
          {host && (
            <fieldset disabled={!writable}>
              <button
                disabled={!undo.length}
                onClick={() => {
                  void restore(undo[undo.length - 1]);
                  setUndo(undo.slice(0, -1));
                  setRedo([...redo, s]);
                }}
              >
                Geri al
              </button>
              <button
                disabled={!redo.length}
                onClick={() => {
                  void restore(redo[redo.length - 1]);
                  setRedo(redo.slice(0, -1));
                  setUndo([...undo, s]);
                }}
              >
                Yinele
              </button>
              <input
                placeholder="Talimat veya not"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={2000}
              />
              <button
                disabled={!text.trim()}
                onClick={() =>
                  save([
                    {
                      type: "note.upsert",
                      value: { text, id: crypto.randomUUID(), roomId: null },
                    },
                  ])
                }
              >
                Not ekle
              </button>
              <button
                disabled={!text.trim() || !room}
                onClick={() =>
                  save([
                    {
                      type: "note.upsert",
                      value: { id: crypto.randomUUID(), text, roomId: room },
                    },
                  ])
                }
              >
                Odaya not ekle
              </button>
              <button disabled={!app} onClick={() => save([place()])}>
                Burayı kaydet
              </button>
              <select
                aria-label="İşaret türü"
                value={kind}
                onChange={(e) => {
                  pen.current = [];
                  setKind(e.target.value as Mark["kind"]);
                  point.current = null;
                  setHasPendingDraw(false);
                  laserEngine.current?.setPreview(null);
                }}
              >
                {Object.entries({
                  ...tools[layer],
                  measure: "Ölçü",
                  line: "Çizgi",
                  arrow: "Ok",
                  circle: "Daire",
                  pen: "Kalem",
                }).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button
                aria-pressed={marking}
                onClick={() => {
                  setEditing(false);
                  setHostLaser(false);
                  setMarking(!marking);
                  point.current = null;
                  pen.current = [];
                  setHasPendingDraw(false);
                  laserEngine.current?.setPreview(null);
                }}
              >
                Yüzey işaretle (Duvar/Tavan/Zemin)
              </button>
              <button
                aria-pressed={hostLaser}
                onClick={() => {
                  setEditing(false);
                  setMarking(false);
                  setHostLaser(!hostLaser);
                  point.current = null;
                  pen.current = [];
                  setHasPendingDraw(false);
                }}
              >
                Lazer göster
              </button>
              <button
                aria-pressed={editing}
                onClick={() => {
                  setMarking(false);
                  setHostLaser(false);
                  setEditing(!editing);
                  point.current = null;
                  pen.current = [];
                  setHasPendingDraw(false);
                }}
              >
                Eşya düzenle
              </button>
              <div>
                <strong>360° Kot Lazeri:</strong>{" "}
                {(
                  [
                    ["off", "Kapalı"],
                    ["horizontal", "Yatay 360°"],
                    ["vertical", "Dikey 360°"],
                    ["cross", "Çapraz 360°"],
                  ] as Array<[LevelLaserMode, string]>
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={levelMode === m}
                    onClick={() => {
                      setLevelMode(m);
                      if (m !== "off" && app) {
                        const c = app.cameraState();
                        setLevelOriginXY([c.x, c.y]);
                        setLevelYaw(c.yaw);
                      }
                    }}
                  >
                    {label}
                  </button>
                ))}
                {levelMode !== "off" && (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={() =>
                        setLevelColor((c) => (c === "green" ? "red" : "green"))
                      }
                    >
                      {levelColor === "green" ? "Yeşil" : "Kırmızı"}
                    </button>{" "}
                    <button
                      type="button"
                      aria-label="Canlı tur lazer kotu 5 cm azalt"
                      onClick={() =>
                        setLevelKotCm((v) =>
                          Math.max(0, Math.round((v - 5) * 10) / 10),
                        )
                      }
                    >
                      -5 cm
                    </button>{" "}
                    <input
                      type="range"
                      min={0}
                      max={275}
                      step={1}
                      value={Math.round(levelKotCm)}
                      aria-label="Canlı tur 360° lazer kotu"
                      onChange={(e) => setLevelKotCm(Number(e.target.value))}
                    />{" "}
                    <button
                      type="button"
                      aria-label="Canlı tur lazer kotu 5 cm artır"
                      onClick={() =>
                        setLevelKotCm((v) =>
                          Math.min(275, Math.round((v + 5) * 10) / 10),
                        )
                      }
                    >
                      +5 cm
                    </button>{" "}
                    <span>+{formatCm(levelKotCm)} cm</span>{" "}
                    {LEVEL_PRESETS_CM.filter((p) =>
                      [30, 110, 210].includes(p.cm),
                    ).map((p) => (
                      <button
                        key={p.cm}
                        type="button"
                        title={p.desc}
                        onClick={() => setLevelKotCm(p.cm)}
                      >
                        {p.cm} cm
                      </button>
                    ))}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        if (!app) return;
                        const c = app.cameraState();
                        setLevelOriginXY([c.x, c.y]);
                        setLevelYaw(c.yaw);
                        msg("360° lazer cihazı mevcut konumunuza kuruldu.");
                      }}
                    >
                      Buraya kur
                    </button>{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setLevelYaw((y) => y + Math.PI / 2);
                        if (levelMode === "horizontal") {
                          setLevelMode("cross");
                        }
                      }}
                    >
                      90° döndür
                    </button>
                  </>
                )}
              </div>
              {editing && app && (
                <>
                  <button onClick={app.editor.openLibrary}>Kütüphane</button>
                  <select
                    aria-label="Eşya"
                    value={selection?.piece?.id ?? ""}
                    onChange={(e) => app.editor.select(e.target.value)}
                  >
                    <option value="">Eşya seç</option>
                    {app.editor.inventory().map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} · {p.id}
                      </option>
                    ))}
                  </select>
                  {selection?.piece && (
                    <>
                      <button
                        disabled={!text.trim() || selection.pendingCopy}
                        onClick={() => {
                          const piece = selection.piece!,
                            anchor = furnitureAnchor(piece.id, s.layout);
                          if (!anchor) return;
                          const roomId =
                            roomAt(anchor.world[0], anchor.world[1]) || room;
                          const id = crypto.randomUUID();
                          const mark: Mark = {
                            id,
                            layer,
                            unit: piece.unit,
                            roomId,
                            text,
                            code: "E-" + id.slice(0, 6),
                            kind: "furniture",
                            anchor,
                            status: "open",
                          };
                          void save([
                            { type: "annotation.upsert", value: mark },
                            ...(roomId === room ? [place(id)] : []),
                          ]);
                        }}
                      >
                        Eşyaya not bağla
                      </button>
                      <button onClick={() => app.editor.rotate(90)}>
                        Döndür
                      </button>
                      <button onClick={app.editor.duplicate}>Kopyala</button>
                      <button onClick={app.editor.erase}>Eşyayı sil</button>
                      <button onClick={app.editor.clear}>Vazgeç</button>
                      {selection.carrying ? (
                        <button
                          disabled={selection.invalid}
                          onClick={app.editor.use}
                        >
                          Yerleştir
                        </button>
                      ) : (
                        <button onClick={() => app.editor.lift()}>Taşı</button>
                      )}
                      <p>{selection.reason}</p>
                    </>
                  )}
                </>
              )}
              {editing && app && library && (
                <Library editor={app.editor} unit={rooms[room - 1].unit} />
              )}
              <button
                onClick={() =>
                  save([
                    {
                      type: "lighting.set",
                      value: s.lighting === "day" ? "night" : "day",
                    },
                  ])
                }
              >
                Gece / gündüz
              </button>
              <button
                onClick={() =>
                  run(async () => {
                    const { invite } = await api<{ invite: string }>(
                      "/" + id + "/invites",
                      {
                        host: sessionStorage.getItem("host-" + id),
                      },
                    );
                    await navigator.clipboard.writeText(
                      location.origin + "/sanal-tur/katil#davet=" + invite,
                    );
                    msg("Davet kopyalandı.");
                  })
                }
              >
                Davet bağlantısını kopyala
              </button>
              <p>
                {s.notes.length} not · {s.annotations.length} işaret ·{" "}
                {s.places.length} yer · Katılanlar{" "}
                {state?.members?.map((m) => m.username).join(", ") ||
                  "henüz yok"}
              </p>
              <select
                aria-label="Görüşme sonrası erişim"
                value={policy}
                onChange={(e) => setPolicy(e.target.value)}
              >
                <option value="private">Özel tut</option>
                <option value="places">Yalnız yerler</option>
                <option value="free">Serbest inceleme</option>
              </select>
              {marking && (
                <button
                  onClick={() => {
                    point.current = null;
                    pen.current = [];
                    setHasPendingDraw(false);
                    laserEngine.current?.setPreview(null);
                    setMarking(false);
                    msg("");
                  }}
                >
                  Çizimi iptal et
                </button>
              )}
              {confirmEndLive ? (
                <span>
                  {s.notes.length} not, {s.places.length} yer.{" "}
                  {policy === "private"
                    ? "Yalnız siz görebilirsiniz."
                    : (policy === "places"
                        ? "Yalnız kayıtlı yerler"
                        : "Serbest gezi") +
                      (state?.members?.length
                        ? " · " + state.members.map((m) => m.username).join(", ")
                        : "")}{" "}
                  <button
                    disabled={busy}
                    onClick={() => {
                      setConfirmEndLive(false);
                      void save([], true);
                    }}
                  >
                    Bitirmeyi onayla
                  </button>
                  <button disabled={busy} onClick={() => setConfirmEndLive(false)}>
                    Vazgeç
                  </button>
                </span>
              ) : (
                <button
                  disabled={
                    editing || !!app?.editor.carrying || hasPendingDraw
                  }
                  onClick={() => {
                    if (point.current || pen.current.length) {
                      msg("Önce çizimi tamamlayın veya iptal edin.");
                      return;
                    }
                    setConfirmEndLive(true);
                  }}
                >
                  Görüşmeyi bitir
                </button>
              )}
            </fieldset>
          )}
          {retry && live && (
            <>
              <button onClick={() => save([], policyRef.current)}>
                Tekrar dene
              </button>
              {confirmResetDraft ? (
                <>
                  <button
                    onClick={() => {
                      setConfirmResetDraft(false);
                      sessionStorage.removeItem("draft-" + user + "-" + id);
                      location.reload();
                    }}
                  >
                    Silmeyi onayla
                  </button>
                  <button onClick={() => setConfirmResetDraft(false)}>
                    Vazgeç
                  </button>
                </>
              ) : (
                <button onClick={() => setConfirmResetDraft(true)}>
                  Taslağı sil ve yenile
                </button>
              )}
            </>
          )}
          {s.annotations
            .filter((a) => a.layer === layer)
            .map((a) => (
              <p key={a.id}>
                {rooms[a.roomId - 1].label} · {a.code} ·{" "}
                {Object.entries(tools[a.layer]).find(
                  ([k]) => k === a.kind,
                )?.[1] ??
                  (
                    {
                      furniture: "Eşya",
                      measure: "Ölçü",
                      circle: "Daire",
                      pen: "Kalem",
                      arrow: "Ok",
                      line: "Çizgi",
                      note: "Not",
                    } as Record<string, string>
                  )[a.kind]}{" "}
                · {a.text} ·{" "}
                {
                  { open: "Açık", pending: "Bekliyor", done: "Tamamlandı" }[
                    a.status
                  ]
                }
                {!live && (
                  <button
                    disabled={!app}
                    onClick={() => {
                      const p = s.places.find((p) => p.annotationId === a.id);
                      if (p)
                        void app?.follow({
                          ...p.pose,
                          seq: performance.now(),
                          roomId: p.roomId,
                          unit: a.unit,
                          night: s.lighting === "night",
                        });
                      else if (!viewer) void app?.go(rooms[a.roomId - 1]);
                    }}
                  >
                    İşarete git
                  </button>
                )}
                {writable && (
                  <>
                    {editingAnn?.id === a.id ? (
                      <>
                        <input
                          value={editingAnn.text}
                          aria-label="İşaret açıklaması"
                          onChange={(e) =>
                            setEditingAnn({ id: a.id, text: e.target.value })
                          }
                        />
                        <button
                          onClick={() => {
                            const nextText = editingAnn.text;
                            setEditingAnn(null);
                            void save([
                              {
                                type: "annotation.upsert",
                                value: { ...a, text: nextText },
                              },
                            ]);
                          }}
                        >
                          Kaydet
                        </button>
                        <button onClick={() => setEditingAnn(null)}>
                          Vazgeç
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => setEditingAnn({ id: a.id, text: a.text })}
                      >
                        Açıklamayı düzenle
                      </button>
                    )}
                    <button
                      disabled={!text.trim()}
                      onClick={() =>
                        save([
                          {
                            type: "note.upsert",
                            value: {
                              id: crypto.randomUUID(),
                              roomId: a.roomId,
                              annotationId: a.id,
                              text,
                            },
                          },
                        ])
                      }
                    >
                      Not bağla
                    </button>
                    {confirmRemoveAnnId === a.id ? (
                      <>
                        <button
                          onClick={() => {
                            setConfirmRemoveAnnId(null);
                            void save([
                              { type: "annotation.remove", value: a.id },
                              ...s.notes
                                .filter((n) => n.annotationId === a.id)
                                .map((n) => ({ type: "note.remove", value: n.id })),
                              ...s.places
                                .filter((n) => n.annotationId === a.id)
                                .map((n) => ({
                                  type: "place.remove",
                                  value: n.id,
                                })),
                            ]);
                          }}
                        >
                          Silmeyi onayla
                        </button>
                        <button onClick={() => setConfirmRemoveAnnId(null)}>
                          Vazgeç
                        </button>
                      </>
                    ) : (
                      <button onClick={() => setConfirmRemoveAnnId(a.id)}>
                        Sil
                      </button>
                    )}
                    <button
                      onClick={() =>
                        save([
                          {
                            type: "annotation.upsert",
                            value: {
                              ...a,
                              status:
                                a.status === "open"
                                  ? "pending"
                                  : a.status === "pending"
                                    ? "done"
                                    : "open",
                            },
                          },
                        ])
                      }
                    >
                      Durumu ilerlet
                    </button>
                  </>
                )}
              </p>
            ))}
          {s.notes.map((n) => (
            <p key={n.id}>
              {n.annotationId
                ? s.annotations.find((a) => a.id === n.annotationId)?.code +
                  " · "
                : n.roomId
                  ? rooms[n.roomId - 1]?.label + " · "
                  : ""}
              {n.text}
              {writable && (
                <>
                  {editingNote?.id === n.id ? (
                    <>
                      <input
                        value={editingNote.text}
                        aria-label="Notu düzenle"
                        onChange={(e) =>
                          setEditingNote({ id: n.id, text: e.target.value })
                        }
                      />
                      <button
                        onClick={() => {
                          const nextText = editingNote.text.trim();
                          setEditingNote(null);
                          if (nextText) {
                            void save([
                              { type: "note.upsert", value: { ...n, text: nextText } },
                            ]);
                          }
                        }}
                      >
                        Kaydet
                      </button>
                      <button onClick={() => setEditingNote(null)}>
                        Vazgeç
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setEditingNote({ id: n.id, text: n.text })}
                    >
                      Düzenle
                    </button>
                  )}
                  <button
                    onClick={() => save([{ type: "note.remove", value: n.id }])}
                  >
                    Notu sil
                  </button>
                </>
              )}
            </p>
          ))}
          {!live &&
            s.places.map((p) => (
              <button
                key={p.id}
                onClick={() =>
                  app?.follow({
                    ...p.pose,
                    seq: performance.now(),
                    unit: rooms[p.roomId - 1].unit,
                    roomId: p.roomId,
                    night: s.lighting === "night",
                  })
                }
              >
                {p.title}
              </button>
            ))}
          <details>
            <summary>Değişiklikler</summary>
            {differences(d).map((c, i) => (
              <p key={i}>{c}</p>
            ))}
          </details>
          {!live && state?.owner && (
            <>
              <button onClick={() => download(d)}>Görüşme JSON indir</button>
              {user && (
                <button
                  onClick={() =>
                    run(() => start(begin(d.title, d.scope, {}, d.after)))
                  }
                >
                  Kopyadan yeni görüşme
                </button>
              )}
            </>
          )}
          <button onClick={() => location.assign("/sanal-tur/canli")}>
            Görüşmelerim
          </button>
        </>
      )}
    </section>
  );
}
