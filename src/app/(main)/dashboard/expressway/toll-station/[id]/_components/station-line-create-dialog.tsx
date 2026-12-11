"use client";

import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { debounce } from "lodash";
import { Loader2, Route, Trash2 } from "lucide-react";
import { toast } from "sonner";
import useSWR from "swr";
import { BaseMap, MultiLabel, MultiMarker, MultiPolyline } from "tlbs-map-react";
import type { CustomLabelGeometry, CustomPointGeometry, CustomPolylineGeometry } from "tlbs-map-react/dist/interfaces";

import { AmapCanvas, type AmapMarker, type AmapPolyline, type LngLat } from "@/components/amap-canvas";
import { MapProviderToggle } from "@/components/map-provider-toggle";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fetchAmapDrivingRoute } from "@/lib/amap-driving";
import { type MapProvider, useMapProvider } from "@/lib/map-provider";
import { createClient } from "@/lib/supabase/client";
import { fetchDrivingRoute } from "@/lib/tmap-driving";

type PickingTarget = "origin" | "destination" | null;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tollStationId: string;
  /** 2 = 下行广场段，3 = 上行广场段 */
  geometryType: 2 | 3;
  geometryLabel: string;
  /** 已有几何记录的 id；传入则保存时更新，否则插入 */
  existingId: string | null;
  /** 地图初始中心，优先用收费站已有几何 */
  center?: { lat: number; lng: number } | null;
  /** 保存成功后刷新几何列表 */
  onSaved?: () => void;
};

const MAP_API_KEY = process.env.NEXT_PUBLIC_MAP_KEY ?? "";

const TIP_STYLES = {
  multiLabelStyle: {
    color: "#0a0a0a",
    size: 14,
    width: 180,
    height: 36,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderRadius: 8,
    borderColor: "#e5e5e5",
    offset: { x: 100, y: -36 },
  },
};

const MARKER_STYLES = {
  start: {
    width: 25,
    height: 35,
    anchor: { x: 16, y: 32 },
    src: "https://mapapi.qq.com/web/lbs/javascriptGL/demo/img/start.png",
  },
};

const END_MARKER_STYLES = {
  end: {
    width: 25,
    height: 35,
    anchor: { x: 16, y: 32 },
    src: "https://mapapi.qq.com/web/lbs/javascriptGL/demo/img/end.png",
  },
};

const POLYLINE_STYLES = {
  polyline: {
    color: "#3777FF",
    width: 8,
    borderWidth: 5,
    borderColor: "#FFF",
    lineCap: "round" as const,
    // 箭头指向起点 → 终点，规划时就能确认方向对不对
    showArrow: true,
    arrowOptions: { width: 6, height: 8, space: 40, animSpeed: 0 },
  },
};

/** "lat,lng" 字符串转 [lng, lat] */
function parsePoint(value: string | null): LngLat | null {
  if (!value) return null;
  const [latStr, lngStr] = value.split(",");
  const lat = Number(latStr);
  const lng = Number(lngStr);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
}

/** 路线规划请求：记下当时用的底图，腾讯走本地代理，高德走 JSAPI 插件 */
type RouteRequest = { provider: MapProvider; origin: string; destination: string };

async function fetchRoute(request: RouteRequest): Promise<[number, number][]> {
  if (request.provider === "amap") {
    return fetchAmapDrivingRoute(request.origin, request.destination);
  }

  return fetchDrivingRoute(`/api/map/driving?origin=${request.origin}&destination=${request.destination}`);
}

