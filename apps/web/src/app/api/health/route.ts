import { getDatabaseSnapshot } from "@/lib/db";
import { getCloudflareBindings } from "@/lib/cloudflare";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const env = await getCloudflareBindings();
    const snapshot = await getDatabaseSnapshot(env.DB);

    return Response.json({
      ok: true,
      service: env.APP_NAME ?? "AI Release Risk Reviewer",
      mode: env.APP_ENV ?? "local-dev",
      analysisMode: env.ANALYSIS_MODE ?? "local-ollama-local-d1",
      target: `${env.TARGET_OWNER ?? "fastapi"}/${env.TARGET_REPO ?? "fastapi"}`,
      database: snapshot,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown D1 health error",
      },
      { status: 500 },
    );
  }
}
