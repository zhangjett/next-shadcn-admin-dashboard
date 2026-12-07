"use client";

import * as React from "react";

import {
  type ColumnFiltersState,
  type ColumnVisibilityState,
  type ExpandedState,
  type GroupingState,
  useTable,
} from "@tanstack/react-table";
import { cn } from "cn";
import { ChevronRight, ListFilter, Plus, Search, X } from "lucide-react";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dataTableFeatures } from "@/lib/data-table-features";

import { createInterchangeColumns } from "./interchange-columns";
import {
  DISTRICT_MAP_KEY_PREFIX,
  DISTRICT_PREFIX,
  fetchDistrictNames,
  fetchInterchangeLinks,
  fetchInterchanges,
  INTERCHANGES_KEY,
  type Interchange,
  type InterchangeRow,
  LINKS_KEY,
  refreshInterchangeCaches,
  toPlainRow,
} from "./interchange-data";
import { InterchangeCreateDialog, InterchangeEditDialog } from "./interchange-dialogs";
import { InterTypeBadge } from "./interchange-type-badge";

const GROUPING_OPTIONS = [
  { value: "none", label: "不分组" },
  { value: "inter_type", label: "按类型分组" },
  { value: "district", label: "按行政区分组" },
  { value: "expressway", label: "按高速公路分组" },
] as const;

const NUMERIC_COLUMN_IDS = new Set(["stake_km"]);

// 兼容原有 import（columns.tsx 从本文件引用类型）
export type { Interchange, InterchangeRow } from "./interchange-data";

function ExpresswayGroupLabel({
  expresswayId,
  meta,
}: {
  expresswayId: string;
  meta?: { number: string | null; label: string; name: string | null };
}) {
  if (!expresswayId) {
    return <span className="text-muted-foreground text-sm font-medium">未关联高速</span>;
  }

  return (
    <span className="flex items-center gap-2">
      {meta?.number ? (
        <Badge variant="outline" className="rounded-sm font-mono text-[11px]">
          {meta.number}
        </Badge>
      ) : null}
      <span className="text-sm font-medium">{meta?.label ?? "未知高速"}</span>
    </span>
  );
}

