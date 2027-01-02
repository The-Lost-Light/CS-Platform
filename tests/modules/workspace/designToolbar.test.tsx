import { I18nProvider } from "@modules/i18n";
import { RepositoryConnection } from "@modules/repository";
import { ThemeProvider } from "@modules/theme";
import {
  buildWorkspaceList,
  PersonalProject,
  ProjectWorkspace,
  WorkspaceList,
  shouldAutoSyncRepo,
} from "@modules/workspace";
import { renderToStaticMarkup } from "react-dom/server";
import { assert, test } from "vite-plus/test";

import {
  findWorkspaceSelection,
  type WorkspaceFilter,
} from "@/modules/workspace/model/workspaceList";
import { AssignmentPanel } from "@/modules/workspace/ui/AssignmentPanel";

import { sampleProjects } from "../../fixtures/projects";
import { createRepoFixture } from "../../fixtures/repository";

const enProject = sampleProjects[0];
const zhProject = sampleProjects[0];
const emptySnapshot = { accountId: "student", draft: null, revision: null, updatedAt: null };

test("Repo tab renders the URL and sync button in the workspace header card when unconfigured", () => {
  const html = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace project={enProject} snapshot={emptySnapshot} initialActiveTab="github" />
      </I18nProvider>
    </ThemeProvider>,
  );
  const header = html.split("</section>")[0];
  assert.match(header, /GitHub repository URL/);
  assert.match(header, /Sync GitHub project data/);
  assert.notMatch(header, /role="tooltip"/);
  assert.equal(header.match(/class="ui-card\b/g)?.length, 1);
});

test("Repo header fuses repo overview and language bar once configured, and returns to URL input when edit is triggered", () => {
  const bundle = createRepoFixture();
  let editing = false;
  const makeRepoState = () => ({
    repoUrl: bundle.repo.html_url,
    repoUrlInput: bundle.repo.html_url,
    setRepoUrlInput: () => {},
    repoBundle: bundle,
    isEditingRepo: editing,
    startEditingRepo: () => {
      editing = true;
    },
    isLoadingRepo: false,
    repoError: null,
    handleLoadRepo: async () => {},
    handleBranchChange: () => {},
  });

  const configuredHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <RepositoryConnection repository={makeRepoState()} />
    </I18nProvider>,
  );
  assert.notMatch(configuredHtml, /輸入學生專題 GitHub Repo 網址/);
  assert.match(configuredHtml, /<img[^>]*alt="tester"/);
  assert.match(configuredHtml, /owner\/repo/);
  assert.match(configuredHtml, /role="tooltip"[^>]*>修改 Repo 網址<\/span>/);
  assert.match(configuredHtml, /role="tooltip"[^>]*>未結案問題<\/span>/);
  assert.match(configuredHtml, /role="tooltip"[^>]*>Pull Requests 合併請求<\/span>/);
  assert.match(configuredHtml, /role="tooltip"[^>]*>Forks 分支數<\/span>/);
  assert.match(configuredHtml, /role="tooltip"[^>]*>Stars 星數<\/span>/);
  assert.match(configuredHtml, /TypeScript/);
  assert.match(configuredHtml, /100\.0%/);

  makeRepoState().startEditingRepo();
  const editingHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <RepositoryConnection repository={makeRepoState()} />
    </I18nProvider>,
  );
  assert.match(editingHtml, /輸入學生專題 GitHub Repo 網址/);
  assert.match(editingHtml, /同步 GitHub 專案數據/);
  assert.notMatch(editingHtml, /role="tooltip"[^>]*>修改 Repo 網址<\/span>/);
});

