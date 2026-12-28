"use client";

import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

export function ResumeButton({ name }: { name: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="outline"
      size="sm"
      disabled={pending}
      aria-label={`Turn replies back on for ${name}`}
    >
      {pending ? "Turning on…" : "Turn replies back on"}
    </Button>
  );
}
