"use client";

import * as React from "react";

import { CircleAlert } from "lucide-react";
import useSWR from "swr";

import { formatStakeKm } from "@/app/(main)/dashboard/expressway/section/_components/section-node-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  createTollStation,
  fetchJiangsuCityOptions,
  fetchJiangsuDistrictOptions,
  fetchJiangsuExpresswayOptions,
  updateTollStation,
} from "@/data/expressway";
import type { TollStationRow } from "@/types/expressway";

const STATION_TYPE_OPTIONS = [
  { value: "ramp", label: "匝道站" },
  { value: "mainline", label: "主线站" },
  { value: "province_border", label: "省界站" },
] as const;

const CHARGE_MODE_OPTIONS = [
  { value: "closed", label: "封闭式" },
  { value: "open", label: "开放式" },
] as const;

export type TollStationFormModeProps = { mode: "create" } | { mode: "edit"; station: TollStationRow };

export type TollStationFormActions = {
  onCancel: () => void;
  onSaved: () => void;
};

/** 收费站表单主体，无头部/底部包装，由外部容器负责标题与按钮 */
export function TollStationFormBody(props: TollStationFormModeProps & TollStationFormActions) {
  const isCreate = props.mode === "create";
  const station = props.mode === "edit" ? props.station : null;
  const { onCancel, onSaved } = props;

  const [name, setName] = React.useState(station?.name ?? "");
  const [shortName, setShortName] = React.useState(station?.short_name ?? "");
  // 新建默认：匝道站 + 封闭式；编辑时沿用原值
  const [stationType, setStationType] = React.useState(station?.station_type ?? "ramp");
  const [chargeMode, setChargeMode] = React.useState(station?.charge_mode ?? "closed");
  const [openStatus, setOpenStatus] = React.useState(String(station?.open_status ?? 1));
  const [operator, setOperator] = React.useState(station?.operator ?? "");
  // 区县联动：district 存完整区县码，selectedCity 存所属市（区县码前4位+00）
  const districtInit = station?.district?.trim() ?? "";
  const [district, setDistrict] = React.useState(districtInit);
  const [selectedCity, setSelectedCity] = React.useState(
    districtInit.length >= 4 ? `${districtInit.slice(0, 4)}00` : "",
  );
  const [stakeKmText, setStakeKmText] = React.useState(
    station?.stake_km === null || !station ? "" : String(station.stake_km),
  );
  // 新建默认：关联高速时为主归属（is_primary=1）；编辑时沿用原值
  const [isPrimary, setIsPrimary] = React.useState(String(station?.is_primary ?? 1));

  // 新建时可选所属高速；编辑时高速归属只读（同路段表单）
  const [expresswayId, setExpresswayId] = React.useState("");
  const { data: expressways = [], isLoading: isLoadingOptions } = useSWR(
    isCreate ? "jiangsu_expressway_options" : null,
    fetchJiangsuExpresswayOptions,
    { revalidateOnFocus: false },
  );

  // 江苏市级 + 区县级行政区下拉（两级联动）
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

  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const hasExpresswayLink = isCreate ? Boolean(expresswayId) : Boolean(station?.expressway_id);

  // 市级下拉选项
  const citySelectOptions = React.useMemo(
    () =>
      cityOptions.map((item) => ({
        value: item.code,
        label: item.full_name ?? item.name ?? item.code,
      })),
    [cityOptions],
  );

  // 区县级下拉：按选中的市过滤（code 前4位 = 市码前4位）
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

  // 选市时重置区县，避免留下上一市的区县码
  function handleCityChange(cityCode: string) {
    setSelectedCity(cityCode);
    setDistrict("");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage("收费站名称不能为空");
      return;
    }

    const stakeKm = stakeKmText.trim() === "" ? null : Number(stakeKmText);
    if (stakeKm !== null && !Number.isFinite(stakeKm)) {
      setErrorMessage("桩号必须是数字");
      return;
    }

    setSubmitting(true);
    try {
      const base = {
        name: trimmedName,
        shortName: shortName.trim() || null,
        stationType: stationType.trim() || null,
        chargeMode: chargeMode.trim() || null,
        openStatus: openStatus === "0" ? 0 : 1,
        operator: operator.trim() || null,
        district: district.trim() || null,
      };

      if (isCreate) {
        await createTollStation({
          ...base,
          expresswayId: expresswayId || null,
          stakeKm,
          isPrimary: isPrimary === "1" ? 1 : 0,
        });
      } else if (station) {
        const linkFields = station.expressway_id
          ? {
              expresswayId: station.expressway_id,
              stakeKm,
              isPrimary: isPrimary === "1" ? 1 : 0,
            }
          : {};

        await updateTollStation({ id: station.id, ...base, ...linkFields });
      }

      onSaved();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSubmitting(false);
    }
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
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="toll-name">名称</Label>
          <Input
            id="toll-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：南京东收费站"
            autoFocus
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="toll-short-name">简称</Label>
          <Input
            id="toll-short-name"
            value={shortName}
            onChange={(event) => setShortName(event.target.value)}
            placeholder="例如：南京东"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="toll-station-type">类型</Label>
          <Select value={stationType} onValueChange={setStationType}>
            <SelectTrigger id="toll-station-type">
              <SelectValue placeholder="选择类型" />
            </SelectTrigger>
            <SelectContent>
              {STATION_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="toll-charge-mode">收费方式</Label>
          <Select value={chargeMode} onValueChange={setChargeMode}>
            <SelectTrigger id="toll-charge-mode">
              <SelectValue placeholder="选择收费方式" />
            </SelectTrigger>
            <SelectContent>
              {CHARGE_MODE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="toll-open-status">运营状态</Label>
          <Select value={openStatus} onValueChange={setOpenStatus}>
            <SelectTrigger id="toll-open-status">
              <SelectValue placeholder="选择运营状态" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">通行</SelectItem>
              <SelectItem value="0">关闭</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="toll-city">所属市</Label>
          <Select value={selectedCity} onValueChange={handleCityChange} disabled={isLoadingCities || submitting}>
            <SelectTrigger id="toll-city" className="w-full">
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
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="toll-district">行政区（区县）</Label>
          <Select
            value={district}
            onValueChange={setDistrict}
            disabled={!selectedCity || isLoadingDistricts || submitting}
          >
            <SelectTrigger id="toll-district" className="w-full">
              <SelectValue placeholder={!selectedCity ? "请先选择市" : isLoadingDistricts ? "加载中…" : "选择区县"} />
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

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="toll-operator">运营商</Label>
          <Input
            id="toll-operator"
            value={operator}
            onChange={(event) => setOperator(event.target.value)}
            placeholder="运营管理单位"
          />
        </div>
      </div>

      {isCreate ? (
        <div className="border-border/60 bg-muted/30 flex flex-col gap-4 rounded-lg border p-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">所属高速关联（选填）</span>
            <span className="text-muted-foreground text-xs">
              选择后同步写入 expressway_toll_station_road，收费站列表会按该高速归组展示；不选则仅创建收费站本体。
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="toll-expressway">所属高速</Label>
              <Select value={expresswayId} onValueChange={setExpresswayId} disabled={isLoadingOptions || submitting}>
                <SelectTrigger id="toll-expressway" className="w-full">
                  <SelectValue placeholder={isLoadingOptions ? "加载中…" : "不选 / 选择江苏高速"} />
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
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="toll-stake-km">桩号（km）</Label>
              <Input
                id="toll-stake-km"
                value={stakeKmText}
                onChange={(event) => setStakeKmText(event.target.value)}
                placeholder="例如：12.345"
                inputMode="decimal"
                className="font-mono"
                disabled={!hasExpresswayLink || submitting}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="toll-is-primary">是否主线站</Label>
              <Select value={isPrimary} onValueChange={setIsPrimary} disabled={!hasExpresswayLink || submitting}>
                <SelectTrigger id="toll-is-primary">
                  <SelectValue placeholder="选择是否主线" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">是</SelectItem>
                  <SelectItem value="0">否</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      ) : hasExpresswayLink && station ? (
        <div className="border-border/60 bg-muted/30 flex flex-col gap-4 rounded-lg border p-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">所属高速关联</span>
            <span className="text-muted-foreground text-xs">
              {[station.expressway_number, station.expressway_name].filter(Boolean).join(" · ") || "未关联高速"}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="toll-stake-km">桩号（km）</Label>
              <Input
                id="toll-stake-km"
                value={stakeKmText}
                onChange={(event) => setStakeKmText(event.target.value)}
                placeholder="例如：12.345"
                inputMode="decimal"
                className="font-mono"
              />
              {station.stake_km !== null ? (
                <span className="text-muted-foreground text-[11px]">当前显示：{formatStakeKm(station.stake_km)}</span>
              ) : null}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="toll-is-primary">是否主线站</Label>
              <Select value={isPrimary} onValueChange={setIsPrimary}>
                <SelectTrigger id="toll-is-primary">
                  <SelectValue placeholder="选择是否主线" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">是</SelectItem>
                  <SelectItem value="0">否</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">
          该收费站暂未关联到江苏高速，仅编辑基础信息。如需关联高速，请先在
          <code className="bg-muted mx-1 rounded px-1">expressway_toll_station_road</code> 中建立关联。
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
          取消
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? <Spinner className="size-4" /> : null}
          {isCreate ? "新增" : "保存"}
        </Button>
      </div>
    </form>
  );
}
