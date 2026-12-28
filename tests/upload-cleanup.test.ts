import { describe, expect, it, vi } from "vitest";

import { removeStaleUploads } from "@/server/knowledge/upload-cleanup";

const USER = "3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b";
const file = (n: number, extension = "pdf") =>
  `00000000-0000-4000-8000-00000000000${n}.${extension}`;

function bucket(
  folders: Record<string, { name: string; created_at: string }[]>,
) {
  const remove = vi.fn(async () => ({ data: [], error: null }));
  const list = async (folder: string) => ({
    data: folder
      ? (folders[folder] ?? [])
      : Object.keys(folders).map((name) => ({ name, created_at: null })),
    error: null,
  });
  return {
    remove,
    bucket: { list, remove } as unknown as Parameters<
      typeof removeStaleUploads
    >[0],
  };
}

describe("removeStaleUploads", () => {
  const cutoff = new Date("2026-12-16T00:00:00Z");

  it("deletes old uploads, and keeps recent ones and anything unexpected", async () => {
    const fake = bucket({
      [USER]: [
        { name: file(1), created_at: "2026-12-14T00:00:00Z" },
        { name: file(2), created_at: "2026-12-16T09:00:00Z" },
        { name: "notes.pdf", created_at: "2026-12-14T00:00:00Z" },
      ],
    });
    expect(await removeStaleUploads(fake.bucket, cutoff)).toBe(1);
    expect(fake.remove).toHaveBeenCalledExactlyOnceWith([`${USER}/${file(1)}`]);
  });

  it("does nothing when there is nothing to delete", async () => {
    const fake = bucket({});
    expect(await removeStaleUploads(fake.bucket, cutoff)).toBe(0);
    expect(fake.remove).not.toHaveBeenCalled();
  });
});
