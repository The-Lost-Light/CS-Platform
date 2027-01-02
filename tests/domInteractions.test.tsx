// @vitest-environment happy-dom

import { EditAccountDialog } from "@modules/accounts";
import { AdminPage } from "@modules/admin";
import { AuthProvider } from "@modules/auth";
import { useC4ModelFile } from "@modules/c4-editor";
import { HomeDashboard, ProjectCatalogProvider, useProjectCatalog } from "@modules/catalog";
import { GroupsPage } from "@modules/groups";
import { I18nProvider } from "@modules/i18n";
import type { Project } from "@modules/projects";
import { GitHubRepoDashboard } from "@modules/repository";
import { SettingsProvider } from "@modules/settings";
import { emptyModel, ProjectWorkspace } from "@modules/workspace";
import { Dialog, SegmentedControl, TextArea } from "@shared/ui";
import { useParams, useRouter } from "@void/react";
import { Code2, FolderGit2, History } from "lucide-react";
import { act, useState, type ReactNode } from "react";
import { assert, test, vi } from "vite-plus/test";

import ProjectPage from "../pages/projects/[id]";
import { createTestRoot } from "./fixtures/dom";
import { sampleProjects } from "./fixtures/projects";
import { createRepoFixture } from "./fixtures/repository";

vi.mock("@void/react", () => ({
  useRouter: vi.fn(),
  useParams: vi.fn(),
  Link: ({ children, ...props }: { children: ReactNode; href: string }) => (
    <a {...props}>{children}</a>
  ),
}));

function mount(element: ReactNode) {
  const { host, root } = createTestRoot();
  const rerender = (next: ReactNode) => act(() => root.render(next));
  rerender(element);
  return { host, rerender };
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      textarea,
      value,
    );
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("unmounting ProjectWorkspace flushes pending changes via keepalive and updates HomeDashboard status", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json({ revision: "rev-1", updatedAt: 1_790_000_000_000 }),
  );
  vi.stubGlobal("fetch", fetchMock);

  const student = { name: "Ada", studentId: "ada@example.com", role: "user" as const };
  const now = 1_790_000_000_000;

  function Harness() {
    const { projects, workspaceStatuses, markWorkspaceSaved } = useProjectCatalog();
    const [href, setHref] = useState("/");
    const project = projects.find((item) => href === `/projects/${encodeURIComponent(item.id)}`);
    const groupId = project?.mode === "group" ? "group-a" : undefined;
    // The mock Link renders an anchor. Follow only clicks delegated to the router.
    return (
      <div
        onClick={(event) => {
          const link = event.target instanceof Element && event.target.closest("a");
          if (link && !event.defaultPrevented) {
            event.preventDefault();
            setHref(link.getAttribute("href")!);
          }
        }}
      >
        {project ? (
          <ProjectWorkspace
            project={project}
            snapshot={{
              accountId: groupId ?? "acc-1",
              groupId,
              revision: null,
              updatedAt: null,
              draft: null,
            }}
            actorId="acc-1"
            initialActiveTab="design"
            initialDesignTab="readme"
            now={now}
            onWorkspaceSaved={markWorkspaceSaved}
          />
        ) : (
          <HomeDashboard
            projects={projects}
            workspaceStatuses={workspaceStatuses}
            currentUser={student}
            now={now}
          />
        )}
      </div>
    );
  }

  const page = (groupId: string) => (
    <I18nProvider initialLanguage="en">
      <SettingsProvider>
        <ProjectCatalogProvider
          userId="acc-1"
          initialCatalog={{
            userId: "acc-1",
            groupId,
            hasContent: true,
            projects: sampleProjects,
            workspaceStatuses: {},
          }}
        >
          <Harness />
        </ProjectCatalogProvider>
      </SettingsProvider>
    </I18nProvider>
  );
  const { host, rerender } = mount(page("group-a"));
  const rows = () =>
    Array.from(host.querySelectorAll(".ui-list-row")).filter((row) =>
      row.querySelector('a[href^="/projects/"]'),
    );
  const assertStatus = (index: number, saved: boolean) => {
    const text = rows()[index].textContent;
    assert.strictEqual(text.includes("Saved"), saved);
    assert.strictEqual(text.includes("Not started"), !saved);
  };
  assert.lengthOf(rows(), 2);
  assertStatus(0, false);
  assertStatus(1, false);

  for (const [index, project] of sampleProjects.entries()) {
    const path = `/projects/${encodeURIComponent(project.id)}`;
    const projectLink = host.querySelector(`a[href="${path}"]`);
    assert.ok(projectLink instanceof HTMLAnchorElement);
    act(() => projectLink.click());
    const textarea = host.querySelector("textarea");
    assert.ok(textarea instanceof HTMLTextAreaElement);
    const notes = `# ${project.title} notes`;
    setTextareaValue(textarea, notes);
    const closeLink = host.querySelector('a[href="/"]');
    assert.ok(closeLink instanceof HTMLAnchorElement);
    await act(async () => closeLink.click());

    assert.lengthOf(fetchMock.mock.calls, index + 1);
    const [requestUrl, requestInit] = fetchMock.mock.calls[index];
    const query = project.mode === "group" ? "?groupId=group-a" : "";
    assert.strictEqual(requestUrl, `/api${path}/workspace${query}`);
    assert.strictEqual(requestInit?.method, "PUT");
    assert.strictEqual(requestInit?.keepalive, true);
    assert.ok(typeof requestInit?.body === "string");
    const payload = JSON.parse(requestInit.body);
    assert.strictEqual(payload.revision, null);
    assert.strictEqual(payload.draft.designDoc, notes);
    assert.lengthOf(rows(), 2);
    assertStatus(index, true);
    if (index === 0) assertStatus(1, false);
  }
  rerender(page("group-b"));
  assertStatus(0, false);
  assertStatus(1, true);
});