test("design tab bar hides file actions outside C4 Model and anchors them on the right when selected", () => {
  const assignmentHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={emptySnapshot}
          initialActiveTab="assignment"
          initialDesignTab="diagram"
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(!assignmentHtml.includes('id="design-tab-readme"'));
  assert.ok(!assignmentHtml.includes("Import C4 JSON"));
  assert.ok(!assignmentHtml.includes("Export C4 JSON"));
  assert.notMatch(assignmentHtml, /type="file"/);

  const readmeHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={emptySnapshot}
          initialActiveTab="design"
          initialDesignTab="readme"
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.match(readmeHtml, /id="design-tab-readme"[^>]*aria-selected="true"/);
  assert.match(readmeHtml, /id="design-tab-diagram"[^>]*aria-selected="false"/);
  assert.ok(!readmeHtml.includes("Import C4 JSON"));
  assert.ok(!readmeHtml.includes("Export C4 JSON"));
  assert.notMatch(readmeHtml, /type="file"/);

  for (const [locale, project, importLabel, exportLabel] of [
    ["en", enProject, "Import C4 JSON", "Export C4 JSON"],
    ["zh-TW", zhProject, "匯入 C4 JSON", "匯出 C4 JSON"],
  ] as const) {
    const diagramHtml = renderToStaticMarkup(
      <ThemeProvider>
        <I18nProvider initialLanguage={locale}>
          <ProjectWorkspace
            project={project}
            snapshot={emptySnapshot}
            initialActiveTab="design"
            initialDesignTab="diagram"
          />
        </I18nProvider>
      </ThemeProvider>,
    );
    const headerSection = diagramHtml.split("</section>")[0];
    assert.match(headerSection, /id="design-tab-diagram"[^>]*aria-selected="true"/);
    assert.ok(headerSection.includes(importLabel));
    assert.ok(headerSection.includes(exportLabel));
    assert.match(headerSection, /<input[^>]*type="file"/);
    assert.ok(
      headerSection.indexOf('id="design-tab-diagram"') < headerSection.indexOf(importLabel),
    );
    assert.ok(headerSection.indexOf(importLabel) < headerSection.indexOf(exportLabel));
  }
});

test("WorkspaceList prioritizes submitted groups and links back home", () => {
  const groups = [
    {
      id: "group-2",
      name: "Team Beta",
      members: [{ id: "s2", name: "Bob" }],
      hasWorkspace: false,
      updatedAt: null,
    },
    {
      id: "group-1",
      name: "Team Alpha",
      members: [{ id: "s1", name: "Alice" }],
      hasWorkspace: true,
      updatedAt: Date.parse("2026-11-24T15:45:00+08:00"),
    },
  ];
  const openNow = Date.parse("2026-11-24T16:00:00+08:00");
  const enHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="en">
      <WorkspaceList
        project={enProject}
        list={buildWorkspaceList(groups, enProject.dueDate, openNow)}
        onSelect={() => {}}
        onFilterChange={() => {}}
      />
    </I18nProvider>,
  );
  const renderedTitle = renderToStaticMarkup(<>{enProject.title}</>);
  const enTopHeader = enHtml.split("</section>")[0];
  const enCardHeader = enHtml.match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0] ?? "";
  assert.ok(enHtml.includes(renderedTitle));
  assert.ok(enCardHeader.includes("All groups (2)"));
  assert.ok(enCardHeader.includes("Submitted: 1 / 2"));
  assert.ok(enCardHeader.indexOf("All groups (2)") < enCardHeader.indexOf("Submitted: 1 / 2"));
  assert.ok(!enTopHeader.includes("Submitted: 1 / 2"));
  assert.ok(enHtml.includes("2026-11-24 15:45"));
  assert.ok(enHtml.includes('href="/"'));
  assert.ok(enHtml.includes('aria-label="Back to home"'));
  assert.ok(enHtml.includes(`href="/projects/${enProject.id}?group=group-1"`));
  assert.ok(enHtml.includes(`href="/projects/${enProject.id}?group=group-2"`));
  assert.ok(enHtml.indexOf("Team Alpha") < enHtml.indexOf("Team Beta"));

  const zhHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <WorkspaceList
        project={zhProject}
        list={buildWorkspaceList(groups, enProject.dueDate, openNow)}
        onSelect={() => {}}
        onFilterChange={() => {}}
      />
    </I18nProvider>,
  );
  const zhTopHeader = zhHtml.split("</section>")[0];
  const zhCardHeader = zhHtml.match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0] ?? "";
  assert.ok(zhCardHeader.includes("所有小組（2）"));
  assert.ok(zhCardHeader.includes("已繳交：1 / 2"));
  assert.ok(!zhTopHeader.includes("已繳交：1 / 2"));
  assert.ok(zhHtml.includes(">已繳交<"));
  assert.ok(zhHtml.includes(">未繳交<"));
  assert.ok(zhHtml.indexOf("Team Alpha") < zhHtml.indexOf("Team Beta"));
});

