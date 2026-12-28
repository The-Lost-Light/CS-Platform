import { isRecord } from "./isRecord";

export interface AnalysisPersonIdentity {
  displayName?: string | null;
  aliases?: readonly (string | null | undefined)[];
}

export interface AnalysisIdentityHints {
  groupName?: string | null;
  repoFullName?: string | null;
  repoOwner?: string | null;
  people?: readonly AnalysisPersonIdentity[];
  personNames?: readonly (string | null | undefined)[];
  emails?: readonly (string | null | undefined)[];
  handles?: readonly (string | null | undefined)[];
}

export interface AnalysisRestoreFallbacks {
  group?: string;
  person?: string;
  repo?: string;
}

export interface AnalysisAnonymizer {
  scrub(text: string): string;
  scrubValue<T>(value: T): T;
  restore(text: string): string;
}

const PROTECTED_ASCII_WORDS = new Set([
  "github",
  "web-flow",
  "noreply",
  "users",
  "dependabot",
  "dependabot[bot]",
  "github-actions",
  "github-actions[bot]",
  "renovate",
  "renovate[bot]",
  "admin",
  "administrator",
  "user",
  "student",
  "students",
  "teacher",
  "instructor",
  "member",
  "members",
  "group",
  "groups",
  "team",
  "owner",
  "repo",
  "repository",
  "author",
  "committer",
  "commit",
  "commits",
  "branch",
  "main",
  "master",
  "develop",
  "dev",
  "prod",
  "production",
  "staging",
  "local",
  "localhost",
  "root",
  "system",
  "app",
  "application",
  "api",
  "web",
  "server",
  "client",
  "service",
  "database",
  "db",
  "sql",
  "mysql",
  "sqlite",
  "postgres",
  "postgresql",
  "mongo",
  "redis",
  "docker",
  "compose",
  "adminer",
  "python",
  "wxpython",
  "node",
  "nodejs",
  "react",
  "typescript",
  "javascript",
  "html",
  "css",
  "json",
  "yaml",
  "yml",
  "xml",
  "http",
  "https",
  "tcp",
  "udp",
  "smtp",
  "mime",
  "init",
  "host",
  "query",
  "score",
  "scores",
  "course",
  "enrollment",
  "reminder",
  "table",
  "trigger",
  "model",
  "design",
  "readme",
  "index",
  "utils",
  "helper",
  "helpers",
  "config",
  "setup",
  "build",
  "test",
  "tests",
  "testing",
  "demo",
  "sample",
  "example",
  "default",
  "null",
  "true",
  "false",
  "none",
  "unknown",
  "email",
  "phone",
  "student_id",
  "co_author",
  "repo_url",
  "repo_owner",
]);

const PROTECTED_TOKEN_SOURCE =
  "\\[(?:GROUP|REPO(?:_URL|_OWNER)?|EMAIL|PHONE|STUDENT_ID|CO_AUTHOR|STUDENT_\\d+)\\]";
const PROTECTED_TOKEN_TEST =
  /^\[(?:GROUP|REPO(?:_URL|_OWNER)?|EMAIL|PHONE|STUDENT_ID|CO_AUTHOR|STUDENT_\d+)\]$/;

const TRAILER_PATTERN =
  /(^|\n)([ \t]*(?:Co-authored-by|Signed-off-by|Reviewed-by|Acked-by|Tested-by)[ \t]*:)[^\n]*/gi;
