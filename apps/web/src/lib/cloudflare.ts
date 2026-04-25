import { getCloudflareContext } from "@opennextjs/cloudflare";

export type CloudflareBindings = {
  APP_NAME?: string;
  APP_ENV?: string;
  ANALYSIS_MODE?: string;
  TARGET_OWNER?: string;
  TARGET_REPO?: string;
  DB: D1Database;
};

export async function getCloudflareBindings(): Promise<CloudflareBindings> {
  // The web app always reads through the same `DB` binding name.
  // In local development it resolves to local D1 via Wrangler/Miniflare.
  // In deployed mode it resolves to remote Cloudflare D1.
  const { env } = await getCloudflareContext({ async: true });
  return env as CloudflareBindings;
}