async function renderProjectPage(project: Project, role: "admin" | "user", query: string) {
  const visit = vi.fn();
  vi.mocked(useParams).mockReturnValue({ id: project.id });
  vi.mocked(useRouter, { partial: true }).mockReturnValue({
    query: new URLSearchParams(query),
    visit,
  });
  const { host, root } = createTestRoot();
  const user = { id: role, name: "Alex", studentId: "alex@example.com", role };
  await act(async () => {
    root.render(
      <I18nProvider initialLanguage="en">
        <AuthProvider initialUser={user}>
          <ProjectCatalogProvider userId={user.id} deferFetch>
            <ProjectPage project={project} />
          </ProjectCatalogProvider>
        </AuthProvider>
      </I18nProvider>,
    );
  });
  return { host, visit };
}

test("teachers navigate within filtered submissions and return to the same search and status", async () => {
  for (const project of sampleProjects) {
    const group = project.mode === "group";
    const key = group ? "group" : "student";
    const subjects = ["Ada", "Bob", "Cleo", "Dave"].map((name, index) => {
      const id = `id ${index}`;
      const query = index === 1 ? "other" : "match";
      return {
        id,
        name,
        hasWorkspace: index !== 3,
        updatedAt: index !== 3 ? 1 : null,
        ...(group ? { members: [{ id, name: query }] } : { email: `${query}@example.com` }),
      };
    });
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const params = new URL(url instanceof Request ? url.url : url, "https://course.example")
        .searchParams;
      if (params.has("list")) return Response.json({ [`${key}s`]: subjects });
      const accountId = params.get(group ? "groupId" : "userId");
      return Response.json({ accountId, revision: null, updatedAt: null, draft: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { host, visit } = await renderProjectPage(project, "admin", `${key}s=1`);
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        search,
        "MATCH",
      );
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submitted = () =>
      Array.from(host.querySelectorAll("button")).find(
        (button) => button.textContent === "Submitted (3)",
      )!;
    act(() => submitted().click());
    const links = () => Array.from(host.querySelectorAll<HTMLAnchorElement>("a.ui-list-row"));
    assert.deepEqual(
      links().map((link) => link.getAttribute("href")),
      [`/projects/${project.id}?${key}=id%200`, `/projects/${project.id}?${key}=id%202`],
    );
    await act(async () => links()[0].click());
    assert.include(host.textContent, "Viewing: Ada");
    assert.include(host.textContent, "1 / 2");
    const next = host.querySelector<HTMLButtonElement>(`button[aria-label="Next ${key}: Cleo"]`)!;
    await act(async () => next.click());
    assert.include(host.textContent, "Viewing: Cleo");
    assert.include(host.textContent, "2 / 2");
    const back = host.querySelector<HTMLAnchorElement>(
      `a[href="/projects/${project.id}?${key}s=1"]`,
    )!;
    await act(async () => back.click());
    const options = { replace: true, preserveState: true, preserveScroll: true };
    assert.deepEqual(visit.mock.calls, [
      [`/projects/${project.id}?${key}=id%200`, options],
      [`/projects/${project.id}?${key}=id%202`, options],
      [`/projects/${project.id}?${key}s=1`, options],
    ]);
    assert.strictEqual(
      host.querySelector<HTMLInputElement>('input[type="search"]')?.value,
      "MATCH",
    );
    assert.strictEqual(submitted().getAttribute("aria-pressed"), "true");
    assert.lengthOf(links(), 2);
    assert.lengthOf(fetchMock.mock.calls, 3);
  }
});

test("SegmentedControl supports roving keyboard navigation across tabs", () => {
  const changes: string[] = [];

  function TabsHarness() {
    const [tab, setTab] = useState<"first" | "second" | "third">("first");
    return (
      <SegmentedControl
        role="tablist"
        ariaLabel="Views"
        value={tab}
        onChange={(next) => {
          changes.push(next);
          setTab(next);
        }}
        options={[
          { value: "first", label: "First", icon: Code2 },
          { value: "second", label: "Second", icon: FolderGit2 },
          { value: "third", label: "Third", icon: History },
        ]}
      />
    );
  }

  const { host } = mount(<TabsHarness />);
  const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  assert.strictEqual(tabs.length, 3);
  assert.deepStrictEqual(
    tabs.map((button) => [button.tabIndex, button.getAttribute("aria-selected")]),
    [
      [0, "true"],
      [-1, "false"],
      [-1, "false"],
    ],
  );

  tabs[0].focus();
  assert.strictEqual(document.activeElement, tabs[0]);

  const dispatchKey = (target: HTMLElement, key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  const right = dispatchKey(tabs[0], "ArrowRight");
  assert.strictEqual(right.defaultPrevented, true);
  assert.strictEqual(document.activeElement, tabs[1]);
  assert.strictEqual(tabs[1].getAttribute("aria-selected"), "true");
  assert.strictEqual(tabs[1].tabIndex, 0);
  assert.strictEqual(tabs[0].tabIndex, -1);

  dispatchKey(tabs[1], "End");
  assert.strictEqual(document.activeElement, tabs[2]);
  assert.strictEqual(tabs[2].getAttribute("aria-selected"), "true");

  dispatchKey(tabs[2], "ArrowRight");
  assert.strictEqual(document.activeElement, tabs[0]);

  dispatchKey(tabs[0], "ArrowLeft");
  assert.strictEqual(document.activeElement, tabs[2]);

  dispatchKey(tabs[2], "Home");
  assert.strictEqual(document.activeElement, tabs[0]);

  assert.deepStrictEqual(changes, ["second", "third", "first", "third", "first"]);
});

test("AdminPage ProjectList performs optimistic reorder with 409 rollback and 200 confirmation", async () => {
  let resolvePut!: (response: Response) => void;
  const fetchMock = vi.fn<typeof fetch>(
    () =>
      new Promise<Response>((resolve) => {
        resolvePut = resolve;
      }),
  );
  vi.stubGlobal("fetch", fetchMock);

  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <SettingsProvider>
        <ProjectCatalogProvider
          userId="admin-1"
          initialCatalog={{
            userId: "admin-1",
            hasContent: false,
            projects: sampleProjects,
            workspaceStatuses: {},
          }}
        >
          <AdminPage />
        </ProjectCatalogProvider>
      </SettingsProvider>
    </I18nProvider>,
  );

  const getRows = () => Array.from(host.querySelectorAll("tbody tr"));
  const getRowTitles = () =>
    getRows().map((row) => row.querySelector("td:nth-child(1)")?.textContent?.trim());

  const createDragTransfer = () => {
    const store = new Map<string, string>();
    return {
      effectAllowed: "none",
      dropEffect: "none",
      setData: (format: string, data: string) => {
        store.set(format, data);
      },
      getData: (format: string) => store.get(format) ?? "",
    } as unknown as DataTransfer;
  };

  const dispatchDragEvent = (target: Element, type: string, dataTransfer: DataTransfer) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer });
    target.dispatchEvent(event);
    return event;
  };

  const dragRowTo = (fromIndex: number, toIndex: number) => {
    const dataTransfer = createDragTransfer();
    act(() => {
      dispatchDragEvent(getRows()[fromIndex], "dragstart", dataTransfer);
    });
    let dragOverEvent!: Event;
    act(() => {
      dragOverEvent = dispatchDragEvent(getRows()[toIndex], "dragover", dataTransfer);
    });
    assert.strictEqual(dragOverEvent.defaultPrevented, true);
    assert.ok(
      getRows()[toIndex].className.includes("shadow-[inset_0_2px_0_0_var(--color-primary)]"),
    );
    act(() => {
      dispatchDragEvent(getRows()[toIndex], "drop", dataTransfer);
      dispatchDragEvent(getRows()[fromIndex], "dragend", dataTransfer);
    });
  };

  assert.strictEqual(host.querySelectorAll("tbody tr td:first-child button").length, 0);
  assert.strictEqual(host.querySelectorAll(".ui-code-badge").length, 0);
  assert.deepStrictEqual(getRowTitles(), [sampleProjects[0].title, sampleProjects[1].title]);

  // Drag second row onto first row: immediately shows optimistic reordered state while PUT is in flight.
  dragRowTo(1, 0);

  assert.strictEqual(fetchMock.mock.calls.length, 1);
  assert.strictEqual(fetchMock.mock.calls[0][0], "/api/projects");
  assert.strictEqual(fetchMock.mock.calls[0][1]?.method, "PUT");
  const putBody = fetchMock.mock.calls[0][1]?.body;
  if (typeof putBody !== "string") throw new Error("Expected JSON string body");
  assert.deepStrictEqual(JSON.parse(putBody), {
    orderedIds: [sampleProjects[1].id, sampleProjects[0].id],
  });
  assert.deepStrictEqual(getRowTitles(), [sampleProjects[1].title, sampleProjects[0].title]);

  // Conflict response rolls back to previous order and raises an error alert.
  await act(async () => {
    resolvePut(Response.json({ error: "conflict" }, { status: 409 }));
    await Promise.resolve();
  });

  assert.deepStrictEqual(getRowTitles(), [sampleProjects[0].title, sampleProjects[1].title]);
  assert.ok(host.querySelector('[role="alert"]'));

  // Retry drag succeeds with 200 and commits server ordering without error alert.
  dragRowTo(1, 0);
  assert.strictEqual(fetchMock.mock.calls.length, 2);

  await act(async () => {
    resolvePut(
      Response.json(
        {
          projects: [
            { ...sampleProjects[1], index: 1 },
            { ...sampleProjects[0], index: 2 },
          ],
        },
        { status: 200 },
      ),
    );
    await Promise.resolve();
  });

  assert.deepStrictEqual(getRowTitles(), [sampleProjects[1].title, sampleProjects[0].title]);
  assert.strictEqual(host.querySelector('[role="alert"]'), null);
});