test("ProjectWorkspace hides project index badge and displays group name and back-to-list link in readOnly mode", () => {
  const ownHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace project={enProject} snapshot={emptySnapshot} />
      </I18nProvider>
    </ThemeProvider>,
  );
  const ownHeader = ownHtml.split("</section>")[0];
  assert.ok(ownHeader.includes(renderToStaticMarkup(<>{enProject.title}</>)));
  assert.ok(!ownHeader.includes("ui-code-badge"));

  const diagramHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={{ accountId: "group-1", draft: null, revision: null, updatedAt: null }}
          initialActiveTab="design"
          initialDesignTab="diagram"
          readOnly
          subjectName="Team Alpha"
          closeHref={`/projects/${enProject.id}?groups=1`}
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  const headerSection = diagramHtml.split("</section>")[0];
  assert.ok(headerSection.includes("Viewing: Team Alpha"));
  assert.ok(!headerSection.includes("· Team Alpha"));
  assert.ok(!headerSection.includes("ui-code-badge"));
  assert.ok(headerSection.includes(`href="/projects/${enProject.id}?groups=1"`));
  assert.ok(headerSection.includes('aria-label="Back to group list"'));
  assert.ok(!headerSection.includes("Saved to your account"));
  assert.ok(!headerSection.includes("Import C4 JSON"));
  assert.ok(headerSection.includes("Export C4 JSON"));
  assert.notMatch(headerSection, /type="file"/);

  const zhViewingHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="zh-TW">
        <ProjectWorkspace
          project={zhProject}
          snapshot={{ accountId: "group-1", draft: null, revision: null, updatedAt: null }}
          readOnly
          subjectName="Team Alpha"
          closeHref={`/projects/${zhProject.id}?groups=1`}
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(zhViewingHtml.includes("檢視：Team Alpha"));

  const readmeHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={{ accountId: "group-1", draft: null, revision: null, updatedAt: null }}
          initialActiveTab="design"
          initialDesignTab="readme"
          readOnly
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(readmeHtml.includes("This group has not written a Design Doc yet."));

  const repoHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={{ accountId: "group-1", draft: null, revision: null, updatedAt: null }}
          initialActiveTab="github"
          readOnly
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(repoHtml.includes("This group has not linked a GitHub repository yet."));
  assert.ok(!repoHtml.includes("GitHub repository URL"));

  const bundle = createRepoFixture();
  const repoConnectedHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <RepositoryConnection
        readOnly
        repository={{
          repoUrl: bundle.repo.html_url,
          repoUrlInput: bundle.repo.html_url,
          setRepoUrlInput: () => {},
          repoBundle: bundle,
          isEditingRepo: false,
          startEditingRepo: () => {},
          isLoadingRepo: false,
          repoError: null,
          handleLoadRepo: async () => {},
          handleBranchChange: () => {},
        }}
      />
    </I18nProvider>,
  );
  assert.ok(repoConnectedHtml.includes("owner/repo"));
  assert.notMatch(repoConnectedHtml, /修改 Repo 網址/);
});

test("group list sorting and filtering handle search by group or member, submission states, and overdue status", () => {
  const dueDate = "2026-11-25 23:59";
  const groups = [
    {
      id: "group-3",
      name: "Team Charlie",
      members: [{ id: "s3", name: "Charlie" }],
      hasWorkspace: true,
      updatedAt: Date.parse("2026-11-26T01:00:00+08:00"),
    },
    {
      id: "group-2",
      name: "Team Beta",
      members: [{ id: "s2", name: "Bob" }],
      hasWorkspace: false,
      updatedAt: null,
    },
    {
      id: "group-1",
      name: "Team Alpha",
      members: [{ id: "s1", name: "Alice" }],
      hasWorkspace: true,
      updatedAt: Date.parse("2026-11-24T12:00:00+08:00"),
    },
  ];
  const beforeDue = Date.parse("2026-11-25T10:00:00+08:00");
  const afterDue = Date.parse("2026-11-26T10:00:00+08:00");
  const ids = (status: WorkspaceFilter["status"], search = "", now = beforeDue) =>
    buildWorkspaceList(groups, dueDate, now, { search, status }).visible.map((group) => group.id);
  assert.deepEqual(ids("all"), ["group-1", "group-3", "group-2"]);
  assert.deepEqual(ids("all", "BOB"), ["group-2"]);
  assert.deepEqual(ids("all", "alpha"), ["group-1"]);
  assert.deepEqual(ids("submitted"), ["group-1", "group-3"]);
  assert.deepEqual(ids("empty"), ["group-2"]);
  assert.deepEqual(ids("late"), ["group-3"]);
  assert.deepEqual(ids("late", "", afterDue), ["group-3", "group-2"]);
});

