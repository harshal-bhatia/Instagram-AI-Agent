export const MESSAGE_RETENTION_DAYS = 30;

const DAY = 24 * 60 * 60 * 1000;

export function retentionCutoff(now = Date.now()): string {
  return new Date(now - MESSAGE_RETENTION_DAYS * DAY).toISOString();
}
