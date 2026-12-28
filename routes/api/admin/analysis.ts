import { defineAdminHandler, defineAdminMutationHandler } from "@server/access";
import {
  configuredProvider,
  hasAnalysisTargetWorkspace,
  listSavedCommitAnalyses,
  loadTargetIdentityHints,
  requestCompletion,
  saveCommitAnalysis,
} from "@server/analysis";
import {
  AnalysisError,
  isValidAnalysisEvidence,
  parseCommitAnalysisTarget,
  parseRawAnalysisContent,
  type CommitAnalysisTarget,
} from "@shared/analysisApi";
import { readLimitedJson } from "@shared/http/readLimitedText";
import { isRecord } from "@shared/isRecord";

export const GET = defineAdminHandler(async (c) => {
  c.header("Cache-Control", "private, no-store");
  const provider = configuredProvider();
  const projectId = c.req.query("projectId");
  const subjectId = c.req.query("subjectId");
  if (projectId === undefined && subjectId === undefined) {
    return c.json({
      provider: provider ? { origin: provider.origin, model: provider.model } : null,
    });
  }
  const trimmedProjectId = projectId?.trim() ?? "";
  const trimmedSubjectId = subjectId?.trim() ?? "";
  if (
    !trimmedProjectId ||
    !trimmedSubjectId ||
    trimmedProjectId.length > 128 ||
    trimmedSubjectId.length > 128
  ) {
    return c.json({ error: "invalid" }, 400);
  }
  const analyses = await listSavedCommitAnalyses(trimmedProjectId, trimmedSubjectId);
  return c.json({
    provider: provider ? { origin: provider.origin, model: provider.model } : null,
    analyses,
  });
});

export const POST = defineAdminMutationHandler(async (c) => {
  c.header("Cache-Control", "private, no-store");
  const provider = configuredProvider();
  if (!provider) return c.json({ error: "config" }, 503);

  const input = await readLimitedJson(c.req.raw, 512 * 1024);
  if (!input.ok) return c.json({ error: input.error }, input.error === "tooLarge" ? 413 : 400);
  const body = input.value;
  if (
    !isRecord(body) ||
    (body.locale !== "en" && body.locale !== "zh-TW") ||
    !isValidAnalysisEvidence(body.evidence)
  )
    return c.json({ error: "invalid" }, 400);

  let target: CommitAnalysisTarget | null = null;
  if (body.target !== undefined) {
    target = parseCommitAnalysisTarget(body.target);
    const commits = body.evidence.commits as unknown[];
    if (!target || target.commitCount < commits.length) {
      return c.json({ error: "invalid" }, 400);
    }
    if (!(await hasAnalysisTargetWorkspace(target))) {
      return c.json({ error: "notFound" }, 404);
    }
  }

  // A configuration change must not silently send a student's work to another provider.
  if (body.origin !== provider.origin || body.model !== provider.model)
    return c.json({ error: "config" }, 409);
  try {
    const identityHints = target ? await loadTargetIdentityHints(target) : undefined;
    const rawContent = await requestCompletion(
      provider,
      body.evidence,
      body.locale,
      c.req.raw.signal,
      identityHints,
    );
    if (!target) return c.json({ content: rawContent });
    const commits = body.evidence.commits as unknown[];
    const content = JSON.stringify(parseRawAnalysisContent(rawContent, commits.length));
    const analyzedAt = Date.now();
    const saved = await saveCommitAnalysis(target, provider.model, content, analyzedAt);
    return c.json({ content, ...(saved ? { analyzedAt } : {}) });
  } catch (error) {
    const code = error instanceof AnalysisError ? error.code : "connection";
    return c.json({ error: code }, code === "limited" ? 429 : 502);
  }
});
