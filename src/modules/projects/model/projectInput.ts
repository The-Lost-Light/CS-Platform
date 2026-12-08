import { isRecord } from "@shared/isRecord";

import { parseProjectDueDate } from "./deadline";
import {
  isProjectMode,
  MAX_PROJECT_POINTS,
  PROJECT_FIELD_LIMITS,
  type Project,
  type ProjectMode,
} from "./project";

export function parseProjectInput(
  value: unknown,
  existingMode?: ProjectMode,
): Omit<Project, "revision" | "id" | "index" | "attachments"> | null {
  if (!isRecord(value)) return null;
  let mode: ProjectMode;
  if (existingMode !== undefined) {
    if ("mode" in value && value.mode !== undefined && value.mode !== existingMode) return null;
    mode = existingMode;
  } else {
    if (!isProjectMode(value.mode)) return null;
    mode = value.mode;
  }
  const fields: Record<string, string> = {};
  for (const [key, max] of Object.entries(PROJECT_FIELD_LIMITS)) {
    if (typeof value[key] !== "string" || value[key].length > max) return null;
    // Markdown indentation and trailing newlines can be meaningful.
    fields[key] = key === "content" ? value[key] : value[key].trim();
  }
  if (!fields.title) return null;
  if (
    typeof value.points !== "number" ||
    !Number.isInteger(value.points) ||
    value.points < 0 ||
    value.points > MAX_PROJECT_POINTS
  )
    return null;
  const normalizedDueDate = fields.dueDate ? fields.dueDate.replace("T", " ") : "";
  if (fields.dueDate) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fields.dueDate)) return null;
    if (parseProjectDueDate(normalizedDueDate) === null) return null;
  }
  return {
    mode,
    title: fields.title,
    dueDate: normalizedDueDate,
    points: value.points,
    content: fields.content,
  };
}
