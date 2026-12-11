"use client";

import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { debounce } from "lodash";
import { Loader2, Plus, Route, Trash2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  createInterchangeGeometry,
  fetchInterchangeExpresswayOptions,
  fetchInterchangeTollStationGroups,
} from "@/data/expressway";
import { fetchAmapDrivingRoute } from "@/lib/amap-driving";
import { type MapProvider, useInterchangeMapProvider } from "@/lib/map-provider";
import { fetchDrivingRoute } from "@/lib/tmap-driving";
import type {
  Direction,
  ExpresswayOption,
  GeometryCreateDialogProps,
  GeometryEndpointKind,
  LineType,
  PickingTarget,
  RoutePoint,
  TollDirection,
  TollStationGroup,
} from "@/types/expressway";

const DIRECTION_OPTIONS: { value: Direction; label: string }[] = [
  { value: "UP", label: "上行（UP）" },
  { value: "DOWN", label: "下行（DOWN）" },
];

const MAP_API_KEY = process.env.NEXT_PUBLIC_MAP_KEY ?? "";

type RouteRequest = { provider: MapProvider; origin: string; destination: string };

/** "lat,lng" 字符串转 [lng, lat] */
function parsePoint(value: string | null): LngLat | null {
  if (!value) return null;
  const [latStr, lngStr] = value.split(",");
  const lat = Number(latStr);
  const lng = Number(lngStr);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
}

/** 按底图走对应的驾车规划，两条链路都返回 [lat, lng]（GCJ02） */
async function fetchRoute(request: RouteRequest): Promise<[number, number][]> {
  return request.provider === "amap"
    ? fetchAmapDrivingRoute(request.origin, request.destination)
    : fetchDrivingRoute(`/api/map/driving?origin=${request.origin}&destination=${request.destination}`);
}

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
    // 箭头指向起点 → 终点的行进方向
    showArrow: true,
    arrowOptions: { width: 6, height: 8, space: 40, animSpeed: 0 },
  },
};

function RouteStatus({ route }: { route?: RoutePoint[] | null }) {
  if (!route) return <span>尚未规划路线</span>;

  return (
    <>
      <Route className="size-3.5" />
      规划出 {route.length} 个坐标点
    </>
  );
}

function CoordinateField({
  label,
  tone,
  value,
  active,
  disabled,
  onToggle,
}: {
  label: string;
  tone: "origin" | "destination";
  value: string;
  active: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className={cn("size-2 shrink-0 rounded-full", tone === "origin" ? "bg-emerald-500" : "bg-rose-500")} />
        <span className="text-muted-foreground text-xs">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        <Input
          readOnly
          value={value}
          aria-label={`${label}坐标`}
          className="text-muted-foreground font-mono text-xs tabular-nums"
        />
        <Button
          type="button"
          size="sm"
          variant={active ? "default" : "outline"}
          className="shrink-0"
          aria-pressed={active}
          disabled={disabled}
          onClick={onToggle}
        >
          {active ? "取消" : "选取"}
        </Button>
      </div>
    </div>
  );
}

const TOLL_DIRECTION_OPTIONS: { value: TollDirection; label: string }[] = [
  { value: "IN", label: "入口（IN）" },
  { value: "OUT", label: "出口（OUT）" },
];

/**
 * 端点选择：高速（编号+上下行）或收费站（高速→收费站二级筛选 + 出入口），主线和匝道复用。
 * 收费站先选所属高速（该互通关联的高速），再选该高速上的江苏收费站。
 */