test("WorkspaceList renders group search, filter pills, and late/overdue indicators", () => {
  const project = { ...enProject, dueDate: "2026-11-25 23:59" };
  const groups = [
    {
      id: "group-1",
      name: "Team Alpha",
      members: [{ id: "s1", name: "Alice" }],
      hasWorkspace: true,
      updatedAt: Date.parse("2026-11-26T00:30:00+08:00"),
    },
    {
      id: "group-2",
      name: "Team Beta",
      members: [],
      hasWorkspace: false,
      updatedAt: null,
    },
  ];
  const afterDue = Date.parse("2026-11-26T01:00:00+08:00");
  const enHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="en">
      <WorkspaceList
        project={project}
        list={buildWorkspaceList(groups, project.dueDate, afterDue)}
        onSelect={() => {}}
        onFilterChange={() => {}}
      />
    </I18nProvider>,
  );
  assert.ok(enHtml.includes('type="search"'));
  assert.ok(!enHtml.includes("<label"));
  assert.ok(enHtml.includes('aria-label="Search groups"'));
  assert.ok(enHtml.includes('placeholder="Filter by group or member name…"'));
  assert.ok(enHtml.includes("All (2)"));
  assert.ok(enHtml.includes("Submitted (1)"));
  assert.ok(enHtml.includes("Not submitted (1)"));
  assert.ok(enHtml.includes("Overdue (2)"));
  assert.ok(enHtml.includes(">Late<"));
  assert.ok(enHtml.includes(">Overdue<"));
  assert.ok(enHtml.includes("No members"));
  assert.ok(enHtml.includes(">Disbanded<"));

  const zhHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <WorkspaceList
        project={{ ...zhProject, dueDate: "2026-11-25 23:59" }}
        list={buildWorkspaceList(groups, project.dueDate, afterDue)}
        onSelect={() => {}}
        onFilterChange={() => {}}
      />
    </I18nProvider>,
  );
  assert.ok(!zhHtml.includes("<label"));
  assert.ok(zhHtml.includes('aria-label="搜尋小組"'));
  assert.ok(zhHtml.includes('placeholder="輸入小組名稱或組員姓名搜尋…"'));
  assert.ok(zhHtml.includes("搜尋小組"));
  assert.ok(zhHtml.includes("逾期（2）"));
  assert.ok(zhHtml.includes(">逾期<"));
  assert.ok(zhHtml.includes(">已逾期<"));
  assert.ok(zhHtml.includes("尚無組員"));
  assert.ok(zhHtml.includes(">已解散<"));
});

test("AssignmentPanel shows overdue and due-soon badges deterministically", () => {
  const project = { ...enProject, dueDate: "2026-11-25 23:59" };
  const dueSoonHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="en">
      <AssignmentPanel project={project} now={Date.parse("2026-11-25T12:00:00+08:00")} />
    </I18nProvider>,
  );
  assert.ok(dueSoonHtml.includes("Due soon"));

  const overdueHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <AssignmentPanel project={project} now={Date.parse("2026-11-26T00:01:00+08:00")} />
    </I18nProvider>,
  );
  assert.ok(overdueHtml.includes("已逾期"));
});