test("Dialog coordinates showModal, close, Escape and backdrop dismiss while locking dismissal when pending", () => {
  const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, "showModal");
  const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");
  const onDismiss = vi.fn();

  const renderDialog = (pending: boolean, open = true) => (
    <Dialog
      open={open}
      pending={pending}
      closeOnBackdropClick
      closeLabel="Close dialog"
      title="Modal title"
      icon={FolderGit2}
      onDismiss={onDismiss}
    >
      <div data-testid="dialog-body">Body text</div>
    </Dialog>
  );

  const { host, rerender } = mount(renderDialog(false));
  const dialog = host.querySelector("dialog");
  assert.ok(dialog instanceof HTMLDialogElement);
  assert.strictEqual(showModalSpy.mock.calls.length, 1);

  const body = host.querySelector('[data-testid="dialog-body"]');
  assert.ok(body instanceof HTMLElement);
  act(() => {
    body.click();
  });
  assert.strictEqual(onDismiss.mock.calls.length, 0);

  act(() => {
    dialog.click();
  });
  assert.strictEqual(onDismiss.mock.calls.length, 1);

  const cancelEvent = new Event("cancel", { cancelable: true });
  act(() => {
    dialog.dispatchEvent(cancelEvent);
  });
  assert.strictEqual(cancelEvent.defaultPrevented, true);
  assert.strictEqual(onDismiss.mock.calls.length, 2);

  act(() => {
    dialog.dispatchEvent(new Event("close"));
  });
  assert.strictEqual(onDismiss.mock.calls.length, 3);

  rerender(renderDialog(true));
  const closeButton = host.querySelector('button[aria-label="Close dialog"]');
  assert.ok(closeButton instanceof HTMLButtonElement);
  assert.strictEqual(closeButton.disabled, true);

  act(() => {
    dialog.click();
    dialog.dispatchEvent(new Event("close"));
  });
  const pendingCancel = new Event("cancel", { cancelable: true });
  act(() => {
    dialog.dispatchEvent(pendingCancel);
  });
  assert.strictEqual(pendingCancel.defaultPrevented, true);
  assert.strictEqual(onDismiss.mock.calls.length, 3);

  rerender(renderDialog(false, false));
  assert.ok(closeSpy.mock.calls.length >= 1);
});

