import { I18nProvider } from "@modules/i18n";
import {
  buildGitGraph,
  GitHubRepoDashboard,
  parseMergedBranchNames,
  type RepoCommit,
} from "@modules/repository";
import { renderToStaticMarkup } from "react-dom/server";
import { assert, test } from "vite-plus/test";

import { CommitHistory } from "@/modules/repository/ui/CommitHistory";

import { createRepoFixture } from "../../fixtures/repository";

function makeCommit(
  base: RepoCommit,
  sha: string,
  message: string,
  date: string,
  parents: string[],
): RepoCommit {
  return {
    ...base,
    sha,
    commit: {
      ...base.commit,
      message,
      author: { ...base.commit.author, date },
      committer: { ...base.commit.committer, date },
    },
    parents: parents.map((parentSha) => ({ sha: parentSha })),
  };
}

test("buildGitGraph orders commits topologically despite clock skew, infers branch names, and builds fork, merge, and truncated rails", () => {
  assert.deepEqual(parseMergedBranchNames("Merge pull request #9 from tester/feature/login"), [
    "feature/login",
  ]);
  assert.deepEqual(parseMergedBranchNames("Merge branch 'feature/auth'"), ["feature/auth"]);
  assert.deepEqual(parseMergedBranchNames("Merge remote-tracking branch 'origin/release/v2'"), [
    "release/v2",
  ]);
  assert.deepEqual(parseMergedBranchNames("Merge topic into main"), ["topic"]);
  assert.deepEqual(parseMergedBranchNames("Regular commit"), []);

  const base = createRepoFixture().commits[0];
  const shaRoot = "0".repeat(40);
  const shaMissing = "9".repeat(40);
  const shaBranchBase = "1".repeat(40);
  const shaFeatureTip = "2".repeat(40);
  const shaTopicCommit = "3".repeat(40);
  const shaMerge = "4".repeat(40);
  const shaSkewedChild = "5".repeat(40);
  const shaTruncated = "6".repeat(40);

  const commits: RepoCommit[] = [
    // Parent appears newer than child due to clock skew; child must still precede parent.
    makeCommit(base, shaBranchBase, "Branch base", "2026-01-10T00:00:00Z", [shaRoot]),
    makeCommit(base, shaSkewedChild, "Skewed child on main", "2026-01-05T00:00:00Z", [
      shaBranchBase,
    ]),
    makeCommit(base, shaTopicCommit, "Topic commit", "2026-01-06T00:00:00Z", [shaBranchBase]),
    makeCommit(base, shaMerge, "Merge topic into main", "2026-01-11T00:00:00Z", [
      shaSkewedChild,
      shaTopicCommit,
    ]),
    makeCommit(base, shaFeatureTip, "Unmerged UI work", "2026-01-12T00:00:00Z", [shaBranchBase]),
    makeCommit(base, shaTruncated, "Shallow tip", "2026-01-04T00:00:00Z", [shaMissing]),
    makeCommit(base, shaRoot, "Initial commit", "2026-01-01T00:00:00Z", []),
  ];

  const graph = buildGitGraph({
    commits,
    defaultBranch: "main",
    selectedBranch: "feature/ui",
    branches: [
      { name: "alpha-ref", protected: false, commit: { sha: shaMerge } },
      { name: "main", protected: true, commit: { sha: shaMerge } },
      { name: "feature/ui", protected: false, commit: { sha: shaFeatureTip } },
    ],
    tags: [
      { name: "v2.0.0", commit: { sha: shaMerge } },
      { name: "v1.0.0", commit: { sha: shaRoot } },
    ],
  });

  const order = graph.rows.map((row) => row.commit.sha);
  assert.ok(order.indexOf(shaSkewedChild) < order.indexOf(shaBranchBase));
  assert.ok(order.indexOf(shaMerge) < order.indexOf(shaSkewedChild));
  assert.ok(order.indexOf(shaMerge) < order.indexOf(shaTopicCommit));
  assert.ok(order.indexOf(shaBranchBase) < order.indexOf(shaRoot));

  const mergeRow = graph.rows.find((row) => row.commit.sha === shaMerge)!;
  assert.isTrue(mergeRow.isMerge);
  assert.strictEqual(mergeRow.branchName, "main");
  assert.isTrue(mergeRow.hasOutgoingStraight);
  assert.strictEqual(mergeRow.outgoingMergeCurves.length, 1);
  assert.strictEqual(mergeRow.outgoingMergeCurves[0]?.branchName, "topic");
  assert.deepEqual(
    mergeRow.branches.map((branch) => branch.name),
    ["main", "alpha-ref"],
  );
  assert.deepEqual(
    mergeRow.tags.map((tag) => tag.name),
    ["v2.0.0"],
  );

  const topicRow = graph.rows.find((row) => row.commit.sha === shaTopicCommit)!;
  assert.strictEqual(topicRow.branchName, "topic");

  const branchBaseRow = graph.rows.find((row) => row.commit.sha === shaBranchBase)!;
  assert.ok(branchBaseRow.incomingCurves.some((curve) => curve.branchName === "topic"));

  const featureRow = graph.rows.find((row) => row.commit.sha === shaFeatureTip)!;
  assert.strictEqual(featureRow.branches[0]?.name, "feature/ui");
  assert.isTrue(featureRow.branches[0]?.isSelected);

  const truncatedRow = graph.rows.find((row) => row.commit.sha === shaTruncated)!;
  assert.isTrue(truncatedRow.hasTruncatedParent);
  assert.isFalse(truncatedRow.hasOutgoingStraight);

  const rootRow = graph.rows.find((row) => row.commit.sha === shaRoot)!;
  assert.isFalse(rootRow.hasOutgoingStraight);
  assert.isFalse(rootRow.hasTruncatedParent);
  assert.isFalse(rootRow.passThroughLanes.some((lane) => lane.col === truncatedRow.column));
  assert.ok(graph.maxColumns >= 2);
});

