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
import { updateSectionGeometry } from "@/data/expressway";
import { fetchAmapDrivingRoute } from "@/lib/amap-driving";
import { type MapProvider, useSectionMapProvider } from "@/lib/map-provider";
import { fetchDrivingRoute } from "@/lib/tmap-driving";

type PickingTarget = "origin" | "destination" | null;
type RouteRequest = { provider: MapProvider; origin: string; destination: string };

/** "lat,lng" 字符串转 [lng, lat] */
function parsePoint(value: string | null): LngLat | null {
  if (!value) return null;
  const [latStr, lngStr] = value.split(",");
  const lat = Number(latStr);
  const lng = Number(lngStr);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
}

async function fetchRoute(request: RouteRequest): Promise<[number, number][]> {
  return request.provider === "amap"
    ? fetchAmapDrivingRoute(request.origin, request.destination)
    : fetchDrivingRoute(`/api/map/driving?origin=${request.origin}&destination=${request.destination}`);
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sectionId: string;
  /** 展示用：高速编号 + 起终点 */
  label: string;
  /** 打开时用来定位地图的坐标（[lng, lat]）：有几何传折线，无几何传起终点中心点 */
  focusPoints?: [number, number][];
  /** 保存成功后刷新几何 */
  onSaved?: () => void;
};

const MAP_API_KEY = process.env.NEXT_PUBLIC_MAP_KEY ?? "";
const EMPTY_POINTS: [number, number][] = [];
const DEFAULT_CENTER = { lat: 32.06161, lng: 118.763495 };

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
    // 箭头指向起点 → 终点，与路段 direction（UP/DOWN）的行进方向对应
    showArrow: true,
    arrowOptions: { width: 6, height: 8, space: 40, animSpeed: 0 },
  },
};

function RouteStatus({ planning, route }: { planning: boolean; route: [number, number][] | undefined }) {
  if (planning) return <>规划中…</>;

  if (route) {
    return (
      <>
        <Route className="size-3.5" />
        规划出 {route.length} 个坐标点
      </>
    );
  }

  return <span>尚未规划路线</span>;
}

export function SectionLineEditDialog({
  open,
  onOpenChange,
  sectionId,
  label,
  focusPoints = EMPTY_POINTS,
  onSaved,
}: Props) {
  const mapRef = useRef<TMap.Map>(null);
  const [mapReady, setMapReady] = useState(false);
  const [provider, setProvider] = useSectionMapProvider();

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

  // 打开弹窗时地图直接落在路段范围：有几何按折线，无几何按起终点中心点
  const initialCenter = useMemo(() => {
    if (focusPoints.length === 0) return DEFAULT_CENTER;

    const lat = focusPoints.reduce((sum, [, pointLat]) => sum + pointLat, 0) / focusPoints.length;
    const lng = focusPoints.reduce((sum, [pointLng]) => sum + pointLng, 0) / focusPoints.length;

    return { lat, lng };
  }, [focusPoints]);

  useEffect(() => {
    if (!open) {
      setMapReady(false);
      return;
    }
    if (provider !== "tencent") return;

    const map = mapRef.current;
    if (!mapReady || !map || focusPoints.length === 0) return;

    if (focusPoints.length === 1) {
      const [lng, lat] = focusPoints[0];
      map.setCenter(new TMap.LatLng(lat, lng));
      map.setZoom(14);
      return;
    }

    const bounds = new TMap.LatLngBounds();

    for (const [lng, lat] of focusPoints) {
      bounds.extend(new TMap.LatLng(lat, lng));
    }

    map.fitBounds(bounds, { padding: 60 });
  }, [open, mapReady, focusPoints, provider]);

  const { data: route, isLoading: planning, error: routeError } = useSWR(routeRequest, fetchRoute);

  function planRoute() {
    if (!origin || !destination) {
      toast.warning("请先选取起点和终点");
      return;
    }
    setRouteRequest({ provider, origin, destination });
  }

  // 规划结果回来后画到地图上并缩放到线路范围（高德由 AmapCanvas 的 fitPoints 处理）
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
    const latR = Number(lat.toFixed(6));
    const lngR = Number(lng.toFixed(6));
    const target = pickingRef.current;

    if (target === "origin") {
      setOrigin(`${latR},${lngR}`);
      setFromGeometries([{ styleId: "start", position: { lat: latR, lng: lngR } }]);
    }

    if (target === "destination") {
      setDestination(`${latR},${lngR}`);
      setToGeometries([{ styleId: "end", position: { lat: latR, lng: lngR } }]);
    }

    // 改动起终点后旧路线作废，需重新点「路线规划」
    if (target) {
      setRouteRequest(null);
      setPolylineGeometries([]);
      setPicking(null);
      setTipGeometries([]);
    }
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
      // [lng, lat] 顺序，结构与现有 road_geometry 一致（jsonb LineString，标 EPSG:4326）
      await updateSectionGeometry(
        sectionId,
        route.map(([lat, lng]): [number, number] => [lng, lat]),
      );

      toast.success(`${label} 几何已保存（${route.length} 个坐标点）`);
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
  const mapCenterLngLat: LngLat = [initialCenter.lng, initialCenter.lat];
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

  let mapNode: React.ReactNode = null;
  if (open && provider === "tencent") {
    mapNode = (
      <BaseMap
        ref={mapRef}
        apiKey={MAP_API_KEY}
        options={{ center: initialCenter, zoom: 12 }}
        onMapInited={() => setMapReady(true)}
        onClick={clickHandler}
        onMousemove={mouseMove}
      >
        <MultiLabel styles={TIP_STYLES} geometries={tipGeometries} />
        <MultiMarker styles={MARKER_STYLES} geometries={fromGeometries} />
        <MultiMarker styles={END_MARKER_STYLES} geometries={toGeometries} />
        <MultiPolyline styles={POLYLINE_STYLES} geometries={polylineGeometries} />
      </BaseMap>
    );
  } else if (open) {
    mapNode = (
      <AmapCanvas
        center={mapCenterLngLat}
        zoom={12}
        markers={amapMarkers}
        polylines={amapPolylines}
        fitPoints={amapFitPoints}
        fitZoom={14}
        tip={amapTip}
        onClick={([lng, lat]) => applyPick(lng, lat)}
        onMousemove={([lng, lat]) => applyMove(lng, lat)}
        className="absolute inset-0"
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[92vh] overflow-y-auto sm:max-w-4xl"
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>编辑路段几何（覆盖原线型）</DialogTitle>
          <DialogDescription>
            采集 {label}{" "}
            的新走向：先点「选取」再在地图上点选起终点位置，然后「路线规划」生成折线后保存，原几何会被覆盖。地图上的箭头指向终点，可据此确认方向与路段
            UP/DOWN 一致。
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs">底图</span>
          <MapProviderToggle value={provider} onChange={setProvider} />
        </div>

        <div className="relative h-[420px] overflow-hidden rounded-lg border">
          {mapNode}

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
            <RouteStatus planning={planning} route={route} />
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
              {saving ? "保存中…" : "保存"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
