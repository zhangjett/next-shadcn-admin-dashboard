"use client";

import * as React from "react";

import { cn } from "cn";
import { Copy, MapPin, Maximize2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import useSWR, { mutate } from "swr";
import { BaseMap, MultiPolyline } from "tlbs-map-react";
import type { CustomPolylineGeometry } from "tlbs-map-react/dist/interfaces";

import { AmapCanvas, type AmapPolyline, type LngLat } from "@/components/amap-canvas";
import { MapProviderToggle } from "@/components/map-provider-toggle";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { deleteInterchangeGeometry } from "@/data/expressway";
import { copyToClipboard } from "@/lib/clipboard";
import { useInterchangeMapProvider } from "@/lib/map-provider";
import { createClient } from "@/lib/supabase/client";

import { GeometryPreview } from "../../_components/geometry-preview";
import { GEOMETRY_KEY, INTERCHANGES_KEY } from "../../_components/interchange-data";
import { GeometryCreateDialog } from "./geometry-create-dialog";
import { InterchangeCenterDialog } from "./interchange-center-dialog";
import { fetchInterchange, UUID_RE } from "./interchange-detail";

type Position = [number, number];

const MAP_API_KEY = process.env.NEXT_PUBLIC_MAP_KEY ?? "";

const ROUTE_COLOR = "#3777FF";

const SELECTED_POLYLINE_STYLES = {
  selected: {
    color: ROUTE_COLOR,
    width: 9,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    lineCap: "round" as const,
    // 箭头指向起终点连线的前进方向
    showArrow: true,
    arrowOptions: { width: 6, height: 8, space: 40, animSpeed: 0 },
  },
};

type Geometry = {
  type: string;
  crs?: { type?: string; properties?: { name?: string } };
  coordinates: Position[];
};

type GeometryRow = {
  id: string;
  interchange_id: string;
  route_code: string | null;
  type: number;
  geometry: Geometry | null;
};

type GeometrySummary = {
  count: number;
  pathType: string;
  crs: string;
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
  start: Position;
  end: Position;
};

/**
 * 匝道几何页只展示 type=2 的匝道折线（LineString）。
 * type=1 是互通中心点（Point，coordinates 为一维 [lng,lat]），不属于折线，混入会让表格/预览按二维解构而报错。
 */
async function fetchGeometries(interchangeId: string): Promise<GeometryRow[]> {
  const { data, error } = await createClient()
    .from("expressway_interchange_geometry")
    .select("id, interchange_id, route_code, type, geometry")
    .eq("interchange_id", interchangeId)
    .eq("type", 2)
    .order("route_code", { ascending: true, nullsFirst: false });

  if (error) throw error;

  return ((data ?? []) as GeometryRow[]).filter((row) => {
    const geometry = row.geometry;
    return geometry?.type === "LineString" && Array.isArray(geometry.coordinates[0]);
  });
}

/** 互通中心点：geometry 表 type=1 的 Point，coordinates 为一维 [lng, lat] */
async function fetchCenter(interchangeId: string): Promise<{ id: string; point: Position } | null> {
  const { data, error } = await createClient()
    .from("expressway_interchange_geometry")
    .select("id, geometry")
    .eq("interchange_id", interchangeId)
    .eq("type", 1)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const coordinates = (data.geometry as { coordinates?: unknown } | null)?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;

  const [lng, lat] = coordinates as [unknown, unknown];
  return typeof lng === "number" && typeof lat === "number" ? { id: data.id, point: [lng, lat] } : null;
}

/**
 * 匝道几何地图：画出该互通全部折线，选中某条时高亮并缩放到该线范围。
 * 坐标按 TMap 的 lat/lng 传参，几何数据本身是 WGS84。
 */
function GeometryMap({ rows, selectedId }: { rows: GeometryRow[]; selectedId: string | null }) {
  const mapInstanceRef = React.useRef<TMap.Map | null>(null);
  // TMap 脚本异步加载，就绪后才能构造 LatLng，避免首次渲染报错
  const [mapReady, setMapReady] = React.useState(false);
  const [provider, setProvider] = useInterchangeMapProvider();

  const lines = React.useMemo(
    () =>
      rows
        .map((row) => ({
          row,
          coordinates: (row.geometry?.coordinates ?? []).filter(
            (point): point is Position => Array.isArray(point) && point.length >= 2,
          ),
        }))
        .filter((line) => line.coordinates.length > 1),
    [rows],
  );

  const selectedLine = lines.find((line) => line.row.id === selectedId);

  // 未选中时框住全部折线，选中时只框住该条折线
  React.useEffect(() => {
    if (provider !== "tencent") return;
    const map = mapInstanceRef.current;
    const points = selectedLine ? selectedLine.coordinates : lines.flatMap((line) => line.coordinates);
    if (!mapReady || !map || points.length === 0) return;

    const bounds = new TMap.LatLngBounds();
    for (const [lng, lat] of points) {
      bounds.extend(new TMap.LatLng(lat, lng));
    }
    map.fitBounds(bounds, { padding: 80 });
  }, [mapReady, lines, selectedLine, provider]);

  const styles = React.useMemo<TMap.MultiPolylineStyleHash>(
    () => ({
      route: {
        color: ROUTE_COLOR,
        width: 6,
        borderWidth: 1,
        borderColor: "#FFFFFF",
        lineCap: "round",
        showArrow: true,
        arrowOptions: { width: 6, height: 8, space: 40, animSpeed: 0 },
      },
    }),
    [],
  );

  const geometries = React.useMemo<CustomPolylineGeometry[]>(
    () =>
      mapReady
        ? lines.map((line) => ({
            styleId: "route",
            paths: line.coordinates.map(([lng, lat]) => new TMap.LatLng(lat, lng)),
          }))
        : [],
    [lines, mapReady],
  );

  const selectedGeometries = React.useMemo<CustomPolylineGeometry[]>(
    () =>
      mapReady && selectedLine
        ? [
            {
              styleId: "selected",
              paths: selectedLine.coordinates.map(([lng, lat]) => new TMap.LatLng(lat, lng)),
            },
          ]
        : [],
    [mapReady, selectedLine],
  );

  // 高德：选中的折线最后画（叠在上层），并缩放到选中线或全部折线
  const amapPolylines = React.useMemo<AmapPolyline[]>(() => {
    const toLine = (line: (typeof lines)[number], active: boolean): AmapPolyline => ({
      id: line.row.id,
      path: line.coordinates.map(([lng, lat]): LngLat => [lng, lat]),
      color: active ? ROUTE_COLOR : "#7AA2F7",
      width: active ? 9 : 6,
      showArrow: true,
    });

    return [
      ...lines.filter((line) => line.row.id !== selectedId).map((line) => toLine(line, false)),
      ...lines.filter((line) => line.row.id === selectedId).map((line) => toLine(line, true)),
    ];
  }, [lines, selectedId]);

  const amapFitPoints = React.useMemo<LngLat[]>(
    () =>
      (selectedLine ? selectedLine.coordinates : lines.flatMap((line) => line.coordinates)).map(
        ([lng, lat]): LngLat => [lng, lat],
      ),
    [lines, selectedLine],
  );

  return (
    <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-sm font-medium">匝道几何地图</span>
          <span className="text-muted-foreground text-xs">共 {lines.length} 条折线 · 点击表格行定位</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
            <span className="size-2 rounded-full bg-sky-500" />
            当前选中
          </span>
          <MapProviderToggle value={provider} onChange={setProvider} />
        </div>
      </div>
      <div className="isolate h-[420px] xl:h-[560px] 2xl:h-[640px]">
        {provider === "tencent" ? (
          <BaseMap
            ref={mapInstanceRef}
            apiKey={MAP_API_KEY}
            options={{ center: { lat: 32.06161, lng: 118.763495 }, zoom: 12 }}
            onMapInited={() => {
              setMapReady(true);
            }}
          >
            <MultiPolyline styles={styles} geometries={geometries} />
            <MultiPolyline styles={SELECTED_POLYLINE_STYLES} geometries={selectedGeometries} />
          </BaseMap>
        ) : (
          <AmapCanvas
            center={[118.763495, 32.06161]}
            zoom={12}
            polylines={amapPolylines}
            fitPoints={amapFitPoints}
            fitZoom={14}
            className="h-full w-full"
          />
        )}
      </div>
    </div>
  );
}

function summarize(geometry: Geometry | null): GeometrySummary | null {
  const raw = geometry?.coordinates ?? [];
  // 只接受 LineString 的二维坐标；Point 的一维 [lng,lat] 或脏数据直接返回 null
  const coordinates = raw.filter((point): point is Position => Array.isArray(point) && point.length >= 2);
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];

  if (!first || !last) return null;

  const lngs = coordinates.map(([lng]) => lng);
  const lats = coordinates.map(([, lat]) => lat);

  return {
    count: coordinates.length,
    pathType: geometry?.type ?? "—",
    crs: geometry?.crs?.properties?.name ?? "—",
    minLng: Math.min(...lngs),
    maxLng: Math.max(...lngs),
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
    start: first,
    end: last,
  };
}

