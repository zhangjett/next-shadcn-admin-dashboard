"use client";

import * as React from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  ArrowUpDown,
  CheckCircle2,
  CircleDashed,
  CornerDownRight,
  Crosshair,
  ExternalLink,
  MapPin,
  PencilLine,
  Plus,
  Search,
  Waypoints,
  X,
} from "lucide-react";
import useSWR from "swr";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { fetchJiangsuExpresswayOptions } from "@/data/expressway";

import {
  DISTRICT_MAP_KEY_PREFIX,
  DISTRICT_PREFIX,
  type ExpresswayLink,
  fetchDistrictNames,
  fetchInterchangeGeometryCounts,
  fetchInterchangeLinks,
  fetchInterchanges,
  GEOMETRY_KEY,
  hasInterchangeCenter,
  INTERCHANGES_KEY,
  type Interchange,
  interchangeCenterLabel,
  LINKS_KEY,
  refreshInterchangeCaches,
} from "./interchange-data";
import { InterchangeCreateDialog, InterchangeEditDialog } from "./interchange-dialogs";
import { InterTypeBadge } from "./interchange-type-badge";

type SortMode = "links" | "name";

const TYPE_FILTERS = [
  { value: "all", label: "全部类型" },
  { value: "hub", label: "枢纽" },
  { value: "land", label: "落地互通" },
] as const;

function stakeLabel(stake: number | null) {
  return typeof stake === "number" ? `K${stake.toFixed(2)}` : null;
}