test("a workspace conflict freezes editing and exports the latest local draft before reload", async () => {
  vi.useFakeTimers();
  const pending = Promise.withResolvers<Response>();
  const fetchMock = vi.fn<typeof fetch>().mockReturnValueOnce(pending.promise);
  vi.stubGlobal("fetch", fetchMock);
  const model = emptyModel();
  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <ProjectWorkspace
        project={sampleProjects[0]}
        initialActiveTab="design"
        snapshot={{
          accountId: "student",
          revision: "prior",
          updatedAt: 1,
          draft: { designDoc: "", model, repoUrl: "owner/repo" },
        }}
      />
    </I18nProvider>,
  );
  const textarea = host.querySelector("textarea")!;
  setTextareaValue(textarea, "first change");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1500);
  });
  assert.strictEqual(fetchMock.mock.calls.length, 1);
  setTextareaValue(textarea, "latest local change");
  await act(async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        accountId: "student",
        revision: "remote",
        updatedAt: 2,
        draft: { designDoc: "overlapping edit", model, repoUrl: "owner/repo" },
      }),
    );
    pending.resolve(Response.json({ error: "conflict" }, { status: 409 }));
  });
  assert.isTrue(textarea.readOnly);
  assert.strictEqual(textarea.value, "latest local change");
  setTextareaValue(textarea, "ignored edit");
  assert.isNull(host.querySelector(".ui-banner-danger"));
  const conflictDialog = host.querySelector('dialog[role="alertdialog"]');
  assert.ok(conflictDialog instanceof HTMLDialogElement);
  assert.include(conflictDialog.textContent ?? "", "Workspace version conflict");
  assert.include(
    conflictDialog.textContent ?? "",
    "These edits overlap with a newer version. Download your local draft before loading the latest version.",
  );
  const dialogButtons = Array.from(conflictDialog.querySelectorAll("button"));
  const backup = dialogButtons.find((b) => b.textContent === "Download my draft");
  assert.ok(backup);
  const reloadButton = dialogButtons.find((b) => b.textContent === "Load latest version");
  assert.ok(reloadButton);
  const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  act(() => backup.click());
  const blob = createUrl.mock.calls[0][0] as Blob;
  assert.deepEqual(JSON.parse(await blob.text()), {
    designDoc: "latest local change",
    model,
    repoUrl: "owner/repo",
  });
  assert.ok(host.querySelector('dialog[role="alertdialog"]'));

  const closeButton = conflictDialog.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
  assert.ok(closeButton);
  act(() => closeButton.click());
  assert.isNull(host.querySelector("dialog"));
  assert.isTrue(textarea.readOnly);

  const statusTrigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
  assert.ok(statusTrigger);
  act(() => statusTrigger.click());
  const reopenedDialog = host.querySelector('dialog[role="alertdialog"]');
  assert.ok(reopenedDialog instanceof HTMLDialogElement);
  const reopenedButtons = Array.from(reopenedDialog.querySelectorAll("button"));
  assert.ok(reopenedButtons.some((b) => b.textContent === "Download my draft"));
  assert.ok(reopenedButtons.some((b) => b.textContent === "Load latest version"));

  await act(async () => {
    await vi.advanceTimersByTimeAsync(6000);
  });
  assert.strictEqual(fetchMock.mock.calls.length, 2);
});

test("the admin edit form submits its opening revision and keeps local fields on conflict", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json({ error: "conflict" }, { status: 409 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <ProjectCatalogProvider
        userId="teacher"
        initialCatalog={{
          userId: "teacher",
          hasContent: true,
          projects: sampleProjects,
          workspaceStatuses: {},
        }}
      >
        <AdminPage />
      </ProjectCatalogProvider>
    </I18nProvider>,
  );
  const edit = Array.from(host.querySelectorAll("tbody tr button")).find(
    (b) => b.textContent === "Edit",
  );
  assert.ok(edit instanceof HTMLButtonElement);
  act(() => edit.click());
  const form = host.querySelector("dialog form")!;
  const title = form.querySelector<HTMLInputElement>('[name="title"]')!;
  title.value = "still in my form";
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  assert.strictEqual(fetchMock.mock.calls.length, 1);
  const [url, init] = fetchMock.mock.calls[0];
  assert.strictEqual(url, "/api/projects/" + sampleProjects[0].id);
  assert.strictEqual(
    new Headers(init?.headers).get("X-Project-Revision"),
    String(sampleProjects[0].revision),
  );
  assert.strictEqual(init?.method, "PATCH");
  assert.strictEqual(title.value, "still in my form");
  assert.ok(host.querySelector("dialog")?.textContent?.includes("This project has changed"));
});

test("a C4 import finishing after the workspace becomes read-only preserves the local model", async () => {
  const dispatch = vi.fn();
  const navigate = vi.fn();
  let finishRead!: (text: string) => void;
  const file = new File([], "model.json");
  vi.spyOn(file, "text").mockImplementation(
    () =>
      new Promise((resolve) => {
        finishRead = resolve;
      }),
  );
  function Harness({ readOnly }: { readOnly: boolean }) {
    const actions = useC4ModelFile({
      nodes: [],
      relationships: [],
      dispatchModel: dispatch,
      onChangeDesignTab: navigate,
      readOnly,
    });
    return <button onClick={() => void actions.importModel(file)}>Import</button>;
  }
  const { host, rerender } = mount(<Harness readOnly={false} />);
  act(() => host.querySelector("button")!.click());
  rerender(<Harness readOnly />);
  await act(async () => {
    finishRead(JSON.stringify(emptyModel()));
  });
  assert.strictEqual(dispatch.mock.calls.length, 0);
  assert.strictEqual(navigate.mock.calls.length, 0);
});

