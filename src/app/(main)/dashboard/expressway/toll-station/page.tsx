import type { Metadata } from "next";

import { TollStationTable } from "./_components/toll-station-table";

export const metadata: Metadata = {
  title: "收费站 | 高速公路数据",
  description: "查询江苏省高速公路收费站，支持按高速分组、按状态与类型筛选，并可编辑收费站基础信息及桩号。",
  alternates: { canonical: "/dashboard/expressway/toll-station" },
};

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-none font-normal tracking-tight">收费站</h1>
        <p className="text-muted-foreground text-sm">
          江苏高速公路收费站主数据，来自 expressway_toll_station，通过 expressway_toll_station_road
          关联省内高速后按高速分组展示。
        </p>
      </div>
      <TollStationTable />
    </div>
  );
}