const GIT_URL_PATTERN = new RegExp(
  `${PROTECTED_TOKEN_SOURCE}|https?://(?:www\\.)?(?:github|gitlab|bitbucket)\\.(?:com|org)/[^\\s)>\\]"'，。、；：]*|git@(?:github|gitlab|bitbucket)\\.(?:com|org):[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+`,
  "gi",
);
const EMAIL_PATTERN = new RegExp(
  `${PROTECTED_TOKEN_SOURCE}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}`,
  "g",
);
const GROUP_LABEL_PATTERN = new RegExp(
  `${PROTECTED_TOKEN_SOURCE}|第\\s*[0-9一二三四五六七八九十百]+\\s*組|\\b(?:Group|Team)\\s*#?\\d+\\b`,
  "gi",
);
const PHONE_AND_ID_PATTERN = new RegExp(
  `${PROTECTED_TOKEN_SOURCE}|(?<![0-9A-Za-z])09\\d{2}-?\\d{3}-?\\d{3}(?![0-9A-Za-z])|\\b[A-Za-z]\\d{8,9}\\b`,
  "g",
);
const RESTORE_TOKEN_PATTERN = /\[(GROUP|REPO_URL|REPO_OWNER|REPO|STUDENT_(\d+))\]/g;

const PURE_ASCII_SINGLE = /^[A-Za-z0-9_.-]+$/;

function hasNonAscii(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 127) return true;
  }
  return false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripParentheticalSuffix(value: string): string {
  return value.replace(/\s*(?:[（(][^）)]*[）)])+\s*$/, "").trim();
}

function isValidDictionaryAlias(alias: string, kind: "repo" | "email" | "name"): boolean {
  if (!alias) return false;
  if (PROTECTED_TOKEN_TEST.test(alias)) return false;
  if (kind === "email") return alias.includes("@") && alias.length >= 5;
  if (kind === "repo") return alias.includes("/") && alias.length >= 3;
  if (hasNonAscii(alias)) return alias.length >= 2;
  if (PURE_ASCII_SINGLE.test(alias)) {
    return alias.length >= 3 && !PROTECTED_ASCII_WORDS.has(alias.toLowerCase());
  }
  return alias.length >= 3 && !PROTECTED_ASCII_WORDS.has(alias.toLowerCase());
}

function extractEmailHandle(email: string): string | null {
  const atIndex = email.indexOf("@");
  if (atIndex <= 0) return null;
  const rawLocal = email
    .slice(0, atIndex)
    .replace(/^\d+\+/, "")
    .trim();
  if (!rawLocal) return null;
  if (PROTECTED_ASCII_WORDS.has(rawLocal.toLowerCase())) return null;
  if (hasNonAscii(rawLocal)) return rawLocal.length >= 2 ? rawLocal : null;
  return rawLocal.length >= 4 ? rawLocal : null;
}

function expandNameVariants(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const results = new Set<string>([trimmed]);
  const stripped = stripParentheticalSuffix(trimmed);
  if (stripped && stripped !== trimmed) results.add(stripped);
  return [...results];
}

function expandGroupVariants(raw: string): string[] {
  const results = new Set<string>();
  for (const variant of expandNameVariants(raw)) {
    results.add(variant);
    if (hasNonAscii(variant) && /\s/.test(variant)) {
      results.add(variant.replace(/\s+/g, ""));
    }
  }
  return [...results];
}

interface DictionaryRule {
  alias: string;
  token: string;
  kind: "repo" | "email" | "name";
}

interface PersonBucket {
  displayName: string;
  aliases: Set<string>;
  aliasKeys: Set<string>;
}

