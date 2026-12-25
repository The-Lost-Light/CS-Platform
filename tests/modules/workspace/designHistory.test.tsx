import { C4Architect } from "@modules/c4-editor";
import { I18nProvider } from "@modules/i18n";
import { emptyModel, type DesignVersion } from "@modules/workspace";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { assert, test, vi } from "vite-plus/test";

import { compareC4 } from "@/modules/workspace/model/c4Diff";
import {
  analyzeC4,
  analyzeCadence,
  analyzeMemberContributions,
  analyzeReadme,
  buildContributionGraph,
  editorLabels,
} from "@/modules/workspace/model/progressMetrics";
import { compareReadmes } from "@/modules/workspace/model/readmeDiff";
import {
  clearDesignVersionCache,
  getCachedDesignVersion,
  loadDesignSessions,
  loadDesignVersion,
} from "@/modules/workspace/services/workspaceApi";
import {
  DesignHistory,
  MissingScopeView,
  type DesignHistoryTab,
} from "@/modules/workspace/ui/DesignHistory";
import { HistoryDashboard } from "@/modules/workspace/ui/HistoryDashboard";
import { ModelSummary } from "@/modules/workspace/ui/ModelSummary";
import { ReadmeComparison } from "@/modules/workspace/ui/ReadmeComparison";

import { sampleC4Nodes } from "../../fixtures/c4Model";

const versions: DesignVersion[] = [
  {
    version: 1,
    editedAt: 1000,
    designDoc: "# 初稿\n\n- **工作區**",
    model: emptyModel(),
  },
  {
    version: 2,
    editedAt: 1500,
    designDoc: "# 初稿\n\n- **工作區**",
    model: { ...emptyModel(), nodes: sampleC4Nodes.slice(0, 2) },
  },
  {
    version: 3,
    editedAt: 1800,
    designDoc: "# 初稿\n\n- **工作區**",
    model: { ...emptyModel(), nodes: sampleC4Nodes.slice(0, 3) },
  },
  {
    version: 4,
    editedAt: 2000,
    designDoc: "## 定稿\n\n| 模組 | 職責 |\n| --- | --- |\n| 課程 | 審閱 |",
    model: { ...emptyModel(), nodes: [sampleC4Nodes[0]] },
  },
];

vi.mock("@shared/useAsyncLoad", () => ({
  useAsyncLoad: (_load: unknown, options: { key: string }) => {
    const [, account, version] = JSON.parse(options.key);
    if (version !== undefined)
      return {
        data:
          account === "loading" && version === 4
            ? null
            : versions.find((entry) => entry.version === version),
      };
    const summary = (
      version: number,
      firstVersion = version,
      startedAt = version * 86_400_000,
      endedAt = startedAt + 60_000,
    ) => ({
      firstVersion,
      version,
      count: 5,
      startedAt,
      endedAt,
    });
    const readme =
      account === "diagram-only"
        ? []
        : account === "one-session"
          ? [summary(4)]
          : account === "single-multi"
            ? [summary(4, 1)]
            : account === "same"
              ? [summary(1), summary(2)]
              : [
                  summary(
                    1,
                    1,
                    Date.parse("2026-11-18T10:00:00+08:00"),
                    Date.parse("2026-11-18T10:05:00+08:00"),
                  ),
                  summary(
                    4,
                    4,
                    Date.parse("2026-11-19T14:00:00+08:00"),
                    Date.parse("2026-11-19T14:10:00+08:00"),
                  ),
                ];
    const diagram = [2, 3, 4].map((v) => summary(v, v, v * 86_400_000, v * 86_400_000 + 60_000));
    const sessions = diagram.map((entry, idx) => ({
      editingSession: `s-${idx}`,
      startedAt: (readme[idx] ?? entry).startedAt,
      endedAt: (readme[idx] ?? entry).endedAt,
      readme: readme[idx] ?? null,
      diagram: entry,
    }));
    if (account === "group-editors") {
      const first = { id: "one", name: "小安" };
      const second = { id: "two", name: "小文" };
      const members = [first, { id: "three", name: "小傑" }];
      return {
        data: {
          members,
          sessions: sessions.map((entry, i) => ({ ...entry, editor: i ? second : first })),
          readme: readme.map((entry, i) => ({ ...entry, editor: i ? second : first })),
          diagram: diagram.map((entry, i) => ({ ...entry, editor: i ? second : first })),
        },
      };
    }
    return { data: { sessions, readme, diagram } };
  },
}));

