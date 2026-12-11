import { createClient } from "@/lib/supabase/client";
import type {
  CreateInterchangeGeometryInput,
  DistrictOption,
  ExpresswayNodeKind,
  ExpresswayNodeOption,
  ExpresswayOption,
  InterchangeCreateInput,
  InterchangeLinkInput,
  InterchangeUpdateInput,
  JiangsuNetwork,
  NetworkSection,
  RoutePoint,
  SectionCreateInput,
  SectionRow,
  SectionUpdateInput,
  TollStationCreateInput,
  TollStationGroup,
  TollStationRow,
  TollStationUpdateInput,
} from "@/types/expressway";

/** 互通中心点：从 geometry 表 type=1 读取（主表 lat/lng/crs 已删除，中心点几何为唯一来源） */
export type InterchangeCenter = { lat: number; lng: number };

/** 互通中心点 map：interchange_id -> { lat, lng }，分页拉全避免 1000 条上限 */
export async function fetchInterchangeCenters(): Promise<Record<string, InterchangeCenter>> {
  const supabase = createClient();
  const centers: Record<string, InterchangeCenter> = {};
  const pageSize = 1000;
  let from = 0;
  let done = false;

  while (!done) {
    const { data, error } = await supabase
      .from("expressway_interchange_geometry")
      .select("interchange_id, geometry")
      .eq("type", 1)
      .order("interchange_id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const batch = (data ?? []) as {
      interchange_id: string;
      geometry: { coordinates?: unknown } | null;
    }[];

    for (const row of batch) {
      const coordinates = row.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) continue;
      const [lng, lat] = coordinates as [unknown, unknown];
      if (typeof lng === "number" && typeof lat === "number") {
        centers[row.interchange_id] = { lat, lng };
      }
    }

    done = batch.length < pageSize;
    from += pageSize;
  }

  return centers;
}

/** 江苏行政区划码前缀（收费站 district 是 6 位行政区码） */
const JIANGSU_DISTRICT_PREFIX = "32";

/**
 * 互通关联高速上的江苏收费站，按高速分组，供新建匝道几何时二级筛选起终点。
 * 第一级是互通关联的高速，第二级是该高速上的江苏收费站。
 * 只按 district 前缀筛江苏，不按桩号过滤——桩号数据不全，按距离筛会漏站。
 */
export async function fetchInterchangeTollStationGroups(interchangeId: string): Promise<TollStationGroup[]> {
  const supabase = createClient();

  const { data: links, error: linkError } = await supabase
    .from("expressway_interchange_road")
    .select("expressway_id")
    .eq("interchange_id", interchangeId);

  if (linkError) throw linkError;

  const expresswayIds = [...new Set((links ?? []).map((row) => row.expressway_id).filter(Boolean))] as string[];
  if (expresswayIds.length === 0) return [];

  const [expresswayResult, roadResult] = await Promise.all([
    supabase.from("expressway").select("id, number, name").in("id", expresswayIds),
    supabase
      .from("expressway_toll_station_road")
      .select("station_id, expressway_id")
      .in("expressway_id", expresswayIds),
  ]);

  if (expresswayResult.error) throw expresswayResult.error;
  if (roadResult.error) throw roadResult.error;

  const roadRows = (roadResult.data ?? []) as { station_id: string; expressway_id: string }[];
  const stationIds = [...new Set(roadRows.map((row) => row.station_id).filter(Boolean))] as string[];
  if (stationIds.length === 0) return [];

  const { data: stations, error: stationError } = await supabase
    .from("expressway_toll_station")
    .select("id, name, short_name")
    .in("id", stationIds)
    .like("district", `${JIANGSU_DISTRICT_PREFIX}%`);

  if (stationError) throw stationError;

  const stationById = new Map((stations ?? []).map((row) => [row.id, row]));

  const groups = new Map<string, TollStationGroup>();
  for (const row of (expresswayResult.data ?? []) as {
    id: string;
    number: string | null;
    name: string | null;
  }[]) {
    groups.set(row.id, {
      expressway_id: row.id,
      expressway_number: row.number,
      expressway_name: row.name,
      stations: [],
    });
  }

  // 同一收费站可能挂多条高速，各自归入对应分组（互不重复）
  const added = new Map<string, Set<string>>();
  for (const row of roadRows) {
    const station = stationById.get(row.station_id);
    const group = groups.get(row.expressway_id);
    if (!station || !group) continue;

    const seen = added.get(row.expressway_id) ?? new Set<string>();
    if (seen.has(row.station_id)) continue;
    seen.add(row.station_id);
    added.set(row.expressway_id, seen);

    group.stations.push({ id: station.id, name: station.name, short_name: station.short_name });
  }

  return [...groups.values()]
    .filter((group) => group.stations.length > 0)
    .map((group) => ({
      ...group,
      stations: group.stations.sort((a, b) =>
        (a.short_name ?? a.name ?? "").localeCompare(b.short_name ?? b.name ?? ""),
      ),
    }))
    .sort((a, b) => (a.expressway_number ?? "").localeCompare(b.expressway_number ?? ""));
}

/**
 * 互通匝道折线：geometry 表 type=2 的 LineString，按 interchange_id 归组。
 * type=1 是中心点 Point，不能当折线渲染；这里只收坐标点 ≥ 2 的 LineString。
 * 分页拉全避免 1000 条上限。
 */
