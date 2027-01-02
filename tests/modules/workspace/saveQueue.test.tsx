import { emptyModel, type PersonalWorkspace, type SaveBatch } from "@modules/workspace-model";
import { readWorkspaceInput } from "@server/workspaces";
import { afterEach, assert, test, vi } from "vite-plus/test";

import { createSaveQueue } from "@/modules/workspace/services/saveQueue";
import {
  saveDraft,
  utf8ByteLength,
  type SaveResult,
} from "@/modules/workspace/services/workspaceApi";

import { sampleC4Nodes } from "../../fixtures/c4Model";

const template: PersonalWorkspace = {
  designDoc: "",
  repoUrl: "",
  model: emptyModel(),
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("idle time and repeated copies of the same content never schedule another save", async () => {
  vi.useFakeTimers();
  const write = vi.fn().mockResolvedValue({ ok: true, revision: "saved", updatedAt: 1000 });
  const initial = { ...template, model: { ...template.model, nodes: sampleC4Nodes } };
  const queue = createSaveQueue(initial, null, write, vi.fn(), vi.fn());
  const unmount = queue.mount();
  queue.update(structuredClone(initial));
  await vi.advanceTimersByTimeAsync(10_000);
  assert.equal(write.mock.calls.length, 0);
  queue.update({ designDoc: "初稿" });
  queue.update({ model: structuredClone(initial.model) });
  await vi.advanceTimersByTimeAsync(1000);
  assert.lengthOf(write.mock.calls[0][1].edits, 1);
  queue.update({ designDoc: "初稿", model: structuredClone(initial.model) });
  await vi.advanceTimersByTimeAsync(10_000);
  unmount();
  assert.equal(write.mock.calls.length, 1);
});

test("autosave preserves every edit in order across batching and unmount during a write", async () => {
  vi.useFakeTimers();
  const first = Promise.withResolvers<SaveResult>();
  const write = vi
    .fn<(revision: string | null, batch: SaveBatch) => Promise<SaveResult>>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({ ok: true, revision: "next", updatedAt: 2000 });
  const saved = vi.fn();
  const queue = createSaveQueue(template, null, write, saved, vi.fn());
  const unmount = queue.mount();
  queue.update(template);
  await vi.advanceTimersByTimeAsync(1000);
  assert.strictEqual(write.mock.calls.length, 0);
  const edited = { ...template, designDoc: "edited" };
  queue.update({ ...template, designDoc: "first" });
  queue.update(edited);
  await vi.advanceTimersByTimeAsync(999);
  assert.strictEqual(write.mock.calls.length, 0);
  await vi.advanceTimersByTimeAsync(1);
  assert.deepEqual(
    write.mock.calls[0][1].edits.map((edit) => edit.draft.designDoc),
    ["first", "edited"],
  );
  const latest = { ...edited, designDoc: "latest" };
  queue.update(latest);
  unmount();
  first.resolve({ ok: true, revision: "first", updatedAt: 1000 });
  await vi.runAllTimersAsync();
  assert.deepEqual(
    write.mock.calls.map(([parent]) => parent),
    [null, "first"],
  );
  const [firstBatch, nextBatch] = write.mock.calls.map(([, value]) => value);
  assert.isString(firstBatch.editingSession);
  assert.equal(firstBatch.editingSession, nextBatch.editingSession);
  assert.notEqual(firstBatch.writeId, nextBatch.writeId);
  const reopened = createSaveQueue(latest, "next", write, saved, vi.fn());
  reopened.update({ designDoc: "new visit" });
  await reopened.flush();
  assert.notEqual(write.mock.calls[2][1].editingSession, firstBatch.editingSession);
  assert.deepEqual(
    write.mock.calls[1][1].edits.map((edit) => edit.draft),
    [latest],
  );
  assert.strictEqual(queue.hasPendingChanges(), false);
  assert.strictEqual(saved.mock.calls.length, 0);
});

test("transient failures retry while conflicts and deadline locks stop later writes", async () => {
  vi.useFakeTimers();
  const write = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, error: "draft.saveError", retry: true })
    .mockResolvedValueOnce({ ok: false, error: "draft.conflict", retry: false });
  const status = vi.fn();
  const queue = createSaveQueue(template, "original", write, vi.fn(), status);
  const unmount = queue.mount();
  queue.update({ ...template, designDoc: "a" });
  await vi.advanceTimersByTimeAsync(1000);
  assert.strictEqual(status.mock.lastCall?.[0], "draft.saveError");
  await vi.advanceTimersByTimeAsync(5000);
  assert.strictEqual(status.mock.lastCall?.[0], "draft.conflict");
  queue.update({ ...template, designDoc: "b" });
  unmount();
  await vi.runAllTimersAsync();
  assert.strictEqual(write.mock.calls.length, 2);
  assert.deepEqual(write.mock.calls[0], write.mock.calls[1]);

  const lockedWrite = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, error: "draft.deadlinePassed", retry: false });
  const lockedStatus = vi.fn();
  const lockedQueue = createSaveQueue(template, "original", lockedWrite, vi.fn(), lockedStatus);
  const unmountLocked = lockedQueue.mount();
  lockedQueue.update({ ...template, designDoc: "late" });
  await vi.advanceTimersByTimeAsync(1000);
  assert.strictEqual(lockedStatus.mock.lastCall?.[0], "draft.deadlinePassed");
  lockedQueue.update({ ...template, designDoc: "even-later" });
  unmountLocked();
  await vi.runAllTimersAsync();
  assert.strictEqual(lockedWrite.mock.calls.length, 1);
});

