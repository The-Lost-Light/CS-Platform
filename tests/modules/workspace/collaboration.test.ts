import { emptyModel, type PersonalWorkspace, type SaveBatch } from "@modules/workspace-model";
import { assert, test, vi } from "vite-plus/test";

import { mergeWorkspace } from "@/modules/workspace/model/mergeWorkspace";
import { createSaveQueue } from "@/modules/workspace/services/saveQueue";
import type { SaveResult } from "@/modules/workspace/services/workspaceApi";

import { sampleC4Nodes } from "../../fixtures/c4Model";

const base: PersonalWorkspace = { designDoc: "第一段\n第二段", repoUrl: "", model: emptyModel() };

test("merges separate README edits and additions to different C4 nodes", () => {
  const local = {
    ...base,
    designDoc: "甲：第一段\n第二段",
    model: { ...base.model, nodes: [sampleC4Nodes[0]] },
  };
  const otherNode = { ...sampleC4Nodes[0], id: "other" };
  const remote = {
    ...base,
    designDoc: "第一段\n第二段 📚",
    repoUrl: "org/repo",
    model: { ...base.model, nodes: [otherNode] },
  };
  assert.deepEqual(mergeWorkspace(base, local, remote), {
    designDoc: "甲：第一段\n第二段 📚",
    repoUrl: "org/repo",
    model: { ...base.model, nodes: [otherNode, sampleC4Nodes[0]] },
  });
});

test("rejects overlapping text, incompatible repository links and broken graph references", () => {
  assert.isNull(mergeWorkspace(base, { ...base, designDoc: "A" }, { ...base, designDoc: "B" }));
  assert.isNull(mergeWorkspace(base, { ...base, repoUrl: "a/b" }, { ...base, repoUrl: "a/c" }));
  const parent = sampleC4Nodes[0];
  const model = { ...base.model, nodes: [parent] };
  const child = { ...parent, id: "child", parentId: parent.id };
  assert.isNull(
    mergeWorkspace({ ...base, model }, base, {
      ...base,
      model: { ...model, nodes: [parent, child] },
    }),
  );
});

test("rebases all pending edits on a competing save including typing while fetching the new head", async () => {
  vi.useFakeTimers();
  try {
    const remote = { ...base, repoUrl: "team/repo" };
    const head = { accountId: "owner", revision: "new", updatedAt: 10, draft: remote };
    const read = Promise.withResolvers<typeof head>();
    const apply = vi.fn();
    const write = vi
      .fn<(version: string | null, batch: SaveBatch) => Promise<SaveResult>>()
      .mockResolvedValueOnce({ ok: false, error: "draft.conflict", retry: false })
      .mockResolvedValue({ ok: true, revision: "merged", updatedAt: 11 });
    const queue = createSaveQueue(base, "old", write, vi.fn(), vi.fn(), undefined, {
      read: () => read.promise,
      apply,
    });
    const unmount = queue.mount();
    queue.update({ designDoc: "first" });
    const saving = queue.flush();
    queue.update({ designDoc: "second" });
    read.resolve(head);
    await saving;
    await vi.runAllTimersAsync();
    assert.deepEqual(
      write.mock.calls[1][1].edits.map(({ draft }) => draft),
      [
        { ...remote, designDoc: "first" },
        { ...remote, designDoc: "second" },
      ],
    );
    assert.equal(write.mock.calls[1][0], "new");
    assert.equal(apply.mock.calls[0][0].designDoc, "second");
    assert.isFalse(queue.hasPendingChanges());
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

test("drops an old poll after a save and stops writes when membership is revoked", async () => {
  const old = Promise.withResolvers<{
    accountId: string;
    revision: string;
    draft: PersonalWorkspace;
    updatedAt: number;
  }>();
  const read = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue("inaccessible");
  const apply = vi.fn();
  const status = vi.fn();
  const write = vi.fn().mockResolvedValue({ ok: true, revision: "saved", updatedAt: 42 });
  const queue = createSaveQueue(base, "initial", write, vi.fn(), status, undefined, {
    read,
    apply,
  });
  const unmount = queue.mount();
  const signal = new AbortController().signal;
  const polling = queue.refresh(signal);
  queue.update({ designDoc: "mine" });
  await queue.flush();
  old.resolve({ accountId: "owner", revision: "stale", draft: base, updatedAt: 1 });
  await polling;
  assert.isEmpty(apply.mock.calls);
  await queue.refresh(signal);
  queue.update({ designDoc: "after revocation" });
  await queue.flush();
  assert.equal(status.mock.lastCall?.[0], "draft.accessLost");
  assert.lengthOf(write.mock.calls, 1);
  unmount();
});