export async function fetchInterchangeRamps(): Promise<Record<string, RoutePoint[][]>> {
  const supabase = createClient();
  const ramps: Record<string, RoutePoint[][]> = {};
  const pageSize = 1000;
  let from = 0;
  let done = false;

  while (!done) {
    const { data, error } = await supabase
      .from("expressway_interchange_geometry")
      .select("interchange_id, geometry")
      .eq("type", 2)
      .order("interchange_id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const batch = (data ?? []) as {
      interchange_id: string;
      geometry: { type?: string; coordinates?: unknown } | null;
    }[];

    for (const row of batch) {
      const geometry = row.geometry;
      if (geometry?.type !== "LineString" || !Array.isArray(geometry.coordinates)) continue;
      const points = geometry.coordinates.filter((point): point is RoutePoint => {
        if (!Array.isArray(point) || point.length < 2) return false;
        return typeof point[0] === "number" && typeof point[1] === "number";
      });
      if (points.length < 2) continue;
      const list = ramps[row.interchange_id] ?? [];
      list.push(points);
      ramps[row.interchange_id] = list;
    }

    done = batch.length < pageSize;
    from += pageSize;
  }

  return ramps;
}

/** 只返回该互通关联的高速，供新建匝道几何时选择线路 */
export async function fetchInterchangeExpresswayOptions(interchangeId: string): Promise<ExpresswayOption[]> {
  const { data, error } = await createClient()
    .from("expressway_interchange_road")
    .select("expressway:expressway(id, number, abbreviated_name, name, district)")
    .eq("interchange_id", interchangeId);

  if (error) throw error;

  const rows = (data ?? []) as unknown as { expressway: ExpresswayOption | null }[];

  return rows
    .map((row) => row.expressway)
    .filter((item): item is ExpresswayOption => item !== null)
    .sort((a, b) => (a.number ?? a.abbreviated_name ?? "").localeCompare(b.number ?? b.abbreviated_name ?? ""));
}

export async function createInterchangeGeometry({
  interchangeId,
  routeCode,
  route,
}: CreateInterchangeGeometryInput): Promise<void> {
  const { error } = await createClient().rpc("create_interchange_geometry", {
    p_interchange_id: interchangeId,
    p_route_code: routeCode,
    p_geojson: {
      type: "LineString",
      // GeoJSON 坐标顺序固定为 [lng, lat]，SRID 4326 在 RPC 内指定
      coordinates: route.map(([lat, lng]) => [lng, lat]),
    },
  });

  if (error) throw error;
}

/**
 * 删除一条互通几何（type=1 中心点或 type=2 匝道折线）。
 * 用 return=representation 校验实际删除行数：RLS 拦截时 PostgREST 返回空数组且不报错，
 * 不校验会「看起来成功、实际没删」。
 */
export async function deleteInterchangeGeometry(id: string): Promise<void> {
  const { data, error } = await createClient()
    .from("expressway_interchange_geometry")
    .delete()
    .eq("id", id)
    .select("id");

  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("删除失败：没有权限或记录已被删除，请刷新后重试");
  }
}

/** 互通编码与现库格式保持一致：IC- + 8 位十六进制 */
function generateInterchangeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `IC-${hex}`;
}

/** 互通本体写库字段（不含 geom 与坐标，geom 为生成列；坐标不在表单维护，编辑时不覆盖原值） */
function interchangeBaseColumns({ nodeName, nodeCode, interType, district }: Omit<InterchangeCreateInput, "links">) {
  return {
    node_name: nodeName,
    node_code: nodeCode?.trim() || generateInterchangeCode(),
    inter_type: interType?.trim() || null,
    district: district?.trim() || null,
  };
}

/** 新建互通：先写本体，再批量写高速关联，关联失败时回滚本体 */
export async function createInterchange({ links, ...base }: InterchangeCreateInput): Promise<void> {
  const supabase = createClient();

  const { data: created, error } = await supabase
    .from("expressway_interchange")
    .insert(interchangeBaseColumns(base))
    .select("id")
    .single();

  if (error) throw error;

  const id = (created as { id: string }).id;

  if (links.length === 0) return;

  const linkError = await insertInterchangeLinks(supabase, id, links);

  if (linkError) {
    await supabase.from("expressway_interchange").delete().eq("id", id);
    throw linkError;
  }
}

async function insertInterchangeLinks(
  supabase: ReturnType<typeof createClient>,
  interchangeId: string,
  links: InterchangeLinkInput[],
): Promise<Error | null> {
  const { error } = await supabase.from("expressway_interchange_road").insert(
    links.map((link) => ({
      interchange_id: interchangeId,
      expressway_id: link.expresswayId,
      stake_km: link.stakeKm,
      link_role: link.linkRole,
    })),
  );

  return error;
}

/**
 * 编辑互通：PATCH 本体 + 关联 diff 同步。
 * 关联按 expressway_id 对比：仍在且值没变 → 跳过；新增 → INSERT；移除 → DELETE；桩号/方式变了 → PATCH。
 * RLS 拦截时更新 0 行，需要显式报错。
 */
