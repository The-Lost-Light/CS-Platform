import {
  AvatarBadge,
  Button,
  ButtonLink,
  Card,
  CardHeader,
  CardList,
  ChevronIndicator,
  Chip,
  DataTable,
  Dialog,
  EmptyState,
  FeedbackBanner,
  FormDialog,
  FormField,
  IconBadge,
  IconButton,
  IconLink,
  LoadingPanel,
  MarkdownContent,
  Menu,
  MenuItem,
  PageContainer,
  PageHeaderCard,
  Panel,
  SegmentedControl,
  SelectField,
  TextArea,
  TextInput,
  Tooltip,
  TransientNotice,
  cn,
  getRovingFocusIndex,
  isPlainLeftClick,
} from "@shared/ui";
import { AlertTriangle, Check, FolderGit2, Plus, Search, X } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { assert, test } from "vite-plus/test";

test("cn joins truthy class tokens cleanly", () => {
  assert.strictEqual(cn("a", false, null, undefined, "b"), "a b");
  assert.strictEqual(cn(false, null), "");
});

test("Button and IconButton apply variants, sizes, icons, and accessibility labels", () => {
  const buttonHtml = renderToStaticMarkup(
    <Button variant="tonal" size="sm" icon={Plus} trailingIcon={Check} loading>
      Save
    </Button>,
  );
  assert.match(buttonHtml, /^<button type="button" class="ui-btn-tonal px-3 py-1\.5 text-xs">/);
  assert.ok(buttonHtml.includes("animate-spin"));
  assert.ok(buttonHtml.includes(">Save<"));

  const loadingOnlyHtml = renderToStaticMarkup(<Button loading>Saving</Button>);
  assert.ok(loadingOnlyHtml.includes("animate-spin"));

  const iconBtnHtml = renderToStaticMarkup(
    <IconButton icon={X} label="Close" withTitle variant="surface" size="sm" />,
  );
  assert.match(iconBtnHtml, /aria-label="Close"/);
  assert.match(iconBtnHtml, /title="Close"/);
  assert.ok(iconBtnHtml.includes("ui-btn-icon"));
  assert.ok(iconBtnHtml.includes("w-7 h-7"));
});

test("Badge components render IconBadge, Chip variants, and AvatarBadge fallback", () => {
  const iconBadgeHtml = renderToStaticMarkup(
    <IconBadge icon={FolderGit2} tone="warning" size="lg" as="span" />,
  );
  assert.match(iconBadgeHtml, /^<span class="ui-icon-badge-warning w-11 h-11 rounded-xl">/);

  const chipHtml = renderToStaticMarkup(
    <Chip variant="outline" size="sm" mono>
      CS-101
    </Chip>,
  );
  assert.ok(chipHtml.includes("border-primary-outline"));
  assert.ok(chipHtml.includes("px-2 py-0.5 text-[11px] font-mono"));
  assert.ok(chipHtml.includes("CS-101"));

  const avatarFallback = renderToStaticMarkup(<AvatarBadge name="" size="sm" />);
  assert.ok(avatarFallback.includes(">?<"));
  const avatarNamed = renderToStaticMarkup(<AvatarBadge name="Ada" size="md" />);
  assert.ok(avatarNamed.includes(">A<"));
  assert.ok(avatarNamed.includes("w-8 h-8"));
});