test("GitHubRepoDashboard renders inline current-branch Git Graph, hover branch tooltips, and branch/author/date metadata on expand", async () => {
  const baseBundle = createRepoFixture();
  const baseCommit = baseBundle.commits[0];
  const shaMain = "1".repeat(40);
  const shaFeature = "2".repeat(40);
  const shaMerge = "3".repeat(40);

  const mainSummary = {
    ...baseCommit,
    sha: shaMain,
    commit: {
      ...baseCommit.commit,
      message: "Main baseline",
      author: { ...baseCommit.commit.author, name: "Alice", date: "2026-01-01T00:00:00Z" },
      committer: { ...baseCommit.commit.committer, name: "Alice", date: "2026-01-01T00:00:00Z" },
    },
    parents: [],
    files: undefined,
    stats: undefined,
  };
  const featureSummary = {
    ...baseCommit,
    sha: shaFeature,
    commit: {
      ...baseCommit.commit,
      message: "Add login form",
      author: { ...baseCommit.commit.author, name: "Test Author", date: "2026-01-02T00:00:00Z" },
      committer: {
        ...baseCommit.commit.committer,
        name: "Test Author",
        date: "2026-01-02T00:00:00Z",
      },
    },
    parents: [{ sha: shaMain }],
    files: undefined,
    stats: { total: 2, additions: 1, deletions: 1 },
  };
  const mergeSummary = {
    ...baseCommit,
    sha: shaMerge,
    commit: {
      ...baseCommit.commit,
      message: "Merge pull request #9 from tester/feature/login",
      author: { ...baseCommit.commit.author, name: "Alice", date: "2026-01-03T00:00:00Z" },
      committer: { ...baseCommit.commit.committer, name: "Alice", date: "2026-01-03T00:00:00Z" },
    },
    parents: [{ sha: shaMain }, { sha: shaFeature }],
    files: undefined,
    stats: undefined,
  };

  const loadCommitDetails = vi.fn(async (_repo: string, sha: string) => ({
    sha,
    stats: { total: 2, additions: 1, deletions: 1 },
    files: [
      {
        filename: "feature.ts",
        status: "added",
        additions: 1,
        deletions: 1,
        changes: 2,
        patch: "@@ -1 +1 @@\n-old line\n+added feature line",
      },
    ],
  }));

  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <GitHubRepoDashboard
        repoBundle={{
          ...baseBundle,
          selectedBranch: "main",
          branches: [
            { name: "main", protected: false, commit: { sha: shaMerge } },
            { name: "feature/other", protected: false, commit: { sha: shaMain } },
          ],
          tags: [{ name: "v1.0.0", commit: { sha: shaMain } }],
          commits: [mergeSummary, featureSummary, mainSummary],
          totalCommits: 3,
        }}
        loadCommitDetails={loadCommitDetails}
        onBranchChange={() => {}}
      />
    </I18nProvider>,
  );

  const commitCard = host.querySelector("[data-git-graph-rail]")!.closest(".ui-card")!;
  assert.strictEqual(host.querySelectorAll("[data-git-graph-rail]").length, 3);
  assert.ok(commitCard.textContent?.includes("main"));
  assert.ok(commitCard.textContent?.includes("v1.0.0"));
  assert.ok(!commitCard.textContent?.includes("feature/other"));
  assert.ok(!commitCard.textContent?.includes("Branch:"));
  assert.ok(!commitCard.textContent?.includes("Author:"));
  assert.ok(!commitCard.textContent?.includes("Date:"));

  const featureNode = host.querySelector('[data-graph-node][data-graph-branch="feature/login"]')!;
  const mainNode = host.querySelector('[data-graph-node][data-graph-branch="main"]')!;
  assert.ok(featureNode);
  assert.ok(mainNode);

  act(() => {
    featureNode.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  });
  assert.strictEqual(host.querySelector("[data-git-graph-tooltip]")?.textContent, "feature/login");

  act(() => {
    mainNode.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  });
  assert.strictEqual(host.querySelector("[data-git-graph-tooltip]")?.textContent, "main");

  act(() => {
    mainNode.dispatchEvent(
      new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }),
    );
  });
  assert.strictEqual(host.querySelector("[data-git-graph-tooltip]"), null);

  const featureButton = Array.from(host.querySelectorAll("button")).find((btn) =>
    btn.textContent?.includes("Add login form"),
  )!;

  await act(async () => {
    featureButton.click();
  });

  assert.strictEqual(loadCommitDetails.mock.calls.length, 1);
  assert.strictEqual(loadCommitDetails.mock.calls[0]?.[1], shaFeature);
  const expandedText = commitCard.textContent ?? "";
  assert.ok(expandedText.includes("Branch:"));
  assert.ok(expandedText.includes("feature/login"));
  assert.ok(expandedText.includes("Author:"));
  assert.ok(expandedText.includes("Test Author"));
  assert.ok(expandedText.includes("Date:"));
  assert.ok(expandedText.indexOf("Branch:") < expandedText.indexOf("Author:"));
  assert.ok(expandedText.includes("+1"));
  assert.ok(expandedText.includes("-1"));
  assert.ok(expandedText.includes("feature.ts"));
  assert.ok(expandedText.includes("+added feature line"));

  act(() => {
    featureButton.click();
  });
  assert.ok(!commitCard.textContent?.includes("Branch:"));
  assert.ok(!commitCard.textContent?.includes("Author:"));
  assert.ok(!commitCard.textContent?.includes("feature.ts"));
});

test("opening a tree file previews the selected branch as text and preserves the tree on close", async () => {
  const bundle = createRepoFixture();
  bundle.selectedBranch = "feature/code";
  const path = "src/example #1.ts";
  bundle.fileTree = [{ path, type: "blob", size: 100 }];
  const source = "<b>範例</b>\n  const value = 1;";
  using transport = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input, "https://course.example");
    assert.equal(url.searchParams.get("scope"), "file");
    assert.equal(url.searchParams.get("branch"), bundle.selectedBranch);
    assert.equal(url.searchParams.get("path"), path);
    return Response.json({ kind: "text", text: source });
  });
  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <GitHubRepoDashboard repoBundle={bundle} onBranchChange={() => {}} />
    </I18nProvider>,
  );
  const folder = host.querySelector<HTMLDetailsElement>("details.group\\/folder")!;
  folder.open = true;
  assert.equal(transport.mock.calls.length, 0);
  await act(async () => host.querySelector<HTMLButtonElement>(`button[title="${path}"]`)!.click());
  const code = host.querySelector("dialog pre code");
  assert.equal(code?.textContent, source);
  assert.isNull(code?.querySelector("b"));
  assert.equal(host.querySelector("dialog .source-gutter")?.textContent, "1\n2");
  act(() => host.querySelector<HTMLButtonElement>('dialog button[aria-label="Close"]')!.click());
  assert.isNull(host.querySelector("dialog"));
  assert.isTrue(folder.open);
});

