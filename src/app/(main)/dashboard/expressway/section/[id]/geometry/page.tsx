import type { Metadata } from "next";

import { SectionGeometry } from "../_components/section-geometry";

export const metadata: Metadata = {
  title: "路段几何 | 高速公路数据",
  description: "查看与编辑路段线型几何（road_geometry），支持地图路线规划重新采集。",
};

export default async function GeometryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return <SectionGeometry sectionId={id} />;
}
