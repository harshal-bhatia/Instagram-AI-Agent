export function customerName(
  username: string | null,
  instagramId: string,
): string {
  if (username) return `@${username}`;
  const tail = instagramId.replace(/[^a-z0-9]/gi, "").slice(-4);
  return tail ? `Customer ${tail}` : "A customer";
}
