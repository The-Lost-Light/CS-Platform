import { validateC4File } from "@modules/c4-model";
import type { PersonalWorkspace } from "@modules/workspace-model";
import { isRecord } from "@shared/isRecord";
import { isValidDesignDoc } from "@shared/workspacePolicy";
import { diffChars } from "diff";

type TextEdit = { start: number; end: number; text: string };

function textEdits(base: string, next: string): TextEdit[] | null {
  const pieces = diffChars(base, next, { maxEditLength: 2048, timeout: 50 });
  if (!pieces) return null;
  let offset = 0;
  let change: TextEdit | undefined;
  const edits: TextEdit[] = [];
  for (const piece of pieces) {
    if (piece.added || piece.removed) {
      if (!change) {
        change = { start: offset, end: offset, text: "" };
        edits.push(change);
      }
      if (piece.added) change.text += piece.value;
      else change.end += piece.value.length;
    } else change = undefined;
    if (!piece.added) offset += piece.value.length;
  }
  return edits;
}

function mergeText(base: string, local: string, remote: string) {
  if (local === remote || remote === base) return local;
  if (local === base) return remote;
  const left = textEdits(base, local);
  const right = textEdits(base, remote);
  if (!left || !right) return null;
  const ordered = [...left, ...right].sort((a, b) => a.start - b.start || a.end - b.end);
  let end = 0;
  let result = "";
  let previous: TextEdit | undefined;
  for (const edit of ordered) {
    if (previous && previous.start === edit.start && previous.end === edit.end) {
      if (previous.text === edit.text) continue;
      return null;
    }
    if (edit.start < end) return null;
    result += base.slice(end, edit.start) + edit.text;
    end = edit.end;
    previous = edit;
  }
  return result + base.slice(end);
}

export function sameWorkspaceValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => sameWorkspaceValue(value, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameWorkspaceValue(a[key], b[key]))
  );
}

function mergeElements<T extends { id: string }>(base: T[], local: T[], remote: T[]): T[] | null {
  const byId = (items: T[]) => new Map(items.map((item) => [item.id, item]));
  const before = byId(base);
  const ours = byId(local);
  const theirs = byId(remote);
  // Preserve a reordered import, or flag incompatible orders.
  const commonIds = (items: T[]) =>
    items.map((item) => item.id).filter((id) => before.has(id) && ours.has(id) && theirs.has(id));
  const order = commonIds(base);
  const localOrder = commonIds(local);
  const remoteOrder = commonIds(remote);
  if (
    !sameWorkspaceValue(localOrder, order) &&
    !sameWorkspaceValue(remoteOrder, order) &&
    !sameWorkspaceValue(localOrder, remoteOrder)
  )
    return null;
  const ids = sameWorkspaceValue(localOrder, order)
    ? new Set([...theirs.keys(), ...ours.keys()])
    : new Set([...ours.keys(), ...theirs.keys()]);
  const result: T[] = [];
  for (const id of ids) {
    const original = before.get(id);
    const localItem = ours.get(id);
    const remoteItem = theirs.get(id);
    if (sameWorkspaceValue(localItem, original) || sameWorkspaceValue(localItem, remoteItem)) {
      if (remoteItem) result.push(remoteItem);
    } else if (sameWorkspaceValue(remoteItem, original)) {
      if (localItem) result.push(localItem);
    } else return null;
  }
  return result;
}

export function mergeWorkspace(
  base: PersonalWorkspace,
  local: PersonalWorkspace,
  remote: PersonalWorkspace,
): PersonalWorkspace | null {
  const designDoc = mergeText(base.designDoc, local.designDoc, remote.designDoc);
  if (!isValidDesignDoc(designDoc)) return null;
  if (
    local.repoUrl !== base.repoUrl &&
    remote.repoUrl !== base.repoUrl &&
    local.repoUrl !== remote.repoUrl
  )
    return null;
  const repoUrl = local.repoUrl === base.repoUrl ? remote.repoUrl : local.repoUrl;
  if (sameWorkspaceValue(local.model, remote.model) || sameWorkspaceValue(remote.model, base.model))
    return { designDoc, repoUrl, model: local.model };
  if (sameWorkspaceValue(local.model, base.model))
    return { designDoc, repoUrl, model: remote.model };
  const nodes = mergeElements(base.model.nodes, local.model.nodes, remote.model.nodes);
  const relationships = mergeElements(
    base.model.relationships,
    local.model.relationships,
    remote.model.relationships,
  );
  if (!nodes || !relationships) return null;
  try {
    return { designDoc, repoUrl, model: validateC4File({ ...base.model, nodes, relationships }) };
  } catch {
    // Two individually valid changes can remove a parent or relationship endpoint.
    return null;
  }
}
