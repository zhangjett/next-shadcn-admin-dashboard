"use client";

import * as React from "react";

import { cn } from "cn";

import { type AMapMapInstance, type AMapOverlay, loadAmap, registerAmapMap } from "@/lib/amap";

export type LngLat = [number, number];

export type AmapMarker = {
  id: string;
  /** [lng, lat] */
  position: LngLat;
  kind: "center" | "start" | "end";
};

export type AmapPolyline = {
  id: string;
  /** [lng, lat] 序列，按顺序连成折线 */
  path: LngLat[];
  color?: string;
  width?: number;
  /** 是否沿线绘制方向箭头 */
  showArrow?: boolean;
};

type AmapCanvasProps = {
  center: LngLat;
  zoom?: number;
  markers?: AmapMarker[];
  polylines?: AmapPolyline[];
  /**
   * 有值时缩放到这些点。内部按坐标签名比对，只有点集真正变化才重置视口，
   * 避免父组件重渲染把用户手动平移/缩放后的地图弹回去。
   */
  fitPoints?: LngLat[];
  fitZoom?: number;
  /** 跟随鼠标的坐标提示（纯展示，不拦截鼠标），null 隐藏 */
  tip?: { text: string } | null;
  onClick?: (point: LngLat) => void;
  onMousemove?: (point: LngLat) => void;
  onReady?: () => void;
  className?: string;
};

const MARKER_COLORS: Record<AmapMarker["kind"], string> = {
  center: "#3777FF",
  start: "#10B981",
  end: "#F43F5E",
};

/** 用一小段 HTML 画圆点标记，避免依赖高德默认图标样式 */
function markerContent(kind: AmapMarker["kind"]): string {
  const color = MARKER_COLORS[kind];
  return `<div style="width:16px;height:16px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,0.18),0 1px 4px rgba(0,0,0,0.3);"></div>`;
}

/** 坐标数组签名，用于判断点集是否真的变化 */
function pointsSignature(points: LngLat[]): string {
  return points.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(";");
}

