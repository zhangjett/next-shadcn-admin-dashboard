"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import type { Interchange } from "./interchange-data";
import { InterchangeFormBody } from "./interchange-form-body";

type CreateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

export function InterchangeCreateDialog({ open, onOpenChange, onSaved }: CreateDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-xl"
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>新增互通</DialogTitle>
          <DialogDescription>
            新增互通基础信息，可同时建立多条高速关联（含桩号与关联方式），保存后列表立即可见。
          </DialogDescription>
        </DialogHeader>
        <InterchangeFormBody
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

type EditDialogProps = {
  open: boolean;
  interchange: Interchange | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

export function InterchangeEditDialog({ open, interchange, onOpenChange, onSaved }: EditDialogProps) {
  if (!interchange) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-xl"
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>编辑互通</DialogTitle>
          <DialogDescription>
            修改 {interchange.node_name ?? "互通"} 的基础信息，并可增删改它的全部高速关联。
          </DialogDescription>
        </DialogHeader>
        <InterchangeFormBody
          mode="edit"
          interchange={interchange}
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
