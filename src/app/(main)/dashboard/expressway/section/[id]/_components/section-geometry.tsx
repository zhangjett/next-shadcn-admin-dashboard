"use client";

import * as React from "react";
import { useCallback, useEffect, useMemo } from "react";

import Link from "next/link";

import { ArrowDown, ArrowUp, PencilLine, Waypoints } from "lucide-react";
import useSWR from "swr";
import { BaseMap, MultiMarker, MultiPolyline } from "tlbs-map-react";
import type { CustomPointGeometry, CustomPolylineGeometry } from "tlbs-map-react/dist/interfaces";

import { AmapCanvas, type AmapMarker, type AmapPolyline, type LngLat } from "@/components/amap-canvas";
import { MapProviderToggle } from "@/components/map-provider-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { fetchSectionGeometry } from "@/data/expressway";
import { useSectionMapProvider } from "@/lib/map-provider";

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
  const [provider, setProvider] = useSectionMapProvider();

  const {
    data: section,
    error,
    isLoading,
    mutate,
  } = useSWR(["section_geometry", sectionId], () => fetchSectionGeometry(sectionId), { revalidateOnFocus: false });

  const coordinates = section?.road_geometry?.coordinates ?? [];
  const hasGeometry = coordinates.length >= 2;

  // 无几何时退回起终点节点（收费站/互通）的中心点，用来定位路段大致范围
  const endpointPoints = useMemo<[number, number][]>(() => {
    const points: [number, number][] = [];
    if (section?.start_center) points.push(section.start_center);
    if (section?.end_center) points.push(section.end_center);
    return points;
  }, [section]);

  const mapCenter = useMemo(() => {
    if (hasGeometry) return { lat: coordinates[0][1], lng: coordinates[0][0] };
    if (endpointPoints.length > 0) {
      const lat = endpointPoints.reduce((sum, point) => sum + point[1], 0) / endpointPoints.length;
      const lng = endpointPoints.reduce((sum, point) => sum + point[0], 0) / endpointPoints.length;
      return { lat, lng };
    }
    return { lat: 32.06161, lng: 118.763495 };
  }, [hasGeometry, coordinates, endpointPoints]);

  // 编辑弹窗打开时同样定位到路段范围：有几何用折线，无几何用起终点中心点
  const focusPoints = useMemo<[number, number][]>(
    () => (hasGeometry ? coordinates : endpointPoints),
    [hasGeometry, coordinates, endpointPoints],
  );

  // 有几何：折线 + 线首尾标记；无几何：只显示起终点节点标记。地图脚本就绪后才构建
  const { polylineGeometries, markerGeometries } = useMemo(() => {
    if (!mapReady) return { polylineGeometries: [], markerGeometries: [] };

    if (hasGeometry) {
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
    }

    return {
      polylineGeometries: [],
      markerGeometries: endpointPoints.map(
        ([lng, lat], index): CustomPointGeometry => ({
          styleId: index === 0 ? "start" : "end",
          position: { lat, lng },
        }),
      ),
    };
  }, [mapReady, hasGeometry, coordinates, endpointPoints]);

  // 有几何时框住折线；无几何时框住起终点节点，让地图视图包含整条路段的大致范围
  // 高德由 AmapCanvas 的 fitPoints 处理，这里只管腾讯
  useEffect(() => {
    if (provider !== "tencent") return;
    const map = mapRef.current;
    const points = hasGeometry ? coordinates : endpointPoints;
    if (!mapReady || !map || points.length === 0) return;

    const bounds = new TMap.LatLngBounds();

    for (const [lng, lat] of points) {
      bounds.extend(new TMap.LatLng(lat, lng));
    }

    map.fitBounds(bounds, { padding: hasGeometry ? 60 : 80 });
  }, [mapReady, hasGeometry, coordinates, endpointPoints, provider]);

  // ---- 高德地图数据 ----
  const amapCenter: LngLat = [mapCenter.lng, mapCenter.lat];
  const amapMarkers = React.useMemo<AmapMarker[]>(() => {
    if (hasGeometry && coordinates.length >= 2) {
      return [
        { id: "start", position: [coordinates[0][0], coordinates[0][1]], kind: "start" },
        {
          id: "end",
          position: [coordinates[coordinates.length - 1][0], coordinates[coordinates.length - 1][1]],
          kind: "end",
        },
      ];
    }
    return endpointPoints.map(
      ([lng, lat], index): AmapMarker => ({
        id: index === 0 ? "start" : "end",
        position: [lng, lat],
        kind: index === 0 ? "start" : "end",
      }),
    );
  }, [hasGeometry, coordinates, endpointPoints]);

  const amapPolylines = React.useMemo<AmapPolyline[]>(
    () =>
      hasGeometry && coordinates.length >= 2
        ? [
            {
              id: "route",
              path: coordinates.map(([lng, lat]): LngLat => [lng, lat]),
              color: "#3777FF",
              width: 6,
              showArrow: true,
            },
          ]
        : [],
    [hasGeometry, coordinates],
  );

  const amapFitPoints = React.useMemo<LngLat[]>(
    () => (hasGeometry ? coordinates : endpointPoints).map(([lng, lat]): LngLat => [lng, lat]),
    [hasGeometry, coordinates, endpointPoints],
  );

  const onSaved = useCallback(() => {
    void mutate();
  }, [mutate]);

  const label =
    `${section?.expressway_number ?? ""} ${section?.start_location ?? ""} → ${section?.end_location ?? ""}`.trim();

  let mapNode: React.ReactNode;
  if (!section) {
    mapNode = (
      <div className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm">
        {isLoading ? (
          <>
            <Spinner className="size-4" /> 加载中…
          </>
        ) : (
          "路段不存在"
        )}
      </div>
    );
  } else if (provider === "tencent") {
    mapNode = (
      <BaseMap
        ref={mapRef}
        apiKey={MAP_API_KEY}
        options={{ center: mapCenter, zoom: 11 }}
        onMapInited={() => setMapReady(true)}
      >
        <MultiMarker styles={MARKER_STYLES} geometries={markerGeometries} />
        <MultiPolyline styles={POLYLINE_STYLES} geometries={polylineGeometries} />
      </BaseMap>
    );
  } else {
    mapNode = (
      <AmapCanvas
        center={amapCenter}
        zoom={11}
        markers={amapMarkers}
        polylines={amapPolylines}
        fitPoints={amapFitPoints}
        fitZoom={13}
      />
    );
  }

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

        <div className="flex flex-wrap items-center gap-3">
          <MapProviderToggle value={provider} onChange={setProvider} />
          <Button onClick={() => setEditOpen(true)} disabled={!section}>
            <PencilLine data-icon="inline-start" />
            {hasGeometry ? "编辑几何" : "采集几何"}
          </Button>
        </div>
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

      {/* isolate：把 TMap 自带的比例尺/版权条（z-index 1000）关在容器内，避免弹窗打开时穿透盖住弹窗 */}
      <div className="relative isolate h-[520px] overflow-hidden rounded-lg border">
        {mapNode}

        {!isLoading && section && !hasGeometry && !editOpen ? (
          <div className="bg-background/90 absolute top-2 left-2 z-20 rounded-md border px-3 py-1.5 text-xs shadow-sm">
            {endpointPoints.length > 0
              ? "该路段还没有几何，地图已按起终点节点定位；点右上角「采集几何」用路线规划生成"
              : "该路段还没有几何，且起终点节点缺少中心点；点右上角「采集几何」用路线规划生成"}
          </div>
        ) : null}
      </div>

      <SectionLineEditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        sectionId={sectionId}
        label={label}
        focusPoints={focusPoints}
        onSaved={onSaved}
      />
    </div>
  );
}
