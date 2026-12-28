export function isAdminEmail(
  email: string | null | undefined,
  adminEmail: string | null | undefined,
): boolean {
  const normalize = (value: string | null | undefined) =>
    value?.trim().toLowerCase() ?? "";
  const admin = normalize(adminEmail);
  return admin !== "" && normalize(email) === admin;
}