export async function updateInterchange({ id, links, ...base }: InterchangeUpdateInput): Promise<void> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("expressway_interchange")
    .update(interchangeBaseColumns(base))
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("互通不存在或没有编辑权限");

  const { data: current, error: fetchError } = await supabase
    .from("expressway_interchange_road")
    .select("expressway_id, stake_km, link_role")
    .eq("interchange_id", id);

  if (fetchError) throw fetchError;

  const currentRows = (current ?? []) as { expressway_id: string; stake_km: number | null; link_role: string | null }[];
  const nextByExpressway = new Map(links.map((link) => [link.expresswayId, link]));
  const nextIds = new Set(nextByExpressway.keys());

  // 移除的关联
  const removedIds = currentRows.filter((row) => !nextIds.has(row.expressway_id)).map((row) => row.expressway_id);

  if (removedIds.length > 0) {
    const { error: deleteError } = await supabase
      .from("expressway_interchange_road")
      .delete()
      .eq("interchange_id", id)
      .in("expressway_id", removedIds);

    if (deleteError) throw deleteError;
  }

  for (const row of currentRows) {
    const next = nextByExpressway.get(row.expressway_id);

    if (!next) continue;

    if (next.stakeKm === row.stake_km && next.linkRole === row.link_role) continue;

    const { error: patchError } = await supabase
      .from("expressway_interchange_road")
      .update({ stake_km: next.stakeKm, link_role: next.linkRole })
      .eq("interchange_id", id)
      .eq("expressway_id", row.expressway_id);

    if (patchError) throw patchError;
  }

  // 新增的关联
  const added = links.filter((link) => !currentRows.some((row) => row.expressway_id === link.expresswayId));

  if (added.length > 0) {
    const insertError = await insertInterchangeLinks(supabase, id, added);
    if (insertError) throw insertError;
  }
}
/** 江苏省级行政区划代码，高速的 district 数组里含它即视为江苏高速 */
const JIANGSU_CODE = "320000";
/** 互通 district 为单个行政区代码，32 开头即江苏 */
const JIANGSU_PREFIX = "32";
/** uuid 每批数量，避免 in 查询把 URL 撑爆 */
const SECTION_BATCH_SIZE = 80;

type ExpresswayMeta = { number: string | null; name: string | null };

type NetworkSectionQueryRow = {
  id: string;
  start_location: string | null;
  end_location: string | null;
  direction: string | null;
  section_type: string | null;
  road_geometry: { type?: string; coordinates?: RoutePoint[] } | null;
};

type SectionListQueryRow = {
  id: string;
  start_location: string | null;
  end_location: string | null;
  direction: string | null;
  section_type: string | null;
  entrance_ramp_status: number | null;
  exit_ramp_status: number | null;
  start_station_id: string | null;
  start_interchange_id: string | null;
  end_station_id: string | null;
  end_interchange_id: string | null;
  road_geometry: { coordinates?: unknown[] } | null;
};

/** road_geometry 有值且至少有 2 个坐标点才算有几何 */
function hasSectionGeometry(row: SectionListQueryRow): boolean {
  return Array.isArray(row.road_geometry?.coordinates) && (row.road_geometry?.coordinates?.length ?? 0) >= 2;
}

function chunkItems<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

/** 江苏高速 id → 编号/名称，以及 section → 所属江苏高速 id 的映射 */
async function fetchJiangsuExpresswayLinks(): Promise<{
  meta: Map<string, ExpresswayMeta>;
  expresswayIdsBySection: Map<string, string[]>;
}> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("expressway")
    .select("id, number, name")
    .contains("district", [JIANGSU_CODE]);

  if (error) throw error;

  const expressways = (data ?? []) as { id: string; number: string | null; name: string | null }[];
  const meta = new Map(expressways.map((item) => [item.id, { number: item.number, name: item.name }]));
  const expresswayIdsBySection = new Map<string, string[]>();

  if (expressways.length === 0) return { meta, expresswayIdsBySection };

  const { data: links, error: linkError } = await supabase
    .from("expressway_section_road")
    .select("section_id, expressway_id")
    .in(
      "expressway_id",
      expressways.map((item) => item.id),
    );

  if (linkError) throw linkError;

  for (const link of (links ?? []) as { section_id: string; expressway_id: string }[]) {
    const ids = expresswayIdsBySection.get(link.section_id) ?? [];
    if (!ids.includes(link.expressway_id)) ids.push(link.expressway_id);
    expresswayIdsBySection.set(link.section_id, ids);
  }

  return { meta, expresswayIdsBySection };
}

/** uuid 数量多时 URL 会超长，按批并发查 section */
async function fetchSectionsInBatches<Row>(ids: string[], columns: string): Promise<Row[]> {
  const supabase = createClient();

  const results = await Promise.all(
    chunkItems(ids, SECTION_BATCH_SIZE).map(async (batch) => {
      const { data, error } = await supabase.from("expressway_section").select(columns).in("id", batch);

      if (error) throw error;
      return (data ?? []) as Row[];
    }),
  );

  return results.flat();
}

/**
 * 江苏路网：全省互通点位 + 经 expressway_section_road 关联到江苏高速的路段。
 * 路段几何存在 road_geometry（GeoJSON LineString），坐标顺序 [lng, lat]。
 */
