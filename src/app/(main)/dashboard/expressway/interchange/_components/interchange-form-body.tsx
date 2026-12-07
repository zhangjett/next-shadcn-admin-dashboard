"use client";

import * as React from "react";

import { CircleAlert, Plus, Trash2 } from "lucide-react";
import useSWR from "swr";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  createInterchange,
  fetchJiangsuCityOptions,
  fetchJiangsuDistrictOptions,
  fetchJiangsuExpresswayOptions,
  updateInterchange,
} from "@/data/expressway";
import type { InterchangeLinkInput } from "@/types/expressway";

import { fetchInterchangeLinkRows, type Interchange, type InterchangeLinkRow } from "./interchange-data";

const INTER_TYPE_OPTIONS = [
  { value: "hub", label: "枢纽" },
  { value: "land", label: "落地互通" },
] as const;

const LINK_ROLE_OPTIONS = [
  { value: "hub", label: "枢纽" },
  { value: "ramp", label: "匝道" },
] as const;

type LinkDraft = {
  key: string;
  expresswayId: string;
  stakeKmText: string;
  linkRole: string;
};

let linkDraftSeq = 0;

function nextLinkKey(): string {
  linkDraftSeq += 1;
  return `link-${linkDraftSeq}`;
}

function newLinkDraft(): LinkDraft {
  return { key: nextLinkKey(), expresswayId: "", stakeKmText: "", linkRole: "hub" };
}

export type InterchangeFormModeProps = { mode: "create" } | { mode: "edit"; interchange: Interchange };

export type InterchangeFormActions = {
  onCancel: () => void;
  onSaved: () => void;
};