function EndpointFields({
  heading,
  idPrefix,
  kind,
  onKindChange,
  expresswayOptions,
  tollGroups,
  expresswayId,
  onExpresswayChange,
  direction,
  onDirectionChange,
  tollExpresswayId,
  onTollExpresswayChange,
  tollStationId,
  onTollStationChange,
  tollDirection,
  onTollDirectionChange,
}: {
  heading?: string;
  idPrefix: string;
  kind: GeometryEndpointKind;
  onKindChange: (value: GeometryEndpointKind) => void;
  expresswayOptions: ExpresswayOption[];
  tollGroups: TollStationGroup[];
  expresswayId: string;
  onExpresswayChange: (value: string) => void;
  direction: Direction | "";
  onDirectionChange: (value: Direction) => void;
  tollExpresswayId: string;
  onTollExpresswayChange: (value: string) => void;
  tollStationId: string;
  onTollStationChange: (value: string) => void;
  tollDirection: TollDirection | "";
  onTollDirectionChange: (value: TollDirection) => void;
}) {
  const tollStations = tollGroups.find((group) => group.expressway_id === tollExpresswayId)?.stations ?? [];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        {heading ? <span className="text-muted-foreground text-xs font-medium">{heading}</span> : <span />}
        <div className="bg-muted/60 inline-flex items-center rounded-md p-0.5">
          <Button
            type="button"
            size="sm"
            variant={kind === "expressway" ? "default" : "ghost"}
            className="h-6 px-2 text-xs"
            aria-pressed={kind === "expressway"}
            onClick={() => onKindChange("expressway")}
          >
            高速
          </Button>
          <Button
            type="button"
            size="sm"
            variant={kind === "toll_station" ? "default" : "ghost"}
            className="h-6 px-2 text-xs"
            aria-pressed={kind === "toll_station"}
            onClick={() => onKindChange("toll_station")}
          >
            收费站
          </Button>
        </div>
      </div>

      {kind === "expressway" ? (
        <div className="grid grid-cols-2 gap-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-expressway`}>高速公路</Label>
            <Select value={expresswayId} onValueChange={onExpresswayChange}>
              <SelectTrigger id={`${idPrefix}-expressway`} className="w-full">
                <SelectValue placeholder="选择高速公路" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {expresswayOptions.map((item) => {
                  const code = item.number ?? item.abbreviated_name ?? "";
                  return (
                    <SelectItem key={item.id} value={item.id} disabled={!code}>
                      {code ? `${code}${item.name ? ` · ${item.name}` : ""}` : (item.name ?? item.id)}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm leading-none font-medium">方向</span>
            <fieldset className="bg-muted/60 m-0 grid h-8 grid-cols-2 gap-0.5 rounded-md border-0 p-0.5">
              <legend className="sr-only">方向</legend>
              {DIRECTION_OPTIONS.map((option) => {
                const active = direction === option.value;
                return (
                  <Button
                    key={option.value}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "ghost"}
                    className={cn("h-7 px-0 text-xs", !active && "text-muted-foreground")}
                    aria-pressed={active}
                    onClick={() => onDirectionChange(option.value)}
                  >
                    {option.label}
                  </Button>
                );
              })}
            </fieldset>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-toll-expressway`}>高速公路</Label>
            <Select value={tollExpresswayId} onValueChange={onTollExpresswayChange}>
              <SelectTrigger id={`${idPrefix}-toll-expressway`} className="w-full">
                <SelectValue placeholder="选择高速公路" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {tollGroups.map((group) => {
                  const code = group.expressway_number;
                  const label = code
                    ? `${code}${group.expressway_name ? ` · ${group.expressway_name}` : ""}`
                    : (group.expressway_name ?? group.expressway_id);
                  return (
                    <SelectItem key={group.expressway_id} value={group.expressway_id}>
                      {label}
                      {` · ${group.stations.length} 站`}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-toll`}>收费站</Label>
              <Select value={tollStationId} onValueChange={onTollStationChange} disabled={!tollExpresswayId}>
                <SelectTrigger id={`${idPrefix}-toll`} className="w-full">
                  <SelectValue placeholder={tollExpresswayId ? "选择收费站" : "先选高速公路"} />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {tollStations.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.short_name ?? item.name ?? item.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm leading-none font-medium">出入口</span>
              <fieldset className="bg-muted/60 m-0 grid h-8 grid-cols-2 gap-0.5 rounded-md border-0 p-0.5">
                <legend className="sr-only">出入口</legend>
                {TOLL_DIRECTION_OPTIONS.map((option) => {
                  const active = tollDirection === option.value;
                  return (
                    <Button
                      key={option.value}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "ghost"}
                      className={cn("h-7 px-0 text-xs", !active && "text-muted-foreground")}
                      aria-pressed={active}
                      onClick={() => onTollDirectionChange(option.value)}
                    >
                      {option.label}
                    </Button>
                  );
                })}
              </fieldset>
            </div>
          </div>
        </div>
      )}
      {kind === "toll_station" && tollGroups.length === 0 ? (
        <p className="text-muted-foreground text-xs">该互通关联高速暂无江苏收费站数据</p>
      ) : null}
      {kind === "toll_station" && tollExpresswayId && tollStations.length === 0 ? (
        <p className="text-muted-foreground text-xs">该高速公路暂无江苏收费站</p>
      ) : null}
    </div>
  );
}

export function GeometryCreateDialog({
  open,
  onOpenChange,
  interchangeId,
  interchangeName,
  center,
  onSaved,
}: GeometryCreateDialogProps) {
  const mapRef = useRef<TMap.Map>(null);
  const [provider, setProvider] = useInterchangeMapProvider();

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

  // 线路编码：主线 G2-DOWN；匝道 G2-UP->G25-DOWN
  const { data: expresswayOptions = [] } = useSWR(`interchange_expressway_options:${interchangeId}`, () =>
    fetchInterchangeExpresswayOptions(interchangeId),
  );
  const { data: tollGroups = [] } = useSWR(`interchange_toll_station_groups:${interchangeId}`, () =>
    fetchInterchangeTollStationGroups(interchangeId),
  );
  const [lineType, setLineType] = useState<LineType>("ramp");
  const [expresswayId, setExpresswayId] = useState("");
  const [direction, setDirection] = useState<Direction | "">("");
  const [toExpresswayId, setToExpresswayId] = useState("");
  const [toDirection, setToDirection] = useState<Direction | "">("");
  const [fromKind, setFromKind] = useState<GeometryEndpointKind>("expressway");
  const [toKind, setToKind] = useState<GeometryEndpointKind>("expressway");
  const [tollExpresswayId, setTollExpresswayId] = useState("");
  const [tollStationId, setTollStationId] = useState("");
  const [tollDirection, setTollDirection] = useState<TollDirection | "">("");
  const [toTollExpresswayId, setToTollExpresswayId] = useState("");
  const [toTollStationId, setToTollStationId] = useState("");
  const [toTollDirection, setToTollDirection] = useState<TollDirection | "">("");

  // 切到收费站模式时，若只有一个关联高速就自动选中，省一次点击
  function changeFromKind(kind: GeometryEndpointKind) {
    setFromKind(kind);
    if (kind === "toll_station" && !tollExpresswayId && tollGroups.length === 1) {
      setTollExpresswayId(tollGroups[0].expressway_id);
    }
  }

  function changeToKind(kind: GeometryEndpointKind) {
    setToKind(kind);
    if (kind === "toll_station" && !toTollExpresswayId && tollGroups.length === 1) {
      setToTollExpresswayId(tollGroups[0].expressway_id);
    }
  }

  // 换高速要清掉已选收费站，避免编码里残留另一条高速的站
  function changeTollExpressway(value: string) {
    setTollExpresswayId(value);
    setTollStationId("");
  }

  function changeToTollExpressway(value: string) {
    setToTollExpresswayId(value);
    setToTollStationId("");
  }

  const resolveExpresswayCode = (id: string) => {
    const item = expresswayOptions.find((option) => option.id === id);
    return item ? (item.number ?? item.abbreviated_name ?? "") : "";
  };

  const fromCode = resolveExpresswayCode(expresswayId);
  const toCode = resolveExpresswayCode(toExpresswayId);
  // 高速端点：G25-UP；收费站端点：toll:<id>:IN/OUT
  function segmentOf(
    kind: GeometryEndpointKind,
    code: string,
    dir: Direction | "",
    stationId: string,
    tollDir: TollDirection | "",
  ): string {
    if (kind === "expressway") return code && dir ? `${code}-${dir}` : "";
    return stationId && tollDir ? `toll:${stationId}:${tollDir}` : "";
  }
  const fromSegment = segmentOf(fromKind, fromCode, direction, tollStationId, tollDirection);
  const toSegment = segmentOf(toKind, toCode, toDirection, toTollStationId, toTollDirection);

  let routeCode = "";
  if (lineType === "mainline") {
    routeCode = fromSegment;
  } else if (fromSegment && toSegment) {
    routeCode = `${fromSegment}->${toSegment}`;
  }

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
    const target = pickingRef.current;
    if (!target) return;

    const latR = Number(lat.toFixed(6));
    const lngR = Number(lng.toFixed(6));

    if (target === "origin") {
      setOrigin(`${latR},${lngR}`);
      setFromGeometries([{ styleId: "start", position: { lat: latR, lng: lngR } }]);
    } else {
      setDestination(`${latR},${lngR}`);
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
    setExpresswayId("");
    setDirection("");
    setToExpresswayId("");
    setToDirection("");
    setFromKind("expressway");
    setToKind("expressway");
    setTollExpresswayId("");
    setTollStationId("");
    setTollDirection("");
    setToTollExpresswayId("");
    setToTollStationId("");
    setToTollDirection("");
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

    if (!routeCode) {
      toast.warning("请选择线路所属高速公路和方向");
      return;
    }

    setSaving(true);

    try {
      await createInterchangeGeometry({ interchangeId, routeCode, route });

      toast.success("匝道几何已保存");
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>新建匝道几何{interchangeName ? ` · ${interchangeName}` : ""}</DialogTitle>
          <DialogDescription>
            点「选取」后在地图上点选起终点，再「路线规划」生成折线坐标；端点可选高速（编号+上下行）或沿线收费站（id+出入口），主线编码为「G25-UP」，匝道编码为「G25-UP-&gt;toll:收费站id:IN」。
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs">底图</span>
          <MapProviderToggle value={provider} onChange={setProvider} />
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="relative min-h-[320px] overflow-hidden rounded-lg border lg:min-h-[440px]">
            {open ? (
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
                  fitZoom={14}
                  tip={amapTip}
                  onClick={([lng, lat]) => applyPick(lng, lat)}
                  onMousemove={([lng, lat]) => applyMove(lng, lat)}
                  className="absolute inset-0"
                />
              )
            ) : null}

            {picking ? (
              <div className="bg-background/90 absolute top-2 left-2 z-[1000] rounded-md border px-3 py-1.5 text-xs shadow-sm">
                正在拾取{picking === "origin" ? "起点" : "终点"}，点击地图完成
              </div>
            ) : null}

            {!picking && route && route.length > 0 ? (
              <div className="bg-background/90 absolute bottom-2 left-2 z-[1000] rounded-md border px-3 py-1.5 text-xs shadow-sm">
                已规划 {route.length} 个坐标点
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3">
            <section className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">起终点</span>
                <span className="text-muted-foreground text-xs">GCJ02 坐标</span>
              </div>
              <CoordinateField
                label="起点"
                tone="origin"
                value={originLabel}
                active={picking === "origin"}
                disabled={saving}
                onToggle={() => togglePick("origin")}
              />
              <CoordinateField
                label="终点"
                tone="destination"
                value={destinationLabel}
                active={picking === "destination"}
                disabled={saving}
                onToggle={() => togglePick("destination")}
              />
            </section>

            <section className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">线路编码</span>
                <div className="bg-muted/60 inline-flex items-center rounded-md p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={lineType === "mainline" ? "default" : "ghost"}
                    className="h-6 px-2 text-xs"
                    aria-pressed={lineType === "mainline"}
                    onClick={() => setLineType("mainline")}
                  >
                    主线
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={lineType === "ramp" ? "default" : "ghost"}
                    className="h-6 px-2 text-xs"
                    aria-pressed={lineType === "ramp"}
                    onClick={() => setLineType("ramp")}
                  >
                    匝道
                  </Button>
                </div>
              </div>

              <EndpointFields
                heading={lineType === "ramp" ? "起点" : undefined}
                idPrefix="geometry-from"
                kind={fromKind}
                onKindChange={changeFromKind}
                expresswayOptions={expresswayOptions}
                tollGroups={tollGroups}
                expresswayId={expresswayId}
                onExpresswayChange={setExpresswayId}
                direction={direction}
                onDirectionChange={setDirection}
                tollExpresswayId={tollExpresswayId}
                onTollExpresswayChange={changeTollExpressway}
                tollStationId={tollStationId}
                onTollStationChange={setTollStationId}
                tollDirection={tollDirection}
                onTollDirectionChange={setTollDirection}
              />

              {lineType === "ramp" ? (
                <>
                  <div className="border-border/60 border-t" />
                  <EndpointFields
                    heading="终点"
                    idPrefix="geometry-to"
                    kind={toKind}
                    onKindChange={changeToKind}
                    expresswayOptions={expresswayOptions}
                    tollGroups={tollGroups}
                    expresswayId={toExpresswayId}
                    onExpresswayChange={setToExpresswayId}
                    direction={toDirection}
                    onDirectionChange={setToDirection}
                    tollExpresswayId={toTollExpresswayId}
                    onTollExpresswayChange={changeToTollExpressway}
                    tollStationId={toTollStationId}
                    onTollStationChange={setToTollStationId}
                    tollDirection={toTollDirection}
                    onTollDirectionChange={setToTollDirection}
                  />
                </>
              ) : null}

              <div className="bg-muted/40 flex items-center justify-between gap-2 rounded-md px-3 py-2">
                <span className="text-muted-foreground shrink-0 text-xs">编码预览</span>
                <span
                  className={cn(
                    "text-right font-mono text-xs font-medium break-all",
                    !routeCode && "text-muted-foreground font-normal",
                  )}
                >
                  {routeCode || "待选择"}
                </span>
              </div>
            </section>

            <div className="flex flex-col gap-2">
              <Button
                type="button"
                className="w-full"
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
              <div className="text-muted-foreground flex items-center justify-center gap-2 text-xs">
                <RouteStatus route={route} />
              </div>
            </div>

            {routeError ? (
              <p className="text-destructive text-xs">
                路线规划失败：{routeError instanceof Error ? routeError.message : "未知错误"}
              </p>
            ) : null}
          </div>
        </div>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <Button type="button" variant="outline" onClick={resetAll} disabled={saving}>
            <Trash2 data-icon="inline-start" />
            清除
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving || planning || !route || !routeCode}>
            {saving ? (
              <>
                <Loader2 className="animate-spin" /> 保存中…
              </>
            ) : (
              <>
                <Plus data-icon="inline-start" />
                保存
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
