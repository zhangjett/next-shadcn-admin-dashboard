import { createClient } from "@/lib/supabase/client";

export type TollStationDetail = {
  id: string;
  name: string | null;
  short_name: string | null;
  station_type: string | null;
  charge_mode: string | null;
  open_status: number | null;
  operator: string | null;
  district: string | null;
};

export type RelatedExpressway = {
  expressway_id: string;
  number: string | null;
  abbreviated_name: string | null;
  name: string | null;
  stake_km: number | null;
  is_primary: number | null;
};

/** 非法 ID 直接判未找到，避免拿着乱串去查 PostgREST 报 400 */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 收费站详情页各子页面共用：查收费站主记录 */
export async function fetchTollStation(id: string): Promise<TollStationDetail | null> {
  const { data, error } = await createClient()
    .from("expressway_toll_station")
    .select("id, name, short_name, station_type, charge_mode, open_status, operator, district")
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;

  return (data ?? null) as TollStationDetail | null;
}

/** 收费站详情页各子页面共用：查该收费站关联的高速（含桩号与主线标记） */
export async function fetchRelatedExpressways(stationId: string): Promise<RelatedExpressway[]> {
  const { data, error } = await createClient()
    .from("expressway_toll_station_road")
    .select("expressway_id, stake_km, is_primary, expressway:expressway(id, number, abbreviated_name, name)")
    .eq("station_id", stationId);

  if (error) throw error;

  const rows = (data ?? []) as unknown as {
    expressway_id: string;
    stake_km: number | null;
    is_primary: number | null;
    expressway: { number: string | null; abbreviated_name: string | null; name: string | null } | null;
  }[];

  return rows
    .map((row) => ({
      expressway_id: row.expressway_id,
      number: row.expressway?.number ?? null,
      abbreviated_name: row.expressway?.abbreviated_name ?? null,
      name: row.expressway?.name ?? null,
      stake_km: row.stake_km,
      is_primary: row.is_primary,
    }))
    .sort((a, b) => (a.stake_km ?? Number.POSITIVE_INFINITY) - (b.stake_km ?? Number.POSITIVE_INFINITY));
}

/** 收费站详情页各子页面共用：查行政区名称 */
export async function fetchDistrictName(code: string): Promise<string | null> {
  const { data, error } = await createClient()
    .from("district")
    .select("code, full_name, name")
    .eq("code", code)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return (data.full_name ?? data.name ?? data.code) as string;
}
