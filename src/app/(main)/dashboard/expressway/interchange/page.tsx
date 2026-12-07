import type { Metadata } from "next";

import { InterchangeView } from "./_components/interchange-view";

export const metadata: Metadata = {
  title: "互通 | 高速公路数据",
  description: "查看高速公路互通与枢纽节点，以及每个互通关联的高速线路与桩号。",
  alternates: { canonical: "/dashboard/expressway/interchange" },
};

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-none font-normal tracking-tight">互通</h1>
        <p className="text-muted-foreground text-sm">
          高速公路互通与枢纽节点主数据，来自 expressway_interchange 表，当前仅展示江苏省（行政区划代码 32 开头）。可在
          「关联关系」中查看每个互通连接了哪些高速，或切到「分组表格」按高速/类型/行政区浏览。
        </p>
      </div>
      <InterchangeView />
    </div>
  );
}
