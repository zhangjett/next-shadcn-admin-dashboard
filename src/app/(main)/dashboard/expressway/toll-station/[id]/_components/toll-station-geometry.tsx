"use client";

import * as React from "react";

import { Copy, MapPin, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import useSWR, { mutate } from "swr";
import { BaseMap, MultiMarker, MultiPolyline } from "tlbs-map-react";
import type { CustomPointGeometry, CustomPolylineGeometry } from "tlbs-map-react/dist/interfaces";

import { GeometryPreview } from "@/app/(main)/dashboard/expressway/interchange/_components/geometry-preview";
import { AmapCanvas, type AmapMarker, type AmapPolyline, type LngLat } from "@/components/amap-canvas";
import { MapProviderToggle } from "@/components/map-provider-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { copyToClipboard } from "@/lib/clipboard";
import { useMapProvider } from "@/lib/map-provider";
import { createClient } from "@/lib/supabase/client";

import { StationLineCreateDialog } from "./station-line-create-dialog";
import { fetchTollStation, UUID_RE } from "./toll-station-detail";

type Position = [number, number];

const MAP_API_KEY = process.env.NEXT_PUBLIC_MAP_KEY ?? "";

/** 收费站几何类型：1 中心点 / 2 下行广场段 / 3 上行广场段 */
type StationGeometryType = 1 | 2 | 3;

const GEOMETRY_TYPES: { type: StationGeometryType; label: string; hint: string }[] = [
  { type: 1, label: "中心点", hint: "收费站中心坐标（Point）" },
  { type: 2, label: "下行广场段", hint: "出口 → 入口 · 下行方向主线段（LineString）" },
  { type: 3, label: "上行广场段", hint: "出口 → 入口 · 上行方向主线段（LineString）" },
];

type Geometry = {
  type: string;
  crs?: { type?: string; properties?: { name?: string } };
  coordinates: Position[] | number[];
};

type GeometryRow = {
  id: string;
  type: number;
  toll_station_id: string;
  geometry: Geometry | null;
};

async function fetchStationGeometries(stationId: string): Promise<GeometryRow[]> {
  const { data, error } = await createClient()
    .from("expressway_toll_station_geometry")
    .select("id, type, toll_station_id, geometry")
    .eq("toll_station_id", stationId);

  if (error) throw error;

  return (data ?? []) as GeometryRow[];
}

function lineCoordinates(geometry: Geometry | null): Position[] {
  return (geometry?.coordinates ?? []).filter((point): point is Position => Array.isArray(point) && point.length >= 2);
}

/** Point 几何的 coordinates 是 [lng, lat] 一维数组，与 LineString 的嵌套结构区分开 */
function pointCoordinates(geometry: Geometry | null): Position | null {
  const raw = geometry?.coordinates;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const first = raw[0] as number | Position;
  if (typeof first === "number") return [first, raw[1] as number];
  return null;
}

function formatPoint(point: Position) {
  return `${point[0].toFixed(6)}, ${point[1].toFixed(6)}`;
}

function MetaItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="truncate font-mono text-sm">{value}</dd>
    </div>
  );
}

