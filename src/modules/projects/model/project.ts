export const PROJECT_MODES = ["personal", "group"] as const;
export type ProjectMode = (typeof PROJECT_MODES)[number];

export function isProjectMode(value: unknown): value is ProjectMode {
  return value === "personal" || value === "group";
}

export interface ProjectAttachment {
  id: string;
  name: string;
  size: number;
}

export interface ProjectWorkspaceStatus {
  hasWorkspace: boolean;
  updatedAt: number | null;
}

export interface Project {
  revision: number;
  id: string;
  index: number;
  mode: ProjectMode;
  title: string;
  dueDate: string;
  points: number;
  content: string;
  attachments: ProjectAttachment[];
}

export const MAX_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_CONTENT_LENGTH = 40000;

export const PROJECT_FIELD_LIMITS = {
  title: 120,
  dueDate: 16,
  content: MAX_CONTENT_LENGTH,
} as const;
export const MAX_PROJECT_POINTS = 10000;

export function attachmentsWithinLimit(files: readonly Pick<ProjectAttachment, "size">[]) {
  return (
    files.length <= MAX_ATTACHMENTS &&
    files.reduce((sum, file) => sum + file.size, 0) <= MAX_ATTACHMENT_BYTES
  );
}
