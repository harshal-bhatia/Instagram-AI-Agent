export const DEFAULT_TIME_ZONE = "UTC";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const MODERN_NAMES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
};

export function modernTimeZoneName(zone: string): string {
  return MODERN_NAMES[zone] ?? zone;
}

export function listTimeZones(): string[] {
  const zones = Intl.supportedValuesOf("timeZone").map(modernTimeZoneName);
  return [...new Set(["UTC", ...zones])].sort((a, b) =>
    a === "UTC" ? -1 : b === "UTC" ? 1 : a.localeCompare(b),
  );
}

function safeZone(timeZone: string) {
  return isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
}

export function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: safeZone(timeZone),
  }).format(new Date(iso));
}

export function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: safeZone(timeZone),
  }).format(new Date(iso));
}

export function formatRelative(iso: string, now: number): string | null {
  const ago = now - new Date(iso).getTime();
  if (ago < 0) return "just now";
  if (ago < MINUTE) return "just now";
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} min ago`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)} h ago`;
  return null;
}

export function replyWindowLabel(deadline: string, now: number): string {
  const left = new Date(deadline).getTime() - now;
  if (left <= 0) return "Instagram's reply window has closed";
  if (left < HOUR) {
    return `Reply within ${Math.max(1, Math.round(left / MINUTE))} min`;
  }
  if (left < 48 * HOUR) return `Reply within ${Math.round(left / HOUR)} h`;
  return `Reply within ${Math.round(left / DAY)} days`;
}

export function replyWindowUrgent(
  deadline: string,
  now: number,
  withinMs = 2 * HOUR,
): boolean {
  return new Date(deadline).getTime() - now < withinMs;
}

export function formatDuration(ms: number): string {
  if (ms < MINUTE) return `${Math.max(1, Math.round(ms / 1000))} s`;
  if (ms < HOUR) return `${Math.round(ms / MINUTE)} min`;
  if (ms < DAY) {
    const hours = Math.floor(ms / HOUR);
    const minutes = Math.round((ms % HOUR) / MINUTE);
    return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  return `${Math.round(ms / DAY)} days`;
}
