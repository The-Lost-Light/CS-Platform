import type { Project } from "./project";

export const submissionParams = {
  group: { list: "groups", subject: "group" },
  personal: { list: "students", subject: "student" },
} as const;

export function submissionHref(project: Pick<Project, "id" | "mode">, subjectId?: string) {
  const { list, subject } = submissionParams[project.mode];
  const query = subjectId ? `${subject}=${encodeURIComponent(subjectId)}` : `${list}=1`;
  return `/projects/${encodeURIComponent(project.id)}?${query}`;
}