test("Card, CardHeader, PageContainer, PageHeaderCard, Panel, and EmptyState compose layouts", () => {
  const pageHtml = renderToStaticMarkup(
    <PageContainer variant="workspace">
      <PageHeaderCard
        compact
        icon={FolderGit2}
        title="Workspace"
        description="Overview"
        actions={<Button>Action</Button>}
      >
        <div data-testid="toolbar">Toolbar</div>
      </PageHeaderCard>
      <Card overflowHidden padded>
        <CardHeader as="header" icon={FolderGit2} title="Section" headingAs="h3" />
        <Panel>Item</Panel>
        <EmptyState>Nothing here</EmptyState>
      </Card>
    </PageContainer>,
  );
  assert.ok(pageHtml.includes("ui-workspace-shell"));
  assert.ok(pageHtml.includes("Overview"));
  assert.ok(pageHtml.includes("Toolbar"));
  assert.ok(pageHtml.includes("ui-card overflow-hidden p-5 sm:p-6"));
  assert.ok(pageHtml.includes('<header class="ui-card-header'));
  assert.ok(pageHtml.includes("<h3"));
  assert.ok(pageHtml.includes("ui-panel"));
  assert.ok(pageHtml.includes("ui-empty"));
});

test("FormField, TextInput, TextArea, and SelectField support inline and external help", () => {
  const inlineHtml = renderToStaticMarkup(
    <FormField label="Search" help="Type to filter" helpId="search-help">
      <TextInput icon={Search} mono compact trailing={<span>⌘K</span>} />
    </FormField>,
  );
  assert.ok(
    inlineHtml.includes('<span id="search-help" class="ui-field-help">Type to filter</span>'),
  );
  assert.ok(inlineHtml.includes("pl-10"));
  assert.ok(inlineHtml.includes("pr-11"));
  assert.ok(inlineHtml.includes("px-3 py-2"));
  assert.ok(inlineHtml.includes("font-mono"));
  assert.ok(inlineHtml.includes("⌘K"));

  const externalHtml = renderToStaticMarkup(
    <FormField label="Bio" help="Max 200 chars" helpId="bio-help" externalHelp>
      <TextArea compact mono />
    </FormField>,
  );
  assert.ok(
    externalHtml.includes('</label><p id="bio-help" class="ui-field-help">Max 200 chars</p>'),
  );

  const selectHtml = renderToStaticMarkup(
    <FormField label="Role" htmlFor="role-select">
      <SelectField
        id="role-select"
        name="role"
        defaultValue="user"
        initialOpen
        menuAriaLabel="Role"
        options={[
          { value: "user", label: "Student" },
          { value: "admin", label: "Administrator" },
        ]}
      />
    </FormField>,
  );
  assert.ok(!selectHtml.includes("<select"));
  assert.ok(selectHtml.includes('<label for="role-select"'));
  assert.match(
    selectHtml,
    /<input(?=[^>]*type="hidden")(?=[^>]*name="role")(?=[^>]*value="user")[^>]*>/,
  );
  assert.match(
    selectHtml,
    /<button\b[^>]*id="role-select"[^>]*aria-haspopup="menu"[^>]*aria-expanded="true"[^>]*class="[^"]*\bui-input\b/,
  );
  assert.ok(selectHtml.includes('role="menu"'));
  assert.ok(selectHtml.includes('role="menuitemradio"'));
  assert.ok(selectHtml.includes('aria-checked="true"'));
  assert.ok(selectHtml.includes('aria-checked="false"'));
  const chevronSvg = selectHtml.match(/<svg\b[^>]*lucide-chevron-down[^>]*>/)?.[0] ?? "";
  assert.ok(chevronSvg.includes("rotate-180"));
});

