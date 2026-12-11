/**
 * 高德地图 JSAPI 2.0 的最小类型声明与加载器。
 *
 * 项目里腾讯地图用 tlbs-map-react 自带脚本注入；高德这边没有类型包，
 * 这里手写用到的少量类型（Map / Marker / Polyline / Text / Bounds），
 * 并提供单例加载函数，避免多个地图实例重复插 script。
 */

export type LngLatTuple = [number, number];

/** 事件与 Driving 结果里的坐标对象 */
export type AMapLngLat = AMapPoint;

export interface AMapPixel {
  x: number;
  y: number;
}

export interface AMapEvent {
  lnglat: AMapLngLat;
  /** 鼠标事件才有：屏幕像素坐标 */
  pixel?: AMapPixel;
}

export interface AMapOverlay {
  setMap(map: AMapMapInstance | null): void;
}

export type AMapBounds = unknown;

export interface AMapMapInstance {
  on(event: "click" | "mousemove" | "mapmove", handler: (event: AMapEvent) => void): void;
  off(event: "click" | "mousemove" | "mapmove", handler?: (event: AMapEvent) => void): void;
  add(overlay: AMapOverlay | AMapOverlay[]): void;
  remove(overlay: AMapOverlay | AMapOverlay[]): void;
  destroy(): void;
  setZoomAndCenter(zoom: number, center: LngLatTuple, immediately?: boolean): void;
  setBounds(bounds: AMapBounds, immediately?: boolean, avoid?: number[]): void;
}

export interface AMapMarkerOptions {
  position: LngLatTuple;
  anchor?: string;
  content?: string;
  zIndex?: number;
}

export interface AMapPolylineOptions {
  path: LngLatTuple[];
  strokeColor?: string;
  strokeWeight?: number;
  strokeOpacity?: number;
  isOutline?: boolean;
  outlineColor?: string;
  borderWeight?: number;
  showDir?: boolean;
  lineJoin?: "round" | "miter" | "bevel";
  lineCap?: "butt" | "round" | "square";
  zIndex?: number;
}

export interface AMapTextOptions {
  text: string;
  position: LngLatTuple;
  anchor?: string;
  style?: Record<string, string>;
  zIndex?: number;
}

export interface AMapMapOptions {
  zoom?: number;
  center?: LngLatTuple;
  viewMode?: "2D" | "3D";
  resizeEnable?: boolean;
}

/** AMap.LngLat 实例：既有 getter 也有直接属性 */
export interface AMapPoint {
  lng: number;
  lat: number;
  getLng(): number;
  getLat(): number;
}

export interface AMapDrivingStep {
  path: AMapPoint[];
}

export interface AMapDrivingResult {
  info?: string;
  routes?: { steps: AMapDrivingStep[] }[];
}

export type AMapDrivingStatus = "complete" | "error" | "no_data";

export interface AMapDrivingInstance {
  search(
    origin: AMapPoint,
    destination: AMapPoint,
    callback: (status: AMapDrivingStatus, result: AMapDrivingResult) => void,
  ): void;
  /** 清掉插件自己画在地图上的结果，只保留我们自己画的折线 */
  clear(): void;
}

export interface AMapDrivingOptions {
  /** 0 速度优先、1 费用优先、2 距离优先… */
  policy?: number;
  /** 只取结果，不往地图上画起终点标记与路线 */
  hideMarkers?: boolean;
  map?: AMapMapInstance | null;
}

export interface AMapNamespace {
  Map: new (container: HTMLElement | string, options?: AMapMapOptions) => AMapMapInstance;
  Marker: new (options: AMapMarkerOptions) => AMapOverlay;
  Polyline: new (options: AMapPolylineOptions) => AMapOverlay;
  Text: new (options: AMapTextOptions) => AMapOverlay;
  Bounds: new (southWest: LngLatTuple, northEast: LngLatTuple) => AMapBounds;
  LngLat: new (lng: number, lat: number) => AMapPoint;
  /** 按需加载插件，例如 AMap.Driving（驾车路线规划） */
  plugin(names: string | string[], callback: () => void): void;
  /** 只有插件加载完成后才存在 */
  Driving?: new (
    options?: AMapDrivingOptions,
  ) => AMapDrivingInstance;
}

/** 当前存活的高德地图实例；驾车插件要挂一张活着的地图，否则会拿到已销毁的实例 */
const liveMaps = new Set<AMapMapInstance>();

export function registerAmapMap(map: AMapMapInstance): () => void {
  liveMaps.add(map);
  return () => {
    liveMaps.delete(map);
  };
}

export function getActiveAmapMap(): AMapMapInstance | null {
  const maps = [...liveMaps];
  return maps[maps.length - 1] ?? null;
}

let loadPromise: Promise<AMapNamespace> | null = null;

/** 加载高德 JSAPI 2.0，多次调用只插一次 script。 */
export function loadAmap(): Promise<AMapNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("高德地图只能在浏览器中加载"));
  }

  if (window.AMap) return Promise.resolve(window.AMap);
  if (loadPromise !== null) return loadPromise;

  const key = process.env.NEXT_PUBLIC_AMAP_KEY ?? "";
  const securityJsCode = process.env.NEXT_PUBLIC_AMAP_SECURITY_CODE ?? "";

  if (!key) {
    return Promise.reject(new Error("未配置 NEXT_PUBLIC_AMAP_KEY，无法加载高德地图"));
  }

  // 2.0 的 JSAPI 需要在脚本加载前注入安全密钥
  if (securityJsCode) {
    window._AMapSecurityConfig = { securityJsCode };
  }

  loadPromise = new Promise<AMapNamespace>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`;
    script.async = true;
    script.onload = () => {
      if (window.AMap) {
        resolve(window.AMap);
      } else {
        reject(new Error("高德地图脚本加载完成，但未找到 AMap 命名空间"));
      }
    };
    script.onerror = () => {
      reject(new Error("高德地图脚本加载失败，请检查 Key、安全密钥与网络"));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}