test("numbered editors highlight Markdown fences while preserving form values, scroll and resets", async () => {
  const initial = "# 設計\n";
  const edited = [initial, "```ts", "const value = '<b>文字</b>';", "```", ""].join("\n");
  const { host, rerender } = mount(
    <form>
      <TextArea name="content" defaultValue={initial} />
    </form>,
  );
  const field = host.querySelector("textarea")!;
  const form = host.querySelector("form")!;
  setTextareaValue(field, edited);
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  const mirror = host.querySelector<HTMLElement>(".source-mirror")!;
  assert.deepEqual(
    Array.from(mirror.querySelectorAll("[data-line]"), (line) => line.getAttribute("data-line")),
    ["1", "2", "3", "4", "5", "6"],
  );
  assert.equal(mirror.textContent, edited);
  assert.equal(mirror.querySelector(".hljs-keyword")?.textContent, "const");
  assert.include(mirror.querySelector(".hljs-string")?.textContent, "<b>文字</b>");
  assert.isNull(mirror.querySelector("b"));
  assert.equal(new FormData(form).get("content"), edited);
  field.scrollTop = 48;
  field.dispatchEvent(new Event("scroll"));
  assert.equal(mirror.scrollTop, field.scrollTop);
  await act(async () => form.reset());
  assert.equal(mirror.textContent, initial);
  rerender(<TextArea readOnly value={'{"count": 12}'} language="json" />);
  assert.isTrue(host.querySelector("textarea")!.readOnly);
  assert.equal(host.querySelector(".hljs-number")?.textContent, "12");
});

test("group workspace shows another member's edits without echoing them and saves as the signed-in student", async () => {
  vi.useFakeTimers();
  const model = emptyModel();
  const snapshot = {
    accountId: "group-a",
    groupId: "group-a",
    groupName: "Team Ada",
    revision: "r1",
    updatedAt: 1,
    draft: { designDoc: "old", repoUrl: "", model },
  };
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        ...snapshot,
        revision: "r2",
        updatedAt: 2,
        draft: { ...snapshot.draft, designDoc: "from Ada" },
      }),
    )
    .mockResolvedValueOnce(Response.json({ revision: "r3", updatedAt: 3 }));
  vi.stubGlobal("fetch", fetchMock);
  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <ProjectWorkspace
        project={sampleProjects[0]}
        actorId="editor"
        snapshot={snapshot}
        initialActiveTab="design"
      />
    </I18nProvider>,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4000);
  });
  assert.include(host.querySelector("#design-panel-readme")?.textContent, "from Ada");
  const source = Array.from(host.querySelectorAll("button")).find(
    (button) => button.textContent === "Source",
  )!;
  act(() => source.click());
  const field = host.querySelector("textarea")!;
  assert.equal(field.value, "from Ada");
  assert.notInclude(host.textContent, "Team Ada");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1600);
  });
  assert.lengthOf(fetchMock.mock.calls, 1);
  setTextareaValue(field, "from both");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1500);
  });
  const [url, options] = fetchMock.mock.calls[1];
  assert.equal(url, "/api/projects/sample-project-1/workspace?groupId=group-a");
  assert.equal(new Headers(options?.headers).get("X-Workspace-Account"), "editor");
  const saved = JSON.parse(await new Response(options?.body).text());
  assert.equal(saved.revision, "r2");
  assert.equal(saved.draft.designDoc, "from both");
});

test("students join, create, and leave groups and admins rename and delete groups", async () => {
  const group = { id: "group-1", name: "Alpha", members: [{ id: "peer", name: "Bob" }] };
  const initial = { myGroupId: null, groups: [group], studentCount: 3 };
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        ...initial,
        myGroupId: group.id,
        groups: [{ ...group, members: [...group.members, { id: "student", name: "Ada" }] }],
      }),
    )
    .mockResolvedValueOnce(Response.json(initial))
    .mockResolvedValueOnce(
      Response.json({
        ...initial,
        groups: [{ ...group, name: "Alpha 2" }],
      }),
    )
    .mockResolvedValueOnce(Response.json({ ...initial, groups: [] }));
  vi.stubGlobal("fetch", fetchMock);
  const onDirectoryChange = vi.fn();
  const { host, rerender } = mount(
    <I18nProvider initialLanguage="en">
      <GroupsPage
        accountId="student"
        initial={initial}
        projectId="assignment"
        onDirectoryChange={onDirectoryChange}
      />
    </I18nProvider>,
  );
  const button = (name: string) =>
    Array.from(host.querySelectorAll("button")).find((b) => b.textContent === name)!;
  assert.include(host.textContent, "Grouped students: 1/3");
  assert.lengthOf(
    Array.from(host.querySelectorAll("button")).filter((b) => b.textContent === "Create group"),
    1,
  );
  assert.notInclude(host.querySelector("section")?.textContent, "Create group");
  act(() => {
    button("Create group").click();
  });
  const createForm = host.querySelector("dialog form") as HTMLFormElement;
  assert.ok(createForm);
  const createInput = createForm.querySelector('input:not([type="search"])') as HTMLInputElement;
  assert.ok(createInput);
  act(() => {
    (host.querySelector('dialog button[aria-label="Close"]') as HTMLButtonElement).click();
  });
  await act(async () => {
    button("Join group").click();
  });
  assert.include(host.textContent, "My group");
  assert.include(host.textContent, "Grouped students: 2/3");
  assert.include(host.textContent, "Ada");
  assert.ok(host.querySelector('a[href="/projects/assignment"]'));
  assert.equal(button("Create group"), undefined);
  act(() => {
    button("Leave group").click();
  });
  const leaveDialog = host.querySelector('dialog[role="alertdialog"]');
  assert.ok(leaveDialog);
  assert.notInclude(leaveDialog.textContent, "disband");
  const confirmLeave = Array.from(leaveDialog.querySelectorAll("button")).find(
    (b) => b.textContent === "Leave group",
  )!;
  await act(async () => {
    confirmLeave.click();
  });
  assert.ok(button("Join group"));
  assert.include(host.textContent, "Grouped students: 1/3");
  assert.equal(onDirectoryChange.mock.calls.length, 2);

  rerender(
    <I18nProvider initialLanguage="en">
      <GroupsPage key="admin-1" accountId="admin-1" isAdmin initial={initial} />
    </I18nProvider>,
  );
  act(() => {
    button("Edit").click();
  });
  const renameForm = host.querySelector("dialog form") as HTMLFormElement;
  const renameInput = renameForm.querySelector('input:not([type="search"])') as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      renameInput,
      "Alpha 2",
    );
    renameInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    renameForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  assert.include(host.textContent, "Alpha 2");
  act(() => {
    button("Delete").click();
  });
  const deleteDialog = host.querySelector('dialog[role="alertdialog"]');
  assert.ok(deleteDialog);
  const confirmDelete = Array.from(deleteDialog.querySelectorAll("button")).find(
    (b) => b.textContent === "Delete",
  )!;
  await act(async () => {
    confirmDelete.click();
  });
  assert.include(host.textContent, "There are no groups yet.");
  assert.deepEqual(
    fetchMock.mock.calls.map(([url, options]) => [url, options?.method, options?.body]),
    [
      ["/api/groups", "POST", JSON.stringify({ groupId: group.id })],
      ["/api/groups", "DELETE", JSON.stringify({ groupId: group.id })],
      ["/api/groups", "PATCH", JSON.stringify({ groupId: group.id, name: "Alpha 2" })],
      ["/api/groups", "DELETE", JSON.stringify({ groupId: group.id })],
    ],
  );
});