test("ProjectWorkspace locks edits when deadlineLocked and renders group navigation in read-only mode", () => {
  const lockedHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="zh-TW">
        <ProjectWorkspace
          project={{ ...zhProject, dueDate: "2026-11-25 23:59" }}
          snapshot={{
            accountId: "group-1",
            draft: null,
            revision: null,
            updatedAt: Date.parse("2026-11-25T20:00:00+08:00"),
          }}
          initialActiveTab="design"
          initialDesignTab="readme"
          deadlineLocked
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(lockedHtml.includes("已截止・已鎖定"));
  assert.ok(lockedHtml.includes("本專案已超過截止時間（2026-11-25 23:59 UTC+8）"));
  assert.ok(lockedHtml.includes("最後更新：2026-11-25 20:00 (UTC+8)"));
  assert.ok(lockedHtml.includes("截止前尚未撰寫設計說明。"));
  assert.ok(lockedHtml.includes("截止前尚未綁定 GitHub 倉庫。"));
  assert.ok(!lockedHtml.includes("尚未儲存作業"));
  assert.ok(!lockedHtml.includes("設計歷程"));
  assert.notMatch(lockedHtml, /type="file"/);

  const studentGroupHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="zh-TW">
        <ProjectWorkspace
          project={zhProject}
          snapshot={{
            accountId: "group-1",
            groupId: "group-1",
            groupName: "Team Alpha",
            draft: null,
            revision: null,
            updatedAt: null,
          }}
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(!studentGroupHtml.includes("Team Alpha"));

  const navHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={{ ...enProject, dueDate: "2026-11-25 23:59" }}
          snapshot={{
            accountId: "group-2",
            draft: null,
            revision: "rev-2",
            updatedAt: Date.parse("2026-11-26T01:15:00+08:00"),
          }}
          initialActiveTab="design"
          readOnly
          subjectName="Team Beta"
          subjectNavigation={{
            currentIndex: 1,
            total: 3,
            previousName: "Team Alpha",
            nextName: "Team Charlie",
            onPrevious: () => {},
            onNext: () => {},
          }}
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(navHtml.includes("Viewing: Team Beta"));
  assert.ok(navHtml.includes("Open design history"));
  assert.ok(!navHtml.includes("Exit history mode"));
  assert.ok(!navHtml.includes('id="design-history-panel"'));
  assert.ok(!navHtml.includes('id="workspace-tab-analysis"'));
  assert.ok(!navHtml.includes("AI analysis"));
  assert.ok(!navHtml.includes("Updated 2026-11-26 01:15"));
  assert.ok(!navHtml.includes("Late · Updated"));
  assert.ok(navHtml.includes("2 / 3"));
  assert.ok(navHtml.includes('aria-label="Previous group: Team Alpha"'));
  assert.ok(navHtml.includes('aria-label="Next group: Team Charlie"'));
});

test("PersonalProject renders the group list when initialShowList is set for admin", () => {
  const html = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <PersonalProject project={enProject} accountId="admin-1" isAdmin initialShowList />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(html.includes("All groups (0)"));
});

test("ProjectWorkspace retains group navigation and back link in history mode", () => {
  const html = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={{ accountId: "group-2", draft: null, revision: "rev-2", updatedAt: null }}
          initialActiveTab="design"
          initialShowHistory
          readOnly
          subjectName="Team Beta"
          closeHref={`/projects/${enProject.id}?groups=1`}
          subjectNavigation={{
            currentIndex: 1,
            total: 3,
            previousName: "Team Alpha",
            nextName: "Team Charlie",
            onPrevious: () => {},
            onNext: () => {},
          }}
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(html.startsWith('<div class="ui-workspace-shell">'));
  assert.ok(html.includes("Viewing: Team Beta"));
  assert.ok(html.includes("2 / 3"));
  assert.ok(html.includes('aria-label="Previous group: Team Alpha"'));
  assert.ok(html.includes('aria-label="Next group: Team Charlie"'));
  assert.ok(html.includes('aria-label="Exit history mode"'));
  assert.ok(html.includes('title="Exit history mode"'));
  assert.ok(!html.includes("Back to group list"));
  assert.ok(!html.includes(">Exit history mode<"));
  assert.ok(html.includes('id="design-tab-dashboard"'));
  assert.ok(html.includes('aria-selected="true"'));
  assert.ok(html.includes("Dashboard"));
  assert.ok(html.includes('id="design-tab-readme"') && html.includes("Design Doc"));
  assert.ok(html.includes('id="design-tab-diagram"'));
  assert.ok(!html.includes('id="design-tab-analysis"'));
  assert.ok(!html.includes('id="workspace-tab-analysis"'));
});

