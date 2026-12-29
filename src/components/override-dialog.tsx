"use client";

import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { OverrideForm } from "@/components/override-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { QueueItem, Settings } from "@/core/types";

export type OverrideDialogProps = {
  item: QueueItem;
  defaults: Settings;
};

export function OverrideDialog({ item, defaults }: OverrideDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Customize ${item.file.name}`}>
          <SlidersHorizontal aria-hidden="true" />
          Customize
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Custom settings</DialogTitle>
          <DialogDescription>These settings apply only to {item.file.name}.</DialogDescription>
        </DialogHeader>
        {open ? (
          <OverrideForm
            item={item}
            defaults={defaults}
            onClose={() => {
              setOpen(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