export async function fetchJiangsuNetwork(): Promise<JiangsuNetwork> {
  const [interchangeResult, links, centers, ramps] = await Promise.all([
    createClient()
      .from("expressway_interchange")
      .select("id, node_name, inter_type")
      .like("district", `${JIANGSU_PREFIX}%`),
    fetchJiangsuExpresswayLinks(),
    fetchInterchangeCenters(),
    fetchInterchangeRamps(),
  ]);

  if (interchangeResult.error) throw interchangeResult.error;

  const interchanges: JiangsuNetwork["interchanges"] = (
    (interchangeResult.data ?? []) as {
      id: string;
      node_name: string | null;
      inter_type: string | null;
    }[]
  )
    .map((row) => {
      const center = centers[row.id];
      return center ? { ...row, lat: center.lat, lng: center.lng, ramps: ramps[row.id] ?? [] } : null;
    })
    .filter((row): row is JiangsuNetwork["interchanges"][number] => row !== null);
  const { meta, expresswayIdsBySection } = links;

  if (expresswayIdsBySection.size === 0) return { interchanges, sections: [] };

  const numbersBySection = new Map<string, string[]>();

  for (const [sectionId, expresswayIds] of expresswayIdsBySection) {
    const numbers = expresswayIds
      .map((id) => meta.get(id)?.number)
      .filter((number): number is string => Boolean(number));
    numbersBySection.set(sectionId, numbers);
  }

  const rows = await fetchSectionsInBatches<NetworkSectionQueryRow>(
    [...expresswayIdsBySection.keys()],
    "id, start_location, end_location, direction, section_type, road_geometry",
  );

  const sections: NetworkSection[] = rows
    .map((row) => ({
      id: row.id,
      expressway_numbers: numbersBySection.get(row.id) ?? [],
      start_location: row.start_location,
      end_location: row.end_location,
      direction: row.direction,
      section_type: row.section_type,
      coordinates: Array.isArray(row.road_geometry?.coordinates) ? row.road_geometry.coordinates : [],
    }))
    .filter((section) => section.coordinates.length > 1);

  return { interchanges, sections };
}

/** 路段列表：一条 section 关联多条高速时展开成多行，便于按高速分组 */
export async function fetchJiangsuSectionRows(): Promise<SectionRow[]> {
  const { meta, expresswayIdsBySection } = await fetchJiangsuExpresswayLinks();

  if (expresswayIdsBySection.size === 0) return [];

  const rows = await fetchSectionsInBatches<SectionListQueryRow>(
    [...expresswayIdsBySection.keys()],
    "id, start_location, end_location, direction, section_type, entrance_ramp_status, exit_ramp_status, start_station_id, start_interchange_id, end_station_id, end_interchange_id, road_geometry",
  );

  const result: SectionRow[] = [];

  for (const row of rows) {
    const expresswayIds = expresswayIdsBySection.get(row.id);

    if (!expresswayIds || expresswayIds.length === 0) continue;

    for (const expresswayId of expresswayIds) {
      const expressway = meta.get(expresswayId);

      result.push({
        rowKey: `${row.id}:${expresswayId}`,
        id: row.id,
        start_location: row.start_location,
        end_location: row.end_location,
        direction: row.direction,
        section_type: row.section_type,
        entrance_ramp_status: row.entrance_ramp_status,
        exit_ramp_status: row.exit_ramp_status,
        start_node_id: row.start_interchange_id ?? row.start_station_id,
        start_node_kind: resolveNodeKind(row.start_interchange_id, row.start_station_id),
        end_node_id: row.end_interchange_id ?? row.end_station_id,
        end_node_kind: resolveNodeKind(row.end_interchange_id, row.end_station_id),
        has_geometry: hasSectionGeometry(row),
        expressway_id: expresswayId,
        expressway_number: expressway?.number ?? null,
        expressway_name: expressway?.name ?? null,
      });
    }
  }

  // 同一高速分组内：上行在前、下行在后，未标注方向的排最后；同方向按起终点名稳定排序
  const directionOrder = (direction: string | null): number => {
    if (direction === "UP") return 0;
    if (direction === "DOWN") return 1;
    return 2;
  };

  result.sort(
    (a, b) =>
      a.expressway_id.localeCompare(b.expressway_id) ||
      directionOrder(a.direction) - directionOrder(b.direction) ||
      (a.start_location ?? "").localeCompare(b.start_location ?? "", "zh") ||
      (a.end_location ?? "").localeCompare(b.end_location ?? "", "zh"),
  );

  return result;
}

/** 单条路段详情，供编辑页使用 */
export async function fetchSectionRow(id: string): Promise<SectionRow | null> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("expressway_section")
    .select(
      "id, start_location, end_location, direction, section_type, entrance_ramp_status, exit_ramp_status, start_station_id, start_interchange_id, end_station_id, end_interchange_id, road_geometry",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const row = data as SectionListQueryRow;

  const { data: link, error: linkError } = await supabase
    .from("expressway_section_road")
    .select("expressway_id")
    .eq("section_id", id)
    .limit(1)
    .maybeSingle();

  if (linkError) throw linkError;

  const expresswayId = (link as { expressway_id: string } | null)?.expressway_id ?? "";
  const { data: expressway, error: expresswayError } = expresswayId
    ? await supabase.from("expressway").select("number, name").eq("id", expresswayId).maybeSingle()
    : { data: null, error: null };

  if (expresswayError) throw expresswayError;

  const meta = expressway as { number: string | null; name: string | null } | null;

  return {
    rowKey: `${row.id}:${expresswayId}`,
    id: row.id,
    expressway_id: expresswayId,
    expressway_number: meta?.number ?? null,
    expressway_name: meta?.name ?? null,
    start_location: row.start_location,
    end_location: row.end_location,
    direction: row.direction,
    section_type: row.section_type,
    entrance_ramp_status: row.entrance_ramp_status,
    exit_ramp_status: row.exit_ramp_status,
    start_node_id: row.start_interchange_id ?? row.start_station_id,
    start_node_kind: resolveNodeKind(row.start_interchange_id, row.start_station_id),
    end_node_id: row.end_interchange_id ?? row.end_station_id,
    end_node_kind: resolveNodeKind(row.end_interchange_id, row.end_station_id),
    has_geometry: hasSectionGeometry(row),
  };
}