test("shouldAutoSyncRepo defers initial GitHub sync for the Repo tab outside history mode", () => {
  assert.isFalse(shouldAutoSyncRepo("assignment", false, "https://github.com/o/r", false));
  assert.isFalse(shouldAutoSyncRepo("design", false, "https://github.com/o/r", false));
  assert.isFalse(shouldAutoSyncRepo("github", true, "https://github.com/o/r", false));
  assert.isFalse(shouldAutoSyncRepo("github", false, "   ", false));
  assert.isTrue(shouldAutoSyncRepo("github", false, "https://github.com/o/r", false));
  assert.isFalse(shouldAutoSyncRepo("github", false, "https://github.com/o/r", true));
  assert.isTrue(shouldAutoSyncRepo("design", true, "https://github.com/o/r", false, "dashboard"));
  assert.isFalse(shouldAutoSyncRepo("design", true, "https://github.com/o/r", true, "dashboard"));
  assert.isFalse(shouldAutoSyncRepo("design", true, "https://github.com/o/r", false, "readme"));
  assert.isFalse(shouldAutoSyncRepo("design", true, "https://github.com/o/r", false, "diagram"));
});

test("ProjectWorkspace defers unvisited tabs while preserving README markup on initial render", () => {
  const diagramInitialHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={emptySnapshot}
          initialActiveTab="design"
          initialDesignTab="diagram"
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  const assignmentPanel = diagramInitialHtml
    .split('id="workspace-panel-assignment"')[1]
    .split('id="workspace-panel-design"')[0];
  const githubPanel = diagramInitialHtml.split('id="workspace-panel-github"')[1];
  assert.ok(!assignmentPanel.includes("Attachments"));
  assert.ok(!githubPanel.includes("Sync GitHub project data"));

  const assignmentInitialHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={emptySnapshot}
          initialActiveTab="assignment"
          initialDesignTab="diagram"
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  const deferredDiagramPanel = assignmentInitialHtml
    .split('id="workspace-panel-design"')[1]
    .split('id="workspace-panel-github"')[0];
  assert.ok(deferredDiagramPanel.includes("Loading…"));

  const readmeInitialHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={enProject}
          snapshot={emptySnapshot}
          initialActiveTab="design"
          initialDesignTab="readme"
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  const githubInitialHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace project={enProject} snapshot={emptySnapshot} initialActiveTab="github" />
      </I18nProvider>
    </ThemeProvider>,
  );
  for (const html of [
    assignmentInitialHtml,
    readmeInitialHtml,
    diagramInitialHtml,
    githubInitialHtml,
  ]) {
    assert.ok(html.startsWith('<div class="ui-workspace-shell">'));
  }

  const loadingPersonalHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <PersonalProject project={enProject} accountId="student-1" />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(loadingPersonalHtml.startsWith('<div class="ui-workspace-shell">'));
});