function collectPeopleBuckets(hints: AnalysisIdentityHints): PersonBucket[] {
  const rawEntries: AnalysisPersonIdentity[] = [...(hints.people ?? [])];
  for (const name of hints.personNames ?? []) {
    if (name?.trim()) rawEntries.push({ displayName: name.trim(), aliases: [name.trim()] });
  }
  for (const handle of hints.handles ?? []) {
    if (handle?.trim()) rawEntries.push({ displayName: handle.trim(), aliases: [handle.trim()] });
  }

  const buckets: PersonBucket[] = [];
  for (const entry of rawEntries) {
    const expandedAliases: string[] = [];
    const displayName = entry.displayName?.trim() || "";
    const candidates = [...(displayName ? [displayName] : []), ...(entry.aliases ?? [])];
    for (const candidate of candidates) {
      if (typeof candidate !== "string") continue;
      const trimmed = candidate.trim();
      if (!trimmed) continue;
      if (trimmed.includes("@")) {
        const handle = extractEmailHandle(trimmed);
        if (handle) expandedAliases.push(handle);
        continue;
      }
      for (const variant of expandNameVariants(trimmed)) {
        if (isValidDictionaryAlias(variant, "name")) expandedAliases.push(variant);
      }
    }
    if (!expandedAliases.length && !displayName) continue;

    const candidateKeys = new Set(expandedAliases.map((alias) => alias.toLowerCase()));
    const matching = buckets.filter((bucket) => {
      for (const key of candidateKeys) {
        if (bucket.aliasKeys.has(key)) return true;
      }
      return false;
    });

    if (!matching.length) {
      if (!expandedAliases.length) continue;
      buckets.push({
        displayName: displayName || expandedAliases[0],
        aliases: new Set(expandedAliases),
        aliasKeys: candidateKeys,
      });
      continue;
    }

    const primary = matching[0];
    if (!primary.displayName && displayName) primary.displayName = displayName;
    for (const alias of expandedAliases) {
      primary.aliases.add(alias);
      primary.aliasKeys.add(alias.toLowerCase());
    }
    for (let i = 1; i < matching.length; i++) {
      const other = matching[i];
      if (!primary.displayName && other.displayName) primary.displayName = other.displayName;
      for (const alias of other.aliases) primary.aliases.add(alias);
      for (const key of other.aliasKeys) primary.aliasKeys.add(key);
      const idx = buckets.indexOf(other);
      if (idx >= 0) buckets.splice(idx, 1);
    }
  }
  return buckets;
}

