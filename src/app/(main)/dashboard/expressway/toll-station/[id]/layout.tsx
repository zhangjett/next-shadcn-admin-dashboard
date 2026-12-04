"use client";

import * as React from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "cn";
import { ChevronLeft } from "lucide-react";
import useSWR from "swr";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import { fetchTollStation, type TollStationDetail, UUID_RE } from "./_components/toll-station-detail";

const TABS = [
  { label: "概览", suffix: "" },
  { label: "几何", suffix: "/geometry" },
] as const;

function StationTypeBadge({ type }: { type: string | null }) {
  const config =
    type === "mainline"
      ? {
          label: "主线站",
          className:
            "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300",
        }
      : type === "province_border"
        ? {
            label: "省界站",
            className:
              "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300",
          }
        : {
            label: "匝道站",
            className:
              "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
          };

  return (
    <Badge variant="outline" className={cn("rounded-sm font-medium", config.className)}>
      {config.label}
    </Badge>
  );
}

export default function TollStationLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = React.use(params);
  const pathname = usePathname();
  const base = `/dashboard/expressway/toll-station/${id}`;

  const validId = UUID_RE.test(id);

  const {
    data: station,
    error,
    isLoading,
  } = useSWR<TollStationDetail | null>(validId ? ["expressway_toll_station", id] : null, () => fetchTollStation(id), {
    revalidateOnFocus: false,
  });

  if (!validId || error || (!isLoading && !station)) {
    return (
      <div className="border-border/70 bg-background flex flex-col items-center gap-3 rounded-xl border p-10 text-center">
        <p className="text-sm font-medium">未找到该收费站</p>
        <p className="text-muted-foreground text-sm">
          {error instanceof Error ? error.message : "这个 ID 在 expressway_toll_station 表里不存在。"}
        </p>
        <Button variant="outline" asChild>
          <Link href="/dashboard/expressway/toll-station">返回收费站列表</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <Link
          href="/dashboard/expressway/toll-station"
          className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-sm transition-colors"
        >
          <ChevronLeft className="size-3.5" />
          收费站
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className={cn("text-3xl leading-none font-normal tracking-tight", isLoading && "text-muted-foreground")}>
            {isLoading ? "加载中…" : (station?.name ?? "未命名收费站")}
          </h1>
          {station?.station_type ? <StationTypeBadge type={station.station_type} /> : null}
          {station?.short_name && station.short_name !== station.name ? (
            <span className="text-muted-foreground text-sm">{station.short_name}</span>
          ) : null}
        </div>
      </div>

      <nav className="border-border/70 -mb-px flex items-center gap-6 border-b">
        {TABS.map((tab) => {
          const href = `${base}${tab.suffix}`;
          // 概览要精确匹配，避免子页面也高亮它
          const active = tab.suffix === "" ? pathname === base : pathname.startsWith(href);

          return (
            <Link
              key={tab.label}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "border-b-2 px-1 pb-2.5 text-sm transition-colors",
                active
                  ? "border-primary text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
        {isLoading ? <Spinner className="text-muted-foreground size-3.5" /> : null}
      </nav>

      {children}
    </div>
  );
}