function formatRange(min: number, max: number) {
  return `${min.toFixed(5)} – ${max.toFixed(5)}`;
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

export function InterchangeGeometry({ interchangeId }: { interchangeId: string }) {
  const [selected, setSelected] = React.useState<GeometryRow | null>(null);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [centerOpen, setCenterOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState<GeometryRow | null>(null);
  const [deletingPending, setDeletingPending] = React.useState(false);

  const validId = UUID_RE.test(interchangeId);

  const { data: interchange } = useSWR(
    validId ? ["expressway_interchange", interchangeId] : null,
    () => fetchInterchange(interchangeId),
    {
      revalidateOnFocus: false,
    },
  );

  const {
    data: rows = [],
    error,
    isLoading,
  } = useSWR(
    validId ? ["expressway_interchange_geometry", interchangeId] : null,
    () => fetchGeometries(interchangeId),
    { revalidateOnFocus: false },
  );

  const { data: centerRow } = useSWR(
    validId ? ["expressway_interchange_center", interchangeId] : null,
    () => fetchCenter(interchangeId),
    { revalidateOnFocus: false },
  );

  // 中心点是列表页、路网地图、详情页共用的数据，保存后一并刷新
  // 列表用的是数组 key [INTERCHANGES_KEY]，必须用 filter 形式命中，字符串 mutate 不会触发
  function refreshCenterCaches() {
    void mutate(["expressway_interchange_center", interchangeId]);
    void mutate(["expressway_interchange", interchangeId]);
    void mutate((key) => Array.isArray(key) && key[0] === INTERCHANGES_KEY);
    void mutate("jiangsu_network");
  }

  const selectedSummary = selected ? summarize(selected.geometry) : null;
  const selectedCoordinates = selected?.geometry?.coordinates ?? [];

  // 新建匝道几何时地图优先落在中心点；尚未设置中心点时退回详情页合并的坐标
  let createCenter: { lat: number; lng: number } | null = null;
  if (centerRow) {
    createCenter = { lat: centerRow.point[1], lng: centerRow.point[0] };
  } else if (typeof interchange?.lat === "number" && typeof interchange.lng === "number") {
    createCenter = { lat: interchange.lat, lng: interchange.lng };
  }

  function copyAll(collection: unknown) {
    void copyToClipboard(JSON.stringify(collection, null, 2), "已复制 FeatureCollection");
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeletingPending(true);
    try {
      await deleteInterchangeGeometry(deleting.id);
      toast.success("匝道几何已删除");
      if (selected?.id === deleting.id) setSelected(null);
      setDeleting(null);
      // 几何列表、路网地图、互通列表徽标都要跟着变
      void mutate(["expressway_interchange_geometry", interchangeId]);
      void mutate((key) => Array.isArray(key) && key[0] === GEOMETRY_KEY);
      void mutate("jiangsu_network");
    } catch (deleteError) {
      toast.error(deleteError instanceof Error ? deleteError.message : "删除失败");
    } finally {
      setDeletingPending(false);
    }
  }

  const featureCollection = {
    type: "FeatureCollection",
    features: rows.map((row) => ({
      type: "Feature",
      properties: {
        interchange_id: row.interchange_id,
        node_name: interchange?.node_name ?? null,
        route_code: row.route_code,
      },
      geometry: row.geometry,
    })),
  };

  let tableBody: React.ReactNode;

  if (isLoading) {
    tableBody = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={4} className="text-muted-foreground h-40 text-center">
          <span className="inline-flex items-center gap-2 text-sm">
            <Spinner className="size-4" /> 加载中…
          </span>
        </TableCell>
      </TableRow>
    );
  } else if (error) {
    tableBody = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={4} className="h-40 text-center">
          <div className="flex flex-col items-center gap-1">
            <p className="text-destructive text-sm font-medium">加载失败</p>
            <p className="text-muted-foreground text-sm">{error instanceof Error ? error.message : "未知错误"}</p>
          </div>
        </TableCell>
      </TableRow>
    );
  } else if (rows.length === 0) {
    tableBody = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={4} className="h-40 text-center">
          <div className="flex flex-col items-center gap-1">
            <p className="text-sm font-medium">该互通暂无几何数据</p>
            <p className="text-muted-foreground text-sm">
              expressway_interchange_geometry 里还没有这个互通的匝道折线。
            </p>
          </div>
        </TableCell>
      </TableRow>
    );
  } else {
    tableBody = rows.map((row) => {
      const summary = summarize(row.geometry);

      return (
        <TableRow
          key={row.id}
          className={cn(
            "border-border/60 hover:bg-muted/20 cursor-pointer",
            selected?.id === row.id && "bg-muted/60 hover:bg-muted/60",
          )}
          onClick={() => setSelected(row)}
        >
          <TableCell className="py-1.5 align-middle">
            <div className="bg-muted/30 flex size-10 items-center justify-center rounded-md border">
              <GeometryPreview coordinates={row.geometry?.coordinates ?? []} className="size-8" />
            </div>
          </TableCell>
          <TableCell className="py-1.5 align-middle">
            {row.route_code ? (
              <Badge variant="outline" className="rounded-sm font-mono text-[11px]">
                {row.route_code}
              </Badge>
            ) : (
              <span className="text-muted-foreground text-sm">—</span>
            )}
          </TableCell>
          <TableCell className="py-1.5 align-middle">
            <span className="text-sm tabular-nums">{summary?.count ?? "—"}</span>
          </TableCell>
          <TableCell className="py-1.5 text-right align-middle">
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                onClick={(event) => {
                  event.stopPropagation();
                  setSelected(row);
                  setDetailOpen(true);
                }}
              >
                <Maximize2 />
                <span className="sr-only">查看几何</span>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-destructive"
                onClick={(event) => {
                  event.stopPropagation();
                  setDeleting(row);
                }}
              >
                <Trash2 />
                <span className="sr-only">删除几何</span>
              </Button>
            </div>
          </TableCell>
        </TableRow>
      );
    });
  }

  return (
    <div
      className={cn(
        "grid gap-4",
        rows.length > 0 && "xl:grid-cols-[minmax(0,0.9fr)_minmax(520px,1.1fr)] xl:items-start",
      )}
    >
      {rows.length > 0 ? (
        <div className="xl:sticky xl:top-4 xl:order-2">
          <GeometryMap rows={rows} selectedId={selected?.id ?? null} />
        </div>
      ) : null}

      <div className="border-border/70 bg-background overflow-hidden rounded-xl border xl:order-1">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-medium">匝道几何</span>
            <span className="text-muted-foreground text-xs">共 {rows.length} 条 · 坐标为 WGS84（EPSG:4326）</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-muted-foreground flex items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-emerald-500" />
                起点
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-rose-500" />
                终点
              </span>
            </div>
            <Badge
              variant="outline"
              className={cn(
                "rounded-sm font-mono text-[11px]",
                centerRow ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "text-muted-foreground",
              )}
            >
              {centerRow ? `中心点 ${formatPoint(centerRow.point)}` : "中心点未设置"}
            </Badge>
            <Button variant="outline" size="sm" onClick={() => setCenterOpen(true)}>
              <MapPin data-icon="inline-start" />
              设置中心点
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCreateOpen(true);
              }}
            >
              <Plus data-icon="inline-start" />
              新建
            </Button>
            <Button variant="outline" size="sm" disabled={rows.length === 0} onClick={() => copyAll(featureCollection)}>
              <Copy data-icon="inline-start" />
              复制全部几何
            </Button>
          </div>
        </div>

        <Table className="**:data-[slot=table-cell]:px-4 **:data-[slot=table-head]:px-4">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-muted-foreground h-11 w-20 font-medium">预览</TableHead>
              <TableHead className="text-muted-foreground h-11 font-medium">线路编码</TableHead>
              <TableHead className="text-muted-foreground h-11 font-medium">节点数</TableHead>
              <TableHead className="h-11 w-20" />
            </TableRow>
          </TableHeader>
          <TableBody>{tableBody}</TableBody>
        </Table>
      </div>

      <Dialog
        open={detailOpen && Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setDetailOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {interchange?.node_name ?? "未知互通"}
              {selected?.route_code ? (
                <Badge variant="outline" className="rounded-sm font-mono text-[11px]">
                  {selected.route_code}
                </Badge>
              ) : null}
            </DialogTitle>
            <DialogDescription>
              {interchange?.node_code ?? "—"} · 匝道几何 {selectedSummary?.pathType ?? "—"}
            </DialogDescription>
          </DialogHeader>

          <div className="bg-muted/20 flex items-center justify-center rounded-lg border p-4">
            <GeometryPreview coordinates={selectedCoordinates} className="h-56 w-full" />
          </div>

          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <MetaItem label="节点数" value={selectedSummary?.count ?? "—"} />
            <MetaItem label="几何类型" value={selectedSummary?.pathType ?? "—"} />
            <MetaItem label="坐标系" value={selectedSummary?.crs ?? "—"} />
            <MetaItem label="线路编码" value={selected?.route_code ?? "—"} />
            <MetaItem
              label="经度范围"
              value={selectedSummary ? formatRange(selectedSummary.minLng, selectedSummary.maxLng) : "—"}
            />
            <MetaItem
              label="纬度范围"
              value={selectedSummary ? formatRange(selectedSummary.minLat, selectedSummary.maxLat) : "—"}
            />
            <MetaItem label="起点" value={selectedSummary ? formatPoint(selectedSummary.start) : "—"} />
            <MetaItem label="终点" value={selectedSummary ? formatPoint(selectedSummary.end) : "—"} />
          </dl>

          <DialogFooter>
            <Button
              variant="outline"
              disabled={!selected?.geometry}
              onClick={() => {
                if (selected?.geometry)
                  void copyToClipboard(JSON.stringify(selected.geometry, null, 2), "已复制 GeoJSON");
              }}
            >
              <Copy data-icon="inline-start" />
              复制 GeoJSON
            </Button>
            <DialogClose asChild>
              <Button>关闭</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除匝道几何？</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除线路编码「{deleting?.route_code ?? "未命名"}」的折线（
              {summarize(deleting?.geometry ?? null)?.count ?? "—"} 个节点）。 此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingPending}>取消</AlertDialogCancel>
            <AlertDialogAction disabled={deletingPending} onClick={() => void confirmDelete()}>
              {deletingPending ? "删除中…" : "确认删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <GeometryCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        interchangeId={interchangeId}
        interchangeName={interchange?.node_name}
        center={createCenter}
        onSaved={() => {
          void mutate(["expressway_interchange_geometry", interchangeId]);
        }}
      />

      <InterchangeCenterDialog
        open={centerOpen}
        onOpenChange={setCenterOpen}
        interchangeId={interchangeId}
        interchangeName={interchange?.node_name}
        centerId={centerRow?.id ?? null}
        centerPoint={centerRow?.point ?? null}
        onSaved={refreshCenterCaches}
      />
    </div>
  );
}
