import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { assert, test } from "vite-plus/test";

import tsconfig from "../tsconfig.json";

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = directory + "/" + entry.name;
    return entry.isDirectory() ? files(file) : /\.tsx?$/.test(file) ? [file] : [];
  });
}

const sources = ["src", "pages", "routes", "server", "db", "tests"]
  .flatMap(files)
  .concat("auth.ts");
const aliasTargets = new Map(
  Object.entries(tsconfig.compilerOptions.paths).map(([pattern, [target]]) => [
    pattern.slice(0, -2),
    target,
  ]),
);

function resolveImport(file: string, name: string) {
  const [prefix, ...segments] = name.split("/");
  const target = aliasTargets.get(prefix);
  const base =
    target && segments.length
      ? path.posix.normalize(target.replace("*", () => segments.join("/")))
      : name.startsWith(".")
        ? path.posix.join(path.posix.dirname(file), name)
        : undefined;
  if (!base) return name;
  const candidates = [base, base + ".ts", base + ".tsx", base + "/index.ts", base + "/index.tsx"];
  const resolved = candidates.find((p) => existsSync(p) && statSync(p).isFile());
  assert.ok(resolved, `${file}: unresolved ${name}`);
  return resolved;
}

const graph = new Map(
  sources.map((file) => {
    const specifiers = readFileSync(file, "utf8").matchAll(
      /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|\bvi\.mock\(\s*)["']([^"']+)["']/g,
    );
    return [file, Array.from(specifiers, ([, name]) => resolveImport(file, name))];
  }),
);

function feature(file: string) {
  return file.match(/^(src\/modules\/[^/]+|server\/[^/]+)\//)?.[1];
}

test("cross-feature imports use the public index, including route handlers and type imports", () => {
  for (const directory of ["src/modules", "server"]) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory())
        assert.ok(existsSync(`${directory}/${entry.name}/index.ts`), entry.name);
    }
  }
  for (const [file, dependencies] of graph) {
    const importer = feature(file.replace(/^tests\/modules\//, "src/modules/"));
    for (const dep of dependencies) {
      const owner = feature(dep);
      if (owner && owner !== importer)
        assert.strictEqual(dep, owner + "/index.ts", `${file} -> ${dep}`);
    }
  }
});