export function AmapCanvas({
  center,
  zoom = 14,
  markers = [],
  polylines = [],
  fitPoints,
  fitZoom = 15,
  tip = null,
  onClick,
  onMousemove,
  onReady,
  className,
}: AmapCanvasProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<AMapMapInstance | null>(null);
  const unregisterRef = React.useRef<(() => void) | null>(null);
  const markerRef = React.useRef<AMapOverlay[]>([]);
  const polylineRef = React.useRef<AMapOverlay[]>([]);
  const [ready, setReady] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // 坐标提示用绝对定位的 DOM 画（pointer-events: none），
  // 不用 AMap.Text 覆盖物——它会盖在鼠标下面，导致点不到地图。
  const [tipPixel, setTipPixel] = React.useState<{ x: number; y: number } | null>(null);

  const tipActiveRef = React.useRef<boolean>(false);
  tipActiveRef.current = Boolean(tip);
  // 最近一次鼠标像素位置：拾取刚开始、还没移动鼠标时也能先贴着光标显示
  const lastPixelRef = React.useRef<{ x: number; y: number } | null>(null);

  // 事件回调用 ref 承接，地图实例只在挂载时绑定一次
  const clickRef = React.useRef(onClick);
  const moveRef = React.useRef(onMousemove);
  const readyCallbackRef = React.useRef(onReady);
  clickRef.current = onClick;
  moveRef.current = onMousemove;
  readyCallbackRef.current = onReady;

  // 初始视口只在挂载时读取，后续用 fitPoints 控制
  const initialRef = React.useRef({ center, zoom });

  // 初始化地图（仅挂载一次）
  React.useEffect(() => {
    let cancelled = false;
    const { center: initialCenter, zoom: initialZoom } = initialRef.current;

    loadAmap()
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;

        const map = new AMap.Map(containerRef.current, {
          zoom: initialZoom,
          center: [initialCenter[0], initialCenter[1]],
          viewMode: "2D",
          resizeEnable: true,
        });
        mapRef.current = map;
        unregisterRef.current = registerAmapMap(map);

        map.on("click", (event) => {
          clickRef.current?.([event.lnglat.getLng(), event.lnglat.getLat()]);
        });
        map.on("mousemove", (event) => {
          moveRef.current?.([event.lnglat.getLng(), event.lnglat.getLat()]);
          if (event.pixel) {
            lastPixelRef.current = { x: event.pixel.x, y: event.pixel.y };
            if (tipActiveRef.current) setTipPixel({ x: event.pixel.x, y: event.pixel.y });
          }
        });
        // 拖拽/缩放后旧提示的位置就失效了，先清掉
        map.on("mapmove", () => setTipPixel(null));

        setReady(true);
        setError(null);
        readyCallbackRef.current?.();
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "高德地图加载失败";
        setError(message);
        console.error(message);
      });

    return () => {
      cancelled = true;
      unregisterRef.current?.();
      unregisterRef.current = null;
      markerRef.current = [];
      polylineRef.current = [];
      const mapToDestroy = mapRef.current;
      mapRef.current = null;
      // 覆盖物动画未结束时立刻 destroy 会让高德内部读到已清空的 map（getOptions 报错），延后一拍再销毁
      if (mapToDestroy) window.setTimeout(() => mapToDestroy.destroy(), 300);
    };
  }, []);

  // 同步标记点：按签名跳过未变化的更新
  const markerSigRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!ready || !window.AMap || !mapRef.current) return;

    const sig = markers
      .map((m) => `${m.id}:${m.kind}:${m.position[0].toFixed(6)},${m.position[1].toFixed(6)}`)
      .join("|");
    if (markerSigRef.current === sig) return;
    markerSigRef.current = sig;

    const AMap = window.AMap;
    const map = mapRef.current;
    for (const overlay of markerRef.current) map.remove(overlay);
    markerRef.current = markers.map(
      (marker) =>
        new AMap.Marker({
          position: marker.position,
          anchor: "center",
          content: markerContent(marker.kind),
          zIndex: marker.kind === "center" ? 120 : 110,
        }),
    );
    for (const overlay of markerRef.current) map.add(overlay);
  }, [ready, markers]);

  // 同步折线：按签名跳过未变化的更新
  const polylineSigRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!ready || !window.AMap || !mapRef.current) return;

    const sig = polylines
      .map((l) => `${l.id}:${l.color ?? ""}:${l.width ?? ""}:${l.showArrow ?? ""}:${pointsSignature(l.path)}`)
      .join("|");
    if (polylineSigRef.current === sig) return;
    polylineSigRef.current = sig;

    const AMap = window.AMap;
    const map = mapRef.current;
    for (const overlay of polylineRef.current) map.remove(overlay);
    polylineRef.current = polylines.map(
      (line) =>
        new AMap.Polyline({
          path: line.path,
          strokeColor: line.color ?? "#3777FF",
          strokeWeight: line.width ?? 6,
          strokeOpacity: 1,
          isOutline: true,
          outlineColor: "#FFFFFF",
          borderWeight: 2,
          lineJoin: "round",
          lineCap: "round",
          showDir: line.showArrow ?? true,
          zIndex: 90,
        }),
    );
    for (const overlay of polylineRef.current) map.add(overlay);
  }, [ready, polylines]);

  // 提示开/关时同步像素位置：关闭就清掉，打开就贴到最近一次鼠标处
  React.useEffect(() => {
    if (!tip) {
      setTipPixel(null);
      return;
    }
    if (lastPixelRef.current) setTipPixel(lastPixelRef.current);
  }, [tip]);

  // 缩放到点集：只有点集真正变化时才重置视口
  const fitSigRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!ready || !window.AMap || !mapRef.current) return;
    if (!fitPoints || fitPoints.length === 0) return;

    const sig = pointsSignature(fitPoints);
    if (fitSigRef.current === sig) return;
    fitSigRef.current = sig;

    const map = mapRef.current;

    if (fitPoints.length === 1) {
      map.setZoomAndCenter(fitZoom, fitPoints[0], true);
      return;
    }

    const AMap = window.AMap;
    const lngs = fitPoints.map(([lng]) => lng);
    const lats = fitPoints.map(([, lat]) => lat);
    const bounds = new AMap.Bounds([Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]);
    map.setBounds(bounds, false, [80, 80, 80, 80]);
  }, [ready, fitPoints, fitZoom]);

  return (
    <div className={cn("relative h-full w-full", className)}>
      <div ref={containerRef} className="h-full w-full" />
      {tip && tipPixel ? (
        // pointer-events-none：提示只做展示，绝不能挡住鼠标点击地图取点
        <div
          className="border-border bg-background text-foreground pointer-events-none absolute z-20 rounded-md border px-2 py-1 text-xs whitespace-nowrap shadow-sm"
          style={{ left: tipPixel.x + 14, top: tipPixel.y - 14, transform: "translateY(-100%)" }}
        >
          {tip.text}
        </div>
      ) : null}
      {error ? (
        <div className="text-muted-foreground bg-background/85 absolute inset-0 flex items-center justify-center p-6 text-center text-xs">
          {error}
        </div>
      ) : null}
    </div>
  );
}
