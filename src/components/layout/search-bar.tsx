import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Channel } from "@/db/types";

export function SearchBar({
  action,
  q,
  channel,
  placeholder,
  clearHref,
  hidden = {},
}: {
  action: string;
  q: string;
  channel: Channel | null;
  placeholder: string;
  clearHref: string;
  hidden?: Record<string, string>;
}) {
  return (
    <Form
      action={action}
      className="flex flex-wrap items-center gap-2"
      role="search"
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="relative min-w-48 flex-1">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          name="q"
          defaultValue={q}
          placeholder={placeholder}
          aria-label={placeholder}
          className="pl-9"
        />
      </div>
      <Select
        name="channel"
        defaultValue={channel ?? ""}
        aria-label="Message type"
        className="w-auto"
      >
        <option value="">DMs and comments</option>
        <option value="dm">DMs only</option>
        <option value="comment">Comments only</option>
      </Select>
      <Button type="submit" variant="outline">
        Search
      </Button>
      {(q || channel) && (
        <Link href={clearHref} className={buttonVariants({ variant: "ghost" })}>
          Clear
        </Link>
      )}
    </Form>
  );
}