export function TollStationGeometry({ stationId }: { stationId: string }) {
  const validId = UUID_RE.test(stationId);

  const mapRef = React.useRef<TMap.Map>(null);
  const [mapReady, setMapReady] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<string>("1");
  // 中心点拾取模式：点击地图直接取坐标
  const [pickingCenter, setPickingCenter] = React.useState(false);
  // 地图事件闭包可能只绑定一次，用 ref 保证 handler 里读到最新的拾取状态
  const pickingCenterRef = React.useRef<boolean>(false);
  const [pendingCenter, setPendingCenter] = React.useState<Position | null>(null);
  const [savingCenter, setSavingCenter] = React.useState(false);
  const [lineDialogType, setLineDialogType] = React.useState<2 | 3 | null>(null);
  const [provider, setProvider] = useMapProvider();

  const { data: station } = useSWR(
    validId ? ["expressway_toll_station", stationId] : null,
    () => fetchTollStation(stationId),
    {
      revalidateOnFocus: false,
    },
  );

  const {
    data: rows = [],
    error,
    isLoading,
  } = useSWR(
    validId ? ["expressway_toll_station_geometry", stationId] : null,
    () => fetchStationGeometries(stationId),
    {
      revalidateOnFocus: false,
    },
  );

  const rowsByType = React.useMemo(() => {
    const map = new Map<number, GeometryRow>();
    for (const row of rows) map.set(row.type, row);
    return map;
  }, [rows]);

  const centerRow = rowsByType.get(1);
  const centerCoordinates = pointCoordinates(centerRow?.geometry ?? null);

  // 地图初始中心：优先收费站中心点
  const mapCenter = React.useMemo(() => {
    if (centerCoordinates) return { lat: centerCoordinates[1], lng: centerCoordinates[0] };
    return { lat: 32.06161, lng: 118.763495 };
  }, [centerCoordinates]);

  // 当前 tab 的几何
  const activeType = (Number(activeTab) || 1) as StationGeometryType;
  const activeRow = rowsByType.get(activeType);
  const activeLine = lineCoordinates(activeRow?.geometry ?? null);

  const markerGeometries = React.useMemo<CustomPointGeometry[]>(() => {
    if (!mapReady || activeType !== 1) return [];
    const point = pendingCenter ?? centerCoordinates;
    return point ? [{ styleId: "center", position: { lat: point[1], lng: point[0] } }] : [];
  }, [mapReady, activeType, pendingCenter, centerCoordinates]);

  const markerStyles = React.useMemo<TMap.MultiMarkerStyleHash>(
    () => ({
      center: {
        width: 25,
        height: 35,
        anchor: { x: 16, y: 32 },
        src: "https://mapapi.qq.com/web/lbs/javascriptGL/demo/img/start.png",
      },
    }),
    [],
  );

  const polylineGeometries = React.useMemo<CustomPolylineGeometry[]>(() => {
    if (!mapReady || activeType === 1 || activeLine.length < 2) return [];
    return [{ styleId: "route", paths: activeLine.map(([lng, lat]) => new TMap.LatLng(lat, lng)) }];
  }, [mapReady, activeType, activeLine]);

  const polylineStyles = React.useMemo<TMap.MultiPolylineStyleHash>(
    () => ({
      route: {
        color: "#3777FF",
        width: 6,
        borderWidth: 1,
        borderColor: "#FFFFFF",
        lineCap: "round",
        // 沿坐标点顺序显示箭头，直观看出广场段的行进方向（起点 → 终点）
        showArrow: true,
        arrowOptions: { width: 6, height: 8, space: 40, animSpeed: 0 },
      },
    }),
    [],
  );

  // ---- 高德地图使用的数据（腾讯地图那套用 TMap 类型，这里单独给高德准备） ----
  const amapCenter = React.useMemo<LngLat>(() => [mapCenter.lng, mapCenter.lat], [mapCenter]);

  const amapMarkers = React.useMemo<AmapMarker[]>(() => {
    if (activeType !== 1) return [];
    const point = pendingCenter ?? centerCoordinates;
    return point ? [{ id: "center", position: [point[0], point[1]], kind: "center" }] : [];
  }, [activeType, pendingCenter, centerCoordinates]);

  const amapPolylines = React.useMemo<AmapPolyline[]>(() => {
    if (activeType === 1 || activeLine.length < 2) return [];
    return [
      {
        id: "route",
        path: activeLine.map(([lng, lat]): LngLat => [lng, lat]),
        color: "#3777FF",
        width: 6,
        showArrow: true,
      },
    ];
  }, [activeType, activeLine]);

  const amapFitPoints = React.useMemo<LngLat[]>(() => {
    if (activeType === 1) {
      const point = pendingCenter ?? centerCoordinates;
      return point ? [[point[0], point[1]]] : [];
    }
    return activeLine.map(([lng, lat]): LngLat => [lng, lat]);
  }, [activeType, activeLine, pendingCenter, centerCoordinates]);

  // 切 tab 或数据变化时缩放到对应几何（仅腾讯地图；高德由 AmapCanvas 内部按 fitPoints 处理）
  React.useEffect(() => {
    if (provider !== "tencent") return;
    const map = mapRef.current;
    if (!mapReady || !map) return;

    const points =
      activeType === 1
        ? [pendingCenter ?? centerCoordinates].filter((point): point is Position => Boolean(point))
        : activeLine;

    if (points.length === 0) return;

    const bounds = new TMap.LatLngBounds();
    for (const [lng, lat] of points) {
      bounds.extend(new TMap.LatLng(lat, lng));
    }
    map.fitBounds(bounds, { padding: 80 });
  }, [provider, mapReady, activeType, activeLine, pendingCenter, centerCoordinates]);

  // 中心点拾取：点击地图取坐标（拾取状态走 ref，避免地图事件闭包读到旧值）
  const pickCenter = React.useCallback(([lng, lat]: LngLat) => {
    if (!pickingCenterRef.current) return;
    setPendingCenter([Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
  }, []);

  const mapClickHandler = React.useCallback(
    (event: TMap.MapEvent) => {
      pickCenter([event.latLng.getLng(), event.latLng.getLat()]);
    },
    [pickCenter],
  );

  async function saveCenter() {
    const point = pendingCenter ?? centerCoordinates;
    if (!point) {
      toast.warning("请先在地图上点选中心点");
      return;
    }

    setSavingCenter(true);

    try {
      const geometry = {
        type: "Point",
        crs: { type: "name", properties: { name: "EPSG:4326" } },
        coordinates: point,
      };

      const supabase = createClient();
      const { error } = centerRow
        ? await supabase.from("expressway_toll_station_geometry").update({ geometry }).eq("id", centerRow.id)
        : await supabase
            .from("expressway_toll_station_geometry")
            .insert({ toll_station_id: stationId, type: 1, geometry, crs: "GCJ02" });

      if (error) throw error;

      toast.success("中心点已保存");
      setPendingCenter(null);
      setPickingCenter(false);
      pickingCenterRef.current = false;
      await mutate(["expressway_toll_station_geometry", stationId]);
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "保存失败");
    } finally {
      setSavingCenter(false);
    }
  }

  function copyGeometry(row: GeometryRow | undefined, label: string) {
    if (!row?.geometry) return;
    void copyToClipboard(JSON.stringify(row.geometry, null, 2), `已复制${label} GeoJSON`);
  }

  const lineTypes: (2 | 3)[] = [2, 3];
  const lineMeta = (type: 2 | 3) => {
    const row = rowsByType.get(type);
    const coordinates = lineCoordinates(row?.geometry ?? null);
    const first = coordinates[0];
    const last = coordinates[coordinates.length - 1];
    return { row, coordinates, first, last };
  };

  if (!validId || error) {
    return (
      <div className="border-border/70 bg-background rounded-xl border p-10 text-center">
        <p className="text-sm font-medium">{error ? "几何数据加载失败" : "无效的收费站 ID"}</p>
        <p className="text-muted-foreground text-sm">
          {error instanceof Error ? error.message : "请从收费站列表进入。"}
        </p>
      </div>
    );
  }

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList className="w-fit">
          {GEOMETRY_TYPES.map((item) => {
            const has = rowsByType.has(item.type);
            return (
              <TabsTrigger key={item.type} value={String(item.type)} className="px-3">
                {item.label}
                <Badge
                  variant="outline"
                  className={
                    has
                      ? "rounded-sm border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "text-muted-foreground rounded-sm"
                  }
                >
                  {has ? "已有" : "无"}
                </Badge>
              </TabsTrigger>
            );
          })}
        </TabsList>
        <MapProviderToggle value={provider} onChange={setProvider} />
      </div>

      {/* 中心点 */}
      <TabsContent value="1" className="flex flex-col gap-4">
        <div className="grid gap-4 lg:grid-cols-[minmax(520px,1.2fr)_minmax(0,0.8fr)] lg:items-start">
          <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-medium">收费站中心点</span>
                <span className="text-muted-foreground text-xs">{GEOMETRY_TYPES[0].hint}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant={pickingCenter ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setPickingCenter((current) => {
                      const next = !current;
                      pickingCenterRef.current = next;
                      return next;
                    });
                    setPendingCenter(null);
                  }}
                >
                  <MapPin data-icon="inline-start" />
                  {pickingCenter ? "点选中，点击地图取坐标" : pendingCenter ? "重新点选" : "点选设置中心点"}
                </Button>
                <Button
                  size="sm"
                  onClick={() => void saveCenter()}
                  disabled={savingCenter || (!pendingCenter && !centerRow)}
                >
                  {savingCenter ? <Spinner className="size-4" /> : null}
                  保存
                </Button>
              </div>
            </div>
            <div className="isolate h-[420px] xl:h-[520px]">
              {provider === "tencent" ? (
                <BaseMap
                  ref={mapRef}
                  apiKey={MAP_API_KEY}
                  options={{ center: mapCenter, zoom: 14 }}
                  onMapInited={() => setMapReady(true)}
                  onClick={mapClickHandler}
                >
                  <MultiMarker styles={markerStyles} geometries={markerGeometries} />
                  <MultiPolyline styles={polylineStyles} geometries={activeType === 1 ? [] : polylineGeometries} />
                </BaseMap>
              ) : (
                <AmapCanvas
                  center={amapCenter}
                  zoom={14}
                  markers={amapMarkers}
                  polylines={amapPolylines}
                  fitPoints={amapFitPoints}
                  onClick={pickCenter}
                  className="h-full w-full"
                />
              )}
            </div>
          </div>

          <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <span className="text-sm font-medium">中心点信息</span>
              <Button
                variant="outline"
                size="sm"
                disabled={!centerRow?.geometry}
                onClick={() => copyGeometry(centerRow, "中心点")}
              >
                <Copy data-icon="inline-start" />
                复制 GeoJSON
              </Button>
            </div>
            <dl className="grid grid-cols-1 gap-4 px-4 py-4">
              <MetaItem
                label="当前坐标 [lng, lat]"
                value={
                  pendingCenter ? formatPoint(pendingCenter) : centerCoordinates ? formatPoint(centerCoordinates) : "—"
                }
              />
              <MetaItem label="几何类型" value={centerRow?.geometry?.type ?? "Point（未创建）"} />
              <MetaItem
                label="坐标系"
                value={centerRow?.geometry?.crs?.properties?.name ?? "EPSG:4326（保存时写入）"}
              />
              <MetaItem label="记录 ID" value={centerRow?.id ?? "—"} />
            </dl>
            {pendingCenter ? (
              <p className="text-muted-foreground border-t px-4 py-3 text-xs">
                已拾取新坐标，点「保存」写入；坐标为 WGS84（EPSG:4326），[lng, lat] 顺序。
              </p>
            ) : null}
          </div>
        </div>
      </TabsContent>

      {/* 下行 / 上行广场段 */}
      {lineTypes.map((type) => {
        const meta = lineMeta(type);
        const typeConfig = GEOMETRY_TYPES.find((item) => item.type === type)!;

        return (
          <TabsContent key={type} value={String(type)} className="flex flex-col gap-4">
            <div className="grid gap-4 lg:grid-cols-[minmax(520px,1.2fr)_minmax(0,0.8fr)] lg:items-start">
              <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-medium">{typeConfig.label}</span>
                    <span className="text-muted-foreground text-xs">{typeConfig.hint}</span>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setLineDialogType(type)}>
                    {meta.row ? <RefreshCw data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
                    {meta.row ? "重新采集" : "采集"}
                  </Button>
                </div>
                <div className="isolate h-[420px] xl:h-[520px]">
                  {provider === "tencent" ? (
                    <BaseMap
                      apiKey={MAP_API_KEY}
                      options={{ center: mapCenter, zoom: 14 }}
                      onMapInited={() => setMapReady(true)}
                    >
                      <MultiPolyline styles={polylineStyles} geometries={polylineGeometries} />
                    </BaseMap>
                  ) : (
                    <AmapCanvas
                      center={amapCenter}
                      zoom={14}
                      polylines={amapPolylines}
                      fitPoints={amapFitPoints}
                      className="h-full w-full"
                    />
                  )}
                </div>
              </div>

              <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <span className="text-sm font-medium">{typeConfig.label}信息</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!meta.row?.geometry}
                    onClick={() => copyGeometry(meta.row, typeConfig.label)}
                  >
                    <Copy data-icon="inline-start" />
                    复制 GeoJSON
                  </Button>
                </div>
                {meta.coordinates.length > 0 ? (
                  <>
                    <div className="bg-muted/20 flex items-center justify-center border-b p-4">
                      <GeometryPreview coordinates={meta.coordinates} className="h-40 w-full" />
                    </div>
                    <dl className="grid grid-cols-1 gap-4 px-4 py-4">
                      <MetaItem label="节点数" value={meta.coordinates.length} />
                      <MetaItem label="起点 [lng, lat]" value={meta.first ? formatPoint(meta.first) : "—"} />
                      <MetaItem label="终点 [lng, lat]" value={meta.last ? formatPoint(meta.last) : "—"} />
                      <MetaItem label="坐标系" value={meta.row?.geometry?.crs?.properties?.name ?? "—"} />
                      <MetaItem label="记录 ID" value={meta.row?.id ?? "—"} />
                    </dl>
                  </>
                ) : (
                  <p className="text-muted-foreground px-4 py-6 text-sm">
                    还没有{typeConfig.label}几何，点「采集」通过地图拾取起终点并路线规划生成。
                  </p>
                )}
              </div>
            </div>
          </TabsContent>
        );
      })}

      <StationLineCreateDialog
        open={lineDialogType !== null}
        onOpenChange={(open) => {
          if (!open) setLineDialogType(null);
        }}
        tollStationId={stationId}
        geometryType={lineDialogType ?? 2}
        geometryLabel={GEOMETRY_TYPES.find((item) => item.type === lineDialogType)?.label ?? ""}
        existingId={lineDialogType ? (rowsByType.get(lineDialogType)?.id ?? null) : null}
        center={mapCenter}
        onSaved={() => {
          void mutate(["expressway_toll_station_geometry", stationId]);
        }}
      />

      {isLoading ? (
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          <Spinner className="size-3.5" /> 加载几何数据…
        </div>
      ) : null}
    </Tabs>
  );
}
