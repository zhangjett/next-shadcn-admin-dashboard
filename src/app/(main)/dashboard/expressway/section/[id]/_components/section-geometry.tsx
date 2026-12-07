"use client";

import * as React from "react";
import { useCallback, useEffect, useMemo } from "react";

import Link from "next/link";

import { ArrowDown, ArrowUp, PencilLine, Waypoints } from "lucide-react";
import useSWR from "swr";
import { BaseMap, MultiMarker, MultiPolyline } from "tlbs-map-react";
import type { CustomPointGeometry, CustomPolylineGeometry } from "tlbs-map-react/dist/interfaces";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { fetchSectionGeometry } from "@/data/expressway";

import { SectionLineEditDialog } from "./section-line-edit-dialog";

const MAP_API_KEY = process.env.NEXT_PUBLIC_MAP_KEY ?? "";

function directionLabel(direction: string | null): string {
  if (direction === "UP") return "上行";
  if (direction === "DOWN") return "下行";
  return direction ?? "—";
}

const MARKER_STYLES = {
  start: {
    width: 25,
    height: 35,
    anchor: { x: 16, y: 32 },
    src: "https://mapapi.qq.com/web/lbs/javascriptGL/demo/img/start.png",
  },
};

const _END_MARKER_STYLES = {
  end: {
    width: 25,
    height: 35,
    anchor: { x: 16, y: 32 },
    src: "https://mapapi.qq.com/web/lbs/javascriptGL/demo/img/end.png",
  },
};

const POLYLINE_STYLES = {
  route: {
    color: "#3777FF",
    width: 6,
    borderWidth: 1,
    borderColor: "#FFFFFF",
    lineCap: "round" as const,
    // 箭头指向起点 → 终点，与 direction（UP/DOWN）行进方向对应
    showArrow: true,
    arrowOptions: { width: 6, height: 8, space: 40, animSpeed: 0 },
  },
};

export function SectionGeometry({ sectionId }: { sectionId: string }) {
  const [editOpen, setEditOpen] = React.useState(false);
  const [mapReady, setMapReady] = React.useState(false);
  const mapRef = React.useRef<TMap.Map>(null);

  const {
    data: section,
    error,
    isLoading,
    mutate,
  } = useSWR(["section_geometry", sectionId], () => fetchSectionGeometry(sectionId), { revalidateOnFocus: false });

  const coordinates = section?.road_geometry?.coordinates ?? [];
  const hasGeometry = coordinates.length >= 2;

  // 现有折线 + 起终点标记；地图脚本加载完成（TMap 全局可用）后才开始构建
  const { polylineGeometries, markerGeometries } = useMemo(() => {
    if (!mapReady || !hasGeometry) return { polylineGeometries: [], markerGeometries: [] };

    const paths = coordinates.map(([lng, lat]) => new TMap.LatLng(lat, lng));

    return {
      polylineGeometries: [{ styleId: "route", paths } satisfies CustomPolylineGeometry],
      markerGeometries: [
        { styleId: "start", position: { lat: paths[0].lat, lng: paths[0].lng } } satisfies CustomPointGeometry,
        {
          styleId: "end",
          position: { lat: paths[paths.length - 1].lat, lng: paths[paths.length - 1].lng },
        } satisfies CustomPointGeometry,
      ],
    };
  }, [mapReady, hasGeometry, coordinates]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !hasGeometry) return;

    const bounds = new TMap.LatLngBounds();

    for (const [lng, lat] of coordinates) {
      bounds.extend(new TMap.LatLng(lat, lng));
    }

    map.fitBounds(bounds, { padding: 60 });
  }, [mapReady, hasGeometry, coordinates]);

  const onSaved = useCallback(() => {
    void mutate();
  }, [mutate]);

  const label =
    `${section?.expressway_number ?? ""} ${section?.start_location ?? ""} → ${section?.end_location ?? ""}`.trim();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-sm">
              <Link className="hover:underline" href="/dashboard/expressway/section">
                路段
              </Link>
              <span className="mx-1">/</span>
              <Waypoints className="mr-0.5 inline size-3.5" />
              几何
            </span>
          </div>
          <h2 className="text-lg font-medium">{label || "路段几何"}</h2>
        </div>

        <Button onClick={() => setEditOpen(true)} disabled={!section}>
          <PencilLine data-icon="inline-start" />
          {hasGeometry ? "编辑几何" : "采集几何"}
        </Button>
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {isLoading ? <Spinner className="size-3.5" /> : null}
        {section ? (
          <>
            <span className="flex items-center gap-1">
              {section.direction === "UP" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}
              {directionLabel(section.direction)}
            </span>
            <span>
              几何状态：
              {hasGeometry ? (
                <Badge className="gap-1 rounded-sm border border-emerald-500/20 bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-300">
                  已设置 · {coordinates.length} 个坐标点
                </Badge>
              ) : (
                <Badge variant="outline" className="rounded-sm">
                  未设置
                </Badge>
              )}
            </span>
          </>
        ) : null}
      </div>

      {error ? (
        <p className="text-destructive text-sm">加载失败：{error instanceof Error ? error.message : "未知错误"}</p>
      ) : null}

      <div className="relative h-[520px] overflow-hidden rounded-lg border">
        {section ? (
          <BaseMap
            ref={mapRef}
            apiKey={MAP_API_KEY}
            options={{
              center: hasGeometry
                ? { lat: coordinates[0][1], lng: coordinates[0][0] }
                : { lat: 32.06161, lng: 118.763495 },
              zoom: 11,
            }}
            onMapInited={() => setMapReady(true)}
          >
            <MultiMarker styles={MARKER_STYLES} geometries={markerGeometries} />
            <MultiPolyline styles={POLYLINE_STYLES} geometries={polylineGeometries} />
          </BaseMap>
        ) : (
          <div className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm">
            {isLoading ? (
              <>
                <Spinner className="size-4" /> 加载中…
              </>
            ) : (
              "路段不存在"
            )}
          </div>
        )}

        {!isLoading && section && !hasGeometry ? (
          <div className="bg-background/90 absolute top-2 left-2 z-[1000] rounded-md border px-3 py-1.5 text-xs shadow-sm">
            该路段还没有几何，点右上角「采集几何」用路线规划生成
          </div>
        ) : null}
      </div>

      <SectionLineEditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        sectionId={sectionId}
        label={label}
        onSaved={onSaved}
      />
    </div>
  );
}