function buildDictionaryPattern(rules: DictionaryRule[]): {
  regex: RegExp | null;
  tokenMap: Map<string, string>;
} {
  if (!rules.length) return { regex: null, tokenMap: new Map() };
  // Deduplicate by lowercase alias, preferring longer/more specific token priority
  // (repo > group > email > repoOwner > student).
  const priority = (token: string) =>
    token === "[REPO]"
      ? 5
      : token === "[GROUP]"
        ? 4
        : token === "[EMAIL]"
          ? 3
          : token === "[REPO_OWNER]"
            ? 2
            : 1;
  const deduped = new Map<string, DictionaryRule>();
  for (const rule of rules) {
    const key = rule.alias.toLowerCase();
    const existing = deduped.get(key);
    if (!existing || priority(rule.token) > priority(existing.token)) {
      deduped.set(key, rule);
    }
  }
  const sorted = [...deduped.values()].sort((a, b) => b.alias.length - a.alias.length);
  const tokenMap = new Map<string, string>();
  const branches: string[] = [PROTECTED_TOKEN_SOURCE];
  for (const rule of sorted) {
    tokenMap.set(rule.alias.toLowerCase(), rule.token);
    const escaped = escapeRegExp(rule.alias);
    if (rule.kind === "email" || hasNonAscii(rule.alias)) {
      branches.push(escaped);
    } else {
      branches.push(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`);
    }
  }
  return {
    regex: new RegExp(branches.join("|"), "gi"),
    tokenMap,
  };
}

export function createAnalysisAnonymizer(
  hints: AnalysisIdentityHints = {},
  fallbacks: AnalysisRestoreFallbacks = {},
): AnalysisAnonymizer {
  const tokenToDisplay = new Map<string, string>();
  const rules: DictionaryRule[] = [];

  const groupName = hints.groupName?.trim() || "";
  if (groupName) {
    tokenToDisplay.set("[GROUP]", groupName);
    for (const variant of expandGroupVariants(groupName)) {
      if (isValidDictionaryAlias(variant, "name")) {
        rules.push({ alias: variant, token: "[GROUP]", kind: "name" });
      }
    }
  }

  const repoFullName = hints.repoFullName?.trim() || "";
  if (repoFullName && isValidDictionaryAlias(repoFullName, "repo")) {
    tokenToDisplay.set("[REPO]", repoFullName);
    rules.push({ alias: repoFullName, token: "[REPO]", kind: "repo" });
  }

  const repoOwner = hints.repoOwner?.trim() || "";
  if (repoOwner && isValidDictionaryAlias(repoOwner, "name")) {
    tokenToDisplay.set("[REPO_OWNER]", repoOwner);
    rules.push({ alias: repoOwner, token: "[REPO_OWNER]", kind: "name" });
  }

  const emailSet = new Set<string>();
  for (const email of hints.emails ?? []) {
    const trimmed = email?.trim();
    if (trimmed) emailSet.add(trimmed);
  }
  for (const entry of hints.people ?? []) {
    for (const alias of entry.aliases ?? []) {
      const trimmed = alias?.trim();
      if (trimmed?.includes("@")) emailSet.add(trimmed);
    }
  }
  for (const email of emailSet) {
    if (isValidDictionaryAlias(email, "email")) {
      rules.push({ alias: email, token: "[EMAIL]", kind: "email" });
    }
  }

  const buckets = collectPeopleBuckets(hints);
  buckets.forEach((bucket, index) => {
    const token = `[STUDENT_${index + 1}]`;
    if (bucket.displayName) tokenToDisplay.set(token, bucket.displayName);
    for (const alias of bucket.aliases) {
      rules.push({ alias, token, kind: "name" });
    }
  });

  const { regex: dictionaryRegex, tokenMap } = buildDictionaryPattern(rules);

  function scrub(text: string): string {
    if (!text) return text;
    let out = text.replace(TRAILER_PATTERN, "$1$2 [CO_AUTHOR]");
    out = out.replace(GIT_URL_PATTERN, (match) => {
      if (PROTECTED_TOKEN_TEST.test(match)) return match;
      const trimmedTrailing = match.replace(/[.,;:!?]+$/, "");
      const suffix = match.slice(trimmedTrailing.length);
      return `[REPO_URL]${suffix}`;
    });
    if (dictionaryRegex) {
      out = out.replace(dictionaryRegex, (match) => {
        if (PROTECTED_TOKEN_TEST.test(match)) return match;
        return tokenMap.get(match.toLowerCase()) ?? match;
      });
    }
    out = out.replace(EMAIL_PATTERN, (match) =>
      PROTECTED_TOKEN_TEST.test(match) ? match : "[EMAIL]",
    );
    out = out.replace(GROUP_LABEL_PATTERN, (match) =>
      PROTECTED_TOKEN_TEST.test(match) ? match : "[GROUP]",
    );
    out = out.replace(PHONE_AND_ID_PATTERN, (match) => {
      if (PROTECTED_TOKEN_TEST.test(match)) return match;
      return match.startsWith("09") ? "[PHONE]" : "[STUDENT_ID]";
    });
    return out;
  }

  function scrubValue<T>(value: T): T {
    if (typeof value === "string") return scrub(value) as T;
    if (Array.isArray(value)) return value.map((item) => scrubValue(item)) as T;
    if (isRecord(value)) {
      const result: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) {
        result[key] = scrubValue(entry);
      }
      return result as T;
    }
    return value;
  }

  function restore(text: string): string {
    if (!text) return text;
    return text.replace(RESTORE_TOKEN_PATTERN, (match, _kind, studentIndex?: string) => {
      const mapped = tokenToDisplay.get(match);
      if (mapped) return mapped;
      if (match === "[GROUP]") return fallbacks.group ?? match;
      if (match === "[REPO]" || match === "[REPO_URL]") return fallbacks.repo ?? match;
      if (studentIndex) return fallbacks.person ?? match;
      return match;
    });
  }

  return { scrub, scrubValue, restore };
}