async function renderHistory(tab: DesignHistoryTab, account = "group-1", dueDate?: string) {
  const stream = await renderToReadableStream(
    <I18nProvider initialLanguage="zh-TW">
      <DesignHistory projectId="project" accountId={account} tab={tab} dueDate={dueDate} />
    </I18nProvider>,
  );
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

test("history compares two versions with formatted Markdown in each card", async () => {
  const html = await renderHistory("readme");
  assert.notInclude(html, "修改歷程");
  assert.include(html, "第 1 版 (修改 5 次)");
  assert.include(html, "第 2 版 (修改 5 次)");
  assert.notInclude(html, ">起始版本<");
  assert.notInclude(html, ">對照版本<");
  assert.include(html, "flex-nowrap");
  assert.notInclude(html, "ui-panel");
  assert.match(html, /role="tooltip"[^>]*>[^<]*2026-11-18 10:00/);
  assert.equal(html.match(/class="ui-card[ "]/g)?.length, 2);
  assert.equal(html.match(/<article class="ui-markdown"/g)?.length, 2);
  assert.include(html, 'aria-pressed="true"');
  assert.include(html, "標示差異");
  assert.isBelow(html.indexOf('data-change="removed"'), html.indexOf("標示差異"));
  assert.include(html, '<del data-change="removed">');
  assert.include(html, '<ins data-change="added">');
  const [first, last] = html.replace(/<\/?(?:ins|del)\b[^>]*>/g, "").split("</section>");
  assert.notInclude(first, "<h3");
  assert.match(first, /<h1>初稿<\/h1>/);
  assert.match(first, /<li><strong>工作區<\/strong><\/li>/);
  assert.match(last, /<h2>定稿<\/h2>/);
  assert.match(last, /<td>審閱<\/td>/);
  assert.notMatch(html, /<textarea|id="design-panel-readme"/);
});

test("history embeds two distinct read-only C4 canvases alongside their change summaries and nested badges", async () => {
  const html = await renderHistory("diagram");
  assert.notInclude(html, "修改歷程");
  assert.include(html, "包含位置與大小");
  assert.include(html, "同步層級");
  assert.isBelow(html.indexOf('data-change="modified"'), html.indexOf("標示差異"));
  assert.equal(html.match(/class="ui-card[ "]/g)?.length, 2);
  assert.notInclude(html, "react-flow__minimap");
  assert.notInclude(html, "操作說明");
  assert.notInclude(html, "react-flow__attribution");
  const paneIds = Array.from(
    html.matchAll(/<section[^>]*aria-labelledby="([^"]+)"/g),
    (match) => match[1],
  );
  assert.equal(new Set(paneIds).size, 2);
  for (const id of paneIds) {
    assert.include(html, `id="${id}"`);
    assert.include(html, `id="${id}-canvas"`);
  }
  assert.equal(html.match(/此版本在目前層級沒有變更標記/g)?.length, 2);
  assert.include(html, "下層有變動的元素（1）");
  assert.include(html, 'data-nested-change="removed">−1');
  assert.include(html, 'data-change="added"');
  assert.include(html, 'data-change="modified"');
  assert.include(html, 'data-change="removed"');
  assert.notInclude(html, sampleC4Nodes[1].id);
  assert.notMatch(html, /id="design-panel-diagram"|type="file"/);
});

test("README history stays empty when the group has only edited C4", async () => {
  const html = await renderHistory("readme", "diagram-only");
  assert.include(html, "尚無 設計說明 修改紀錄");
  assert.notMatch(html, /type="range"|ui-markdown/);
});

test("one editing session shows its final Markdown once and reserves the second card for comparison", async () => {
  const html = await renderHistory("readme", "one-session");
  assert.equal(html.match(/class="ui-card[ "]/g)?.length, 2);
  assert.equal(html.match(/<article class="ui-markdown"/g)?.length, 1);
  assert.include(html, "<h2>定稿</h2>");
  assert.include(html, "目前只有一個編輯階段");
  assert.notInclude(html, "標示差異");
});

