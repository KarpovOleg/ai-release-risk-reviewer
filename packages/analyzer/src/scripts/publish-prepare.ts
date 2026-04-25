import { loadAnalyzerEnv } from "../config/env.js";
import {
  getDefaultPublishOutputDirectory,
  prepareRemoteD1PublishBundle,
} from "../publish/local-to-remote-d1.js";
import { createCliArgs, parseRepoTarget } from "./cli.js";

function formatCount(label: string, value: number) {
  return `- ${label}: ${value}`;
}

async function main() {
  loadAnalyzerEnv();

  const { getArgumentValue, hasFlag } = createCliArgs();
  const repo = parseRepoTarget(getArgumentValue);
  const outputDirectory = getArgumentValue("output-dir");
  const includeRiskReports = !hasFlag("skip-risk-reports");

  console.log(`Preparing remote D1 publish bundle for ${repo.owner}/${repo.repo}`);

  const manifest = prepareRemoteD1PublishBundle({
    repo,
    outputDirectory,
    includeRiskReports,
  });

  console.log(`Mode: ${manifest.mode}`);
  console.log(`Output directory: ${manifest.outputDirectory}`);
  console.log(`Default directory: ${getDefaultPublishOutputDirectory(repo)}`);
  console.log(`SQL files: ${manifest.sqlFiles.length}`);
  console.log("Prepared data counts:");
  console.log(formatCount("pull requests", manifest.counts.pullRequests));
  console.log(formatCount("files", manifest.counts.files));
  console.log(formatCount("reviews", manifest.counts.reviews));
  console.log(formatCount("thread comments", manifest.counts.comments));
  console.log(formatCount("inline review comments", manifest.counts.reviewComments));
  console.log(formatCount("checks", manifest.counts.checks));
  console.log(formatCount("labels", manifest.counts.labels));
  console.log(formatCount("commits", manifest.counts.commits));
  console.log(formatCount("signals", manifest.counts.signals));
  console.log(formatCount("repo memories", manifest.counts.repoMemories));
  console.log(formatCount("investigator steps", manifest.counts.investigatorSteps));
  console.log(formatCount("risk reports", manifest.counts.riskReports));
  console.log("Prepared bundle manifest: manifest.json");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
