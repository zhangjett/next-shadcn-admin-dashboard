export type PickingTarget = "origin" | "destination" | null;

export type Direction = "UP" | "DOWN";

/** 线路类型：主线只有起端，匝道需要起端 -> 终端 */
export type LineType = "mainline" | "ramp";

export type ExpresswayOption = {
  id: string;
  number: string | null;
  abbreviated_name: string | null;
  name: string | null;
  district: string[] | null;
};

/** 收费站下拉选项，供新建匝道几何时作为起点/终点 */
export type TollStationOption = {
  id: string;
  /** 完整名称，如「江苏淮安南收费站」 */
  name: string | null;
  /** 简称，如「淮安南」 */
  short_name: string | null;
};

/** 收费站二级筛选的第一级：按互通关联的高速分组 */
export type TollStationGroup = {
  expressway_id: string;
  /** 高速编号，如 G25 */
  expressway_number: string | null;
  /** 高速名称，如「长深高速」 */
  expressway_name: string | null;
  /** 该高速上的江苏收费站 */
  stations: TollStationOption[];
};

/** 收费站端点方向：入口 / 出口 */
export type TollDirection = "IN" | "OUT";

/** 新建匝道几何的端点类型 */
export type GeometryEndpointKind = "expressway" | "toll_station";

/** 行政区划下拉选项（市级 / 区县级） */
export type DistrictOption = {
  code: string;
  full_name: string | null;
  name: string | null;
};

export type RoutePoint = [number, number];

export type GeometryCreateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  interchangeId: string;
  interchangeName?: string | null;
  /** 地图初始中心，用互通自身的坐标 */
  center?: { lat: number; lng: number } | null;
  /** 保存成功后刷新几何列表 */
  onSaved?: () => void;
};

export type CreateInterchangeGeometryInput = {
  interchangeId: string;
  routeCode: string;
  route: RoutePoint[];
};

export type NetworkInterchange = {
  id: string;
  node_name: string | null;
  inter_type: string | null;
  lat: number;
  lng: number;
  /** 匝道折线（expressway_interchange_geometry type=2 LineString），每条为 [lng, lat][] */
  ramps: RoutePoint[][];
};

export type NetworkSection = {
  id: string;
  /** 所属高速编号，来自 expressway_section_road 关联，可能多条 */
  expressway_numbers: string[];
  start_location: string | null;
  end_location: string | null;
  direction: string | null;
  section_type: string | null;
  /** GeoJSON LineString 坐标，顺序 [lng, lat] */
  coordinates: RoutePoint[];
};

export type JiangsuNetwork = {
  interchanges: NetworkInterchange[];
  sections: NetworkSection[];
};

/** 路段端点：收费站或互通 */
export type ExpresswayNodeKind = "toll_station" | "interchange";

export type ExpresswayNodeOption = {
  id: string;
  kind: ExpresswayNodeKind;
  name: string;
  subtype: string | null;
  stakeKm: number | null;
};

/** 路段列表行：一条 section 关联多条高速时会拆成多行 */
export type SectionRow = {
  rowKey: string;
  id: string;
  expressway_id: string;
  expressway_number: string | null;
  expressway_name: string | null;
  start_location: string | null;
  end_location: string | null;
  direction: string | null;
  section_type: string | null;
  entrance_ramp_status: number | null;
  exit_ramp_status: number | null;
  start_node_id: string | null;
  start_node_kind: ExpresswayNodeKind | null;
  end_node_id: string | null;
  end_node_kind: ExpresswayNodeKind | null;
  /** road_geometry 是否已有有效折线（坐标点 ≥ 2） */
  has_geometry: boolean;
};

export type SectionUpdateInput = {
  id: string;
  startNode: ExpresswayNodeOption | null;
  endNode: ExpresswayNodeOption | null;
  direction: string;
  sectionType: string;
  entranceRampStatus: number;
  exitRampStatus: number;
};

export type SectionCreateInput = {
  expresswayId: string;
  startNode: ExpresswayNodeOption;
  endNode: ExpresswayNodeOption;
  direction: string;
  sectionType: string;
  entranceRampStatus: number;
  exitRampStatus: number;
};

/** 互通 ↔ 高速关联输入：一条关联 = 高速 + 桩号 + 关联方式（hub=枢纽 / ramp=匝道） */
export type InterchangeLinkInput = {
  expresswayId: string;
  stakeKm: number | null;
  linkRole: string | null;
};

/** 新建互通输入：基础信息 + 任意多条高速关联（坐标不在表单维护，编辑时保留原值） */
export type InterchangeCreateInput = {
  nodeName: string;
  /** 留空时由数据层自动生成 IC-xxxxxxxx */
  nodeCode: string | null;
  interType: string | null;
  district: string | null;
  links: InterchangeLinkInput[];
};

export type InterchangeUpdateInput = InterchangeCreateInput & {
  id: string;
};

/** 收费站列表行：一个收费站关联多条高速时会拆成多行（按高速分组展示） */
export type TollStationRow = {
  rowKey: string;
  id: string;
  name: string | null;
  short_name: string | null;
  station_type: string | null;
  charge_mode: string | null;
  district: string | null;
  open_status: number | null;
  operator: string | null;
  lng: number | null;
  lat: number | null;
  /** 三类几何是否已设置（expressway_toll_station_geometry.type 1/2/3） */
  has_center_geometry: boolean;
  has_down_geometry: boolean;
  has_up_geometry: boolean;
  /** 按高速分组时该行对应的高速；未关联高速时为 null */
  expressway_id: string | null;
  expressway_number: string | null;
  expressway_name: string | null;
  /** 该收费站在所属高速上的桩号，未关联时为 null */
  stake_km: number | null;
  is_primary: number | null;
};

/** 新建收费站输入：基础信息 + 可选的所属高速关联 */
export type TollStationCreateInput = {
  name: string;
  shortName: string | null;
  stationType: string | null;
  chargeMode: string | null;
  openStatus: number;
  operator: string | null;
  district: string | null;
  /** 选填：所选高速，填写后同步写入 expressway_toll_station_road */
  expresswayId?: string | null;
  stakeKm?: number | null;
  isPrimary?: number | null;
};

export type TollStationUpdateInput = {
  id: string;
  name: string;
  shortName: string | null;
  stationType: string | null;
  chargeMode: string | null;
  openStatus: number;
  operator: string | null;
  district: string | null;
  /** 编辑分组行时同步更新该高速关联上的桩号与主线标记；无关联时不传 */
  expresswayId?: string | null;
  stakeKm?: number | null;
  isPrimary?: number | null;
};
