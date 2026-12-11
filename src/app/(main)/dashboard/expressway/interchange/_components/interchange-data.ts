"use client";

import { mutate } from "swr";

import { fetchInterchangeCenters } from "@/data/expressway";
import { createClient } from "@/lib/supabase/client";

export const INTERCHANGE_COLUMNS = "id, node_code, node_name, inter_type, district";
export const INTERCHANGE_FETCH_PAGE_SIZE = 1000;

/** 目前只展示江苏（行政区划代码 32 开头）的互通，放开限制把这里改成 null 即可 */
export const DISTRICT_PREFIX: string | null = "32";

/** SWR key：两个视图共用，切换时不会重复拉取 */
export const INTERCHANGES_KEY = "expressway_interchange_all";
export const LINKS_KEY = "expressway_interchange_links";
export const GEOMETRY_KEY = "expressway_interchange_geometry_set";
export const DISTRICT_MAP_KEY_PREFIX = "district_map";

export type Interchange = {
  id: string;
  node_code: string | null;
  node_name: string | null;
  inter_type: string | null;
  district: string | null;
  lat: number | null;
  lng: number | null;
  crs: string | null;
};

/** 中心点来自 geometry 表 type=1（已合并进 lat/lng），两个数都在即视为已设 */
export function hasInterchangeCenter(row: Pick<Interchange, "lat" | "lng">): boolean {
  return typeof row.lat === "number" && typeof row.lng === "number";
}

/** 列表徽标用的中心点坐标文本（GCJ02），未设返回 null */
export function interchangeCenterLabel(row: Pick<Interchange, "lat" | "lng">): string | null {
  const { lat, lng } = row;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return `${lng.toFixed(5)}, ${lat.toFixed(5)}`;
}

/** 表格行：按高速分组时一个互通会拆成多条 */
export type InterchangeRow = Interchange & {
  rowKey: string;
  expressway_id: string | null;
  expressway_label: string | null;
  expressway_number: string | null;
  expressway_name: string | null;
  stake_km: number | null;
};

export type ExpresswayLink = {
  expressway_id: string;
  number: string | null;
  label: string;
  name: string | null;
  stake_km: number | null;
};

export type InterchangeLinks = {
  byInterchange: Record<string, ExpresswayLink[]>;
  meta: Record<string, { number: string | null; label: string; name: string | null }>;
};

export function toPlainRow(row: Interchange): InterchangeRow {
  return {
    ...row,
    rowKey: row.id,
    expressway_id: null,
    expressway_label: null,
    expressway_number: null,
    expressway_name: null,
    stake_km: null,
  };
}

/** 分组在客户端做，所以一次性把范围内的数据全拉下来（按 1000 一批翻页兜底） */
export async function fetchInterchanges(): Promise<Interchange[]> {
  const supabase = createClient();
  const rows: Omit<Interchange, "lat" | "lng" | "crs">[] = [];
  let from = 0;
  let done = false;

  while (!done) {
    let query = supabase.from("expressway_interchange").select(INTERCHANGE_COLUMNS);

    if (DISTRICT_PREFIX) {
      query = query.like("district", `${DISTRICT_PREFIX}%`);
    }

    const { data, error } = await query
      .order("node_name", { ascending: true, nullsFirst: false })
      .order("id", { ascending: true })
      .range(from, from + INTERCHANGE_FETCH_PAGE_SIZE - 1);

    if (error) throw error;

    const batch = (data ?? []) as Omit<Interchange, "lat" | "lng" | "crs">[];
    rows.push(...batch);
    done = batch.length < INTERCHANGE_FETCH_PAGE_SIZE;
    from += INTERCHANGE_FETCH_PAGE_SIZE;
  }

  // 坐标来自几何表 type=1 中心点，主表已无 lat/lng/crs 列
  const centers = await fetchInterchangeCenters();
  return rows.map((row) => {
    const center = centers[row.id];
    return { ...row, lat: center?.lat ?? null, lng: center?.lng ?? null, crs: center ? "GCJ02" : null };
  });
}

