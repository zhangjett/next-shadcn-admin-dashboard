"use client";

import Link from "next/link";

import type { ColumnDef } from "@tanstack/react-table";
import { Copy, MapPin, MoreHorizontal, PencilLine } from "lucide-react";

import { formatStakeKm } from "@/app/(main)/dashboard/expressway/section/_components/section-node-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { copyToClipboard } from "@/lib/clipboard";
import type { DataTableFeatures } from "@/lib/data-table-features";
import type { TollStationRow } from "@/types/expressway";

type Props = {
  onEdit: (row: TollStationRow) => void;
};

/** 江苏行政区划代码 → 名称，用于列表展示 */
const JIANGSU_DISTRICT_NAMES: Record<string, string> = {
  "320100": "南京市",
  "320200": "无锡市",
  "320300": "徐州市",
  "320400": "常州市",
  "320500": "苏州市",
  "320600": "南通市",
  "320700": "连云港市",
  "320800": "淮安市",
  "320900": "盐城市",
  "321000": "扬州市",
  "321100": "镇江市",
  "321200": "泰州市",
  "321300": "宿迁市",
};

function StatusBadge({ status }: { status: number | null }) {
  if (status === 1) {
    return (
      <Badge
        variant="outline"
        className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 rounded-sm font-medium"
      >
        通行
      </Badge>
    );
  }
  if (status === 0) {
    return (
      <Badge
        variant="outline"
        className="border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 rounded-sm font-medium"
      >
        关闭
      </Badge>
    );
  }
  return <span className="text-muted-foreground text-sm">{status ?? "—"}</span>;
}

/** 三类几何设置状态的小徽标：已设置绿色，未设置灰色 */
function GeometryPip({ label, set }: { label: string; set: boolean }) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[11px] leading-none font-medium",
        set
          ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
          : "text-muted-foreground border-border bg-muted/50 dark:bg-muted/20",
      ].join(" ")}
    >
      <span className={["mr-1 size-1.5 rounded-full", set ? "bg-emerald-500" : "bg-muted-foreground/40"].join(" ")} />
      {label}
    </span>
  );
}

export function createTollStationColumns({ onEdit }: Props): ColumnDef<DataTableFeatures, TollStationRow>[] {
  return [
    {
      // 隐藏列，只用来承接搜索关键词，跨名称、简称和所属高速匹配
      id: "search",
      accessorFn: (row) =>
        `${row.name ?? ""} ${row.short_name ?? ""} ${row.expressway_number ?? ""} ${row.expressway_name ?? ""}`,
      filterFn: "includesString",
      enableHiding: false,
      enableGrouping: false,
      enableSorting: false,
    },
    {
      // 隐藏列，按高速公路分组时使用；值为 expressway_id，空串代表未关联
      id: "expressway",
      accessorFn: (row) => row.expressway_id ?? "",
      enableHiding: false,
      enableGrouping: true,
      enableSorting: false,
    },
    {
      id: "name",
      accessorFn: (row) => row.name ?? "",
      header: "名称 / 简称",
      enableGrouping: false,
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{row.original.name ?? "未命名"}</span>
          <span className="text-muted-foreground truncate text-[11px]">{row.original.short_name ?? "—"}</span>
        </div>
      ),
    },
    {
      id: "station_type",
      accessorFn: (row) => row.station_type ?? "",
      header: "类型",
      enableGrouping: false,
      cell: ({ row }) => <span className="truncate">{row.original.station_type ?? "—"}</span>,
    },
    {
      id: "charge_mode",
      accessorFn: (row) => row.charge_mode ?? "",
      header: "收费方式",
      enableGrouping: false,
      cell: ({ row }) => <span className="truncate">{row.original.charge_mode ?? "—"}</span>,
    },
    {
      id: "open_status",
      accessorFn: (row) => String(row.open_status ?? ""),
      header: "状态",
      enableGrouping: false,
      filterFn: (row, _columnId, value) => {
        if (value === "open") return row.original.open_status === 1;
        if (value === "closed") return row.original.open_status === 0;
        return true;
      },
      cell: ({ row }) => <StatusBadge status={row.original.open_status} />,
    },
    {
      id: "stake_km",
      accessorFn: (row) => row.stake_km ?? Number.POSITIVE_INFINITY,
      header: "桩号",
      enableGrouping: false,
      cell: ({ row }) =>
        row.original.stake_km === null ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span className="font-mono text-[12px] tabular-nums">{formatStakeKm(row.original.stake_km)}</span>
        ),
    },
    {
      id: "district",
      accessorFn: (row) => row.district ?? "",
      header: "行政区",
      enableGrouping: false,
      cell: ({ row }) => {
        const code = row.original.district;
        const name = code ? JIANGSU_DISTRICT_NAMES[code] : null;
        return (
          <span className="truncate text-sm">
            {name ?? code ?? "—"}
            {name ? <span className="text-muted-foreground ml-1 text-[11px]">{code}</span> : null}
          </span>
        );
      },
    },
    {
      id: "geometry",
      accessorFn: (row) =>
        [row.has_center_geometry && "中心", row.has_down_geometry && "下行", row.has_up_geometry && "上行"]
          .filter(Boolean)
          .join(" "),
      header: "几何",
      enableGrouping: false,
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1">
          <GeometryPip label="中心点" set={row.original.has_center_geometry} />
          <GeometryPip label="下行" set={row.original.has_down_geometry} />
          <GeometryPip label="上行" set={row.original.has_up_geometry} />
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <span className="flex w-full justify-end">操作</span>,
      enableGrouping: false,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="行操作" data-avoid-row-click="true">
              <MoreHorizontal data-icon="inline-start" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onClick={() => onEdit(row.original)} data-avoid-row-click="true">
              <PencilLine data-icon="inline-start" />
              编辑
            </DropdownMenuItem>
            <DropdownMenuItem asChild data-avoid-row-click="true">
              <Link href={`/dashboard/expressway/toll-station/${row.original.id}/geometry`}>
                <MapPin data-icon="inline-start" />
                几何
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => copyToClipboard(row.original.id)} data-avoid-row-click="true">
              <Copy data-icon="inline-start" />
              复制 ID
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];
}