/** 路段基础字段编辑；RLS 拦截时更新 0 行，需要显式报错 */
export async function updateSection({
  id,
  startNode,
  endNode,
  direction,
  sectionType,
  entranceRampStatus,
  exitRampStatus,
}: SectionUpdateInput): Promise<void> {
  const start = sectionNodeColumns(startNode);
  const end = sectionNodeColumns(endNode);

  const { data, error } = await createClient()
    .from("expressway_section")
    .update({
      start_location: start.name,
      start_station_id: start.stationId,
      start_interchange_id: start.interchangeId,
      end_location: end.name,
      end_station_id: end.stationId,
      end_interchange_id: end.interchangeId,
      direction: direction || null,
      section_type: sectionType.trim() || null,
      entrance_ramp_status: entranceRampStatus,
      exit_ramp_status: exitRampStatus,
    })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("路段不存在或没有编辑权限");
}

/** 路段几何页用的单条路段信息，road_geometry 坐标为 [lng, lat] */
export type SectionGeometryRow = {
  id: string;
  expressway_number: string | null;
  start_location: string | null;
  end_location: string | null;
  direction: string | null;
  road_geometry: { type?: string; coordinates?: RoutePoint[] } | null;
  /** 起终点节点（收费站/互通）的中心点，无几何时用于把地图定位到路段范围 */
  start_center: RoutePoint | null;
  end_center: RoutePoint | null;
};

type SectionGeometryQueryRow = Omit<SectionGeometryRow, "start_center" | "end_center"> & {
  start_station_id: string | null;
  start_interchange_id: string | null;
  end_station_id: string | null;
  end_interchange_id: string | null;
};

/** GeoJSON Point 的 coordinates 为 [lng, lat]；非 Point/脏数据返回 null */
function pointFromGeometry(geometry: unknown): RoutePoint | null {
  const coordinates = (geometry as { coordinates?: unknown } | null)?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const [lng, lat] = coordinates as [unknown, unknown];
  return typeof lng === "number" && typeof lat === "number" ? [lng, lat] : null;
}

/** 按节点 id 批量取收费站 / 互通几何表 type=1 的中心点 */
async function fetchNodeCenters(interchangeIds: string[], stationIds: string[]): Promise<Map<string, RoutePoint>> {
  const supabase = createClient();
  const centers = new Map<string, RoutePoint>();

  if (interchangeIds.length > 0) {
    const { data, error } = await supabase
      .from("expressway_interchange_geometry")
      .select("interchange_id, geometry")
      .eq("type", 1)
      .in("interchange_id", interchangeIds);

    if (error) throw error;

    for (const row of (data ?? []) as { interchange_id: string; geometry: unknown }[]) {
      const point = pointFromGeometry(row.geometry);
      if (point) centers.set(row.interchange_id, point);
    }
  }

  if (stationIds.length > 0) {
    const { data, error } = await supabase
      .from("expressway_toll_station_geometry")
      .select("toll_station_id, geometry")
      .eq("type", 1)
      .in("toll_station_id", stationIds);

    if (error) throw error;

    for (const row of (data ?? []) as { toll_station_id: string; geometry: unknown }[]) {
      const point = pointFromGeometry(row.geometry);
      if (point) centers.set(row.toll_station_id, point);
    }
  }

  return centers;
}