test("SegmentedControl, Tooltip, DataTable, Menu, FeedbackBanner, and LoadingPanel render semantics", () => {
  const tabsHtml = renderToStaticMarkup(
    <SegmentedControl
      role="tablist"
      ariaLabel="Modes"
      value="a"
      onChange={() => {}}
      options={[
        { value: "a", label: "Tab A", id: "tab-a", ariaControls: "panel-a" },
        { value: "b", label: "Tab B", id: "tab-b", ariaControls: "panel-b" },
      ]}
    />,
  );
  assert.ok(tabsHtml.includes('role="tablist"'));
  assert.ok(tabsHtml.includes('role="tab"'));
  assert.ok(tabsHtml.includes('aria-selected="true"'));
  assert.ok(tabsHtml.includes('aria-selected="false"'));
  assert.match(tabsHtml, /id="tab-a"[^>]*tabindex="0"/);
  assert.match(tabsHtml, /id="tab-b"[^>]*tabindex="-1"/);

  const pressedHtml = renderToStaticMarkup(
    <SegmentedControl
      size="sm"
      value="unified"
      onChange={() => {}}
      options={[
        { value: "unified", label: "Unified" },
        { value: "split", label: "Split" },
      ]}
    />,
  );
  assert.ok(pressedHtml.includes('aria-pressed="true"'));
  assert.ok(pressedHtml.includes('aria-pressed="false"'));
  assert.ok(!pressedHtml.includes("tabindex="));

  const tooltipWithRole = renderToStaticMarkup(
    <Tooltip label="Hint">
      <button type="button">?</button>
    </Tooltip>,
  );
  const tooltipIdMatch = tooltipWithRole.match(
    /<span id="([^"]+)" role="tooltip"[^>]*>Hint<\/span>/,
  );
  assert.ok(tooltipIdMatch);
  assert.ok(tooltipWithRole.includes(`aria-describedby="${tooltipIdMatch[1]}"`));
  assert.ok(!tooltipIdMatch[0].includes('aria-hidden="true"'));

  const tooltipWithoutRole = renderToStaticMarkup(
    <Tooltip as="div" role={null} tone="danger" align="responsive-start" label="Error hint">
      <span>!</span>
    </Tooltip>,
  );
  assert.ok(!tooltipWithoutRole.includes("role="));
  assert.ok(!tooltipWithoutRole.includes("aria-describedby="));
  assert.ok(tooltipWithoutRole.includes('aria-hidden="true"'));
  assert.ok(tooltipWithoutRole.includes("border-danger-outline"));

  const emptyTable = renderToStaticMarkup(
    <DataTable headers={["Col"]} isEmpty emptyMessage="Empty">
      {null}
    </DataTable>,
  );
  assert.ok(emptyTable.includes('class="ui-empty"'));
  assert.ok(!emptyTable.includes("<table"));

  const populatedTable = renderToStaticMarkup(
    <DataTable headers={["Name"]} isEmpty={false} emptyMessage="Empty">
      <tr>
        <td>Alice</td>
      </tr>
    </DataTable>,
  );
  assert.ok(populatedTable.includes("<th>Name</th>"));
  assert.ok(populatedTable.includes("<td>Alice</td>"));

  const menuHtml = renderToStaticMarkup(
    <Menu>
      <MenuItem role="menuitemradio" selected>
        Main
      </MenuItem>
      <MenuItem tone="danger">Delete</MenuItem>
    </Menu>,
  );
  assert.ok(menuHtml.includes('role="menu"'));
  assert.ok(menuHtml.includes('role="menuitemradio"'));
  assert.ok(menuHtml.includes('aria-checked="true"'));
  assert.ok(menuHtml.includes("ui-menu-item-active"));
  assert.ok(menuHtml.includes("ui-menu-item-danger"));

  const warningChip = renderToStaticMarkup(
    <Chip variant="warning" size="sm">
      Due soon
    </Chip>,
  );
  assert.ok(warningChip.includes("ui-chip-warning"));

  const bannerHtml = renderToStaticMarkup(
    <FeedbackBanner kind="success" action={<Button size="sm">Undo</Button>}>
      <span>Saved</span>
    </FeedbackBanner>,
  );
  assert.ok(bannerHtml.includes('role="status"'));
  assert.ok(bannerHtml.includes("Saved"));
  assert.ok(bannerHtml.includes("Undo"));

  const warningBanner = renderToStaticMarkup(
    <FeedbackBanner kind="warning">
      <span>Deadline soon</span>
    </FeedbackBanner>,
  );
  assert.ok(warningBanner.includes("ui-banner-warning"));
  assert.ok(warningBanner.includes('role="status"'));

  assert.strictEqual(renderToStaticMarkup(<TransientNotice message={null} />), "");

  const successChip = renderToStaticMarkup(<TransientNotice kind="success" message="Saved" />);
  assert.ok(successChip.includes('role="status"'));
  assert.ok(successChip.includes("ui-chip-success"));
  assert.ok(successChip.includes("border-success-outline"));

  const errorChip = renderToStaticMarkup(<TransientNotice kind="error" message="Failed" />);
  assert.ok(errorChip.includes('role="alert"'));
  assert.ok(errorChip.includes("ui-chip-danger"));
  assert.ok(errorChip.includes("border-danger-outline"));

  const warningChipStatus = renderToStaticMarkup(
    <TransientNotice kind="warning" message="Attention" />,
  );
  assert.ok(warningChipStatus.includes('role="status"'));
  assert.ok(warningChipStatus.includes("ui-chip-warning"));
  assert.ok(warningChipStatus.includes("border-warning-outline"));

  const loadingHtml = renderToStaticMarkup(<LoadingPanel label="Loading..." />);
  assert.ok(loadingHtml.includes('role="status"'));
  assert.ok(loadingHtml.includes("Loading..."));
});