test("GitHubRepoDashboard and CommitHistory render inline current-branch Git Graph, 4:8 layout, and inner author/date metadata on expand", () => {
  const bundle = createRepoFixture();
  const baseCommit = bundle.commits[0];
  const shaRoot = "1".repeat(40);
  const shaMain = "2".repeat(40);
  const shaFeature = "3".repeat(40);

  const mainCommit = makeCommit(
    baseCommit,
    shaMain,
    "Merge branch 'feature'",
    "2026-01-03T00:00:00Z",
    [shaRoot, shaFeature],
  );
  const featureCommit = makeCommit(
    baseCommit,
    shaFeature,
    "Add login flow",
    "2026-01-02T00:00:00Z",
    [shaRoot],
  );
  const rootCommit = makeCommit(baseCommit, shaRoot, "Init repo", "2026-01-01T00:00:00Z", []);

  const enrichedBundle = {
    ...bundle,
    branches: [
      { name: "main", protected: false, commit: { sha: shaMain } },
      { name: "feature/other", protected: false, commit: { sha: shaFeature } },
    ],
    tags: [{ name: "v1.0.0", commit: { sha: shaMain } }],
    commits: [mainCommit, featureCommit, rootCommit],
    totalCommits: 3,
  };

  const dashboardEn = renderToStaticMarkup(
    <I18nProvider initialLanguage="en">
      <GitHubRepoDashboard repoBundle={enrichedBundle} onBranchChange={() => {}} />
    </I18nProvider>,
  );

  assert.ok(dashboardEn.includes("lg:col-span-4"));
  assert.ok(dashboardEn.includes("lg:col-span-8"));
  assert.ok(!dashboardEn.includes("lg:col-span-5"));
  assert.ok(!dashboardEn.includes("lg:col-span-7"));

  const commitCardHtml = dashboardEn.split("3 Commits")[1] ?? "";
  const railTags = commitCardHtml.match(/<svg\b[^>]*data-git-graph-rail[^>]*>/g) ?? [];
  assert.strictEqual(railTags.length, 3);
  for (const tag of railTags) {
    assert.notMatch(tag, /viewBox=/);
  }
  assert.ok(commitCardHtml.includes("main"));
  assert.ok(!commitCardHtml.includes("feature/other"));
  assert.ok(commitCardHtml.includes("v1.0.0"));
  assert.ok(commitCardHtml.includes("Merge"));
  assert.ok(commitCardHtml.includes('data-graph-branch="main"'));
  assert.ok(commitCardHtml.includes('data-graph-branch="feature"'));
  assert.ok(!commitCardHtml.includes("Branch:"));
  assert.ok(!commitCardHtml.includes("Author:"));
  assert.ok(!commitCardHtml.includes("Date:"));

  const dashboardZh = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <GitHubRepoDashboard repoBundle={enrichedBundle} onBranchChange={() => {}} />
    </I18nProvider>,
  );
  const commitCardZh = dashboardZh.split("3 Commits")[1] ?? "";
  assert.ok(commitCardZh.includes("合併"));
  assert.ok(!commitCardZh.includes("分支："));
  assert.ok(!commitCardZh.includes("作者："));
  assert.ok(!commitCardZh.includes("日期："));

  const emptyHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="en">
      <CommitHistory
        commits={[]}
        totalCommits={0}
        expandedCommitSha={null}
        setExpandedCommitSha={() => {}}
        diffMode="unified"
        setDiffMode={() => {}}
      />
    </I18nProvider>,
  );
  assert.ok(emptyHtml.includes("No commits available to render in the graph."));

  for (const diffMode of ["unified", "split"] as const) {
    const expandedEn = renderToStaticMarkup(
      <I18nProvider initialLanguage="en">
        <CommitHistory
          commits={[mainCommit, featureCommit, rootCommit]}
          totalCommits={3}
          branches={enrichedBundle.branches}
          tags={enrichedBundle.tags}
          selectedBranch="main"
          expandedCommitSha={shaFeature}
          setExpandedCommitSha={() => {}}
          diffMode={diffMode}
          setDiffMode={() => {}}
        />
      </I18nProvider>,
    );
    assert.ok(expandedEn.includes("Branch:"));
    assert.ok(expandedEn.includes("feature"));
    assert.ok(expandedEn.includes("Author:"));
    assert.ok(expandedEn.includes("Test Author"));
    assert.ok(expandedEn.includes("Date:"));
    assert.ok(expandedEn.indexOf("Branch:") < expandedEn.indexOf("Author:"));
    assert.ok(expandedEn.includes("+2"));
    assert.ok(expandedEn.includes("-2"));
    assert.ok(expandedEn.includes(`data-diff-mode="${diffMode}"`));
    assert.ok(expandedEn.includes("index.ts"));
    assert.ok(expandedEn.includes("+new"));
  }

  const expandedZh = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <CommitHistory
        commits={[mainCommit, featureCommit, rootCommit]}
        totalCommits={3}
        branches={enrichedBundle.branches}
        tags={enrichedBundle.tags}
        selectedBranch="main"
        expandedCommitSha={shaFeature}
        setExpandedCommitSha={() => {}}
        diffMode="unified"
        setDiffMode={() => {}}
      />
    </I18nProvider>,
  );
  assert.ok(expandedZh.includes("分支："));
  assert.ok(expandedZh.includes("作者："));
  assert.ok(expandedZh.includes("日期："));
  assert.ok(expandedZh.indexOf("分支：") < expandedZh.indexOf("作者："));
});