export function InterchangeTable() {
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([]);
  const [grouping, setGrouping] = React.useState<GroupingState>(["expressway"]);
  const [expanded, setExpanded] = React.useState<ExpandedState>({});
  const [isCreating, setIsCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<Interchange | null>(null);

  const handleEdit = React.useCallback((row: InterchangeRow) => {
    setEditing(row);
  }, []);

  const {
    data = [],
    error,
    isLoading,
    isValidating,
  } = useSWR([INTERCHANGES_KEY], fetchInterchanges, {
    revalidateOnFocus: false,
  });

  const districtCodes = React.useMemo(
    () => [...new Set(data.map((row) => row.district).filter((code): code is string => Boolean(code)))].sort(),
    [data],
  );

  const { data: districtNames } = useSWR(
    districtCodes.length > 0 ? [DISTRICT_MAP_KEY_PREFIX, districtCodes.join(",")] : null,
    () => fetchDistrictNames(districtCodes),
    { revalidateOnFocus: false },
  );

  const { data: links, isLoading: linksLoading } = useSWR([LINKS_KEY], fetchInterchangeLinks, {
    revalidateOnFocus: false,
  });

  const columns = React.useMemo(
    () => createInterchangeColumns(districtNames ?? {}, { onEdit: handleEdit }),
    [districtNames, handleEdit],
  );

  const groupBy = grouping[0] ?? "none";

  // 按高速公路分组时，一个互通会按它所属的每条高速各出现一次
  const tableData = React.useMemo<InterchangeRow[]>(() => {
    if (groupBy !== "expressway" || !links) return data.map(toPlainRow);

    const rows: InterchangeRow[] = [];

    for (const row of data) {
      const list = links.byInterchange[row.id];

      if (!list || list.length === 0) {
        rows.push(toPlainRow(row));
        continue;
      }

      for (const link of list) {
        rows.push({
          ...row,
          rowKey: `${row.id}:${link.expressway_id}`,
          expressway_id: link.expressway_id,
          expressway_label: link.label,
          expressway_number: link.number,
          expressway_name: link.name,
          stake_km: link.stake_km,
        });
      }
    }

    // 让同一组高速的行连续出现，组顺序即高速编号顺序；未关联的排在最后
    rows.sort((a, b) => {
      const an = a.expressway_number ?? "\uffff";
      const bn = b.expressway_number ?? "\uffff";

      if (an !== bn) return an < bn ? -1 : 1;

      const aid = a.expressway_id ?? "";
      const bid = b.expressway_id ?? "";

      if (aid !== bid) return aid < bid ? -1 : 1;

      // 同一条高速内按桩号顺着线路排，缺桩号的排最后
      const as = a.stake_km ?? Number.POSITIVE_INFINITY;
      const bs = b.stake_km ?? Number.POSITIVE_INFINITY;

      if (as !== bs) return as - bs;

      return (a.node_name ?? "").localeCompare(b.node_name ?? "", "zh-Hans-CN");
    });

    return rows;
  }, [data, links, groupBy]);

  // 桩号是「互通-高速」关联上的属性，只有按高速公路分组时才有意义
  const columnVisibility = React.useMemo<ColumnVisibilityState>(
    () => ({ search: false, expressway: false, stake_km: groupBy === "expressway" }),
    [groupBy],
  );

  const table = useTable({
    features: dataTableFeatures,
    data: tableData,
    columns,
    state: { columnFilters, grouping, expanded, columnVisibility },
    onColumnFiltersChange: setColumnFilters,
    onGroupingChange: setGrouping,
    onExpandedChange: setExpanded,
    getRowId: (row) => row.rowKey,
    enableSorting: false,
    groupedColumnMode: false,
    // v9 里两个都为 false 时展开行模型不会真正展开子行
    paginateExpandedRows: true,
    autoResetPageIndex: false,
    // 数据异步加载会触发行结构变化，别把展开状态重置掉
    autoResetExpanded: false,
    initialState: {
      // 分组行会占用 pageSize，这里干脆不分页，直接渲染全部行
      pagination: { pageIndex: 0, pageSize: Number.POSITIVE_INFINITY },
    },
  });

  const searchValue = (table.getColumn("search")?.getFilterValue() as string | undefined) ?? "";
  const groupByLabel = GROUPING_OPTIONS.find((option) => option.value === groupBy)?.label ?? "不分组";
  const rows = table.getRowModel().rows;
  const leafRows = table.getFilteredRowModel().rows;
  const uniqueCount = new Set(leafRows.map((row) => row.original.id)).size;
  // 未关联高速的互通只是单独成组，不计入关联条数
  const linkCount = leafRows.filter((row) => row.original.expressway_id).length;
  const groupCount = rows.filter((row) => row.getIsGrouped()).length;
  const columnCount = table.getVisibleLeafColumns().length;
  const isExpresswayGrouping = groupBy === "expressway";
  const isLoadingRows = (isLoading && data.length === 0) || (isExpresswayGrouping && linksLoading && !links);

  function districtLabel(code: string) {
    return districtNames?.[code] ?? (code || "未知行政区");
  }

  function changeGrouping(value: string) {
    table.setGrouping(value === "none" ? [] : [value]);
    table.toggleAllRowsExpanded(false);
  }

  let tableBody: React.ReactNode;

  if (isLoadingRows) {
    tableBody = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columnCount} className="text-muted-foreground h-40 text-center">
          <span className="inline-flex items-center gap-2 text-sm">
            <Spinner className="size-4" /> 加载中…
          </span>
        </TableCell>
      </TableRow>
    );
  } else if (error) {
    tableBody = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columnCount} className="h-40 text-center">
          <div className="flex flex-col items-center gap-1">
            <p className="text-destructive text-sm font-medium">加载失败</p>
            <p className="text-muted-foreground text-sm">{error instanceof Error ? error.message : "未知错误"}</p>
          </div>
        </TableCell>
      </TableRow>
    );
  } else if (rows.length === 0) {
    tableBody = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columnCount} className="h-40 text-center">
          <div className="flex flex-col items-center gap-1">
            <p className="text-sm font-medium">没有匹配的互通</p>
            <p className="text-muted-foreground text-sm">换个关键词，或者清空筛选条件试试。</p>
          </div>
        </TableCell>
      </TableRow>
    );
  } else {
    tableBody = rows.map((row) => {
      if (row.getIsGrouped()) {
        const isExpanded = row.getIsExpanded();
        const count = row.getLeafRows().length;
        const groupColumnId = row.groupingColumnId;
        const groupingValue = String(row.groupingValue ?? "");

        let groupLabel: React.ReactNode;

        if (groupColumnId === "expressway") {
          groupLabel = <ExpresswayGroupLabel expresswayId={groupingValue} meta={links?.meta[groupingValue]} />;
        } else if (groupColumnId === "inter_type") {
          groupLabel = <InterTypeBadge type={typeof row.groupingValue === "string" ? row.groupingValue : null} />;
        } else {
          groupLabel = <span className="text-sm font-medium">{districtLabel(groupingValue)}</span>;
        }

        return (
          <TableRow key={row.id} className="bg-muted/40 hover:bg-muted/50 border-border/60">
            <TableCell colSpan={columnCount} className="py-2">
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => row.toggleExpanded()}
                className="flex w-full items-center gap-2 text-left"
              >
                <ChevronRight
                  className={cn(
                    "text-muted-foreground size-3.5 shrink-0 transition-transform",
                    isExpanded && "rotate-90",
                  )}
                />
                {groupLabel}
                <span className="text-muted-foreground text-xs tabular-nums">{count} 个互通</span>
              </button>
            </TableCell>
          </TableRow>
        );
      }

      return (
        <TableRow key={row.id} className="border-border/60 hover:bg-muted/20">
          {row.getVisibleCells().map((cell) => (
            <TableCell
              key={cell.id}
              className={cn("py-3 align-middle", NUMERIC_COLUMN_IDS.has(cell.column.id) && "text-right")}
            >
              {cell.getIsPlaceholder() ? null : <table.FlexRender cell={cell} />}
            </TableCell>
          ))}
        </TableRow>
      );
    });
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
              value={searchValue}
              onChange={(event) => {
                table.getColumn("search")?.setFilterValue(event.target.value || undefined);
              }}
              placeholder="搜索互通名称、编码或高速"
            />
          </InputGroup>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className={cn("border-dashed", groupBy !== "none" && "bg-muted text-foreground border-solid")}
              >
                <ListFilter data-icon="inline-start" />
                {groupByLabel}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-44">
              <DropdownMenuRadioGroup
                value={groupBy}
                onValueChange={(value) => {
                  changeGrouping(value);
                }}
              >
                {GROUPING_OPTIONS.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {DISTRICT_PREFIX ? (
            <Badge variant="outline" className="text-muted-foreground rounded-sm text-xs font-normal">
              仅江苏（{DISTRICT_PREFIX} 开头）
            </Badge>
          ) : null}
          {searchValue ? (
            <Button
              variant="destructive"
              onClick={() => {
                table.getColumn("search")?.setFilterValue(undefined);
              }}
            >
              <X data-icon="inline-start" />
              重置
            </Button>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2 lg:justify-end">
          <div className="text-muted-foreground flex items-center gap-1.5 text-sm">
            {isValidating && !isLoading && <Spinner className="size-3.5" />}
            <span>
              共 {uniqueCount} 个互通
              {isExpresswayGrouping ? ` · ${linkCount} 条线路关联` : ""}
            </span>
          </div>
          <Button size="sm" onClick={() => setIsCreating(true)}>
            <Plus data-icon="inline-start" />
            新增互通
          </Button>
        </div>
      </div>

      <Table className="**:data-[slot=table-cell]:px-4 **:data-[slot=table-head]:px-4">
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="hover:bg-transparent">
              {headerGroup.headers.map((header) => (
                <TableHead
                  key={header.id}
                  colSpan={header.colSpan}
                  className={cn(
                    "text-muted-foreground h-11 font-medium",
                    NUMERIC_COLUMN_IDS.has(header.column.id) && "text-right",
                  )}
                >
                  {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>{tableBody}</TableBody>
      </Table>

      <div className="flex flex-col gap-3 border-t px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-muted-foreground text-sm">
          共 {uniqueCount} 个互通
          {isExpresswayGrouping ? ` · ${linkCount} 条线路关联` : ""}
          {grouping.length > 0 ? ` · ${groupCount} 个分组` : ""}
        </div>
        {grouping.length > 0 ? (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => table.toggleAllRowsExpanded(true)}>
              展开全部
            </Button>
            <Button variant="ghost" size="sm" onClick={() => table.toggleAllRowsExpanded(false)}>
              收起全部
            </Button>
          </div>
        ) : null}
      </div>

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