test("session history merges page fragments and splits on ten minutes or a new workspace visit", async () => {
  const first = {
    editingSession: null,
    startedAt: 1000,
    endedAt: 4000,
    readme: { firstVersion: 1, version: 1, count: 1, startedAt: 1000, endedAt: 1000 },
    diagram: { firstVersion: 2, version: 7, count: 6, startedAt: 1500, endedAt: 4000 },
  };
  const continued = {
    ...first,
    startedAt: 603_999,
    endedAt: 604_000,
    readme: { firstVersion: 8, version: 12, count: 3, startedAt: 603_999, endedAt: 604_000 },
    diagram: null,
  };
  const afterIdle = {
    ...continued,
    startedAt: 1_204_000,
    endedAt: 1_204_000,
    readme: { firstVersion: 13, version: 13, count: 1, startedAt: 1_204_000, endedAt: 1_204_000 },
  };
  const reopened = {
    ...afterIdle,
    editingSession: "new",
    readme: null,
    diagram: { firstVersion: 14, version: 14, count: 1, startedAt: 1_204_000, endedAt: 1_204_000 },
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ sessions: [first], next: 7 }))
    .mockResolvedValueOnce(
      Response.json({ sessions: [continued, afterIdle, reopened], next: null }),
    );
  vi.stubGlobal("fetch", request);
  try {
    const signal = new AbortController().signal;
    const loaded = await loadDesignSessions("project", "group-1", signal);
    assert.equal(loaded.sessions.length, 3);
    assert.deepEqual(loaded.readme, [
      {
        firstVersion: 1,
        version: 12,
        count: 4,
        startedAt: 1000,
        endedAt: 604_000,
      },
      {
        firstVersion: 13,
        version: 13,
        count: 1,
        startedAt: 1_204_000,
        endedAt: 1_204_000,
      },
    ]);
    assert.deepEqual(loaded.diagram, [
      {
        firstVersion: 2,
        version: 7,
        count: 6,
        startedAt: 1500,
        endedAt: 4000,
      },
      {
        firstVersion: 14,
        version: 14,
        count: 1,
        startedAt: 1_204_000,
        endedAt: 1_204_000,
      },
    ]);
    assert.deepEqual(
      request.mock.calls,
      [0, 7].map((after) => [
        `/api/projects/project/design-history?groupId=group-1&sessionsAfter=${after}`,
        { cache: "no-store", signal },
      ]),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

test("README differences mark Chinese text and link changes within formatted GFM", () => {
  const before = "# 架構\n\n| 模組 |\n| --- |\n| **舊服務** |\n\n[文件](/v1)\n\n固定段落";
  const after = before.replace("舊", "新").replace("/v1", "/v2");
  const { removed, added } = compareReadmes(before, after);
  for (const [source, ranges, side, tag, word, href] of [
    [before, removed, "removed", "del", "舊", "/v1"],
    [after, added, "added", "ins", "新", "/v2"],
  ] as const) {
    const html = renderToStaticMarkup(
      <I18nProvider initialLanguage="zh-TW">
        <ReadmeComparison source={source} ranges={ranges} side={side} />
      </I18nProvider>,
    );
    assert.include(
      html,
      `<td><strong><${tag} data-change="${side}">${word}</${tag}>服務</strong></td>`,
    );
    assert.include(html, `href="${href}" data-change="${side}">文件</a>`);
    assert.include(html, "<p>固定段落</p>");
    assert.include(html, `7 │ [文件](${href})`);
    assert.notInclude(html, "9 │");
  }
});

test("README differences cover empty documents, separated edits and large rewrites", () => {
  assert.deepEqual(compareReadmes("", "文件"), { removed: [], added: [{ start: 0, end: 2 }] });
  assert.deepEqual(compareReadmes("文件", ""), { removed: [{ start: 0, end: 2 }], added: [] });
  assert.deepEqual(compareReadmes("😀同", "😀同"), { removed: [], added: [] });
  const before = "甲\n不變\n😀舊";
  const after = "乙\n不變\n😀新";
  const { removed, added } = compareReadmes(before, after);
  assert.deepEqual(
    removed.map(({ start, end }) => before.slice(start, end)),
    ["甲", "舊"],
  );
  assert.deepEqual(
    added.map(({ start, end }) => after.slice(start, end)),
    ["乙", "新"],
  );
  const oldDoc = "甲\n".repeat(5000);
  const newDoc = "乙\n".repeat(5000);
  assert.deepEqual(compareReadmes(oldDoc, newDoc), {
    removed: [{ start: 0, end: oldDoc.length }],
    added: [{ start: 0, end: newDoc.length }],
  });
});

test("C4 differences ignore layout moves by default and expose them when requested", () => {
  const [api, data, extra] = sampleC4Nodes.slice(0, 3).map((node) => ({ ...node, parentId: null }));
  const edge = { id: "call", source: api.id, target: data.id, label: "讀取", technology: "HTTP" };
  const before = {
    ...emptyModel(),
    nodes: [api, data],
    relationships: [edge, { ...edge, id: "old" }],
  };
  const after = {
    ...emptyModel(),
    nodes: [data, { ...api, label: "課程服務", x: 40 }, extra],
    relationships: [
      { ...edge, target: extra.id, technology: "HTTPS" },
      { ...edge, id: "new" },
    ],
  };
  const semanticOnly = compareC4(before, after);
  assert.isFalse(semanticOnly.identical);
  assert.isFalse(semanticOnly.layoutOnly);
  assert.deepEqual([...semanticOnly.right.nodes.keys()], [api.id, extra.id]);
  assert.deepEqual(semanticOnly.left.nodes.get(api.id)?.fields, [
    { field: "label", before: api.label, after: "課程服務" },
  ]);
  assert.equal(semanticOnly.right.relationships.get("new")?.kind, "added");
  assert.equal(semanticOnly.left.relationships.get("old")?.kind, "removed");
  assert.isTrue(compareC4(before, { ...before, nodes: [data, api] }).identical);

  const layoutMoveOnly = {
    ...before,
    nodes: [data, { ...api, x: 40, width: 320 }],
  };
  const movedDefault = compareC4(before, layoutMoveOnly);
  assert.isFalse(movedDefault.identical);
  assert.isTrue(movedDefault.layoutOnly);
  assert.equal(movedDefault.right.nodes.size, 0);

  const withLayout = compareC4(before, after, { includeLayout: true });
  assert.deepEqual(withLayout.left.nodes.get(api.id)?.fields, [
    { field: "label", before: api.label, after: "課程服務" },
    { field: "x", before: "0", after: "40" },
  ]);
  const html = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <ModelSummary
        level={after}
        allNodes={after.nodes}
        peerNodes={before.nodes}
        changes={withLayout.right}
      />
    </I18nProvider>,
  );
  for (const value of [
    "名稱",
    api.label,
    "課程服務",
    "水平位置",
    ">0</span>",
    ">40</span>",
    "終點",
    "HTTPS",
  ])
    assert.include(html, value);
  assert.notInclude(html, "<pre");
});

test("identical versions are explicit and a pending peer never creates a false difference", async () => {
  const same = await renderHistory("readme", "same");
  assert.include(same, "ui-chip-neutral");
  assert.include(same, "這兩個版本的內容相同");
  assert.notInclude(same, "data-change=");
  const loading = await renderHistory("readme", "loading");
  assert.notInclude(loading, "內容相同");
  assert.notInclude(loading, "data-change=");
  assert.include(loading, "<h1>初稿</h1>");
});

test("C4 child edits and internal boundary layout only expose changes on the affected level", () => {
  const [root, container, component, api] = sampleC4Nodes;
  const edge = {
    id: "internal-link",
    source: container.id,
    target: api.id,
    label: "呼叫",
    technology: "HTTP",
  };
  const before = { ...emptyModel(), nodes: [root, container, api], relationships: [edge] };
  const frame = { x: -40, y: -70, width: 600, height: 360 };
  const after = {
    ...before,
    nodes: [
      { ...root, boundary: frame },
      { ...container, boundary: frame, label: "前端" },
      api,
      component,
    ],
    relationships: [{ ...edge, label: "查詢" }],
  };
  const { right } = compareC4(before, after);
  assert.isFalse(right.nodes.has(root.id));
  assert.deepEqual(right.nodes.get(container.id)?.fields, [
    { field: "label", before: container.label, after: "前端" },
  ]);
  assert.deepEqual(right.subtrees.get(root.id), { added: 1, modified: 2, removed: 0 });
  assert.deepEqual(right.subtrees.get(container.id), { added: 1, modified: 0, removed: 0 });
  const summary = (
    nodes: typeof after.nodes,
    relationships: typeof after.relationships,
    onNavigate?: (scopeId: string) => void,
  ) =>
    renderToStaticMarkup(
      <I18nProvider initialLanguage="zh-TW">
        <ModelSummary
          level={{ nodes, relationships }}
          allNodes={after.nodes}
          changes={right}
          onNavigate={onNavigate}
        />
      </I18nProvider>,
    );
  const outer = summary([after.nodes[0]], []);
  assert.include(outer, "此版本在目前層級沒有變更標記");
  assert.include(outer, "下層有變動的元素（1）");
  assert.include(outer, 'data-nested-change="added">+1');
  assert.include(outer, 'data-nested-change="modified">Δ2');
  assert.notInclude(outer, "data-change=");
  const inside = summary([after.nodes[1], api], after.relationships);
  assert.include(inside, "前端");
  assert.include(inside, "查詢");
  assert.include(inside, "變動節點（1）");
  assert.include(inside, "下層有變動的元素（1）");
  assert.notInclude(inside, "&quot;boundary&quot;");
  assert.notInclude(inside, component.id);
  const deepest = summary([component], []);
  assert.include(deepest, 'data-change="added"');
  assert.include(deepest, component.id);
  assert.notInclude(deepest, "查詢");
});

test("history and workspace share the formatted README preview and empty state", () => {
  for (const source of [versions[3].designDoc, " \n\t"]) {
    const workspace = renderToStaticMarkup(
      <I18nProvider initialLanguage="zh-TW">
        <C4Architect
          designTab="readme"
          designDoc={source}
          readOnly
          emptyReadOnlyMessage="此版設計說明為空白。"
        />
      </I18nProvider>,
    );
    const history = renderToStaticMarkup(
      <I18nProvider initialLanguage="zh-TW">
        <ReadmeComparison source={source} side="added" />
      </I18nProvider>,
    );
    assert.include(history, source.trim() ? "<table>" : "此版設計說明為空白。");
    assert.include(workspace, history);
  }
  const spaces = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <ReadmeComparison source=" " ranges={[{ start: 0, end: 1 }]} side="added" />
    </I18nProvider>,
  );
  assert.include(spaces, "1 │ ");
  assert.notInclude(spaces, "此版設計說明為空白。");
});

