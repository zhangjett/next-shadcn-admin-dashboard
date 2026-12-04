import type { Metadata } from "next";

import { TollStationGeometry } from "../_components/toll-station-geometry";

export const metadata: Metadata = {
  title: "收费站几何 | 高速公路数据",
  description: "编辑收费站几何信息：中心点、下行广场段与上行广场段。",
};

export default async function GeometryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return <TollStationGeometry stationId={id} />;
}