export async function fetchSectionGeometry(sectionId: string): Promise<SectionGeometryRow | null> {
  const { data, error } = await createClient()
    .from("expressway_section")
    .select(
      "id, expressway_number, start_location, end_location, direction, road_geometry, start_station_id, start_interchange_id, end_station_id, end_interchange_id",
    )
    .eq("id", sectionId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const row = data as SectionGeometryQueryRow;
  const centers = await fetchNodeCenters(
    [row.start_interchange_id, row.end_interchange_id].filter((id): id is string => Boolean(id)),
    [row.start_station_id, row.end_station_id].filter((id): id is string => Boolean(id)),
  );
  const startNodeId = row.start_interchange_id ?? row.start_station_id;
  const endNodeId = row.end_interchange_id ?? row.end_station_id;

  return {
    id: row.id,
    expressway_number: row.expressway_number,
    start_location: row.start_location,
    end_location: row.end_location,
    direction: row.direction,
    road_geometry: row.road_geometry,
    start_center: startNodeId ? (centers.get(startNodeId) ?? null) : null,
    end_center: endNodeId ? (centers.get(endNodeId) ?? null) : null,
  };
}

/** 覆盖路段几何：route 为 [lng, lat] 数组；结构与现有数据一致（jsonb LineString，标 EPSG:4326） */
export async function updateSectionGeometry(sectionId: string, route: RoutePoint[]): Promise<void> {
  const geometry = {
    type: "LineString",
    crs: { type: "name", properties: { name: "EPSG:4326" } },
    coordinates: route,
  };

  const { data, error } = await createClient()
    .from("expressway_section")
    .update({ road_geometry: geometry })
    .eq("id", sectionId)
    .select("id")
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("路段不存在或没有编辑权限");
}

/** 节点写库：收费站与互通分属两套外键，不能混用 */
function resolveNodeKind(interchangeId: string | null, stationId: string | null): ExpresswayNodeKind | null {
  if (interchangeId) return "interchange";
  if (stationId) return "toll_station";
  return null;
}

function sectionNodeColumns(node: ExpresswayNodeOption | null) {
  if (!node) {
    return { name: null, stationId: null, interchangeId: null };
  }

  return {
    name: node.name,
    stationId: node.kind === "toll_station" ? node.id || null : null,
    interchangeId: node.kind === "interchange" ? node.id || null : null,
  };
}

/** 某条高速下的全部江苏节点：收费站 + 互通，带桩号并按桩号升序 */
export async function fetchExpresswayNodes(expresswayId: string): Promise<ExpresswayNodeOption[]> {
  const supabase = createClient();

  const [stations, interchanges] = await Promise.all([
    supabase
      .from("expressway_toll_station_road")
      .select("stake_km, station:expressway_toll_station(id, name, station_type)")
      .eq("expressway_id", expresswayId)
      .like("station.district", `${JIANGSU_PREFIX}%`),
    supabase
      .from("expressway_interchange_road")
      .select("stake_km, node:expressway_interchange(id, node_name, inter_type)")
      .eq("expressway_id", expresswayId)
      .like("node.district", `${JIANGSU_PREFIX}%`),
  ]);

  if (stations.error) throw stations.error;
  if (interchanges.error) throw interchanges.error;

  const nodes = new Map<string, ExpresswayNodeOption>();

  for (const row of (stations.data ?? []) as unknown as {
    stake_km: number | string | null;
    station: { id: string; name: string; station_type: string | null } | null;
  }[]) {
    const station = row.station;
    if (!station) continue;

    const node: ExpresswayNodeOption = {
      id: station.id,
      kind: "toll_station",
      name: station.name,
      subtype: station.station_type,
      stakeKm: toStakeKm(row.stake_km),
    };

    const existing = nodes.get(node.id);
    if (!existing || (existing.stakeKm === null && node.stakeKm !== null)) nodes.set(node.id, node);
  }

  for (const row of (interchanges.data ?? []) as unknown as {
    stake_km: number | string | null;
    node: { id: string; node_name: string; inter_type: string | null } | null;
  }[]) {
    const interchange = row.node;
    if (!interchange) continue;

    const node: ExpresswayNodeOption = {
      id: interchange.id,
      kind: "interchange",
      name: interchange.node_name,
      subtype: interchange.inter_type,
      stakeKm: toStakeKm(row.stake_km),
    };

    const existing = nodes.get(node.id);
    if (!existing || (existing.stakeKm === null && node.stakeKm !== null)) nodes.set(node.id, node);
  }

  return [...nodes.values()].sort(
    (a, b) =>
      (a.stakeKm ?? Number.POSITIVE_INFINITY) - (b.stakeKm ?? Number.POSITIVE_INFINITY) ||
      a.name.localeCompare(b.name, "zh"),
  );
}

function toStakeKm(value: number | string | null): number | null {
  if (value === null || value === "") return null;

  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 江苏高速下拉选项，供新增路段 / 收费站选择归属；按排序字段 order_code 排列 */
export async function fetchJiangsuExpresswayOptions(): Promise<ExpresswayOption[]> {
  const { data, error } = await createClient()
    .from("expressway")
    .select("id, number, name, abbreviated_name, district")
    .contains("district", [JIANGSU_CODE])
    .order("order_code", { ascending: true });

  if (error) throw error;

  return (data ?? []) as ExpresswayOption[];
}

/** 新增路段：先写 section，再写 expressway_section_road 关联，关联失败时回滚 */
export async function createSection({
  expresswayId,
  startNode,
  endNode,
  direction,
  sectionType,
  entranceRampStatus,
  exitRampStatus,
}: SectionCreateInput): Promise<void> {
  const supabase = createClient();

  const { data: expressway, error: expresswayError } = await supabase
    .from("expressway")
    .select("id, number")
    .eq("id", expresswayId)
    .maybeSingle();

  if (expresswayError) throw expresswayError;
  if (!expressway) throw new Error("所属高速不存在");

  const id = crypto.randomUUID();
  const start = sectionNodeColumns(startNode);
  const end = sectionNodeColumns(endNode);

  const { error } = await supabase.from("expressway_section").insert({
    id,
    expressway_number: expressway.number,
    start_location: start.name,
    start_station_id: start.stationId,
    start_interchange_id: start.interchangeId,
    end_location: end.name,
    end_station_id: end.stationId,
    end_interchange_id: end.interchangeId,
    direction: direction || null,
    section_type: sectionType.trim() || null,
    entrance_ramp_status: entranceRampStatus,
    exit_ramp_status: exitRampStatus,
    road_geometry: null,
  });

  if (error) throw error;

  const { error: linkError } = await supabase.from("expressway_section_road").insert({
    section_id: id,
    expressway_id: expresswayId,
  });

  if (linkError) {
    await supabase.from("expressway_section").delete().eq("id", id);
    throw linkError;
  }
}

const TOLL_STATION_FETCH_PAGE_SIZE = 1000;

type TollStationQueryRow = {
  id: string;
  name: string | null;
  short_name: string | null;
  station_type: string | null;
  charge_mode: string | null;
  district: string | null;
  open_status: number | null;
  operator: string | null;
};

type TollStationLink = {
  expressway_id: string;
  stake_km: number | null;
  is_primary: number | null;
};

type TollStationPoint = {
  lng: number | null;
  lat: number | null;
};

type TollStationGeomRow = {
  toll_station_id: string;
  type: number;
  geometry: { coordinates?: [number, number] } | null;
};

/** 分页拉全收费站几何。PostgREST 默认只返回 1000 条，中心点已超 4000，必须翻页否则大量站被误判为无几何 */
async function fetchAllTollStationGeometries(types: number[]): Promise<TollStationGeomRow[]> {
  const supabase = createClient();
  const rows: TollStationGeomRow[] = [];
  let from = 0;
  let done = false;

  while (!done) {
    const { data, error } = await supabase
      .from("expressway_toll_station_geometry")
      .select("toll_station_id, type, geometry")
      .in("type", types)
      .order("id", { ascending: true })
      .range(from, from + TOLL_STATION_FETCH_PAGE_SIZE - 1);

    if (error) throw error;
    const batch = (data ?? []) as TollStationGeomRow[];
    rows.push(...batch);
    done = batch.length < TOLL_STATION_FETCH_PAGE_SIZE;
    from += TOLL_STATION_FETCH_PAGE_SIZE;
  }

  return rows;
}

/** 江苏收费站列表：按高速分组展开成扁平行，一个收费站关联多条高速时拆成多行 */
export async function fetchJiangsuTollStationRows(): Promise<TollStationRow[]> {
  const supabase = createClient();

  // 1. 江苏高速元数据 + 收费站几何（几何分页拉全），三者互不依赖，并发拉取
  const [{ data: expressways, error: expresswayError }, geometries, lineGeometries] = await Promise.all([
    supabase.from("expressway").select("id, number, name").contains("district", [JIANGSU_CODE]),
    fetchAllTollStationGeometries([1]),
    fetchAllTollStationGeometries([2, 3]),
  ]);

  if (expresswayError) throw expresswayError;

  // 线段几何（2=下行广场段 / 3=上行广场段）是否已设置
  const lineTypesByStation = new Map<string, Set<number>>();
  for (const geom of (lineGeometries ?? []) as { toll_station_id: string; type: number }[]) {
    const set = lineTypesByStation.get(geom.toll_station_id) ?? new Set<number>();
    set.add(geom.type);
    lineTypesByStation.set(geom.toll_station_id, set);
  }

  const expresswayList = (expressways ?? []) as { id: string; number: string | null; name: string | null }[];
  const meta = new Map(expresswayList.map((item) => [item.id, { number: item.number, name: item.name }]));

  // 点几何：每个收费站 type=1 只允许一条（有唯一索引），直接取 coordinates 解析
  const pointsByStation = new Map<string, TollStationPoint>();
  for (const geom of (geometries ?? []) as {
    toll_station_id: string;
    geometry: { coordinates?: [number, number] } | null;
  }[]) {
    const coordinates = geom.geometry?.coordinates;
    pointsByStation.set(geom.toll_station_id, {
      lng: Array.isArray(coordinates) && coordinates.length >= 2 ? coordinates[0] : null,
      lat: Array.isArray(coordinates) && coordinates.length >= 2 ? coordinates[1] : null,
    });
  }

  // 2. 收费站 → 江苏高速 的关联（只取关联到江苏高速的链接）
  const linksByStation = new Map<string, TollStationLink[]>();

  if (expresswayList.length > 0) {
    const { data: links, error: linkError } = await supabase
      .from("expressway_toll_station_road")
      .select("station_id, expressway_id, stake_km, is_primary")
      .in(
        "expressway_id",
        expresswayList.map((item) => item.id),
      );

    if (linkError) throw linkError;

    for (const link of (links ?? []) as {
      station_id: string;
      expressway_id: string;
      stake_km: number | string | null;
      is_primary: number | null;
    }[]) {
      const list = linksByStation.get(link.station_id) ?? [];
      list.push({
        expressway_id: link.expressway_id,
        stake_km: toStakeKm(link.stake_km),
        is_primary: link.is_primary,
      });
      linksByStation.set(link.station_id, list);
    }
  }

  // 3. 江苏收费站（district 32 开头），分页拉全
  const stations: TollStationQueryRow[] = [];
  let from = 0;
  let done = false;

  while (!done) {
    const { data, error } = await supabase
      .from("expressway_toll_station")
      .select("id, name, short_name, station_type, charge_mode, district, open_status, operator")
      .like("district", `${JIANGSU_PREFIX}%`)
      .order("name", { ascending: true, nullsFirst: false })
      .range(from, from + TOLL_STATION_FETCH_PAGE_SIZE - 1);

    if (error) throw error;

    const batch = (data ?? []) as TollStationQueryRow[];
    stations.push(...batch);
    done = batch.length < TOLL_STATION_FETCH_PAGE_SIZE;
    from += TOLL_STATION_FETCH_PAGE_SIZE;
  }

  // 4. 展开成扁平行：关联 N 条高速 → N 行；未关联 → 1 行（expressway 为空，归入"未关联"组）
  const result: TollStationRow[] = [];

  for (const station of stations) {
    const point = pointsByStation.get(station.id);
    const lng = point?.lng ?? null;
    const lat = point?.lat ?? null;
    const links = linksByStation.get(station.id);
    const lineTypes = lineTypesByStation.get(station.id) ?? new Set<number>();
    const hasCenter = pointsByStation.has(station.id) && lng !== null && lat !== null;
    const hasDown = lineTypes.has(2);
    const hasUp = lineTypes.has(3);

    if (!links || links.length === 0) {
      result.push({
        rowKey: station.id,
        id: station.id,
        name: station.name,
        short_name: station.short_name,
        station_type: station.station_type,
        charge_mode: station.charge_mode,
        district: station.district,
        open_status: station.open_status,
        operator: station.operator,
        lng,
        lat,
        has_center_geometry: hasCenter,
        has_down_geometry: hasDown,
        has_up_geometry: hasUp,
        expressway_id: null,
        expressway_number: null,
        expressway_name: null,
        stake_km: null,
        is_primary: null,
      });
      continue;
    }

    for (const link of links) {
      const expressway = meta.get(link.expressway_id);
      result.push({
        rowKey: `${station.id}:${link.expressway_id}`,
        id: station.id,
        name: station.name,
        short_name: station.short_name,
        station_type: station.station_type,
        charge_mode: station.charge_mode,
        district: station.district,
        open_status: station.open_status,
        operator: station.operator,
        lng,
        lat,
        has_center_geometry: hasCenter,
        has_down_geometry: hasDown,
        has_up_geometry: hasUp,
        expressway_id: link.expressway_id,
        expressway_number: expressway?.number ?? null,
        expressway_name: expressway?.name ?? null,
        stake_km: link.stake_km,
        is_primary: link.is_primary,
      });
    }
  }

  // 与路段列表一致：高速编号 → 桩号 → 名称
  result.sort((a, b) => {
    const an = a.expressway_number ?? "\uffff";
    const bn = b.expressway_number ?? "\uffff";
    if (an !== bn) return an < bn ? -1 : 1;

    const aid = a.expressway_id ?? "";
    const bid = b.expressway_id ?? "";
    if (aid !== bid) return aid < bid ? -1 : 1;

    const as = a.stake_km ?? Number.POSITIVE_INFINITY;
    const bs = b.stake_km ?? Number.POSITIVE_INFINITY;
    if (as !== bs) return as - bs;

    return (a.name ?? "").localeCompare(b.name ?? "", "zh-Hans-CN");
  });

  return result;
}

/** 江苏市级行政区划下拉选项，供收费站选择行政区代码 */
export async function fetchJiangsuCityOptions(): Promise<DistrictOption[]> {
  const { data, error } = await createClient()
    .from("district")
    .select("code, full_name, name")
    .like("code", "32%")
    .eq("level", "city")
    .order("code", { ascending: true });

  if (error) throw error;

  return (data ?? []) as DistrictOption[];
}

/** 江苏区县级行政区划下拉选项，供收费站按市联动选择 */
export async function fetchJiangsuDistrictOptions(): Promise<DistrictOption[]> {
  const { data, error } = await createClient()
    .from("district")
    .select("code, full_name, name")
    .like("code", "32%")
    .eq("level", "district")
    .order("code", { ascending: true });

  if (error) throw error;

  return (data ?? []) as DistrictOption[];
}

/** 新建收费站：先写收费站本体，再写关联高速；关联失败时回滚，避免留下无主收费站 */
export async function createTollStation(input: TollStationCreateInput): Promise<void> {
  const supabase = createClient();
  const id = crypto.randomUUID();

  const { error } = await supabase.from("expressway_toll_station").insert({
    id,
    name: input.name,
    short_name: input.shortName,
    // not null + check 约束：留空时给默认值（匝道站 / 封闭式）
    station_type: input.stationType ?? "ramp",
    charge_mode: input.chargeMode ?? "closed",
    district: input.district,
    open_status: input.openStatus,
    operator: input.operator,
  });

  if (error) throw error;

  if (input.expresswayId) {
    const { error: linkError } = await supabase.from("expressway_toll_station_road").insert({
      station_id: id,
      expressway_id: input.expresswayId,
      stake_km: input.stakeKm ?? null,
      is_primary: input.isPrimary ?? 1,
    });

    if (linkError) {
      await supabase.from("expressway_toll_station").delete().eq("id", id);
      throw linkError;
    }
  }
}

/** 收费站基础字段编辑；若当前行关联了高速，同步更新该关联上的桩号与主线标记 */
export async function updateTollStation(input: TollStationUpdateInput): Promise<void> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("expressway_toll_station")
    .update({
      name: input.name,
      short_name: input.shortName,
      station_type: input.stationType ?? null,
      charge_mode: input.chargeMode ?? null,
      open_status: input.openStatus,
      operator: input.operator ?? null,
      district: input.district ?? null,
    })
    .eq("id", input.id)
    .select("id")
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("收费站不存在或没有编辑权限");

  if (input.expresswayId) {
    const { error: linkError } = await supabase
      .from("expressway_toll_station_road")
      .update({ stake_km: input.stakeKm ?? null, is_primary: input.isPrimary ?? null })
      .eq("station_id", input.id)
      .eq("expressway_id", input.expresswayId);

    if (linkError) throw linkError;
  }
}