test("single editing session with multiple edits compares its first draft against its final draft", async () => {
  const html = await renderHistory("readme", "single-multi");
  assert.notInclude(html, "修改歷程");
  assert.include(html, "第 1 版");
  assert.include(html, "第 4 版 (修改 5 次)");
  assert.include(html, 'role="tooltip"');
  const plain = html.replace(/<\/?(?:ins|del)\b[^>]*>/g, "");
  assert.include(plain, "<h1>初稿</h1>");
  assert.include(plain, "<h2>定稿</h2>");
  assert.notInclude(html, "目前只有一個編輯階段");
  assert.notMatch(html, /type="range"/);
  assert.include(html, "標示差異");
});

test("README differences match expanded drafts past 256 lines and prose paragraphs past 96 chars", () => {
  const baseLines = Array.from({ length: 300 }, (_, index) => `line-${index}`).join("\n");
  const expanded = `${baseLines}\n新增行 A\n新增行 B`;
  const longDiff = compareReadmes(baseLines, expanded);
  assert.deepEqual(longDiff.removed, []);
  assert.deepEqual(
    longDiff.added.map(({ start, end }) => expanded.slice(start, end)),
    ["\n新增行 A\n新增行 B"],
  );

  const proseBefore =
    "系統架構說明：" + "這段文字用來描述前端介面與後端服務之間的原始傳輸方式。".repeat(4);
  const proseAfter = proseBefore.replace("原始傳輸方式", "雙向同步機制");
  const proseDiff = compareReadmes(proseBefore, proseAfter);
  assert.deepEqual(
    proseDiff.removed.map(({ start, end }) => proseBefore.slice(start, end)),
    ["原始傳輸方式"],
  );
  assert.deepEqual(
    proseDiff.added.map(({ start, end }) => proseAfter.slice(start, end)),
    ["雙向同步機制"],
  );
});

