export function searchPattern(q: string): string | null {
  const words = q
    .replace(/[,()%_\\*"]/g, " ")
    .replace(/(^|\s)@/g, "$1")
    .trim()
    .replace(/\s+/g, " ");
  return words ? `%${words}%` : null;
}
