"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "./button";

export function ConfirmButton({
  action,
  fields,
  title,
  description,
  confirmLabel,
  children,
  ...button
}: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  title: string;
  description: string;
  confirmLabel: string;
} & Omit<React.ComponentProps<typeof Button>, "title" | "action">) {
  const [open, setOpen] = useState(false);
  return (
    <AlertDialog.Root open={open} onOpenChange={setOpen}>
      <AlertDialog.Trigger render={<Button type="button" {...button} />}>
        {children}
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-foreground/30" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl bg-popover p-5 text-sm text-popover-foreground shadow-xl outline-none">
          <div className="flex flex-col gap-1.5">
            <AlertDialog.Title className="text-base font-semibold">
              {title}
            </AlertDialog.Title>
            <AlertDialog.Description className="text-muted-foreground">
              {description}
            </AlertDialog.Description>
          </div>
          <form
            action={async (formData) => {
              await action(formData);
              setOpen(false);
            }}
            className="flex justify-end gap-2"
          >
            {Object.entries(fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <AlertDialog.Close
              render={<Button type="button" variant="outline" />}
            >
              Cancel
            </AlertDialog.Close>
            <ConfirmSubmit label={confirmLabel} />
          </form>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function ConfirmSubmit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="destructive" disabled={pending}>
      {pending ? "Working…" : label}
    </Button>
  );
}