test("batched transport round-trips interleaved README, C4 and undo edits with their original times", async () => {
  const editingSession = crypto.randomUUID();
  const imported = {
    ...template.model,
    nodes: [
      {
        id: "s",
        label: "教學系統",
        kind: "system" as const,
        category: "system",
        description: "處理選課",
        technology: "",
        parentId: null,
        x: 2,
        y: 3,
      },
    ],
  };
  const drafts = [
    template,
    { ...template, designDoc: "📖" },
    { ...template, designDoc: "📖", model: imported },
    template,
  ];
  const capture = vi.fn(async (_url: string, options: RequestInit) => {
    assert.isFalse(options.keepalive);
    const result = await readWorkspaceInput(
      new Request("https://course.example/workspace", options),
    );
    assert.ok(result.ok);
    assert.equal(result.editingSession, editingSession);
    assert.deepEqual(
      result.edits.map((edit) => [edit.designDoc, edit.model, edit.editedAt]),
      drafts.map((draft, index) => [draft.designDoc, draft.model, index]),
    );
    return Response.json({ revision: "saved", updatedAt: 42 });
  });
  vi.stubGlobal("fetch", capture);
  assert.ok(
    (
      await saveDraft("p", "u", null, {
        writeId: crypto.randomUUID(),
        editingSession,
        edits: drafts.map((draft, editedAt) => ({ draft, editedAt })),
      })
    ).ok,
  );
  assert.equal(capture.mock.calls.length, 1);
});

test("oversized batches split in order and a corrected draft can follow a rejected single edit", async () => {
  vi.useFakeTimers();
  const accepted: string[] = [];
  const write = async (_parent: string | null, batch: SaveBatch): Promise<SaveResult> => {
    const doc = batch.edits[0].draft.designDoc;
    if (batch.edits.length > 1 || doc === "oversized")
      return { ok: false, error: "draft.tooLarge", retry: false };
    accepted.push(doc);
    return { ok: true, revision: doc, updatedAt: 2 };
  };
  const queue = createSaveQueue(template, null, write, vi.fn(), vi.fn());
  const unmount = queue.mount();
  for (const designDoc of ["a", "b", "oversized"]) queue.update({ designDoc });
  await vi.runAllTimersAsync();
  assert.deepEqual(accepted, ["a", "b"]);
  queue.update({ designDoc: "corrected" });
  await vi.runAllTimersAsync();
  assert.deepEqual(accepted, ["a", "b", "corrected"]);
  assert.equal(queue.hasPendingChanges(), false);
  unmount();
});

test("grouped updates coalesce within 1.5s and flush within 5s while discrete edits stay separate", async () => {
  vi.useFakeTimers();
  const write = vi.fn().mockResolvedValue({ ok: true, revision: "saved", updatedAt: 1000 });
  const queue = createSaveQueue(template, null, write, vi.fn(), vi.fn());
  const unmount = queue.mount();

  const resize = Symbol("resize");
  queue.update({ designDoc: "a" }, resize);
  await vi.advanceTimersByTimeAsync(1000);
  queue.update({ designDoc: "ab" }, resize);
  await vi.advanceTimersByTimeAsync(1499);
  assert.equal(write.mock.calls.length, 0);
  await vi.advanceTimersByTimeAsync(1);
  assert.equal(write.mock.calls.length, 1);
  assert.deepEqual(
    write.mock.calls[0][1].edits.map((edit: { draft: PersonalWorkspace }) => edit.draft.designDoc),
    ["ab"],
  );

  const typing = Symbol("typing");
  for (let step = 1; step <= 5; step++) {
    queue.update({ designDoc: `t${step}` }, typing);
    await vi.advanceTimersByTimeAsync(1000);
  }
  assert.equal(write.mock.calls.length, 2);
  assert.deepEqual(
    write.mock.calls[1][1].edits.map((edit: { draft: PersonalWorkspace }) => edit.draft.designDoc),
    ["t5"],
  );

  queue.update({ designDoc: "g1" }, Symbol("g1"));
  queue.update({ designDoc: "g2" }, Symbol("g2"));
  queue.update({ designDoc: "discrete" });
  await vi.advanceTimersByTimeAsync(1500);
  assert.equal(write.mock.calls.length, 3);
  assert.deepEqual(
    write.mock.calls[2][1].edits.map((edit: { draft: PersonalWorkspace }) => edit.draft.designDoc),
    ["g1", "g2", "discrete"],
  );
  unmount();
});