export function StationLineCreateDialog({
  open,
  onOpenChange,
  tollStationId,
  geometryType,
  geometryLabel,
  existingId,
  center,
  onSaved,
}: Props) {
  const mapRef = useRef<TMap.Map>(null);
  const [provider, setProvider] = useMapProvider();

  const [picking, setPicking] = useState<PickingTarget>(null);
  const pickingRef = useRef<PickingTarget>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [fromGeometries, setFromGeometries] = useState<CustomPointGeometry[]>([]);
  const [toGeometries, setToGeometries] = useState<CustomPointGeometry[]>([]);
  const [tipGeometries, setTipGeometries] = useState<CustomLabelGeometry[]>([]);
  const [polylineGeometries, setPolylineGeometries] = useState<CustomPolylineGeometry[]>([]);
  // 点选起终点后不自动规划，点「路线规划」按钮才发起请求
  const [routeRequest, setRouteRequest] = useState<RouteRequest | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    pickingRef.current = picking;
  }, [picking]);

  const { data: route, isLoading: planning, error: routeError } = useSWR(routeRequest, fetchRoute);

  function planRoute() {
    if (!origin || !destination) {
      toast.warning("请先选取起点和终点");
      return;
    }
    setRouteRequest({ provider, origin, destination });
  }

  // 规划结果回来后画到地图上并缩放到线路范围（高德由 AmapCanvas 按 fitPoints 自动缩放）
  React.useEffect(() => {
    if (!route || route.length === 0) return;

    if (provider === "tencent") {
      const bounds = new TMap.LatLngBounds();
      for (const [lat, lng] of route) {
        bounds.extend(new TMap.LatLng(lat, lng));
      }
      mapRef.current?.fitBounds(bounds, { padding: 60 });
      setPolylineGeometries([{ styleId: "polyline", paths: route.map(([lat, lng]) => new TMap.LatLng(lat, lng)) }]);
    }

    setPicking(null);
    setTipGeometries([]);
  }, [route, provider]);

  const applyPick = useCallback((lng: number, lat: number) => {
    const target = pickingRef.current;
    if (!target) return;

    const lngR = Number(lng.toFixed(6));
    const latR = Number(lat.toFixed(6));
    const value = `${latR},${lngR}`;

    if (target === "origin") {
      setOrigin(value);
      setFromGeometries([{ styleId: "start", position: { lat: latR, lng: lngR } }]);
    } else {
      setDestination(value);
      setToGeometries([{ styleId: "end", position: { lat: latR, lng: lngR } }]);
    }

    // 改动起终点后旧路线作废，需重新点「路线规划」
    setRouteRequest(null);
    setPolylineGeometries([]);
    setPicking(null);
    setTipGeometries([]);
  }, []);

  const clickHandler = useCallback(
    (event: TMap.MapEvent) => {
      applyPick(event.latLng.getLng(), event.latLng.getLat());
    },
    [applyPick],
  );

  const applyMove = useMemo(
    () =>
      debounce((lng: number, lat: number) => {
        if (!pickingRef.current) return;
        const latStr = lat.toFixed(6);
        const lngStr = lng.toFixed(6);
        setTipGeometries([
          {
            styleId: "multiLabelStyle",
            position: { lat: Number(latStr), lng: Number(lngStr) },
            content: `${latStr},${lngStr}`,
          },
        ]);
      }, 1),
    [],
  );

  const mouseMove = useCallback(
    (event: TMap.MapEvent) => {
      applyMove(event.latLng.getLng(), event.latLng.getLat());
    },
    [applyMove],
  );

  function togglePick(target: Exclude<PickingTarget, null>) {
    if (picking === target) {
      setPicking(null);
      setTipGeometries([]);
      return;
    }

    setPicking(target);
  }

  function resetAll() {
    setPicking(null);
    setTipGeometries([]);
    setOrigin(null);
    setDestination(null);
    setFromGeometries([]);
    setToGeometries([]);
    setPolylineGeometries([]);
    setRouteRequest(null);
  }

  function handleOpenChange(next: boolean) {
    if (!next) resetAll();
    onOpenChange(next);
  }

  async function save() {
    if (!route || route.length === 0) {
      toast.warning("请先选取起终点并完成路线规划");
      return;
    }

    setSaving(true);

    try {
      // 与其他几何表保持一致：jsonb LineString，[lng, lat] 顺序，标 EPSG:4326
      const geometry = {
        type: "LineString",
        crs: { type: "name", properties: { name: "EPSG:4326" } },
        coordinates: route.map(([lat, lng]): [number, number] => [lng, lat]),
      };

      const supabase = createClient();
      // 每站每类型只保留一条：已有则替换，没有则插入
      const { error } = existingId
        ? await supabase.from("expressway_toll_station_geometry").update({ geometry }).eq("id", existingId)
        : await supabase.from("expressway_toll_station_geometry").insert({
            toll_station_id: tollStationId,
            type: geometryType,
            geometry,
            crs: "GCJ02",
          });

      if (error) throw error;

      toast.success(`${geometryLabel}已保存`);
      onSaved?.();
      handleOpenChange(false);
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  const originLabel = origin ?? "点击「选取」后在地图上点选";
  const destinationLabel = destination ?? "点击「选取」后在地图上点选";

  // ---- 高德地图数据 ----
  const mapCenterLngLat: LngLat = center ? [center.lng, center.lat] : [118.763495, 32.06161];

  const amapMarkers: AmapMarker[] = [];
  const originPoint = parsePoint(origin);
  const destinationPoint = parsePoint(destination);
  if (originPoint) amapMarkers.push({ id: "origin", position: originPoint, kind: "start" });
  if (destinationPoint) amapMarkers.push({ id: "destination", position: destinationPoint, kind: "end" });

  const amapPolylines: AmapPolyline[] =
    route && route.length > 1
      ? [
          {
            id: "route",
            path: route.map(([lat, lng]): LngLat => [lng, lat]),
            color: "#3777FF",
            width: 8,
            showArrow: true,
          },
        ]
      : [];

  const amapFitPoints: LngLat[] = route && route.length > 0 ? route.map(([lat, lng]): LngLat => [lng, lat]) : [];

  const tip = tipGeometries[0];
  const amapTip = tip ? { text: String(tip.content ?? "") } : null;

  const mapCanvas =
    provider === "tencent" ? (
      <BaseMap
        ref={mapRef}
        apiKey={MAP_API_KEY}
        options={{ center: center ?? { lat: 32.06161, lng: 118.763495 }, zoom: 12 }}
        onClick={clickHandler}
        onMousemove={mouseMove}
      >
        <MultiLabel styles={TIP_STYLES} geometries={tipGeometries} />
        <MultiMarker styles={MARKER_STYLES} geometries={fromGeometries} />
        <MultiMarker styles={END_MARKER_STYLES} geometries={toGeometries} />
        <MultiPolyline styles={POLYLINE_STYLES} geometries={polylineGeometries} />
      </BaseMap>
    ) : (
      <AmapCanvas
        center={mapCenterLngLat}
        zoom={12}
        markers={amapMarkers}
        polylines={amapPolylines}
        fitPoints={amapFitPoints}
        tip={amapTip}
        onClick={([lng, lat]) => applyPick(lng, lat)}
        onMousemove={([lng, lat]) => applyMove(lng, lat)}
        className="h-full w-full"
      />
    );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            采集{geometryLabel}
            {existingId ? "（覆盖原几何）" : ""}
          </DialogTitle>
          <DialogDescription>
            先点「选取」再在地图上点选起终点位置，然后「路线规划」生成折线坐标后保存。地图上的箭头指向终点，可据此确认方向。
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs">底图</span>
          <MapProviderToggle value={provider} onChange={setProvider} />
        </div>

        <div className="relative h-[420px] overflow-hidden rounded-lg border">
          {open ? mapCanvas : null}

          {picking ? (
            <div className="bg-background/90 absolute top-2 left-2 z-[1000] rounded-md border px-3 py-1.5 text-xs shadow-sm">
              正在拾取{picking === "origin" ? "起点" : "终点"}，点击地图完成
            </div>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <span className="text-muted-foreground text-xs">起点坐标</span>
            <div className="flex items-center gap-2">
              <Input readOnly value={originLabel} className="text-muted-foreground text-xs" />
              <Button
                type="button"
                variant={picking === "origin" ? "default" : "outline"}
                className="shrink-0"
                aria-pressed={picking === "origin"}
                onClick={() => togglePick("origin")}
              >
                {picking === "origin" ? "取消" : "选取"}
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-muted-foreground text-xs">终点坐标</span>
            <div className="flex items-center gap-2">
              <Input readOnly value={destinationLabel} className="text-muted-foreground text-xs" />
              <Button
                type="button"
                variant={picking === "destination" ? "default" : "outline"}
                className="shrink-0"
                aria-pressed={picking === "destination"}
                onClick={() => togglePick("destination")}
              >
                {picking === "destination" ? "取消" : "选取"}
              </Button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={planRoute}
            disabled={!origin || !destination || planning || saving}
          >
            {planning ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <Route data-icon="inline-start" />
            )}
            {planning ? "规划中…" : "路线规划"}
          </Button>
          <div className="text-muted-foreground flex items-center gap-2 text-xs">
            {planning ? (
              <>规划中…</>
            ) : route ? (
              <>
                <Route className="size-3.5" />
                规划出 {route.length} 个坐标点
              </>
            ) : (
              <span>尚未规划路线</span>
            )}
          </div>
        </div>

        {routeError ? (
          <p className="text-destructive text-sm">
            路线规划失败：{routeError instanceof Error ? routeError.message : "未知错误"}
          </p>
        ) : null}

        <DialogFooter className="items-center gap-2 sm:justify-end">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={resetAll} disabled={saving}>
              <Trash2 data-icon="inline-start" />
              清除
            </Button>
            <Button type="button" onClick={() => void save()} disabled={saving || planning || !route}>
              {saving ? (
                <>
                  <Loader2 className="animate-spin" /> 保存中…
                </>
              ) : (
                <>保存</>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
