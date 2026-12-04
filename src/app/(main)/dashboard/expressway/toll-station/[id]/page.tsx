"use client";

import * as React from "react";

import useSWR from "swr";

import { formatStakeKm } from "@/app/(main)/dashboard/expressway/section/_components/section-node-field";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";

import {
  fetchDistrictName,
  fetchRelatedExpressways,
  fetchTollStation,
  UUID_RE,
} from "./_components/toll-station-detail";

const STATUS_BADGE: Record<number, { label: string; className: string }> = {
  1: {
    label: "通行",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  },
  0: {
    label: "关闭",
    className:
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300",
  },
};

function MetaItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="truncate text-sm">{value}</dd>
    </div>
  );
}

export default function TollStationOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const validId = UUID_RE.test(id);

  const { data: station } = useSWR(validId ? ["expressway_toll_station", id] : null, () => fetchTollStation(id), {
    revalidateOnFocus: false,
  });
  const { data: expressways = [] } = useSWR(
    validId ? ["toll_station_related_expressways", id] : null,
    () => fetchRelatedExpressways(id),
    {
      revalidateOnFocus: false,
    },
  );

  const districtCode = station?.district ?? null;
  const { data: districtName } = useSWR(
    districtCode ? ["toll_station_district", districtCode] : null,
    () => fetchDistrictName(districtCode as string),
    { revalidateOnFocus: false },
  );

  if (!validId) return null;

  const status = station ? STATUS_BADGE[station.open_status ?? -1] : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
        <div className="border-b px-4 py-3">
          <span className="text-sm font-medium">基础信息</span>
        </div>
        {station ? (
          <dl className="grid grid-cols-2 gap-4 px-4 py-4 sm:grid-cols-4">
            <MetaItem label="名称" value={station.name ?? "—"} />
            <MetaItem label="简称" value={station.short_name ?? "—"} />
            <MetaItem
              label="类型"
              value={
                station.station_type === "mainline"
                  ? "主线站"
                  : station.station_type === "province_border"
                    ? "省界站"
                    : "匝道站"
              }
            />
            <MetaItem label="收费方式" value={station.charge_mode === "open" ? "开放式" : "封闭式"} />
            <MetaItem
              label="运营状态"
              value={
                status ? (
                  <Badge variant="outline" className={`rounded-sm font-medium ${status.className}`}>
                    {status.label}
                  </Badge>
                ) : (
                  "—"
                )
              }
            />
            <MetaItem
              label="行政区"
              value={
                districtName ? (
                  <>
                    {districtName}
                    <span className="text-muted-foreground ml-1 font-mono text-[11px]">{districtCode}</span>
                  </>
                ) : (
                  (districtCode ?? "—")
                )
              }
            />
            <MetaItem label="运营商" value={station.operator ?? "—"} />
          </dl>
        ) : (
          <div className="text-muted-foreground flex h-24 items-center justify-center">
            <Spinner className="size-4" />
          </div>
        )}
      </div>

      <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
        <div className="flex items-baseline justify-between border-b px-4 py-3">
          <span className="text-sm font-medium">关联高速</span>
          <span className="text-muted-foreground text-xs">expressway_toll_station_road</span>
        </div>
        {expressways.length === 0 ? (
          <p className="text-muted-foreground px-4 py-6 text-sm">该收费站暂未关联江苏高速。</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground border-b">
                <th className="px-4 py-2 text-left font-medium">高速编号</th>
                <th className="px-4 py-2 text-left font-medium">高速名称</th>
                <th className="px-4 py-2 text-left font-medium">桩号</th>
                <th className="px-4 py-2 text-left font-medium">归属</th>
              </tr>
            </thead>
            <tbody>
              {expressways.map((item) => (
                <tr key={item.expressway_id} className="border-border/60 border-b last:border-b-0">
                  <td className="px-4 py-2.5">
                    <Badge variant="outline" className="rounded-sm font-mono text-[11px]">
                      {item.number ?? "—"}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5">{item.name ?? "—"}</td>
                  <td className="font-mono px-4 py-2.5 tabular-nums">
                    {item.stake_km === null ? "—" : formatStakeKm(item.stake_km)}
                  </td>
                  <td className="px-4 py-2.5">
                    {item.is_primary === 1 ? (
                      <Badge variant="outline" className="rounded-sm">
                        主归属
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">次归属</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
