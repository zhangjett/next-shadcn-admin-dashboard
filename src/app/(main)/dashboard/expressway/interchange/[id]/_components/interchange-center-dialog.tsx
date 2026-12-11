"use client";

import * as React from "react";

import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { BaseMap, MultiMarker } from "tlbs-map-react";
import type { CustomPointGeometry } from "tlbs-map-react/dist/interfaces";

import { AmapCanvas, type AmapMarker, type LngLat } from "@/components/amap-canvas";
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
import { Spinner } from "@/components/ui/spinner";
import { useInterchangeMapProvider } from "@/lib/map-provider";
import { createClient } from "@/lib/supabase/client";

type Position = [number, number];

const MAP_API_KEY = process.env.NEXT_PUBLIC_MAP_KEY ?? "";

const MARKER_STYLES = {
  center: {
    width: 25,
    height: 35,
    anchor: { x: 16, y: 32 },
    src: "https://mapapi.qq.com/web/lbs/javascriptGL/demo/img/start.png",
  },
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  interchangeId: string;
  interchangeName?: string | null;
  /** 已有中心点记录 id；null 表示还没设置过，需要 insert */
  centerId: string | null;
  /** 已有中心点坐标 [lng, lat] */
  centerPoint: Position | null;
  onSaved?: () => void;
};

function formatPoint(point: Position) {
  return `${point[0].toFixed(6)}, ${point[1].toFixed(6)}`;
}

/**
 * 设置互通中心点：写入 expressway_interchange_geometry 的 type=1 Point。
 * 主表 lat/lng/crs 已删除，geometry 表是中心点的唯一来源；
 * 每个互通最多一条（uq_ieg_center 部分唯一索引），所以按 centerId 决定 update / insert。
 */
