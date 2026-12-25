"use client";

import dynamic from "next/dynamic";
import type { TourProject } from "@/lib/sanal-tur/catalog";
import { readSahneSettings } from "@/lib/sanal-tur/settings";
import {
  parseLightingParam,
  type PublicShareContext,
} from "@/lib/sanal-tur/share";
import { SahneCatalog } from "../../sahne/sahne-catalog";
import type { TourMode } from "../../editor-bar";

const SceneLoadingFallback = () => (
  <div
    style={{
      minHeight: "100svh",
      background: "#191714",
      color: "#ffffff",
      display: "grid",
      placeItems: "center",
      fontFamily: "var(--font-plex-sans), sans-serif",
      fontSize: 15,
    }}
  >
    3B sahne hazırlanıyor…
  </div>
);

const LazyInterior = dynamic(
  async () => {
    const mod = await import("../../interior");
    const Inner = mod.default;
    return function SettingsAwareInterior(props: {
      project: TourProject;
      rooms: TourProject["rooms"];
      initialRoomId?: number;
      mode: TourMode;
      versionId?: string;
      initialCompare: boolean;
      lightingOverride?: "day" | "night";
      returnHref: string;
      projectTitle: string;
      projectFloor: string;
      publicShare?: PublicShareContext;
    }) {
      const settings = readSahneSettings();
      const { lightingOverride, ...rest } = props;
      const initialNight =
        lightingOverride !== undefined
          ? lightingOverride === "night"
          : settings.initialLighting === "night";
      return (
        <Inner
          {...rest}
          initialNight={initialNight}
          initialShowHint={settings.showControlHint}
        />
      );
    };
  },
  {
    ssr: false,
    loading: SceneLoadingFallback,
  },
);

const LazyGlbTourViewer = dynamic(
  async () => {
    const mod = await import("../../glb-tour-viewer");
    const Viewer = mod.default;
    return function SettingsAwareGlbViewer(props: {
      project: TourProject;
      initialRoomId?: number;
      mode: TourMode;
      versionId?: string;
      lightingOverride?: "day" | "night";
      returnHref: string;
      publicShare?: PublicShareContext;
    }) {
      const settings = readSahneSettings();
      const { lightingOverride, ...rest } = props;
      const initialNight =
        lightingOverride !== undefined
          ? lightingOverride === "night"
          : settings.initialLighting === "night";
      return (
        <Viewer
          {...rest}
          initialNight={initialNight}
          initialShowHint={settings.showControlHint}
        />
      );
    };
  },
  {
    ssr: false,
    loading: SceneLoadingFallback,
  },
);

export function ProjeClient({
  project,
  projects,
  modeParam,
  roomParam,
  versionParam,
  compareParam,
  lightingParam,
  publicShare,
}: {
  project: TourProject;
  projects?: readonly TourProject[];
  modeParam?: string;
  roomParam?: string;
  versionParam?: string;
  compareParam?: string;
  lightingParam?: string;
  publicShare?: PublicShareContext;
}) {
  const normalizedMode: TourMode | null =
    modeParam === "orijinal"
      ? "original"
      : modeParam === "duzenim"
        ? "personal"
        : modeParam === "surum"
          ? "version"
          : null;

  if (!normalizedMode) {
    return (
      <SahneCatalog
        projects={projects}
        initialProjectSlug={project.slug}
      />
    );
  }

  const parsedRoomId = roomParam ? Number(roomParam) : NaN;
  const initialRoomId =
    Number.isInteger(parsedRoomId) &&
    project.rooms.some((r) => r.id === parsedRoomId)
      ? parsedRoomId
      : undefined;

  const returnHref =
    normalizedMode === "personal" || normalizedMode === "version"
      ? "/sanal-tur?sekme=duzenlerim"
      : "/sanal-tur";

  if (project.driver === "glb-scene-v1") {
    return (
      <LazyGlbTourViewer
        project={project}
        initialRoomId={initialRoomId}
        mode={normalizedMode}
        versionId={versionParam}
        lightingOverride={parseLightingParam(lightingParam)}
        returnHref={returnHref}
        publicShare={publicShare}
      />
    );
  }

  return (
    <LazyInterior
      project={project}
      rooms={project.rooms}
      initialRoomId={initialRoomId}
      mode={normalizedMode}
      versionId={versionParam}
      initialCompare={compareParam === "1"}
      lightingOverride={parseLightingParam(lightingParam)}
      returnHref={returnHref}
      projectTitle={project.title}
      projectFloor={
        project.tourFloorLabel ?? project.floorLabel.toLocaleUpperCase("tr-TR")
      }
      publicShare={publicShare}
    />
  );
}