test("controlled scopeId preserves the selected C4 drilldown level across version changes", async () => {
  const stream = await renderToReadableStream(
    <I18nProvider initialLanguage="zh-TW">
      <C4Architect
        designTab="diagram"
        readOnly
        importRevision={4}
        scopeId={sampleC4Nodes[0].id}
        model={{ ...emptyModel(), nodes: sampleC4Nodes }}
      />
    </I18nProvider>,
  );
  await stream.allReady;
  const html = (await new Response(stream).text()).replaceAll("<!-- -->", "");
  assert.match(html, /aria-current="page"[^>]*>C2 · Container/);
  assert.include(html, sampleC4Nodes[1].label);
  assert.notInclude(html, "react-flow__attribution");

  const missingHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <MissingScopeView
        scopeId={sampleC4Nodes[0].id}
        peerNodes={sampleC4Nodes}
        onNavigate={() => {}}
      />
    </I18nProvider>,
  );
  assert.match(missingHtml, /aria-current="page"[^>]*>C2 · Container/);
  assert.include(missingHtml, `此版本尚無「${sampleC4Nodes[0].label}」層級。`);
});

test("progressMetrics computes README structure, C4 depth and completeness, cadence, and contribution graph", () => {
  const readme = analyzeReadme(
    "# 架構\n\n說明文字\n\n## 模組\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```ts\n# 註解\nconst x = 1;\n```\n",
  );
  assert.equal(readme.headings, 2);
  assert.equal(readme.tables, 1);
  assert.equal(readme.codeBlocks, 1);
  assert.equal(readme.blocks, 2);
  assert.isAbove(readme.chars, 10);

  assert.deepEqual(analyzeC4(emptyModel()), {
    nodes: 0,
    relationships: 0,
    maxLevel: 0,
    describedNodes: 0,
    completenessPercent: null,
    techEligibleNodes: 0,
    techFilledNodes: 0,
  });

  const c4Nodes = sampleC4Nodes.slice(0, 4).map((node, index) => ({
    ...node,
    description: index < 3 ? "職責" : "",
    technology: index === 1 ? "React" : "",
  }));
  assert.deepEqual(analyzeC4({ ...emptyModel(), nodes: c4Nodes }), {
    nodes: 4,
    relationships: 0,
    maxLevel: 3,
    describedNodes: 3,
    completenessPercent: 75,
    techEligibleNodes: 3,
    techFilledNodes: 1,
  });

  const day1 = Date.parse("2026-11-24T10:00:00+08:00");
  const day2 = Date.parse("2026-11-26T01:00:00+08:00");
  const sessions = [
    {
      editingSession: "a",
      startedAt: day1,
      endedAt: day1 + 1000,
      readme: { firstVersion: 1, version: 3, count: 5, startedAt: day1, endedAt: day1 + 1000 },
      diagram: { firstVersion: 2, version: 4, count: 2, startedAt: day1, endedAt: day1 + 1000 },
    },
    {
      editingSession: "b",
      startedAt: day2,
      endedAt: day2 + 1000,
      readme: { firstVersion: 5, version: 5, count: 1, startedAt: day2, endedAt: day2 + 1000 },
      diagram: null,
    },
  ];
  const cadence = analyzeCadence(sessions, "2026-11-25 23:59");
  assert.deepEqual(cadence, {
    totalSessions: 2,
    totalEdits: 8,
    activeDays: 2,
    firstAt: day1,
    lastAt: day2 + 1000,
    lateSessions: 1,
  });

  const graph = buildContributionGraph(sessions, "2026-11-25 23:59");
  assert.equal(graph.deadlineDate, "2026-11-25");
  assert.isAtLeast(graph.weeks.length, 20);
  for (const week of graph.weeks) assert.equal(week.length, 7);

  const flatDays = graph.weeks.flat();
  const nov24 = flatDays.find((day) => day.date === "2026-11-24");
  const nov25 = flatDays.find((day) => day.date === "2026-11-25");
  const nov26 = flatDays.find((day) => day.date === "2026-11-26");
  assert.isDefined(nov24);
  assert.equal(nov24!.edits, 7);
  assert.equal(nov24!.level, 4);
  assert.equal(nov24!.readme, true);
  assert.equal(nov24!.diagram, true);
  assert.equal(nov24!.late, false);
  assert.isDefined(nov25);
  assert.equal(nov25!.isDeadline, true);
  assert.equal(nov25!.edits, 0);
  assert.isDefined(nov26);
  assert.equal(nov26!.edits, 1);
  assert.equal(nov26!.level, 1);
  assert.equal(nov26!.late, true);

  const emptyGraph = buildContributionGraph([], "2026-11-25 23:59", { minWeeks: 8 });
  assert.equal(emptyGraph.weeks.length, 8);
  assert.equal(
    emptyGraph.weeks.flat().some((day) => day.isDeadline),
    true,
  );
});

