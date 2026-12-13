"use client";

import * as React from "react";

export type MapProvider = "tencent" | "amap";

export const MAP_PROVIDER_STORAGE_KEY = "expressway.mapProvider";
/** 互通模块单独记住自己的选择，首次进入默认高德，不受收费站那边旧选择影响 */
export const INTERCHANGE_MAP_PROVIDER_STORAGE_KEY = "expressway.interchange.mapProvider";
/** 路段模块单独记住自己的选择，首次进入默认高德，与收费站/互通互不干扰 */
export const SECTION_MAP_PROVIDER_STORAGE_KEY = "expressway.section.mapProvider";
/** 路网地图模块单独记住自己的选择，首次进入默认高德，与其他模块互不干扰 */
export const NETWORK_MAP_PROVIDER_STORAGE_KEY = "expressway.network.mapProvider";

type ProviderScope = {
  storageKey: string;
  fallback: MapProvider;
  read: () => MapProvider;
  write: (provider: MapProvider) => void;
  subscribe: (onChange: () => void) => () => void;
};

function createScope(storageKey: string, fallback: MapProvider): ProviderScope {
  const eventName = `${storageKey}:change`;

  function read(): MapProvider {
    if (typeof window === "undefined") return fallback;
    const saved = window.localStorage.getItem(storageKey);
    if (saved === "tencent" || saved === "amap") return saved;
    return fallback;
  }

  function write(provider: MapProvider): void {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(storageKey, provider);
    // 通知同页面的其它 hook 实例（例如采集弹窗）一起切换
    window.dispatchEvent(new CustomEvent<MapProvider>(eventName, { detail: provider }));
  }

  function subscribe(onChange: () => void): () => void {
    window.addEventListener(eventName, onChange);
    // 多标签页之间也同步
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(eventName, onChange);
      window.removeEventListener("storage", onChange);
    };
  }

  return { storageKey, fallback, read, write, subscribe };
}

const stationScope = createScope(MAP_PROVIDER_STORAGE_KEY, "amap");
const interchangeScope = createScope(INTERCHANGE_MAP_PROVIDER_STORAGE_KEY, "amap");
const sectionScope = createScope(SECTION_MAP_PROVIDER_STORAGE_KEY, "amap");
const networkScope = createScope(NETWORK_MAP_PROVIDER_STORAGE_KEY, "amap");

/**
 * 读取/切换底图。用 useSyncExternalStore 而不是「首帧固定值 + effect 同步」：
 * SSR / hydration 用默认值，水合后立刻读 localStorage，既不会 hydration 警告，
 * 也不会先闪一帧默认底图。同页多个实例通过事件保持同步。
 */
function useScopedMapProvider(scope: ProviderScope): [MapProvider, (provider: MapProvider) => void] {
  const provider = React.useSyncExternalStore(scope.subscribe, scope.read, () => scope.fallback);
  const setProvider = React.useCallback(
    (next: MapProvider) => {
      scope.write(next);
    },
    [scope],
  );
  return [provider, setProvider];
}

/** 收费站几何页 */
export function useMapProvider(): [MapProvider, (provider: MapProvider) => void] {
  return useScopedMapProvider(stationScope);
}

/** 互通几何页：独立记忆、默认高德 */
export function useInterchangeMapProvider(): [MapProvider, (provider: MapProvider) => void] {
  return useScopedMapProvider(interchangeScope);
}

/** 路段几何页：独立记忆、默认高德 */
export function useSectionMapProvider(): [MapProvider, (provider: MapProvider) => void] {
  return useScopedMapProvider(sectionScope);
}

/** 路网地图页：独立记忆、默认高德 */
export function useNetworkMapProvider(): [MapProvider, (provider: MapProvider) => void] {
  return useScopedMapProvider(networkScope);
}

export const readMapProvider = stationScope.read;
export const writeMapProvider = stationScope.write;