test("Dialog and FormDialog render shared shell, form fieldset, error banner, and confirm mode", () => {
  const defaultDialog = renderToStaticMarkup(
    <Dialog title="Preferences" icon={FolderGit2} closeLabel="Close" onDismiss={() => {}}>
      <p>Body</p>
    </Dialog>,
  );
  assert.match(defaultDialog, /<dialog\b[^>]*aria-labelledby=/);
  assert.ok(defaultDialog.includes("max-w-md"));
  assert.ok(defaultDialog.includes("Preferences"));
  assert.ok(defaultDialog.includes('aria-label="Close"'));

  const wideDialog = renderToStaticMarkup(
    <Dialog title="Settings" icon={FolderGit2} closeLabel="Close" wide onDismiss={() => {}}>
      <p>Body</p>
    </Dialog>,
  );
  assert.ok(wideDialog.includes("max-w-2xl"));

  const formDialog = renderToStaticMarkup(
    <FormDialog
      title="Edit item"
      icon={FolderGit2}
      closeLabel="Close"
      pending
      error="Save failed"
      cancelLabel="Cancel"
      submitLabel="Saving…"
      onDismiss={() => {}}
      onSubmit={() => {}}
    >
      <input name="title" />
    </FormDialog>,
  );
  assert.match(formDialog, /<form>/);
  assert.match(formDialog, /<fieldset disabled=""/);
  assert.match(formDialog, /role="alert"[^>]*>[\s\S]*Save failed/);
  assert.ok(formDialog.includes(">Cancel</button>"));
  assert.match(formDialog, /<button type="submit"[^>]*disabled=""[^>]*>Saving…<\/button>/);

  const confirmDialog = renderToStaticMarkup(
    <FormDialog
      role="alertdialog"
      describedBy="confirm-desc"
      title="Delete item?"
      icon={AlertTriangle}
      iconTone="danger"
      closeLabel="Close"
      pending={false}
      cancelLabel="Cancel"
      submitLabel="Delete"
      submitVariant="danger"
      onDismiss={() => {}}
      onConfirm={() => {}}
    >
      <p id="confirm-desc">Permanent action</p>
    </FormDialog>,
  );
  assert.match(
    confirmDialog,
    /<dialog\b[^>]*role="alertdialog"[^>]*aria-describedby="confirm-desc"/,
  );
  assert.ok(!confirmDialog.includes("<form"));
  assert.ok(confirmDialog.includes("ui-icon-badge-danger"));
  assert.match(confirmDialog, /<button type="button" class="ui-btn-danger">Delete<\/button>/);
});

