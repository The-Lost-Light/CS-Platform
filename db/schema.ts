import type { Project } from "@modules/projects";
import { sql } from "void/_db";
import {
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "void/schema-d1";

import { userTable } from "../.void/better-auth-schema";

export type StoredProjectData = Omit<Project, "index" | "attachments" | "revision"> & {
  revision?: number;
};

export const projects = sqliteTable(
  "course_project",
  {
    id: text("id").primaryKey(),
    index: integer("project_index").notNull(),
    data: text("data", { mode: "json" }).$type<StoredProjectData>().notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    uniqueIndex("course_project_active_index_unique")
      .on(table.index)
      .where(sql`${table.deleted} = 0 AND ${table.index} > 0`),
    index("course_project_deleted_index_idx").on(table.deleted, table.index, table.id),
  ],
);

// Store attachment metadata separately from chunk bytes so catalog reads never touch file content.
export const projectAttachments = sqliteTable(
  "project_attachment",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    attachmentId: text("attachment_id").notNull(),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    deleted: integer("deleted", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.attachmentId] }),
    index("project_attachment_order_idx").on(
      table.deleted,
      table.projectId,
      table.name,
      table.attachmentId,
      table.size,
    ),
  ],
);

export const projectAttachmentParts = sqliteTable(
  "project_attachment_part",
  {
    projectId: text("project_id").notNull(),
    attachmentId: text("attachment_id").notNull(),
    part: integer("part").notNull(),
    content: text("content").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.attachmentId, table.part] }),
    foreignKey({
      columns: [table.projectId, table.attachmentId],
      foreignColumns: [projectAttachments.projectId, projectAttachments.attachmentId],
    }).onDelete("cascade"),
  ],
);

// The name guards in the migration check the live roster, so disbanded groups keep their names.
export const courseGroups = sqliteTable(
  "course_group",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
  },
  (t) => [index("course_group_name_idx").on(t.name)],
);

export const groupMembers = sqliteTable(
  "group_member",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => userTable.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => courseGroups.id, { onDelete: "cascade" }),
  },
  (t) => [index("group_member_group_idx").on(t.groupId)],
);

// A stable subject (an individual account or a course group) owns a draft and its history independently of roster changes.
export const workspaceSubjects = sqliteTable("workspace_subject", {
  id: text("id").primaryKey(),
  accountId: text("account_id")
    .unique()
    .references(() => userTable.id, { onDelete: "cascade" }),
  groupId: text("group_id")
    .unique()
    .references(() => courseGroups.id, { onDelete: "cascade" }),
});

export const workspaces = sqliteTable(
  "personal_workspace",
  {
    revision: text("revision").primaryKey(),
    projectId: text("project_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => workspaceSubjects.id, { onDelete: "cascade" }),
    updatedAt: integer("updated_at").notNull(),
    historyVersion: integer("history_version"),
  },
  (table) => [
    unique().on(table.projectId, table.userId),
    index("personal_workspace_user_id_idx").on(table.userId),
  ],
);

// A supported C4 import can exceed D1's maximum size for a single row.
export const workspaceParts = sqliteTable(
  "personal_workspace_part",
  {
    revision: text("revision")
      .notNull()
      .references(() => workspaces.revision, { onDelete: "cascade" }),
    part: integer("part").notNull(),
    content: text("content").notNull(),
  },
  (table) => [primaryKey({ columns: [table.revision, table.part] })],
);

export const designVersions = sqliteTable(
  "design_version",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => workspaceSubjects.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    editedAt: integer("edited_at").notNull(),
    checkpoint: integer("checkpoint", { mode: "boolean" }).notNull(),
    changedFields: integer("changed_fields"),
    editingSession: text("editing_session"),
    editorId: text("editor_id").references(() => userTable.id, { onDelete: "set null" }),
  },
  (table) => [
    unique().on(table.projectId, table.userId, table.version),
    index("design_version_user_id_idx").on(table.userId),
    index("design_version_editor_id_idx").on(table.editorId),
  ],
);

export const designVersionParts = sqliteTable(
  "design_version_part",
  {
    id: text("id")
      .notNull()
      .references(() => designVersions.id, { onDelete: "cascade" }),
    part: integer("part").notNull(),
    content: text("content").notNull(),
  },
  (table) => [primaryKey({ columns: [table.id, table.part] })],
);

// Persist validated AI reports without a FK to personal_workspace.revision so autosaves stay lightweight.
export const commitAnalyses = sqliteTable(
  "commit_analysis",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => workspaceSubjects.id, { onDelete: "cascade" }),
    branch: text("branch").notNull(),
    workspaceRevision: text("workspace_revision").notNull(),
    repo: text("repo").notNull(),
    headSha: text("head_sha").notNull(),
    commitCount: integer("commit_count").notNull(),
    fileCount: integer("file_count").notNull(),
    shortened: integer("shortened", { mode: "boolean" }).notNull(),
    model: text("model").notNull(),
    content: text("content").notNull(),
    analyzedAt: integer("analyzed_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId, table.branch] }),
    index("commit_analysis_user_id_idx").on(table.userId),
  ],
);