test("unmount flushes pending edits with keepalive and reports persistence for both writes", async () => {
  vi.useFakeTimers();
  const first = Promise.withResolvers<SaveResult>();
  const write = vi
    .fn<Parameters<typeof createSaveQueue>[2]>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ ok: true, revision: "rev-2", updatedAt: 2000 });
  const saved = vi.fn();
  const persisted = vi.fn();
  const queue = createSaveQueue(template, null, write, saved, vi.fn(), persisted);
  const unmount = queue.mount();

  queue.update({ designDoc: "first" });
  await vi.advanceTimersByTimeAsync(1000);
  assert.equal(write.mock.calls.length, 1);
  assert.isUndefined(write.mock.calls[0][2]);

  queue.update({ designDoc: "second" });
  unmount();

  first.resolve({ ok: true, revision: "rev-1", updatedAt: 1000 });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(write.mock.calls.length, 2);
  assert.deepEqual(write.mock.calls[1][2], { keepalive: true });
  assert.equal(saved.mock.calls.length, 0);
  assert.deepEqual(persisted.mock.calls, [
    ["rev-1", 1000],
    ["rev-2", 2000],
  ]);
});

test("saveDraft limits keepalive to 60 KiB of serialized UTF-8 including request metadata", async () => {
  using transport = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ revision: "rev-k", updatedAt: 1000 }));
  const send = (designDoc: string) =>
    saveDraft(
      "proj-1",
      "user-1",
      null,
      {
        writeId: "write-keepalive",
        editingSession: "sess-keepalive",
        edits: [{ draft: { ...template, designDoc }, editedAt: 1000 }],
      },
      { keepalive: true },
    );

  await send("課");
  const body = transport.mock.calls[0][1]?.body;
  assert.ok(typeof body === "string");
  const padding = "x".repeat(60 * 1024 - new Blob([body]).size);
  await send("課" + padding);
  await send("課" + padding + "x");
  assert.deepEqual(
    transport.mock.calls.map(([, init]) => init?.keepalive),
    [true, true, false],
  );
});

test("utf8ByteLength matches Blob sizes for ASCII, CJK, emoji and unpaired surrogates", () => {
  for (const sample of ["hello", "課程設計", "📖🚀", "a\uD800b"]) {
    assert.strictEqual(utf8ByteLength(sample), new Blob([sample]).size);
  }
});

test("saveDraft encodes earlier edits in reverse order and omits unchanged fields", async () => {
  using transport = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ revision: "rev-sp", updatedAt: 5000 }));

  const edits = [
    { draft: { ...template, designDoc: "first" }, editedAt: 10 },
    { draft: { ...template, designDoc: "second" }, editedAt: 20 },
    { draft: { ...template, designDoc: "second" }, editedAt: 30 },
  ];
  const okResult = await saveDraft("proj-sp", "user-sp", "rev-prev", {
    writeId: "w-sp",
    editingSession: "s-sp",
    edits,
  });
  assert.strictEqual(okResult.ok, true);
  assert.strictEqual(transport.mock.calls.length, 1);

  const capturedBody = transport.mock.calls[0][1]?.body;
  assert.ok(typeof capturedBody === "string");
  const decoded = JSON.parse(capturedBody);
  assert.strictEqual(decoded.revision, "rev-prev");
  assert.strictEqual(decoded.editedAt, 30);
  assert.strictEqual(decoded.draft.designDoc, "second");
  assert.deepEqual(decoded.earlier, [{ editedAt: 20 }, { editedAt: 10, designDoc: "first" }]);
});

test("saveDraft rejects earlier edits over 1 MiB before sending a request", async () => {
  const transport = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", transport);
  const oversizeResult = await saveDraft("proj-sp", "user-sp", "rev-sp", {
    writeId: "w-over",
    editingSession: "s-sp",
    edits: [
      { draft: { ...template, designDoc: "a".repeat(600 * 1024) }, editedAt: 1 },
      { draft: { ...template, designDoc: "b".repeat(600 * 1024) }, editedAt: 2 },
      { draft: { ...template, designDoc: "final" }, editedAt: 3 },
    ],
  });
  assert.deepEqual(oversizeResult, { ok: false, error: "draft.tooLarge", retry: false });
  assert.isEmpty(transport.mock.calls);
});
