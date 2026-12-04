"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TollStationRow } from "@/types/expressway";

import { TollStationFormBody } from "./toll-station-form-body";

type EditDialogProps = {
  open: boolean;
  station: TollStationRow | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

export function TollStationEditDialog({ open, station, onOpenChange, onSaved }: EditDialogProps) {
  if (!station) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-xl"
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>编辑收费站</DialogTitle>
          <DialogDescription>
            修改 {station.name ?? "收费站"} 的基础信息{station.expressway_id ? " 及所属高速上的桩号" : ""}。
          </DialogDescription>
        </DialogHeader>
        <TollStationFormBody
          mode="edit"
          station={station}
          onCancel={() => onOpenChange(false)}
          onSaved={() => {
            onOpenChange(false);
            onSaved();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

type CreateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

export function TollStationCreateDialog({ open, onOpenChange, onSaved }: CreateDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-xl"
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>新增收费站</DialogTitle>
          <DialogDescription>
            新增收费站基础信息，可同时选择江苏高速建立归属关联，保存后按高速归组展示。
          </DialogDescription>
        </DialogHeader>
        <TollStationFormBody
          mode="create"
          onCancel={() => onOpenChange(false)}
          onSaved={() => {
            onSaved();
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