/** 互通表单主体，无头部/底部包装，由外部容器负责标题与按钮 */
export function InterchangeFormBody(props: InterchangeFormModeProps & InterchangeFormActions) {
  const isCreate = props.mode === "create";
  const interchange = props.mode === "edit" ? props.interchange : null;
  const { onCancel, onSaved } = props;

  const [nodeName, setNodeName] = React.useState(interchange?.node_name ?? "");
  const [nodeCode, setNodeCode] = React.useState(interchange?.node_code ?? "");
  // 新建默认枢纽；编辑时沿用原值
  const [interType, setInterType] = React.useState(interchange?.inter_type ?? "hub");
  // 市 + 区县两级联动，与收费站表单同一套数据源
  const districtInit = interchange?.district?.trim() ?? "";
  const [district, setDistrict] = React.useState(districtInit);
  const [selectedCity, setSelectedCity] = React.useState(
    districtInit.length >= 4 ? `${districtInit.slice(0, 4)}00` : "",
  );
  const [links, setLinks] = React.useState<LinkDraft[]>([]);
  // 编辑时先回填已有关联；create 无需加载。edit 初始必须为 false，否则回填 effect 被短路
  const [linksLoaded, setLinksLoaded] = React.useState(isCreate);

  const { data: expressways = [], isLoading: isLoadingExpressways } = useSWR(
    "jiangsu_expressway_options",
    fetchJiangsuExpresswayOptions,
    { revalidateOnFocus: false },
  );
  const { data: cityOptions = [], isLoading: isLoadingCities } = useSWR(
    "jiangsu_city_options",
    fetchJiangsuCityOptions,
    { revalidateOnFocus: false },
  );
  const { data: allDistrictOptions = [], isLoading: isLoadingDistricts } = useSWR(
    "jiangsu_district_options",
    fetchJiangsuDistrictOptions,
    { revalidateOnFocus: false },
  );
  const { data: existingLinks, isLoading: isLoadingLinks } = useSWR(
    isCreate ? null : ["interchange_link_rows", interchange?.id ?? ""],
    () => fetchInterchangeLinkRows(interchange?.id ?? ""),
    { revalidateOnFocus: false },
  );

  React.useEffect(() => {
    if (isCreate || linksLoaded || !existingLinks) return;

    setLinks(
      existingLinks.map((row: InterchangeLinkRow) => ({
        key: nextLinkKey(),
        expresswayId: row.expressway_id,
        stakeKmText: row.stake_km === null ? "" : String(row.stake_km),
        linkRole: row.link_role ?? "hub",
      })),
    );
    setLinksLoaded(true);
  }, [isCreate, linksLoaded, existingLinks]);

  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const citySelectOptions = React.useMemo(
    () =>
      cityOptions.map((item) => ({
        value: item.code,
        label: item.full_name ?? item.name ?? item.code,
      })),
    [cityOptions],
  );

  const districtSelectOptions = React.useMemo(() => {
    const cityPrefix = selectedCity.slice(0, 4);
    const options = allDistrictOptions
      .filter((item) => cityPrefix && item.code.startsWith(cityPrefix))
      .map((item) => ({
        value: item.code,
        label: item.full_name ?? item.name ?? item.code,
      }));
    const current = district.trim();
    // 编辑时原区县码不在字典里（如开发区 320971），额外保留当前值避免空白
    if (current && !options.some((option) => option.value === current)) {
      options.unshift({ value: current, label: `${current}（原值）` });
    }
    return options;
  }, [allDistrictOptions, selectedCity, district]);

  function handleCityChange(cityCode: string) {
    setSelectedCity(cityCode);
    setDistrict("");
  }

  function updateLink(key: string, patch: Partial<Omit<LinkDraft, "key">>) {
    setLinks((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function removeLink(key: string) {
    setLinks((prev) => prev.filter((item) => item.key !== key));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = nodeName.trim();
    if (!trimmedName) {
      setErrorMessage("互通名称不能为空");
      return;
    }

    const parsedLinks: InterchangeLinkInput[] = [];

    for (const draft of links) {
      if (!draft.expresswayId) {
        setErrorMessage("高速关联里有没有选择高速的行，请补选或删除该行");
        return;
      }

      const stakeKm = draft.stakeKmText.trim() === "" ? null : Number(draft.stakeKmText);

      if (stakeKm !== null && !Number.isFinite(stakeKm)) {
        setErrorMessage("桩号必须是数字");
        return;
      }

      if (parsedLinks.some((item) => item.expresswayId === draft.expresswayId)) {
        setErrorMessage("同一条高速重复关联了，请合并或删除重复行");
        return;
      }

      parsedLinks.push({
        expresswayId: draft.expresswayId,
        stakeKm,
        linkRole: draft.linkRole.trim() || null,
      });
    }

    setSubmitting(true);
    try {
      const base = {
        nodeName: trimmedName,
        nodeCode: nodeCode.trim() || null,
        interType: interType.trim() || null,
        district: district.trim() || null,
      };

      if (isCreate) {
        await createInterchange({ ...base, links: parsedLinks });
      } else if (interchange) {
        await updateInterchange({ id: interchange.id, ...base, links: parsedLinks });
      }

      onSaved();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  const showLinksLoading = !isCreate && isLoadingLinks && links.length === 0;

  function districtPlaceholder(): string {
    if (!selectedCity) return "请先选择市";
    if (isLoadingDistricts) return "加载中…";
    return "选择区县";
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {errorMessage ? (
        <Alert variant="destructive">
          <CircleAlert data-icon="inline-start" />
          <AlertTitle>{isCreate ? "新增失败" : "保存失败"}</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="interchange-name">名称</Label>
          <Input
            id="interchange-name"
            value={nodeName}
            onChange={(event) => setNodeName(event.target.value)}
            placeholder="例如：东山枢纽"
            autoFocus
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="interchange-code">编码</Label>
          <Input
            id="interchange-code"
            value={nodeCode}
            onChange={(event) => setNodeCode(event.target.value)}
            placeholder={isCreate ? "留空自动生成 IC-xxxxxxxx" : "IC-xxxxxxxx"}
            className="font-mono"
          />
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="interchange-type">类型</Label>
          <Select value={interType} onValueChange={setInterType}>
            <SelectTrigger id="interchange-type">
              <SelectValue placeholder="选择类型" />
            </SelectTrigger>
            <SelectContent>
              {INTER_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="interchange-city">所属市</Label>
          <Select value={selectedCity} onValueChange={handleCityChange} disabled={isLoadingCities || submitting}>
            <SelectTrigger id="interchange-city" className="w-full">
              <SelectValue placeholder={isLoadingCities ? "加载中…" : "选择市"} />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {citySelectOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <span className="font-mono text-xs">{option.value}</span>
                  <span className="ml-2">{option.label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="interchange-district">行政区（区县）</Label>
          <Select
            value={district}
            onValueChange={setDistrict}
            disabled={!selectedCity || isLoadingDistricts || submitting}
          >
            <SelectTrigger id="interchange-district" className="w-full">
              <SelectValue placeholder={districtPlaceholder()} />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {districtSelectOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <span className="font-mono text-xs">{option.value}</span>
                  <span className="ml-2">{option.label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="border-border/60 bg-muted/30 flex flex-col gap-3 rounded-lg border p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">高速关联（可多条）</span>
            <span className="text-muted-foreground text-xs">
              每条关联写入 expressway_interchange_road；
              {isCreate ? "不添加则仅创建互通本体。" : "改动保存后按差量同步关联。"}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoadingExpressways || submitting || !linksLoaded}
            onClick={() => setLinks((prev) => [...prev, newLinkDraft()])}
          >
            <Plus data-icon="inline-start" />
            添加高速
          </Button>
        </div>

        {showLinksLoading ? (
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner className="size-3.5" /> 正在加载已有关联…
          </div>
        ) : null}

        {links.length === 0 && (isCreate || linksLoaded) ? (
          <p className="text-muted-foreground text-xs">暂无高速关联，点「添加高速」建立第一条。</p>
        ) : null}

        <div className="flex flex-col gap-2">
          {links.map((draft) => (
            <div key={draft.key} className="flex items-end gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Select
                  value={draft.expresswayId}
                  onValueChange={(value) => updateLink(draft.key, { expresswayId: value })}
                  disabled={isLoadingExpressways || submitting}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={isLoadingExpressways ? "加载中…" : "选择江苏高速"} />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {expressways.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        <span className="font-mono">{item.number ?? "未知编号"}</span>
                        {item.name ? <span className="text-muted-foreground ml-1.5">{item.name}</span> : null}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="w-28 shrink-0">
                <Input
                  value={draft.stakeKmText}
                  onChange={(event) => updateLink(draft.key, { stakeKmText: event.target.value })}
                  placeholder="桩号 km"
                  inputMode="decimal"
                  className="font-mono"
                  aria-label="桩号（km）"
                  disabled={submitting}
                />
              </div>
              <div className="w-24 shrink-0">
                <Select
                  value={draft.linkRole}
                  onValueChange={(value) => updateLink(draft.key, { linkRole: value })}
                  disabled={submitting}
                >
                  <SelectTrigger aria-label="关联方式">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LINK_ROLE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label="删除该关联"
                disabled={submitting}
                onClick={() => removeLink(draft.key)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
          取消
        </Button>
        <Button type="submit" disabled={submitting || (!isCreate && !linksLoaded)}>
          {submitting ? <Spinner className="size-4" /> : null}
          {isCreate ? "新增" : "保存"}
        </Button>
      </div>
    </form>
  );
}
