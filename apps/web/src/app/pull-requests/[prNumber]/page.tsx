import { notFound } from "next/navigation";
import { getCloudflareBindings } from "@/lib/cloudflare";
import { getPullRequestEvidence } from "@/lib/db";
import { parsePullRequestStoredAnalyses } from "./stored-analysis";
import {
  AiFinalSynthesisSection,
  AiChangeIntentSection,
  AiDiscussionSection,
  AiFailureModesSection,
  AiRolloutAdvisorSection,
  ChangedFilesSection,
  ChecksSection,
  CommitsSection,
  DetailSectionGroup,
  DeterministicSignalsSection,
  InlineReviewCommentsSection,
  PullRequestIntro,
  PullRequestMetadataSection,
  PullRequestStatsSection,
  RepoMemorySection,
  ReviewsSection,
  ThreadCommentsSection,
} from "./sections";

export const dynamic = "force-dynamic";

type PullRequestDetailPageProps = {
  params: Promise<{
    prNumber: string;
  }>;
};

function getTargetFullName(bindings: { TARGET_OWNER?: string; TARGET_REPO?: string }) {
  return `${bindings.TARGET_OWNER ?? "fastapi"}/${bindings.TARGET_REPO ?? "fastapi"}`;
}

export default async function PullRequestDetailPage({ params }: PullRequestDetailPageProps) {
  const { prNumber } = await params;
  const pullRequestNumber = Number(prNumber);

  if (!Number.isInteger(pullRequestNumber) || pullRequestNumber <= 0) {
    notFound();
  }

  const bindings = await getCloudflareBindings();
  const repositoryFullName = getTargetFullName(bindings);
  const evidence = await getPullRequestEvidence(bindings.DB, repositoryFullName, pullRequestNumber);

  if (!evidence) {
    notFound();
  }

  const {
    pullRequest,
    files,
    reviews,
    comments,
    reviewComments,
    checks,
    labels,
    commits,
    signals,
    changeIntentStep,
    discussionStep,
    failureModeStep,
    rolloutAdvisorStep,
    finalSynthesisStep,
    latestRiskReport,
  } = evidence;
  const {
    repoMemorySummary,
    changeIntentAnalysis,
    discussionAnalysis,
    failureModeAnalysis,
    rolloutAdvisorAnalysis,
    conservativeReviewerAnalysis,
    optimisticReviewerAnalysis,
    finalSynthesisAnalysis,
    finalRiskReport,
  } = parsePullRequestStoredAnalyses(evidence);

  return (
    <main className="grid pull-request-detail-page" style={{ gap: 24 }}>
      <PullRequestIntro pullRequest={pullRequest} />
      <DetailSectionGroup
        label="Primary conclusion"
        title="Final AI Summary"
        description="AI-generated synthesis of the full release-risk investigation workflow. This is the primary conclusion layer, not raw repository evidence."
        className="detail-group-summary"
      >
        <AiFinalSynthesisSection
          latestRiskReport={latestRiskReport}
          finalRiskReport={finalRiskReport}
          step={finalSynthesisStep}
          analysis={finalSynthesisAnalysis}
          signals={signals}
          repoMemorySummary={repoMemorySummary}
          changeIntentAnalysis={changeIntentAnalysis}
          discussionAnalysis={discussionAnalysis}
          failureModeAnalysis={failureModeAnalysis}
          rolloutAdvisorAnalysis={rolloutAdvisorAnalysis}
          conservativeReviewerAnalysis={conservativeReviewerAnalysis}
          optimisticReviewerAnalysis={optimisticReviewerAnalysis}
        />
      </DetailSectionGroup>

      <DetailSectionGroup
        label="AI interpretation"
        title="Agent Outputs"
        description="Specialized AI agent results. These are grounded interpretations over stored evidence and should be read separately from deterministic signals and raw evidence."
      >
        <div className="grid detail-subgrid">
          <AiChangeIntentSection step={changeIntentStep} analysis={changeIntentAnalysis} />
          <AiDiscussionSection
            step={discussionStep}
            analysis={discussionAnalysis}
            reviews={reviews}
            comments={comments}
            reviewComments={reviewComments}
            signals={signals}
          />
          <AiFailureModesSection
            step={failureModeStep}
            analysis={failureModeAnalysis}
            files={files}
            signals={signals}
            repoMemorySummary={repoMemorySummary}
          />
          <AiRolloutAdvisorSection
            step={rolloutAdvisorStep}
            analysis={rolloutAdvisorAnalysis}
            files={files}
            signals={signals}
            discussionAnalysis={discussionAnalysis}
            failureModeAnalysis={failureModeAnalysis}
          />
        </div>
      </DetailSectionGroup>

      <DetailSectionGroup
        label="Deterministic analysis"
        title="Deterministic Signals"
        description="Hard signals computed in code from stored evidence. These are deterministic outputs, not model judgments."
      >
        <DeterministicSignalsSection signals={signals} />
      </DetailSectionGroup>

      <DetailSectionGroup
        label="Repository context"
        title="Repo Memory"
        description="Historical repository-derived context built from prior pull requests. This section surfaces sensitive areas and similar PRs without using live model inference."
      >
        <RepoMemorySection repoMemorySummary={repoMemorySummary} />
      </DetailSectionGroup>

      <DetailSectionGroup
        label="Supporting evidence"
        title="Observed Evidence"
        description="Raw stored evidence from GitHub and local normalization. These records support the deterministic and AI-derived sections above."
        className="detail-group-supporting"
      >
        <PullRequestStatsSection
          pullRequest={pullRequest}
          labels={labels}
          commits={commits}
          comments={comments}
          reviewComments={reviewComments}
        />
        <PullRequestMetadataSection pullRequest={pullRequest} labels={labels} />
        <ChangedFilesSection files={files} />
        <CommitsSection commits={commits} />
        <ReviewsSection reviews={reviews} />
        <InlineReviewCommentsSection reviewComments={reviewComments} />
        <ThreadCommentsSection comments={comments} />
        <ChecksSection checks={checks} />
      </DetailSectionGroup>
    </main>
  );
}