test("DesignHistory renders dashboard with contribution graph and keeps comparison tabs concise", async () => {
  const dashHtml = await renderHistory("dashboard", "group-1", "2026-11-20 23:59");
  assert.equal(dashHtml.match(/class="ui-card[ "]/g)?.length, 1);
  assert.notInclude(dashHtml, "history-nested-pill");
  assert.include(dashHtml, "ui-card-header");
  assert.notInclude(dashHtml, "ui-panel");
  assert.notInclude(dashHtml, "ui-meta-pill");
  assert.include(dashHtml, "lg:divide-x");
  assert.include(dashHtml, "設計概覽");
  assert.include(dashHtml, "lg:grid-cols-3");
  assert.include(dashHtml, "活躍紀錄");
  assert.notInclude(dashHtml, "修改次數無法衡量");
  assert.include(dashHtml, "活躍天數");
  assert.include(dashHtml, "編輯階段");
  assert.include(dashHtml, "累計修改");
  assert.include(dashHtml, "皆於截止前完成");
  assert.include(dashHtml, 'aria-label="設計活躍度熱力圖"');
  assert.include(dashHtml, 'data-date="2026-11-20" data-deadline="true"');
  assert.include(dashHtml, 'data-date="2026-11-18"');
  assert.include(dashHtml, ">少<");
  assert.include(dashHtml, ">多<");
  assert.include(dashHtml, "設計說明");
  assert.include(dashHtml, "C4 Model");

  const emptyDashHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <HistoryDashboard
        sessions={[]}
        readmeEntries={[]}
        diagramEntries={[]}
        latest={null}
        loading={false}
      />
    </I18nProvider>,
  );
  assert.include(emptyDashHtml, "此小組尚無設計修改紀錄");

  const readmeCompareHtml = await renderHistory("readme", "group-1", "2026-11-19 00:00");
  assert.notInclude(readmeCompareHtml, "修改歷程");
  assert.include(readmeCompareHtml, 'aria-label="比較版本區間"');
  assert.equal(readmeCompareHtml.match(/type="range"/g)?.length, 2);
  assert.include(readmeCompareHtml, 'aria-label="起始版本"');
  assert.include(readmeCompareHtml, 'aria-label="對照版本"');
  assert.include(readmeCompareHtml, 'value="1"');
  assert.include(readmeCompareHtml, 'value="2"');
  assert.include(readmeCompareHtml, ">逾期<");
  assert.notInclude(readmeCompareHtml, "全程首末");
  assert.notInclude(readmeCompareHtml, "逐步演進");
  assert.notInclude(readmeCompareHtml, "活躍紀錄");
  assert.notInclude(readmeCompareHtml, 'aria-label="設計活躍度熱力圖"');

  const diagramCompareHtml = await renderHistory("diagram", "group-1");
  assert.include(diagramCompareHtml, 'aria-label="比較版本區間"');
  assert.equal(diagramCompareHtml.match(/type="range"/g)?.length, 2);
  assert.include(diagramCompareHtml, 'value="3"');
  assert.notMatch(diagramCompareHtml, /type="range"[^>]*disabled/);
});

test("ModelSummary renders inline description diff and avoids raw JSON output", () => {
  const [api, data] = sampleC4Nodes.slice(0, 2).map((node) => ({ ...node, parentId: null }));
  const before = {
    ...emptyModel(),
    nodes: [{ ...api, description: "處理使用者登入驗證" }, data],
  };
  const after = {
    ...emptyModel(),
    nodes: [{ ...api, description: "處理使用者登入驗證與權限檢查" }, data],
  };
  const { right } = compareC4(before, after);
  const html = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <ModelSummary level={after} allNodes={after.nodes} changes={right} />
    </I18nProvider>,
  );
  assert.include(html, "職責說明");
  assert.include(html, '<ins data-change="added"');
  assert.include(html, "與權限檢查");
  assert.notInclude(html, "<pre");
});

