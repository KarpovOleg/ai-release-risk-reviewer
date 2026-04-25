import { loadAnalyzerEnv } from "../config/env.js";
import {
  applyRemoteD1PublishBundle,
  getDefaultPublishOutputDirectory,
  readRemoteD1PublishManifest,
} from "../publish/local-to-remote-d1.js";
import { createCliArgs, parseRepoTarget } from "./cli.js";

const defaultRemoteDatabaseName = "ai-release-risk-reviewer-prod";

async function main() {
  loadAnalyzerEnv();

  const { getArgumentValue } = createCliArgs();
  const repo = parseRepoTarget(getArgumentValue);
  const bundleDirectory = getArgumentValue("bundle-dir") ?? getDefaultPublishOutputDirectory(repo);
  const databaseName = getArgumentValue("database-name") ?? defaultRemoteDatabaseName;
  const { manifest, bundleDirectory: resolvedBundleDirectory } = readRemoteD1PublishManifest(bundleDirectory);

  console.log(`Publishing ${manifest.repoFullName} bundle to remote D1`);
  console.log(`Bundle directory: ${resolvedBundleDirectory}`);
  console.log(`Mode: ${manifest.mode}`);
  console.log(`SQL files: ${manifest.sqlFiles.length}`);
  console.log(`Remote database: ${databaseName}`);

  const appliedManifest = applyRemoteD1PublishBundle({
    bundleDirectory: resolvedBundleDirectory,
    databaseName,
    onFileStart: (file, index, total) => {
      console.log(`[${index + 1}/${total}] Applying ${file}`);
    },
  });

  console.log(
    `Published ${appliedManifest.counts.pullRequests} pull requests and ${appliedManifest.counts.investigatorSteps} investigator steps to remote D1.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
