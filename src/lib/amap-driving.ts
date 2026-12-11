import { type AMapDrivingResult, type AMapNamespace, getActiveAmapMap, loadAmap } from "./amap";

/** 把 "lat,lng" 转成数字对，非法值抛错 */
function parseLatLng(value: string): { lat: number; lng: number } {
  const [latStr, lngStr] = value.split(",");
  const lat = Number(latStr);
  const lng = Number(lngStr);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new Error(`坐标格式不正确：${value}`);
  }

  return { lat, lng };
}

/** 按需加载 AMap.Driving 插件（不在地图基础 SDK 里） */
function loadDrivingPlugin(AMap: AMapNamespace): Promise<void> {
  if (AMap.Driving) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("高德路线规划插件加载超时")), 15_000);

    try {
      AMap.plugin("AMap.Driving", () => {
        window.clearTimeout(timer);
        if (AMap.Driving) resolve();
        else reject(new Error("高德路线规划插件加载完成，但未找到 AMap.Driving"));
      });
    } catch (pluginError) {
      window.clearTimeout(timer);
      reject(pluginError instanceof Error ? pluginError : new Error("高德路线规划插件加载失败"));
    }
  });
}

/**
 * 高德驾车路线规划，返回 [lat, lng] 序列（GCJ02）。
 * 与腾讯那条链路返回结构保持一致，便于上层直接复用。
 */
export async function fetchAmapDrivingRoute(origin: string, destination: string): Promise<[number, number][]> {
  const AMap = await loadAmap();
  await loadDrivingPlugin(AMap);

  if (!AMap.Driving) throw new Error("高德路线规划插件不可用");

  const from = parseLatLng(origin);
  const to = parseLatLng(destination);

  // 挂一张当前存活的地图：不挂地图时插件会拿到上一次已销毁的实例，报 getOptions 错误
  const driving = new AMap.Driving({ policy: 0, hideMarkers: true, map: getActiveAmapMap() });

  let result: AMapDrivingResult;
  try {
    result = await new Promise<AMapDrivingResult>((resolve, reject) => {
      driving.search(new AMap.LngLat(from.lng, from.lat), new AMap.LngLat(to.lng, to.lat), (status, res) => {
        if (status === "complete" && res.routes?.[0]?.steps?.length) {
          resolve(res);
          return;
        }

        const info = res?.info ? `${res.info}（${status}）` : status;
        reject(new Error(`高德路线规划失败：${info}`));
      });
    });
  } finally {
    // 插件自身画的线清掉，地图上只留 AmapCanvas 按结果画的折线
    try {
      driving.clear();
    } catch {
      // 地图可能刚好被关闭，清理失败不影响取到的坐标
    }
  }

  const path: [number, number][] = [];
  for (const step of result.routes?.[0]?.steps ?? []) {
    for (const point of step.path ?? []) {
      path.push([point.lat, point.lng]);
    }
  }

  if (path.length === 0) throw new Error("高德未返回路线坐标");

  return path;
}
