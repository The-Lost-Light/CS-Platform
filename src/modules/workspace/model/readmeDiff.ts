import { diffChars, diffLines, diffWordsWithSpace } from "diff";

export interface TextRange {
  start: number;
  end: number;
}

function pushRange(list: TextRange[], start: number, end: number) {
  if (start >= end) return;
  const previous = list.at(-1);
  if (previous && previous.end === start) previous.end = end;
  else list.push({ start, end });
}

export function compareReadmes(before: string, after: string) {
  const removed: TextRange[] = [];
  const added: TextRange[] = [];
  if (before === after) return { removed, added };

  let left = 0;
  let right = 0;
  function replacement(oldText: string, newText: string) {
    // Bound the work for large rewrites while still matching longer prose expansions.
    const pieces =
      oldText &&
      newText &&
      (diffChars(oldText, newText, { maxEditLength: 512 }) ??
        diffWordsWithSpace(oldText, newText, { maxEditLength: 1024 }));
    if (!pieces) {
      if (oldText) pushRange(removed, left, left + oldText.length);
      if (newText) pushRange(added, right, right + newText.length);
      left += oldText.length;
      right += newText.length;
      return;
    }
    for (const piece of pieces) {
      if (piece.removed) pushRange(removed, left, left + piece.value.length);
      if (piece.added) pushRange(added, right, right + piece.value.length);
      if (!piece.added) left += piece.value.length;
      if (!piece.removed) right += piece.value.length;
    }
  }
  const lines = diffLines(before, after, { maxEditLength: 2048 });
  if (!lines) {
    replacement(before, after);
    return { removed, added };
  }
  let deleted = "";
  for (const line of lines) {
    if (line.removed) deleted += line.value;
    else if (line.added) {
      replacement(deleted, line.value);
      deleted = "";
    } else {
      if (deleted) replacement(deleted, "");
      deleted = "";
      left += line.value.length;
      right += line.value.length;
    }
  }
  if (deleted) replacement(deleted, "");
  return { removed, added };
}

export function changedSourceLines(source: string, ranges: TextRange[]) {
  const changed: string[] = [];
  let offset = 0;
  let index = 0;
  for (const [number, line] of source.split("\n").entries()) {
    const end = offset + line.length + 1;
    while (index < ranges.length && ranges[index].end <= offset) index++;
    if (index === ranges.length) break;
    if (ranges[index].start < end) changed.push(`${number + 1} │ ${line}`);
    offset = end;
  }
  return changed;
}