test("the last member sees a disband warning and only teachers retain the marked group", async () => {
  const group = { id: "group-1", name: "Alpha", members: [{ id: "student", name: "Ada" }] };
  const initial = { myGroupId: group.id, studentCount: 2, groups: [group] };
  const afterLeave = { ...initial, myGroupId: null, groups: [] };
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(afterLeave));
  vi.stubGlobal("fetch", fetchMock);
  const { host, rerender } = mount(
    <I18nProvider initialLanguage="zh-TW">
      <GroupsPage accountId="student" initial={initial} />
    </I18nProvider>,
  );
  assert.include(host.textContent, "已分組學生：1/2");
  act(() => {
    Array.from(host.querySelectorAll("button"))
      .find((b) => b.textContent === "離開小組")!
      .click();
  });
  const dialog = host.querySelector('dialog[role="alertdialog"]')!;
  assert.include(dialog.textContent, "最後一位組員");
  assert.include(dialog.textContent, "組名可重新使用");
  assert.include(dialog.textContent, "同名新組不會繼承原組作業");
  assert.include(dialog.textContent, "教師仍可查看");
  await act(async () => {
    Array.from(dialog.querySelectorAll("button"))
      .find((b) => b.textContent === "離開小組")!
      .click();
  });
  assert.include(host.textContent, "已分組學生：0/2");
  assert.include(host.textContent, "所有小組（0）");
  assert.notInclude(host.textContent, "Alpha");
  assert.include(host.textContent, "建立小組");
  rerender(
    <I18nProvider initialLanguage="zh-TW">
      <GroupsPage
        key="teacher"
        accountId="teacher"
        isAdmin
        initial={{ ...afterLeave, groups: [{ ...group, members: [] }] }}
      />
    </I18nProvider>,
  );
  assert.include(host.textContent, "所有小組（1）");
  assert.include(host.textContent, "已分組學生：0/2");
  assert.include(host.textContent, "Alpha");
  assert.include(host.textContent, "已解散");
  assert.include(host.textContent, "已保留小組作業與設計歷程");
});

test("joining a disbanded group refreshes a stale student directory", async () => {
  const group = { id: "group-1", name: "Alpha", members: [{ id: "peer", name: "Ada" }] };
  const initial = { myGroupId: null, studentCount: 2, groups: [group] };
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ ...initial, groups: [] }));
  vi.stubGlobal("fetch", fetchMock);
  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <GroupsPage accountId="student" initial={initial} />
    </I18nProvider>,
  );
  await act(async () => {
    Array.from(host.querySelectorAll("button"))
      .find((b) => b.textContent === "Join group")!
      .click();
  });
  assert.deepEqual(fetchMock.mock.calls[1], ["/api/groups", { cache: "no-store" }]);
  assert.include(host.textContent, "This group is no longer available.");
  assert.include(host.textContent, "Grouped students: 0/2");
  assert.notInclude(host.textContent, "Alpha");
  assert.notInclude(host.textContent, "Join group");
});

test("students without a group see group-required prompt and cannot edit or schedule writes", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  const { host } = mount(
    <I18nProvider initialLanguage="en">
      <ProjectWorkspace
        project={sampleProjects[0]}
        initialActiveTab="design"
        snapshot={{
          accountId: "student",
          groupRequired: true,
          revision: null,
          updatedAt: null,
          draft: null,
        }}
      />
    </I18nProvider>,
  );
  assert.ok(host.querySelector(`a[href="/groups?project=${sampleProjects[0].id}"]`));
  assert.include(
    host.textContent,
    "Create or join a group in Groups first to edit this assignment together.",
  );
  const source = Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent === "Source",
  )!;
  act(() => source.click());
  assert.isTrue(host.querySelector("textarea")!.readOnly);
  assert.equal(host.querySelector("textarea")!.value, "");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(8000);
  });
  assert.isEmpty(fetchMock.mock.calls);
});