test("shared utilities, domain rules and client features respect their layers", () => {
  for (const [file, dependencies] of graph) {
    if (file.startsWith("tests/")) continue;
    for (const dep of dependencies) {
      const edge = `${file} -> ${dep}`;
      if (file.startsWith("src/shared/") && graph.has(dep))
        assert.ok(dep.startsWith("src/shared/"), edge);
      if (file.startsWith("src/")) {
        assert.notMatch(
          dep,
          /^(?:server|pages|routes|db|\.void)\/|^void\/(?:db|auth|schema-d1)$/,
          edge,
        );
        if (feature(file)) assert.ok(!dep.startsWith("src/app/"), edge);
      }
      if (file.includes("/model/") || file.startsWith("src/modules/c4-model/")) {
        assert.notMatch(dep, /\/(?:hooks|ui|services)\/|^react(?:-dom)?$/, edge);
        if (!file.startsWith("src/modules/c4-editor/"))
          assert.notStrictEqual(dep, "@xyflow/react", edge);
      }
      if (/\/(services|hooks|data)\//.test(file)) assert.ok(!dep.includes("/ui/"), edge);
    }
  }
});

function assertAcyclic(edges: Map<string, string[]>) {
  const done = new Set<string>();
  function visit(file: string, stack: string[]) {
    assert.ok(!stack.includes(file), `Dependency cycle: ${[...stack, file].join(" -> ")}`);
    if (done.has(file)) return;
    for (const dep of edges.get(file) ?? []) if (edges.has(dep)) visit(dep, [...stack, file]);
    done.add(file);
  }
  for (const file of edges.keys()) visit(file, []);
}
test("files and features have no dependency cycles, including type imports", () => {
  assertAcyclic(graph);
  const features = new Map<string, string[]>();
  for (const [file, deps] of graph) {
    const owner = feature(file);
    if (!owner) continue;
    features.set(owner, [
      ...new Set([
        ...(features.get(owner) ?? []),
        ...deps.map(feature).filter((dep): dep is string => !!dep && dep !== owner),
      ]),
    ]);
  }
  assertAcyclic(features);
});

test("lazy-loaded C4 diagram and design history boundaries stay free of static imports", () => {
  for (const file of [
    "src/modules/c4-editor/index.ts",
    "src/modules/c4-editor/ui/C4Architect.tsx",
    "src/modules/c4-editor/hooks/useC4Editor.ts",
    "src/modules/c4-editor/model/flowElements.ts",
    "pages/layout.tsx",
  ]) {
    const content = readFileSync(file, "utf8");
    assert.notMatch(
      content,
      /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["'](?:\.\/C4Diagram|\.\.\/ui\/C4Diagram|@xyflow\/react)["']/,
      `${file} must not statically import C4Diagram or runtime @xyflow/react`,
    );
    assert.notMatch(
      content,
      /(?:^|\n)\s*import\s+["']@xyflow\/react\/dist\/style\.css["']/,
      `${file} must not eagerly import @xyflow/react CSS`,
    );
  }
  const workspaceUi = readFileSync("src/modules/workspace/ui/ProjectWorkspace.tsx", "utf8");
  assert.notMatch(
    workspaceUi,
    /(?:^|\n)\s*import\s+(?!type\b)[^;]*?from\s+["']\.\/(?:DesignHistory|CommitAnalysis)["']/,
    "ProjectWorkspace.tsx must load DesignHistory and CommitAnalysis lazily via React.lazy",
  );
});

test("app font entrypoint imports only variable woff2 packages and avoids static fontsource weights", () => {
  const fontsCss = readFileSync("src/app/styles/fonts.css", "utf8");
  const tokensCss = readFileSync("src/app/styles/tokens.css", "utf8");
  const baseCss = readFileSync("src/app/styles/base.css", "utf8");

  assert.notMatch(fontsCss, /@fontsource\//);
  for (const pkg of [
    "@fontsource-variable/inter",
    "@fontsource-variable/jetbrains-mono",
    "@fontsource-variable/noto-sans-tc",
  ]) {
    assert.ok(fontsCss.includes(`"${pkg}"`), `fonts.css must import ${pkg}`);
  }
  assert.match(tokensCss, /--font-sans:\s*"Inter Variable",\s*"Noto Sans TC Variable"/);
  assert.match(tokensCss, /--font-mono:\s*\n?\s*"JetBrains Mono Variable"/);
  assert.match(baseCss, /font-family:\s*var\(--font-sans\);/);
  assert.match(baseCss, /font-family:\s*var\(--font-mono\);/);
});

test("workspace server code and its model entry point stay independent of the workspace UI", () => {
  const model = "src/modules/workspace-model/";
  for (const [file, dependencies] of graph) {
    if (file.startsWith("server/workspaces/")) {
      assert.ok(
        dependencies.every((dep) => !dep.startsWith("src/modules/workspace/")),
        file,
      );
    }
  }
  const seen = new Set<string>();
  function verify(file: string) {
    if (seen.has(file)) return;
    seen.add(file);
    for (const dep of graph.get(file) ?? []) {
      assert.ok(
        dep.startsWith(model) ||
          dep.startsWith("src/modules/c4-model/") ||
          dep.startsWith("src/shared/"),
        file + " -> " + dep,
      );
      verify(dep);
    }
  }
  verify(model + "index.ts");
});

test("workspace shell keeps root scrollbar width consistent with custom webkit scrollbars", () => {
  const componentsCss = readFileSync("src/app/styles/components.css", "utf8");
  const scrollbarsCss = readFileSync("src/app/styles/scrollbars.css", "utf8");

  assert.match(componentsCss, /\.ui-workspace-shell\s*\{[^}]*@apply\s+w-\[80%\]\s+mx-auto\b/);
  assert.match(
    componentsCss,
    /:root:has\(\.ui-workspace-shell\)\s*\{\s*scrollbar-gutter:\s*stable;/,
  );
  assert.match(
    componentsCss,
    /@supports\s+selector\(::-webkit-scrollbar\)\s*\{\s*:root:has\(\.ui-workspace-shell\)\s*\{[^}]*overflow-y:\s*scroll;[^}]*scrollbar-gutter:\s*auto;/,
  );
  assert.match(scrollbarsCss, /::-webkit-scrollbar\s*\{[^}]*width:\s*8px;/);
  assert.match(
    scrollbarsCss,
    /::-webkit-scrollbar-track\s*\{[^}]*background:\s*var\(--bg-canvas\);/,
  );
});
