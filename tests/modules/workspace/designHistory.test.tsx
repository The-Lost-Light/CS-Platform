import { C4Architect, createC4History } from "@modules/c4-editor";
import { I18nProvider } from "@modules/i18n";
import { emptyModel, type DesignVersion } from "@modules/workspace";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { assert, test, vi } from "vite-plus/test";

import { compareC4 } from "@/modules/workspace/model/c4Diff";
import { compareReadmes } from "@/modules/workspace/model/readmeDiff";
import { loadDesignSessions } from "@/modules/workspace/services/workspaceApi";
import { DesignHistory } from "@/modules/workspace/ui/DesignHistory";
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
    const summary = (version: number, firstVersion = version) => ({
      firstVersion,
      version,
      count: 5,
      startedAt: 1000,
      endedAt: 2000,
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
              : [summary(1), summary(4)];
    return { data: { readme, diagram: [2, 3, 4].map((v) => summary(v)) } };
  },
}));

async function renderHistory(tab: "readme" | "diagram", account = "student") {
  const stream = await renderToReadableStream(
    <I18nProvider initialLanguage="zh-TW">
      <DesignHistory projectId="project" accountId={account} tab={tab} />
    </I18nProvider>,
  );
  await stream.allReady;
  return new Response(stream).text();
}

test("history compares two versions with formatted Markdown in each card", async () => {
  const html = await renderHistory("readme");
  assert.include(html, "README.md 修改歷程 · 共 2 個編輯階段");
  assert.include(html, "本階段修改 5 次");
  assert.equal(html.match(/class="ui-card[ "]/g)?.length, 2);
  assert.equal(html.match(/<article class="ui-markdown"/g)?.length, 2);
  assert.include(html, 'aria-pressed="true"');
  assert.include(html, "標示差異");
  assert.include(html, '<del data-change="removed">');
  assert.include(html, '<ins data-change="added">');
  const [first, last] = html.replace(/<\/?(?:ins|del)\b[^>]*>/g, "").split("</section>");
  assert.match(first, /<h1>初稿<\/h1>/);
  assert.match(first, /<li><strong>工作區<\/strong><\/li>/);
  assert.match(last, /<h2>定稿<\/h2>/);
  assert.match(last, /<td>審閱<\/td>/);
  assert.notMatch(html, /<textarea|id="design-panel-readme"/);
});

test("history embeds two distinct read-only C4 canvases alongside their change summaries and nested badges", async () => {
  const html = await renderHistory("diagram");
  assert.include(html, "C4 Model 修改歷程 · 共 3 個編輯階段");
  assert.include(html, "包含位置與大小");
  assert.include(html, "同步層級");
  assert.equal(html.match(/class="ui-card[ "]/g)?.length, 2);
  const paneIds = Array.from(html.matchAll(/<h3 id="([^"]+)"/g), (match) => match[1]);
  assert.equal(new Set(paneIds).size, 2);
  for (const id of paneIds) assert.include(html, `id="${id}-canvas"`);
  assert.equal(html.match(/此版本在目前層級沒有變更標記/g)?.length, 2);
  assert.include(html, "下層有變動的元素（1）");
  assert.include(html, 'data-nested-change="removed">−1');
  assert.include(html, 'data-change="added"');
  assert.include(html, 'data-change="modified"');
  assert.include(html, 'data-change="removed"');
  assert.notInclude(html, sampleC4Nodes[1].id);
  assert.notMatch(html, /id="design-panel-diagram"|type="file"/);
});

test("README history stays empty when the student has only edited C4", async () => {
  const html = await renderHistory("readme", "diagram-only");
  assert.include(html, "尚無 README.md 修改紀錄");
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
    readme: { firstVersion: 1, version: 1, count: 1 },
    diagram: { firstVersion: 2, version: 7, count: 6 },
  };
  const continued = {
    ...first,
    startedAt: 603_999,
    endedAt: 604_000,
    readme: { firstVersion: 8, version: 12, count: 3 },
    diagram: null,
  };
  const afterIdle = {
    ...continued,
    startedAt: 1_204_000,
    endedAt: 1_204_000,
    readme: { firstVersion: 13, version: 13, count: 1 },
  };
  const reopened = {
    ...afterIdle,
    editingSession: "new",
    readme: null,
    diagram: { firstVersion: 14, version: 14, count: 1 },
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
    assert.deepEqual(await loadDesignSessions("project", "student", signal), {
      readme: [
        { firstVersion: 1, version: 12, count: 4, startedAt: 1000, endedAt: 604_000 },
        { firstVersion: 13, version: 13, count: 1, startedAt: 1_204_000, endedAt: 1_204_000 },
      ],
      diagram: [
        { firstVersion: 2, version: 7, count: 6, startedAt: 1000, endedAt: 604_000 },
        { firstVersion: 14, version: 14, count: 1, startedAt: 1_204_000, endedAt: 1_204_000 },
      ],
    });
    assert.deepEqual(
      request.mock.calls,
      [0, 7].map((after) => [
        `/api/projects/project/design-history?userId=student&sessionsAfter=${after}`,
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
    { field: "label", value: api.label },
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
    { field: "label", value: api.label },
    { field: "x", value: "0" },
  ]);
  const html = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <ModelSummary level={after} allNodes={after.nodes} changes={withLayout.right} />
    </I18nProvider>,
  );
  for (const value of ["名稱", "課程服務", "水平位置", ">40</dd>", "終點", ">HTTPS</dd>"])
    assert.include(html, value);
});

test("identical versions are explicit and a pending peer never creates a false difference", async () => {
  const same = await renderHistory("readme", "same");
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
  assert.deepEqual(right.nodes.get(container.id)?.fields, [{ field: "label", value: "前端" }]);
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
          history={createC4History()}
          dispatchModel={() => {}}
          onChangeDesignDoc={() => {}}
          onChangeDesignTab={() => {}}
          emptyReadOnlyMessage="此版 README.md 為空白。"
        />
      </I18nProvider>,
    );
    const history = renderToStaticMarkup(
      <I18nProvider initialLanguage="zh-TW">
        <ReadmeComparison source={source} side="added" />
      </I18nProvider>,
    );
    assert.include(history, source.trim() ? "<table>" : "此版 README.md 為空白。");
    assert.include(workspace, history);
  }
  const spaces = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <ReadmeComparison source=" " ranges={[{ start: 0, end: 1 }]} side="added" />
    </I18nProvider>,
  );
  assert.include(spaces, "1 │ ");
  assert.notInclude(spaces, "此版 README.md 為空白。");
});

test("single editing session with multiple edits compares its first draft against its final draft", async () => {
  const html = await renderHistory("readme", "single-multi");
  assert.include(html, "README.md 修改歷程 · 共 1 個編輯階段");
  assert.include(html, "階段初稿");
  assert.include(html, "階段末稿");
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
        designDoc=""
        readOnly
        importRevision={4}
        scopeId={sampleC4Nodes[0].id}
        history={createC4History({ ...emptyModel(), nodes: sampleC4Nodes })}
        dispatchModel={() => {}}
        onChangeDesignDoc={() => {}}
        onChangeDesignTab={() => {}}
      />
    </I18nProvider>,
  );
  await stream.allReady;
  const html = (await new Response(stream).text()).replaceAll("<!-- -->", "");
  assert.match(html, /aria-current="page"[^>]*>C2 · Container/);
  assert.include(html, sampleC4Nodes[1].label);
});