test("SelectField and AccountRoleField support keyboard navigation, disabled items, FormData submission, and Escape inside FormDialog", () => {
  const onDismiss = vi.fn();
  const { host, rerender } = mount(
    <I18nProvider initialLanguage="en">
      <EditAccountDialog
        account={{ name: "Ada", email: "ada@example.com" }}
        management={{ id: "1", role: "admin", isSelf: true }}
        onDismiss={onDismiss}
        onSaved={() => {}}
      />
    </I18nProvider>,
  );

  const dialog = host.querySelector("dialog")!;
  const trigger = dialog.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
  const hiddenInput = dialog.querySelector<HTMLInputElement>('input[type="hidden"][name="role"]')!;
  const form = dialog.querySelector("form")!;
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  assert.equal(hiddenInput.value, "admin");
  assert.equal(new FormData(form).get("role"), "admin");

  trigger.focus();
  act(() => {
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
  });
  assert.equal(trigger.getAttribute("aria-expanded"), "true");

  const menu = dialog.querySelector<HTMLElement>('[role="menu"]')!;
  const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  assert.equal(options.length, 2);
  assert.isTrue(options[0].disabled);
  assert.isFalse(options[1].disabled);
  assert.equal(options[1].getAttribute("aria-checked"), "true");
  assert.equal(document.activeElement, options[1]);

  act(() => {
    options[1].dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
  });
  assert.equal(document.activeElement, options[1]);

  act(() => {
    options[0].click();
  });
  assert.ok(dialog.querySelector('[role="menu"]'));
  assert.equal(hiddenInput.value, "admin");

  const escapeEvent = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    menu.dispatchEvent(escapeEvent);
  });
  assert.isTrue(escapeEvent.defaultPrevented);
  assert.isNull(dialog.querySelector('[role="menu"]'));
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  assert.equal(document.activeElement, trigger);
  assert.equal(onDismiss.mock.calls.length, 0);

  act(() => {
    trigger.click();
  });
  assert.ok(dialog.querySelector('[role="menu"]'));
  act(() => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  assert.isNull(dialog.querySelector('[role="menu"]'));

  rerender(
    <I18nProvider initialLanguage="en">
      <EditAccountDialog
        key="bob"
        account={{ name: "Bob", email: "bob@example.com" }}
        management={{ id: "2", role: "user", isSelf: false }}
        onDismiss={onDismiss}
        onSaved={() => {}}
      />
    </I18nProvider>,
  );

  const nextDialog = host.querySelector("dialog")!;
  const nextTrigger = nextDialog.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
  const nextHiddenInput = nextDialog.querySelector<HTMLInputElement>(
    'input[type="hidden"][name="role"]',
  )!;
  const nextForm = nextDialog.querySelector("form")!;

  act(() => {
    nextTrigger.click();
  });
  const nextOptions = Array.from(
    nextDialog.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
  );
  assert.isFalse(nextOptions[0].disabled);
  assert.isFalse(nextOptions[1].disabled);
  assert.equal(document.activeElement, nextOptions[0]);

  act(() => {
    nextOptions[0].dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
  });
  assert.equal(document.activeElement, nextOptions[1]);

  act(() => {
    nextOptions[1].click();
  });
  assert.isNull(nextDialog.querySelector('[role="menu"]'));
  assert.equal(document.activeElement, nextTrigger);
  assert.include(nextTrigger.textContent, "Administrator");
  assert.equal(nextHiddenInput.value, "admin");
  assert.equal(new FormData(nextForm).get("role"), "admin");

  const origShowPopover = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover");
  const origHidePopover = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "hidePopover");
  const showPopoverSpy = vi.fn();
  const hidePopoverSpy = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "showPopover", {
    configurable: true,
    writable: true,
    value: showPopoverSpy,
  });
  Object.defineProperty(HTMLElement.prototype, "hidePopover", {
    configurable: true,
    writable: true,
    value: hidePopoverSpy,
  });

  try {
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this === nextDialog) {
          return {
            top: 100,
            bottom: 520,
            left: 200,
            right: 640,
            width: 440,
            height: 420,
            x: 200,
            y: 100,
            toJSON: () => ({}),
          };
        }
        if (this === nextTrigger) {
          return {
            top: 430,
            bottom: 472,
            left: 224,
            right: 616,
            width: 392,
            height: 42,
            x: 224,
            y: 430,
            toJSON: () => ({}),
          };
        }
        if (this.getAttribute("role") === "menu") {
          return {
            top: 0,
            bottom: 96,
            left: 0,
            right: 392,
            width: 392,
            height: 96,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          };
        }
        return {
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        };
      });

    act(() => {
      nextTrigger.click();
    });

    const popoverMenu = nextDialog.querySelector<HTMLElement>('[role="menu"]')!;
    assert.equal(showPopoverSpy.mock.calls.length, 1);
    assert.equal(popoverMenu.getAttribute("popover"), "manual");
    assert.equal(popoverMenu.style.position, "fixed");
    assert.equal(popoverMenu.style.top, "480px");
    assert.equal(popoverMenu.style.left, "224px");
    assert.equal(popoverMenu.style.width, "392px");

    act(() => {
      nextTrigger.click();
    });
    assert.equal(hidePopoverSpy.mock.calls.length, 1);
    rectSpy.mockRestore();
  } finally {
    if (origShowPopover) {
      Object.defineProperty(HTMLElement.prototype, "showPopover", origShowPopover);
    } else {
      delete (HTMLElement.prototype as { showPopover?: unknown }).showPopover;
    }
    if (origHidePopover) {
      Object.defineProperty(HTMLElement.prototype, "hidePopover", origHidePopover);
    } else {
      delete (HTMLElement.prototype as { hidePopover?: unknown }).hidePopover;
    }
  }
});

test("students opening teacher list or submission links load only their own workspace", async () => {
  for (const project of sampleProjects) {
    const key = project.mode === "group" ? "group" : "student";
    for (const query of [`${key}s=1`, `${key}=other`]) {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        Response.json({ accountId: "user", revision: null, updatedAt: null, draft: null }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const { host, visit } = await renderProjectPage(project, "user", query);
      assert.deepEqual(
        fetchMock.mock.calls.map(([url]) => url),
        [`/api/projects/${project.id}/workspace`],
      );
      assert.ok(host.querySelector("#workspace-tab-assignment"));
      assert.isNull(host.querySelector('input[type="search"]'));
      assert.notInclude(host.textContent, "Open design history");
      assert.lengthOf(visit.mock.calls, 0);
    }
  }
});