test("loadDesignVersion caches immutable snapshots in a bounded LRU cache", async () => {
  clearDesignVersionCache();
  using transport = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const raw =
      input instanceof Request ? input.url : input instanceof URL ? input.toString() : input;
    const url = new URL(raw, "https://course.example");
    const ver = Number(url.searchParams.get("version") ?? "1");
    return Response.json({
      version: ver,
      editedAt: ver * 1000,
      designDoc: `doc-${ver}`,
      model: emptyModel(),
    } satisfies DesignVersion);
  });

  try {
    const controller = new AbortController();
    const v1 = await loadDesignVersion("p1", "u1", 1, controller.signal);
    const v1Again = await loadDesignVersion("p1", "u1", 1, controller.signal);
    assert.strictEqual(transport.mock.calls.length, 1);
    assert.deepEqual(v1, v1Again);

    for (let version = 2; version <= 200; version++) {
      await loadDesignVersion("p1", "u1", version, controller.signal);
    }
    assert.strictEqual(transport.mock.calls.length, 200);

    // Access version 1 to refresh recency so version 2 is the oldest entry evicted next.
    assert.isDefined(getCachedDesignVersion("p1", "u1", 1));
    await loadDesignVersion("p1", "u1", 201, controller.signal);

    assert.isDefined(getCachedDesignVersion("p1", "u1", 1));
    assert.isUndefined(getCachedDesignVersion("p1", "u1", 2));
    assert.isDefined(getCachedDesignVersion("p1", "u1", 201));

    clearDesignVersionCache();
    assert.isUndefined(getCachedDesignVersion("p1", "u1", 1));
  } finally {
    clearDesignVersionCache();
  }
});

test("group session pages merge only the same editor and retain the initial roster", async () => {
  const first = { id: "a", name: "Alex" };
  const second = { id: "b", name: "Alex" };
  const session = (version: number, editor: typeof first | null) => ({
    editor,
    editingSession: "shared",
    startedAt: version,
    endedAt: version,
    readme: { firstVersion: version, version, count: 1, startedAt: version, endedAt: version },
    diagram: null,
  });
  using transport = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json({ members: [first, second], sessions: [session(1, first)], next: 1 }),
    )
    .mockResolvedValueOnce(Response.json({ sessions: [session(2, first)], next: 2 }))
    .mockResolvedValueOnce(
      Response.json({ sessions: [session(3, second), session(4, null)], next: null }),
    );
  const history = await loadDesignSessions("p", "group-a", new AbortController().signal);
  assert.equal(transport.mock.calls.length, 3);
  assert.deepEqual(history.members, [first, second]);
  assert.deepEqual(
    history.readme.map((entry) => [entry.editor, entry.count]),
    [
      [first, 2],
      [second, 1],
      [null, 1],
    ],
  );
  assert.deepEqual(
    history.sessions.map((entry) => entry.editor),
    [first, second, null],
  );
});

test("member shares count edits and sessions independently for README and C4", () => {
  const first = { id: "a", name: "Alex" };
  const second = { id: "b", name: "Alex" };
  const idle = { id: "c", name: "Sam" };
  const entry = { firstVersion: 1, version: 1, count: 1, startedAt: 1, endedAt: 1 };
  const base = { editingSession: null, startedAt: 1, endedAt: 1, readme: entry, diagram: null };
  const sessions = [
    { ...base, editor: first, diagram: entry },
    { ...base, editor: second, readme: { ...entry, count: 2 } },
    { ...base, editor: first, readme: null, diagram: entry },
    base,
  ];
  const readme = analyzeMemberContributions(sessions, [idle, first], "readme");
  const diagram = analyzeMemberContributions(sessions, [idle, first], "diagram");
  assert.deepEqual(
    [...editorLabels(sessions, [idle, first]).values()],
    ["Alex · a", "Alex · b", "Sam"],
  );
  assert.equal(readme.total, 4);
  assert.deepEqual(readme.rows, [
    { editor: second, former: true, edits: 2, sessions: 1, percent: 50 },
    { editor: first, former: false, edits: 1, sessions: 1, percent: 25 },
    { editor: idle, former: false, edits: 0, sessions: 0, percent: 0 },
    { editor: null, former: false, edits: 1, sessions: 1, percent: 25 },
  ]);
  assert.equal(diagram.total, 2);
  assert.deepEqual(diagram.rows, [
    { editor: first, former: false, edits: 2, sessions: 2, percent: 100 },
    { editor: idle, former: false, edits: 0, sessions: 0, percent: 0 },
  ]);
  assert.equal(readme.total + diagram.total, analyzeCadence(sessions).totalEdits);
  const samePrefix = editorLabels(
    [],
    [
      { id: "student-1", name: "Alex" },
      { id: "student-2", name: "Alex" },
    ],
  );
  assert.notEqual(samePrefix.get("student-1"), samePrefix.get("student-2"));
});