/** 单张互通卡片：头部是互通本体，下面列出它连接的每条高速 */
function RelationCard({
  interchange,
  links,
  districtName,
  geometryCount,
  onEdit,
}: {
  interchange: Interchange;
  links: ExpresswayLink[];
  districtName: string;
  geometryCount: number;
  onEdit: () => void;
}) {
  const sortedLinks = React.useMemo(
    () =>
      [...links].sort((a, b) => (a.stake_km ?? Number.POSITIVE_INFINITY) - (b.stake_km ?? Number.POSITIVE_INFINITY)),
    [links],
  );

  const centerLabel = interchangeCenterLabel(interchange);

  return (
    <article className="border-border/70 bg-background hover:border-primary/40 flex flex-col rounded-xl border p-4 transition-colors">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            href={`/dashboard/expressway/interchange/${interchange.id}`}
            className="hover:text-primary group inline-flex items-center gap-1 text-sm font-medium"
          >
            <span className="truncate">{interchange.node_name ?? "未命名互通"}</span>
            <ExternalLink className="text-muted-foreground group-hover:text-primary size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
          </Link>
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
            {interchange.node_code ? <span>{interchange.node_code}</span> : null}
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" />
              {districtName}
            </span>
            {centerLabel ? (
              <span className="inline-flex items-center gap-1" title="GCJ02 中心点">
                <Crosshair className="size-3" />
                {centerLabel}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex items-center gap-1">
            <InterTypeBadge type={interchange.inter_type} />
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label={`编辑 ${interchange.node_name ?? "互通"}`}
              onClick={onEdit}
            >
              <PencilLine />
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1">
            {centerLabel ? (
              <Badge className="gap-1 rounded-sm border border-sky-500/20 bg-sky-500/10 font-medium text-sky-700 dark:text-sky-300">
                <Crosshair className="size-3" />
                中心点已设
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground gap-1 rounded-sm border font-normal">
                <CircleDashed className="size-3" />
                中心点未设
              </Badge>
            )}
            {geometryCount > 0 ? (
              <Badge className="gap-1 rounded-sm border border-emerald-500/20 bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-3" />
                几何 {geometryCount} 条
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground gap-1 rounded-sm border font-normal">
                <CircleDashed className="size-3" />
                几何未设
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-1.5 border-t pt-3 text-xs">
        <Waypoints className="text-muted-foreground size-3.5" />
        <span className="text-muted-foreground">关联高速</span>
        <Badge variant="secondary" className="rounded-sm px-1.5 py-0 text-[11px] tabular-nums">
          {sortedLinks.length}
        </Badge>
      </div>

      {sortedLinks.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1.5">
          {sortedLinks.map((link) => {
            const stake = stakeLabel(link.stake_km);
            return (
              <li
                key={link.expressway_id}
                className="bg-muted/40 flex items-center gap-2 rounded-md px-2 py-1.5 text-xs"
              >
                {link.number ? (
                  <Badge variant="outline" className="rounded-sm font-mono text-[10px]">
                    {link.number}
                  </Badge>
                ) : null}
                <span className="min-w-0 flex-1 truncate font-medium">{link.label}</span>
                {stake ? <span className="text-muted-foreground shrink-0 font-mono tabular-nums">{stake}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground mt-2 flex items-center gap-1.5 py-2 text-xs">
          <CornerDownRight className="size-3.5" />
          未关联高速
        </p>
      )}

      <Link
        href={`/dashboard/expressway/interchange/${interchange.id}/geometry`}
        className="text-muted-foreground hover:text-primary mt-auto flex items-center gap-1.5 pt-3 text-xs"
      >
        <Waypoints className="size-3.5" />
        查看几何
      </Link>
    </article>
  );
}

const GEOMETRY_FILTERS = [
  { value: "all", label: "全部几何状态" },
  { value: "set", label: "已设几何" },
  { value: "unset", label: "未设几何" },
] as const;

const CENTER_FILTERS = [
  { value: "all", label: "全部中心点状态" },
  { value: "set", label: "已设中心点" },
  { value: "unset", label: "未设中心点" },
] as const;

export function InterchangeRelationView() {
  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState<string>("all");
  const [expresswayFilter, setExpresswayFilter] = React.useState<string>("all");
  const [geometryFilter, setGeometryFilter] = React.useState<string>("all");
  const [centerFilter, setCenterFilter] = React.useState<string>("all");
  const [sortMode, setSortMode] = React.useState<SortMode>("links");
  const [isCreating, setIsCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<Interchange | null>(null);

  const {
    data: interchanges = [],
    error,
    isLoading,
  } = useSWR([INTERCHANGES_KEY], fetchInterchanges, { revalidateOnFocus: false });

  const { data: links } = useSWR([LINKS_KEY], fetchInterchangeLinks, { revalidateOnFocus: false });
  const { data: geometryCounts } = useSWR([GEOMETRY_KEY], fetchInterchangeGeometryCounts, {
    revalidateOnFocus: false,
  });

  const districtCodes = React.useMemo(
    () => [...new Set(interchanges.map((row) => row.district).filter((code): code is string => Boolean(code)))].sort(),
    [interchanges],
  );

  const { data: districtNames } = useSWR(
    districtCodes.length > 0 ? [DISTRICT_MAP_KEY_PREFIX, districtCodes.join(",")] : null,
    () => fetchDistrictNames(districtCodes),
    { revalidateOnFocus: false },
  );

  const { data: jiangsuExpressways } = useSWR("jiangsu_expressway_options", fetchJiangsuExpresswayOptions, {
    revalidateOnFocus: false,
  });

  // 筛选下拉只列江苏高速，且限定在互通关联里出现过的，避免全量列表太长
  const expresswayOptions = React.useMemo(() => {
    if (!links || !jiangsuExpressways) return [];
    const meta = links.meta;

    return jiangsuExpressways
      .filter((item) => meta[item.id])
      .map((item) => ({ id: item.id, number: item.number, label: meta[item.id].label }))
      .sort((a, b) => (a.number ?? "\uffff").localeCompare(b.number ?? "\uffff"));
  }, [links, jiangsuExpressways]);

  const filtered = React.useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const byInterchange = links?.byInterchange ?? {};

    return interchanges
      .filter((item) => {
        if (typeFilter !== "all" && item.inter_type !== typeFilter) return false;

        const count = geometryCounts?.[item.id] ?? 0;
        if (geometryFilter === "set" && count === 0) return false;
        if (geometryFilter === "unset" && count > 0) return false;

        const hasCenter = hasInterchangeCenter(item);
        if (centerFilter === "set" && !hasCenter) return false;
        if (centerFilter === "unset" && hasCenter) return false;

        const itemLinks = byInterchange[item.id] ?? [];

        if (expresswayFilter !== "all" && !itemLinks.some((link) => link.expressway_id === expresswayFilter)) {
          return false;
        }

        if (!keyword) return true;

        const haystack = [
          item.node_name ?? "",
          item.node_code ?? "",
          ...itemLinks.flatMap((link) => [link.number ?? "", link.label, link.name ?? ""]),
        ]
          .join(" ")
          .toLowerCase();

        return haystack.includes(keyword);
      })
      .sort((a, b) => {
        if (sortMode === "name") {
          return (a.node_name ?? "").localeCompare(b.node_name ?? "", "zh-Hans-CN");
        }
        // 默认按关联高速数量从多到少
        const countDiff = (byInterchange[b.id]?.length ?? 0) - (byInterchange[a.id]?.length ?? 0);
        if (countDiff !== 0) return countDiff;
        return (a.node_name ?? "").localeCompare(b.node_name ?? "", "zh-Hans-CN");
      });
  }, [
    interchanges,
    links,
    geometryCounts,
    search,
    typeFilter,
    expresswayFilter,
    geometryFilter,
    centerFilter,
    sortMode,
  ]);

  const totalLinks = React.useMemo(
    () => Object.values(links?.byInterchange ?? {}).reduce((sum, list) => sum + list.length, 0),
    [links],
  );

  const isLoadingRows = isLoading && interchanges.length === 0;

  let body: React.ReactNode;
  if (isLoadingRows) {
    body = (
      <div className="text-muted-foreground flex h-40 items-center justify-center gap-2 text-sm">
        <Spinner className="size-4" /> 加载中…
      </div>
    );
  } else if (error) {
    body = (
      <div className="flex h-40 flex-col items-center justify-center gap-1">
        <p className="text-destructive text-sm font-medium">加载失败</p>
        <p className="text-muted-foreground text-sm">{error instanceof Error ? error.message : "未知错误"}</p>
      </div>
    );
  } else if (filtered.length === 0) {
    body = (
      <div className="flex h-40 flex-col items-center justify-center gap-1">
        <p className="text-sm font-medium">没有匹配的互通</p>
        <p className="text-muted-foreground text-sm">换个关键词，或者清空筛选条件试试。</p>
      </div>
    );
  } else {
    body = (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((item) => (
          <RelationCard
            key={item.id}
            interchange={item}
            links={links?.byInterchange[item.id] ?? []}
            districtName={item.district ? (districtNames?.[item.district] ?? item.district) : "未知行政区"}
            geometryCount={geometryCounts?.[item.id] ?? 0}
            onEdit={() => setEditing(item)}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="border-border/70 bg-background overflow-hidden rounded-xl border">
      <div className="flex flex-col gap-3 border-b px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <InputGroup className="bg-background w-full sm:w-64">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索互通名称、编码或高速"
            />
          </InputGroup>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className={cn("border-dashed", typeFilter !== "all" && "bg-muted border-solid")}
              >
                {TYPE_FILTERS.find((item) => item.value === typeFilter)?.label ?? "全部类型"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuRadioGroup value={typeFilter} onValueChange={setTypeFilter}>
                {TYPE_FILTERS.map((item) => (
                  <DropdownMenuRadioItem key={item.value} value={item.value}>
                    {item.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className={cn("border-dashed", geometryFilter !== "all" && "bg-muted border-solid")}
              >
                {GEOMETRY_FILTERS.find((item) => item.value === geometryFilter)?.label ?? "全部几何状态"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuRadioGroup value={geometryFilter} onValueChange={setGeometryFilter}>
                {GEOMETRY_FILTERS.map((item) => (
                  <DropdownMenuRadioItem key={item.value} value={item.value}>
                    {item.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className={cn("border-dashed", centerFilter !== "all" && "bg-muted border-solid")}
              >
                {CENTER_FILTERS.find((item) => item.value === centerFilter)?.label ?? "全部中心点状态"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuRadioGroup value={centerFilter} onValueChange={setCenterFilter}>
                {CENTER_FILTERS.map((item) => (
                  <DropdownMenuRadioItem key={item.value} value={item.value}>
                    {item.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className={cn("border-dashed", expresswayFilter !== "all" && "bg-muted border-solid")}
              >
                {expresswayFilter === "all"
                  ? "全部高速"
                  : (expresswayOptions.find((item) => item.id === expresswayFilter)?.label ?? "全部高速")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-80 w-48 overflow-y-auto">
              <DropdownMenuRadioGroup value={expresswayFilter} onValueChange={setExpresswayFilter}>
                <DropdownMenuRadioItem value="all">全部高速</DropdownMenuRadioItem>
                {expresswayOptions.map((item) => (
                  <DropdownMenuRadioItem key={item.id} value={item.id}>
                    <span className="flex items-center gap-2">
                      {item.number ? (
                        <Badge variant="outline" className="rounded-sm font-mono text-[10px]">
                          {item.number}
                        </Badge>
                      ) : null}
                      {item.label}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="outline"
            className="border-dashed"
            onClick={() => setSortMode(sortMode === "links" ? "name" : "links")}
          >
            <ArrowUpDown />
            {sortMode === "links" ? "按关联数" : "按名称"}
          </Button>

          {DISTRICT_PREFIX ? (
            <Badge variant="outline" className="text-muted-foreground rounded-sm text-xs font-normal">
              仅江苏（{DISTRICT_PREFIX} 开头）
            </Badge>
          ) : null}

          {(search ||
            typeFilter !== "all" ||
            expresswayFilter !== "all" ||
            geometryFilter !== "all" ||
            centerFilter !== "all") && (
            <Button
              variant="destructive"
              onClick={() => {
                setSearch("");
                setTypeFilter("all");
                setExpresswayFilter("all");
                setGeometryFilter("all");
                setCenterFilter("all");
              }}
            >
              <X data-icon="inline-start" />
              重置
            </Button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 lg:justify-end">
          <div className="text-muted-foreground flex items-center gap-1.5 text-sm">
            {isLoading && interchanges.length > 0 && <Spinner className="size-3.5" />}
            <span>
              {filtered.length} / {interchanges.length} 个互通 · {totalLinks} 条关联 · 已设几何{" "}
              {interchanges.filter((item) => (geometryCounts?.[item.id] ?? 0) > 0).length} 个 · 已设中心点{" "}
              {interchanges.filter(hasInterchangeCenter).length} 个
            </span>
          </div>
          <Button size="sm" onClick={() => setIsCreating(true)}>
            <Plus data-icon="inline-start" />
            新增互通
          </Button>
        </div>
      </div>

      <div className="p-4">{body}</div>

      <InterchangeEditDialog
        open={!!editing}
        interchange={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        onSaved={() => refreshInterchangeCaches()}
      />
      <InterchangeCreateDialog
        open={isCreating}
        onOpenChange={setIsCreating}
        onSaved={() => refreshInterchangeCaches()}
      />
    </div>
  );
}