export function InterchangeCenterDialog({
  open,
  onOpenChange,
  interchangeId,
  interchangeName,
  centerId,
  centerPoint,
  onSaved,
}: Props) {
  const mapRef = React.useRef<TMap.Map>(null);
  const [mapReady, setMapReady] = React.useState(false);
  const [provider, setProvider] = useInterchangeMapProvider();
  const [picking, setPicking] = React.useState(false);
  // 地图事件闭包可能只绑定一次，用 ref 保证 handler 读到最新的拾取状态
  const pickingRef = React.useRef<boolean>(false);
  const [pending, setPending] = React.useState<Position | null>(null);
  const [saving, setSaving] = React.useState(false);

  const current = pending ?? centerPoint;
  // 高德初始中心只取已有中心点：点选时不要改视口，否则关闭弹窗销毁地图时动画会报错
  const amapCenter: LngLat = centerPoint ?? [118.763495, 32.06161];
  const amapMarkers: AmapMarker[] = current ? [{ id: "center", position: current, kind: "center" }] : [];
  const mapCenter = React.useMemo(
    () => (centerPoint ? { lat: centerPoint[1], lng: centerPoint[0] } : { lat: 32.06161, lng: 118.763495 }),
    [centerPoint],
  );

  const markerGeometries = React.useMemo<CustomPointGeometry[]>(
    () => (mapReady && current ? [{ styleId: "center", position: { lat: current[1], lng: current[0] } }] : []),
    [mapReady, current],
  );

  // 每次打开都把地图移到已有中心点；关闭时复位 mapReady，保证下次打开重新初始化
  React.useEffect(() => {
    if (!open || !mapReady || !centerPoint || provider !== "tencent") return;
    mapRef.current?.setCenter(new TMap.LatLng(centerPoint[1], centerPoint[0]));
  }, [open, mapReady, centerPoint, provider]);

  const applyPick = React.useCallback((lng: number, lat: number) => {
    if (!pickingRef.current) return;
    setPending([Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
    setPicking(false);
    pickingRef.current = false;
  }, []);

  const clickHandler = React.useCallback(
    (event: TMap.MapEvent) => {
      applyPick(event.latLng.getLng(), event.latLng.getLat());
    },
    [applyPick],
  );

  function togglePicking() {
    const next = !picking;
    setPicking(next);
    pickingRef.current = next;
    if (next) setPending(null);
  }

  function pickButtonLabel() {
    if (picking) return "点选中，点击地图取坐标";
    if (pending) return "重新点选";
    if (centerPoint) return "重新点选中心点";
    return "点选中心点";
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setPicking(false);
      pickingRef.current = false;
      setPending(null);
      setMapReady(false);
    }
    onOpenChange(next);
  }

  async function save() {
    const point = pending ?? centerPoint;
    if (!point) {
      toast.warning("请先在地图上点选中心点");
      return;
    }

    setSaving(true);

    try {
      const geometry = {
        type: "Point",
        crs: { type: "name", properties: { name: "EPSG:4326" } },
        coordinates: point,
      };

      const supabase = createClient();
      let writeError: { message: string } | null = null;
      let written = 0;

      if (centerId) {
        const { data, error } = await supabase
          .from("expressway_interchange_geometry")
          .update({ geometry })
          .eq("id", centerId)
          .select("id");
        writeError = error;
        written = data?.length ?? 0;
      } else {
        const { data, error } = await supabase
          .from("expressway_interchange_geometry")
          .insert({ interchange_id: interchangeId, type: 1, route_code: null, geometry })
          .select("id");
        writeError = error;
        written = data?.length ?? 0;
      }

      if (writeError) throw writeError;
      if (written === 0) throw new Error("中心点未写入，可能缺少编辑权限或记录已不存在");

      toast.success("互通中心点已保存");
      onSaved?.();
      handleOpenChange(false);
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>设置互通中心点{interchangeName ? ` · ${interchangeName}` : ""}</DialogTitle>
          <DialogDescription>
            点「点选中心点」后在地图上点击取坐标，再保存。写入 expressway_interchange_geometry 的 type=1（Point），
            坐标为 GCJ02（腾讯/高德通用）、[lng, lat] 顺序；每个互通仅保留一条中心点。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-muted-foreground text-xs">
            当前中心点：
            <span className="text-foreground font-mono">{centerPoint ? formatPoint(centerPoint) : "未设置"}</span>
            {pending ? (
              <>
                <span className="mx-2">→</span>
                待保存：
                <span className="text-foreground font-mono">{formatPoint(pending)}</span>
              </>
            ) : null}
          </div>
          <Button variant={picking ? "default" : "outline"} size="sm" onClick={togglePicking} disabled={saving}>
            <MapPin data-icon="inline-start" />
            {pickButtonLabel()}
          </Button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs">底图</span>
          <MapProviderToggle value={provider} onChange={setProvider} />
        </div>

        <div className="relative h-[360px] overflow-hidden rounded-lg border">
          {open ? (
            provider === "tencent" ? (
              <BaseMap
                ref={mapRef}
                apiKey={MAP_API_KEY}
                options={{ center: mapCenter, zoom: 14 }}
                onClick={clickHandler}
                onMapInited={() => setMapReady(true)}
              >
                <MultiMarker styles={MARKER_STYLES} geometries={markerGeometries} />
              </BaseMap>
            ) : (
              <AmapCanvas
                center={amapCenter}
                zoom={14}
                markers={amapMarkers}
                onClick={([lng, lat]) => applyPick(lng, lat)}
                className="h-full w-full"
              />
            )
          ) : null}

          {picking ? (
            <div className="bg-background/90 absolute top-2 left-2 z-[1000] rounded-md border px-3 py-1.5 text-xs shadow-sm">
              正在拾取中心点，点击地图完成
            </div>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            取消
          </Button>
          <Button onClick={() => void save()} disabled={saving || (!pending && !centerPoint)}>
            {saving ? <Spinner className="size-4" /> : null}
            保存中心点
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