test("group dashboards embed separate member shares in the two document cards", async () => {
  const dashboard = await renderHistory("dashboard", "group-editors");
  assert.equal(dashboard.match(/class="ui-card[ "]/g)?.length, 1);
  const panels = dashboard.split('data-document="');
  assert.lengthOf(panels, 3);
  const [activity, readme, diagram] = panels;
  assert.notInclude(activity, "組員貢獻");
  assert.match(activity, /累計修改.*>25</s);
  assert.notInclude(dashboard, "<table");
  assert.include(readme, 'aria-label="設計說明 組員貢獻"');
  assert.include(readme, "共 10 次修改");
  assert.match(readme, /小安.*>5<.*>50%.*小文.*已離組.*>5<.*>50%/s);
  assert.include(diagram, 'aria-label="C4 Model 組員貢獻"');
  assert.include(diagram, "共 15 次修改");
  assert.match(diagram, /小文.*已離組.*>10<.*>66.7%.*小安.*>5<.*>33.3%/s);
  for (const panel of [readme, diagram]) {
    assert.match(panel, /小傑.*>0<.*>0%/s);
  }
  assert.notInclude(dashboard, "未歸屬");
  assert.notInclude(dashboard, "修改次數無法衡量");
  assert.include(await renderHistory("dashboard", "group-1"), "未歸屬");
  assert.notInclude(await renderHistory("dashboard", "student"), "組員貢獻");
  for (const tab of ["readme", "diagram"] as const) {
    const comparison = await renderHistory(tab, "group-editors");
    assert.include(comparison, "ui-avatar");
    assert.match(comparison, /編輯者.*小安.*編輯者.*小文/s);
    assert.notInclude(comparison, "組員貢獻");
    assert.notInclude(await renderHistory(tab, "student"), "編輯者");
  }
});

test("group cards retain zero shares for members without edits in that document", () => {
  const editor = { id: "a", name: "Sam" };
  const entry = { firstVersion: 1, version: 1, count: 1, startedAt: 1, endedAt: 1 };
  const sessions = [
    { editingSession: null, startedAt: 1, endedAt: 1, editor, readme: null, diagram: entry },
  ];
  assert.deepEqual(analyzeMemberContributions(sessions, [editor], "readme"), {
    total: 0,
    rows: [{ editor, former: false, edits: 0, sessions: 0, percent: 0 }],
  });
  assert.equal(analyzeMemberContributions(sessions, [editor], "diagram").rows[0].percent, 100);
  const empty = renderToStaticMarkup(
    <I18nProvider initialLanguage="en">
      <HistoryDashboard
        sessions={[]}
        members={[editor]}
        readmeEntries={[]}
        diagramEntries={[]}
        latest={null}
        loading={false}
      />
    </I18nProvider>,
  );
  const lists =
    empty.match(/<ul\b[^>]*aria-label="[^"]*Member contributions"[^>]*>.*?<\/ul>/gs) ?? [];
  assert.lengthOf(lists, 2);
  for (const list of lists) assert.match(list, /Sam.*>0<.*>0%/s);
  assert.lengthOf(empty.match(/role="img" aria-label="[^"]+ · Total edits · 0"/g) ?? [], 2);
  assert.notInclude(empty, "stroke-dasharray");
  assert.notMatch(empty, /NaN|Infinity/);
});

test("contribution rings use exact edit counts and consistent colors across document rankings", async () => {
  const dashboard = await renderHistory("dashboard", "group-editors");
  const rings = dashboard.match(/<svg\b[^>]*role="img"[^>]*>.*?<\/svg>/gs) ?? [];
  assert.lengthOf(rings, 2);
  const [readme, diagram] = rings.map((ring) =>
    Array.from(ring.matchAll(/<circle\b([^>]+)><title>([^<]+)<\/title>/g), ([, attrs, label]) => ({
      label,
      color: attrs.match(/stroke="([^"]+)"/)?.[1],
      length: attrs.match(/pathLength="([^"]+)"/)?.[1],
      dash: attrs.match(/stroke-dasharray="([^"]+)"/)?.[1],
      angle: Number(attrs.match(/transform="rotate\(([-\d.]+)/)?.[1]),
    })),
  );
  assert.deepEqual(readme, [
    { label: "小安 · 50%", color: "var(--chart-1)", length: "10", dash: "5 10", angle: -90 },
    { label: "小文 · 50%", color: "var(--chart-2)", length: "10", dash: "5 10", angle: 90 },
  ]);
  assert.deepEqual(diagram, [
    { label: "小文 · 66.7%", color: readme[1].color, length: "15", dash: "10 15", angle: -90 },
    { label: "小安 · 33.3%", color: readme[0].color, length: "15", dash: "5 15", angle: 150 },
  ]);
  const unknown = await renderHistory("dashboard", "group-1");
  assert.lengthOf(unknown.match(/<title>未歸屬 · 100%<\/title>/g) ?? [], 2);
  assert.notInclude(unknown, "stroke-dasharray");
  assert.notInclude(await renderHistory("dashboard", "student"), 'role="img"');
});