test("ButtonLink, IconLink, CardList, ChevronIndicator, MarkdownContent, FeedbackBanner retry, and getRovingFocusIndex", () => {
  const buttonLinkHtml = renderToStaticMarkup(
    <ButtonLink href="/admin" variant="tonal" size="sm" icon={Plus}>
      Manage
    </ButtonLink>,
  );
  assert.match(buttonLinkHtml, /^<a\b[^>]*href="\/admin"/);
  assert.ok(buttonLinkHtml.includes("ui-btn-tonal"));
  assert.ok(buttonLinkHtml.includes(">Manage</a>"));

  const iconLinkHtml = renderToStaticMarkup(
    <IconLink href="/" icon={X} label="Back home" withTitle />,
  );
  assert.match(iconLinkHtml, /^<a\b[^>]*href="\/"/);
  assert.ok(iconLinkHtml.includes('aria-label="Back home"'));
  assert.ok(iconLinkHtml.includes('title="Back home"'));
  assert.ok(iconLinkHtml.includes("ui-btn-icon"));

  const emptyListHtml = renderToStaticMarkup(
    <CardList isEmpty emptyMessage="No items">
      <div>Item</div>
    </CardList>,
  );
  assert.ok(emptyListHtml.includes("ui-empty"));
  assert.ok(emptyListHtml.includes("No items"));
  assert.ok(!emptyListHtml.includes("divide-y"));

  const populatedListHtml = renderToStaticMarkup(
    <CardList isEmpty={false} emptyMessage="No items">
      <div>Item 1</div>
    </CardList>,
  );
  assert.ok(populatedListHtml.includes("divide-y divide-outline-subtle"));
  assert.ok(populatedListHtml.includes("Item 1"));

  const staticChevron = renderToStaticMarkup(<ChevronIndicator />);
  assert.match(staticChevron, /^<span class="ui-chevron-indicator">/);
  const buttonChevron = renderToStaticMarkup(
    <ChevronIndicator label="Open project" onClick={() => {}} />,
  );
  assert.match(buttonChevron, /^<button type="button" aria-label="Open project"/);
  assert.ok(buttonChevron.includes("ui-chevron-indicator"));

  const markdownHtml = renderToStaticMarkup(<MarkdownContent>{"# Title\n\nBody"}</MarkdownContent>);
  assert.match(markdownHtml, /^<article class="ui-markdown"><h1>Title<\/h1>/);

  const retryBanner = renderToStaticMarkup(
    <FeedbackBanner kind="error" retryLabel="Retry" onRetry={() => {}}>
      Load failed
    </FeedbackBanner>,
  );
  assert.match(retryBanner, /role="alert"/);
  assert.ok(retryBanner.includes("<span>Load failed</span>"));
  assert.match(
    retryBanner,
    /<button type="button" class="ui-btn-outlined shrink-0">Retry<\/button>/,
  );

  assert.strictEqual(getRovingFocusIndex("ArrowDown", 0, 3), 1);
  assert.strictEqual(getRovingFocusIndex("ArrowUp", 0, 3), 2);
  assert.strictEqual(getRovingFocusIndex("ArrowRight", 1, 3, { horizontal: true }), 2);
  assert.strictEqual(getRovingFocusIndex("ArrowLeft", 0, 3, { horizontal: true }), 2);
  assert.strictEqual(getRovingFocusIndex("ArrowRight", 1, 3), null);
  assert.strictEqual(getRovingFocusIndex("Home", 2, 3), 0);
  assert.strictEqual(getRovingFocusIndex("End", 0, 3), 2);
  assert.strictEqual(getRovingFocusIndex("ArrowDown", -1, 3, { fallbackIndex: 1 }), 2);
  assert.strictEqual(getRovingFocusIndex("Enter", 0, 3), null);

  assert.isTrue(
    isPlainLeftClick({
      defaultPrevented: false,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    }),
  );
  assert.isFalse(
    isPlainLeftClick({
      defaultPrevented: false,
      button: 0,
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    }),
  );
  assert.isFalse(
    isPlainLeftClick({
      defaultPrevented: false,
      button: 1,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    }),
  );
});