/** 互通 ↔ 高速的关联关系 */
export async function fetchInterchangeLinks(): Promise<InterchangeLinks> {
  const supabase = createClient();
  const byInterchange: Record<string, ExpresswayLink[]> = {};
  const meta: InterchangeLinks["meta"] = {};
  const pageSize = 1000;
  let from = 0;
  let done = false;

  while (!done) {
    const { data, error } = await supabase
      .from("expressway_interchange_road")
      .select("interchange_id, expressway_id, stake_km, expressway:expressway(number, abbreviated_name, name)")
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const batch = (data ?? []) as unknown as {
      interchange_id: string;
      expressway_id: string;
      stake_km: number | null;
      expressway: { number: string | null; abbreviated_name: string | null; name: string | null } | null;
    }[];

    for (const link of batch) {
      const expressway = link.expressway;
      const number = expressway?.number ?? null;
      const label = expressway?.abbreviated_name ?? expressway?.name ?? number ?? "未知高速";

      meta[link.expressway_id] = { number, label, name: expressway?.name ?? null };

      let list = byInterchange[link.interchange_id];
      if (!list) {
        list = [];
        byInterchange[link.interchange_id] = list;
      }

      list.push({
        expressway_id: link.expressway_id,
        number,
        label,
        name: expressway?.name ?? null,
        stake_km: link.stake_km,
      });
    }

    done = batch.length < pageSize;
    from += pageSize;
  }

  for (const list of Object.values(byInterchange)) {
    list.sort((a, b) => (a.stake_km ?? Number.POSITIVE_INFINITY) - (b.stake_km ?? Number.POSITIVE_INFINITY));
  }

  return { byInterchange, meta };
}

/** 行政区代码 → 名称，按 80 个一批查询避免 URL 过长 */
export async function fetchDistrictNames(codes: string[]): Promise<Record<string, string>> {
  if (codes.length === 0) return {};

  const supabase = createClient();
  const chunks: string[][] = [];

  for (let index = 0; index < codes.length; index += 80) {
    chunks.push(codes.slice(index, index + 80));
  }

  const responses = await Promise.all(
    chunks.map((chunk) => supabase.from("district").select("code, full_name, name").in("code", chunk)),
  );

  const names: Record<string, string> = {};

  for (const { data, error } of responses) {
    if (error) throw error;

    for (const row of data ?? []) {
      names[row.code as string] = (row.full_name ?? row.name ?? row.code) as string;
    }
  }

  return names;
}

/**
 * 已设置匝道几何（type=2）的互通 → 几何条数。
 * expressway_interchange_geometry 中 type=1 是中心点（从主表迁来）、type=2 是匝道线路。
 * 徽标口径保持为「匝道线路数」，只统计 type=2，避免中心点把徽标全染绿。分页拉全，避免 1000 条上限。
 */
export async function fetchInterchangeGeometryCounts(): Promise<Record<string, number>> {
  const supabase = createClient();
  const counts: Record<string, number> = {};
  const pageSize = 1000;
  let from = 0;
  let done = false;

  while (!done) {
    const { data, error } = await supabase
      .from("expressway_interchange_geometry")
      .select("interchange_id")
      .eq("type", 2)
      .order("interchange_id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const batch = (data ?? []) as { interchange_id: string }[];
    for (const row of batch) {
      if (row.interchange_id) counts[row.interchange_id] = (counts[row.interchange_id] ?? 0) + 1;
    }

    done = batch.length < pageSize;
    from += pageSize;
  }

  return counts;
}

/** 编辑互通时回填用：该互通的每条高速关联（含关联方式），按桩号升序 */
export type InterchangeLinkRow = {
  expressway_id: string;
  stake_km: number | null;
  link_role: string | null;
};

export async function fetchInterchangeLinkRows(interchangeId: string): Promise<InterchangeLinkRow[]> {
  const { data, error } = await createClient()
    .from("expressway_interchange_road")
    .select("expressway_id, stake_km, link_role")
    .eq("interchange_id", interchangeId)
    .order("stake_km", { ascending: true, nullsFirst: false });

  if (error) throw error;

  return (data ?? []) as InterchangeLinkRow[];
}

/** 新建/编辑保存成功后，刷新两个视图共享的 SWR 缓存 */
export function refreshInterchangeCaches(): void {
  void mutate(
    (key) => Array.isArray(key) && (key[0] === INTERCHANGES_KEY || key[0] === LINKS_KEY || key[0] === GEOMETRY_KEY),
  );
}
