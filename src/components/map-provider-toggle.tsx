"use client";

import { cn } from "cn";

import type { MapProvider } from "@/lib/map-provider";

const OPTIONS: { value: MapProvider; label: string }[] = [
  { value: "amap", label: "高德地图" },
  { value: "tencent", label: "腾讯地图" },
];

/** 底图切换：高德 / 腾讯 两段式 */
export function MapProviderToggle({
  value,
  onChange,
  className,
}: {
  value: MapProvider;
  onChange: (value: MapProvider) => void;
  className?: string;
}) {
  return (
    <div className={cn("border-border/70 bg-muted/40 inline-flex items-center rounded-lg border p-0.5", className)}>
      {OPTIONS.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