test("WorkspaceList sorts submitted students first, filters by search or status, and links back home", () => {
  const personalProject = { ...sampleProjects[1], dueDate: "2026-11-25 23:59" };
  const students = [
    {
      id: "s3",
      name: "Charlie",
      email: "charlie@example.com",
      hasWorkspace: true,
      updatedAt: Date.parse("2026-11-26T01:00:00+08:00"),
    },
    {
      id: "s2",
      name: "Bob",
      email: "bob@example.com",
      hasWorkspace: false,
      updatedAt: null,
    },
    {
      id: "s1",
      name: "Alice",
      email: "alice@example.com",
      hasWorkspace: true,
      updatedAt: Date.parse("2026-11-24T12:00:00+08:00"),
    },
  ];
  const afterDue = Date.parse("2026-11-26T02:00:00+08:00");
  const ids = (status: WorkspaceFilter["status"], search = "") =>
    buildWorkspaceList(students, personalProject.dueDate, afterDue, { search, status }).visible.map(
      (student) => student.id,
    );
  assert.deepEqual(ids("all"), ["s1", "s3", "s2"]);
  assert.deepEqual(ids("all", "BOB@EXAMPLE"), ["s2"]);
  assert.deepEqual(ids("submitted"), ["s1", "s3"]);
  assert.deepEqual(ids("empty"), ["s2"]);
  assert.deepEqual(ids("late"), ["s3", "s2"]);

  const enHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="en">
      <WorkspaceList
        project={personalProject}
        list={buildWorkspaceList(students, personalProject.dueDate, afterDue)}
        onSelect={() => {}}
        onFilterChange={() => {}}
      />
    </I18nProvider>,
  );
  assert.ok(enHtml.includes("All students (3)"));
  assert.ok(enHtml.includes("Submitted: 2 / 3"));
  assert.ok(enHtml.includes('aria-label="Search students"'));
  assert.ok(enHtml.includes(`href="/projects/${personalProject.id}?student=s1"`));
  assert.ok(enHtml.indexOf("Alice") < enHtml.indexOf("Bob"));

  const zhHtml = renderToStaticMarkup(
    <I18nProvider initialLanguage="zh-TW">
      <WorkspaceList
        project={personalProject}
        list={buildWorkspaceList(students, personalProject.dueDate, afterDue)}
        onSelect={() => {}}
        onFilterChange={() => {}}
      />
    </I18nProvider>,
  );
  assert.ok(zhHtml.includes("所有學生（3）"));
  assert.ok(zhHtml.includes("已繳交：2 / 3"));
  assert.ok(zhHtml.includes('aria-label="搜尋學生"'));
});

test("PersonalProject and ProjectWorkspace support student list and student read-only navigation on personal projects", () => {
  const personalProject = sampleProjects[1];
  const listHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <PersonalProject project={personalProject} accountId="admin-1" isAdmin initialShowList />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(listHtml.includes("All students (0)"));

  const readOnlyHtml = renderToStaticMarkup(
    <ThemeProvider>
      <I18nProvider initialLanguage="en">
        <ProjectWorkspace
          project={personalProject}
          snapshot={{ accountId: "s2", draft: null, revision: "rev-2", updatedAt: null }}
          initialActiveTab="design"
          initialDesignTab="readme"
          readOnly
          subjectName="Bob"
          closeHref={`/projects/${personalProject.id}?students=1`}
          subjectNavigation={{
            currentIndex: 1,
            total: 3,
            previousName: "Alice",
            nextName: "Charlie",
            onPrevious: () => {},
            onNext: () => {},
          }}
        />
      </I18nProvider>
    </ThemeProvider>,
  );
  assert.ok(readOnlyHtml.includes("Viewing: Bob"));
  assert.ok(readOnlyHtml.includes(`href="/projects/${personalProject.id}?students=1"`));
  assert.ok(readOnlyHtml.includes('aria-label="Back to student list"'));
  assert.ok(readOnlyHtml.includes('aria-label="Previous student: Alice"'));
  assert.ok(readOnlyHtml.includes('aria-label="Next student: Charlie"'));
  assert.ok(readOnlyHtml.includes("This student has not written a Design Doc yet."));
  assert.ok(readOnlyHtml.includes("This student has not linked a GitHub repository yet."));
});

test("submission navigation breaks ties by group ID or student email and falls back to the full list", () => {
  const saved = { name: "Alex", hasWorkspace: true, updatedAt: 1 };
  const a = { ...saved, id: "a" };
  const b = { ...saved, id: "b" };
  const groups = [
    { ...b, members: [] },
    { ...a, members: [] },
  ];
  const groupList = buildWorkspaceList(groups, "", 2);
  assert.deepEqual(
    groupList.sorted.map((group) => group.id),
    ["a", "b"],
  );
  assert.equal(groups[0].id, "b");
  const students = [
    { ...a, email: "z@example.com" },
    { ...b, email: "a@example.com" },
  ];
  const list = buildWorkspaceList(students, "", 2, { search: "  Z@  ", status: "submitted" });
  assert.deepEqual(list.visible, [students[0]]);
  assert.equal(findWorkspaceSelection(list, "a")?.total, 1);
  const direct = findWorkspaceSelection(list, "b");
  assert.equal(direct?.total, 2);
  assert.equal(direct?.currentIndex, 0);
  assert.isUndefined(direct?.previous);
  assert.equal(direct?.next?.id, "a");
  assert.isUndefined(findWorkspaceSelection(list, "unknown"));
});
