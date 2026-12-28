"use client";

import { Menu } from "@base-ui/react/menu";
import { BellOff, BellRing, Ellipsis } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { FormState } from "@/lib/form-state";

import { resumeReplying, stopReplying } from "../actions";

export function SenderMenu({
  conversationId,
  name,
  stopped,
}: {
  conversationId: string;
  name: string;
  stopped: boolean;
}) {
  const [pending, startTransition] = useTransition();

  function run(
    action: (id: string) => Promise<FormState>,
    done: string,
    undo?: (id: string) => Promise<FormState>,
  ) {
    startTransition(async () => {
      const result = await action(conversationId);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(done, {
        action: undo && {
          label: "Undo",
          onClick: () => startTransition(() => undo(conversationId).then()),
        },
      });
    });
  }

  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`More options for ${name}`}
            disabled={pending}
          />
        }
      >
        <Ellipsis aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50">
          <Menu.Popup className="min-w-56 origin-(--transform-origin) rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md transition-[scale,opacity] duration-100 outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            {stopped ? (
              <Menu.Item
                className={itemClass}
                onClick={() =>
                  run(resumeReplying, `You'll reply to ${name} again`)
                }
              >
                <BellRing aria-hidden />
                Turn replies back on
              </Menu.Item>
            ) : (
              <Menu.Item
                className={itemClass}
                onClick={() =>
                  run(
                    stopReplying,
                    `You won't reply to ${name} anymore`,
                    resumeReplying,
                  )
                }
              >
                <BellOff aria-hidden />
                Stop replying to {name}
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

const itemClass =
  "flex cursor-default items-center gap-2 rounded-md px-2.5 py-2 outline-none select-none data-highlighted:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
