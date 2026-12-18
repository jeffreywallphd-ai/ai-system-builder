import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import type { DesktopPageKey } from "../../../../apps/desktop/src/renderer/routes/desktopPages";
import type { ThinClientPageKey } from "../../../../apps/thin-client/src/routes/thinClientPages";

type Reader = (file: string) => Buffer;
interface SourceReader {
  repositoryReader(root: string): Reader;
  literalInventory(file: string, raw: Buffer, declaration: string, property: string | null): string[];
  sourceFacts(file: string, raw: Buffer): { sha256: string };
}
const sources = import(pathToFileURL(path.resolve("dev-tools/helpers/ui_coverage_census.mjs")).href) as Promise<SourceReader>;
const planPath = "docs/operations/ui-redesign-plan.json";
const accessPath = "docs/operations/ui-redesign-access.json";
const discoveryPath = "docs/operations/ui-redesign-discovery-census.json";
const censusPath = "docs/operations/comprehensive-ui-automation-current-census.json";
const coveragePath = "docs/operations/comprehensive-ui-automation-coverage.json";
const hostDir = "dev-tools/scripts/qualification/visual-composer/e2e";
const roots = ["apps/desktop/src/renderer", "apps/thin-client/src", "modules/ui/shared"];

type Route = { owner: string; entry: string; always: string[]; workspace: string[]; pages: Record<string, string> };
type Owner = { source: string; hosts: string[]; groups: string[]; summary: Record<string, number> };
type Family = { scenarios: string[]; additional: string[]; checks: string; recovery: string };
type RoleInventory = { source: string; declaration: string; choices: string[] };
interface Access {
  schemaVersion: number; roadmap: string; plan: string;
  commands: { group: string; hosts: string[]; source: string; actions: string }[];
  authority: { organization: RoleInventory; workspaceMetadata: RoleInventory; decision: string };
  navigation: { Desktop: Route; Managed: Route };
  switchChecks: string[];
  updatedReferences: { source: string; scope: string }[];
  families: Record<string, Family>;
  owners: Owner[];
}
type Inventory = {
  scenarios: { scenarioId: string; hosts: string[]; behaviorRows: number; plannedTasks: string[]; sourceRefs: string[] }[];
  additionalChecks: { name: string; plannedTasks: string[]; sourceAndTestRefs?: string[] }[];
  literalGroups: { source: string; declaration: string; property: string | null; values: string[] }[];
  illustrativeViews: { key: string; plannedTasks: string[] }[];
  discoveryDrift: { earlierSourceFiles: number; changedSourceDigests: string[]; addedHostSpecs: string[] };
};
type Plan = { inventory: Inventory; taskOutlines: { tasks: { taskId: string }[] }[] };
type Previous = {
  scenarios: {
    id: string; hosts: string[]; host_definitions: string[];
    behavior_links: { behavior_index: number; assertion_sources: string[] }[];
  }[];
  sources: { path: string; facts: { sha256: string } }[];
  host_spec_files: string[];
};

async function load() {
  const api = await sources;
  const read = api.repositoryReader(process.cwd());
  const plan = JSON.parse(read(planPath).toString("utf8")) as Plan;
  const access = JSON.parse(read(accessPath).toString("utf8")) as Access;
  assert.equal(access.schemaVersion, 1);
  assert.equal(access.roadmap, "ui-redesign");
  assert.equal(access.plan, planPath);
  return { read, api, plan, access };
}

function verifyRouteOwners(route: Route, read: Reader, desktop: boolean) {
  const tree = ts.createSourceFile(route.entry, read(route.entry).toString("utf8"), ts.ScriptTarget.Latest, true);
  const pages: Record<string, string> = {};
  const registry: string[] = [];
  const imports = new Map<string, string>();
  function walk(node: ts.Node) {
    if (desktop && ts.isPropertyAssignment(node)) {
      const key = node.name.getText(tree).replaceAll('"', "");
      const call = node.initializer;
      if (ts.isCallExpression(call) && call.expression.getText(tree) === "lazyDesktopPage") {
        const [target, loader] = call.arguments;
        assert.ok(ts.isStringLiteral(target) && target.text === key);
        assert.ok(["loaders." + key, 'loaders["' + key + '"]'].includes(loader.getText(tree)));
        registry.push(key);
      }
      const parent = node.parent.parent;
      if (ts.isCallExpression(parent) && parent.expression.getText(tree) === "createLazyDesktopPageRegistry") {
        assert.ok(ts.isArrowFunction(call) && ts.isBlock(call.body));
        const [load, result] = call.body.statements;
        assert.ok(ts.isVariableStatement(load) && ts.isReturnStatement(result));
        const binding = load.declarationList.declarations[0];
        const init = binding.initializer;
        assert.ok(init && ts.isAwaitExpression(init) && ts.isCallExpression(init.expression));
        assert.equal(init.expression.expression.kind, ts.SyntaxKind.ImportKeyword);
        const file = init.expression.arguments[0];
        assert.ok(ts.isStringLiteral(file));
        const page = route.pages[key];
        assert.equal(file.text, "../pages/" + page);
        assert.ok(result.expression && ts.isObjectLiteralExpression(result.expression));
        const field = result.expression.properties[0];
        assert.ok(ts.isPropertyAssignment(field) && field.name.getText(tree) === "default");
        assert.equal(field.initializer.getText(tree), binding.name.getText(tree) + "." + page);
        assert.ok(!Object.hasOwn(pages, key));
        pages[key] = page;
      }
    }
    if (!desktop && ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const names = node.importClause?.namedBindings;
      if (names && ts.isNamedImports(names) && !node.importClause?.isTypeOnly) {
        for (const item of names.elements) {
          if (!item.isTypeOnly && !item.propertyName) imports.set(item.name.text, node.moduleSpecifier.text);
        }
      }
    }
    if (!desktop && ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) {
      const key = node.expression.text;
      const statement = node.statements[0];
      assert.ok(ts.isReturnStatement(statement) && statement.expression);
      const jsx = ts.isParenthesizedExpression(statement.expression) ? statement.expression.expression : statement.expression;
      assert.ok(ts.isJsxSelfClosingElement(jsx));
      const page = jsx.tagName.getText(tree);
      assert.equal(imports.get(page), "./pages/" + page);
      assert.ok(!Object.hasOwn(pages, key));
      pages[key] = page;
    }
    ts.forEachChild(node, walk);
  }
  walk(tree);
  if (desktop) assert.deepEqual(registry.sort(), Object.keys(route.pages).sort());
  assert.deepEqual(pages, route.pages);
}

test("the access map accounts for both real route sets and all literal inventories", async () => {
  const { api, read, plan, access } = await load();
  assert.equal(plan.inventory.literalGroups.length, 16);
  for (const group of plan.inventory.literalGroups) {
    assert.deepEqual(api.literalInventory(group.source, read(group.source), group.declaration, group.property), group.values);
  }
  const { organization, workspaceMetadata, decision } = access.authority;
  for (const { source, declaration, choices } of [organization, workspaceMetadata]) {
    assert.deepEqual(api.literalInventory(source, read(source), declaration, null), choices);
  }
  assert.ok(read(decision).length);
  const desktop = await import("../../../../apps/desktop/src/renderer/routes/desktopPages");
  const managed = await import("../../../../apps/thin-client/src/routes/thinClientPages");
  const routes = [
    [access.navigation.Desktop, "DesktopPageKey", 8, (key: string) => desktop.desktopPageRequiresWorkspace(key as DesktopPageKey)],
    [access.navigation.Managed, "ThinClientPageKey", 9, (key: string) => managed.thinClientPageRequiresWorkspace(key as ThinClientPageKey)],
  ] as const;
  for (const [route, declaration, count, needsWorkspace] of routes) {
    const keys = api.literalInventory(route.owner, read(route.owner), declaration, null);
    assert.equal(keys.length, count);
    assert.deepEqual(keys.filter(k => needsWorkspace(k)), route.workspace);
    assert.deepEqual(keys.filter(k => !needsWorkspace(k)), route.always);
    assert.deepEqual(Object.keys(route.pages).sort(), [...keys].sort());
    verifyRouteOwners(route, read, declaration === "DesktopPageKey");
  }
  for (const page of managed.thinClientPageDefinitions) assert.equal(managed.resolveThinClientPage(page.path), page.key);
  assert.equal(managed.resolveThinClientPage("/asset-authoring"), "assets");
  assert.equal(managed.resolveThinClientPage("/missing"), "home");
});

test("current actions reference known planned tasks, relevant checks and every example", async () => {
  const { read, plan, access } = await load();
  const { scenarios, additionalChecks, illustrativeViews } = plan.inventory;
  const tasks = new Set(plan.taskOutlines.flatMap(i => i.tasks.map(t => t.taskId)));
  const families = Object.values(access.families);
  assert.equal(illustrativeViews.length, 45);
  assert.equal(new Set(illustrativeViews.map(r => r.key)).size, 45);
  for (const row of [...illustrativeViews, ...additionalChecks, ...scenarios]) {
    for (const id of row.plannedTasks) assert.ok(tasks.has(id), id);
  }
  for (const command of access.commands) {
    assert.ok(Object.hasOwn(access.families, command.group));
    assert.ok(command.actions && read(command.source).length);
    assert.ok(command.hosts.length && command.hosts.every(host => Object.hasOwn(access.navigation, host)));
  }
  const inScope = scenarios.filter(s => s.scenarioId !== "contributor-review-site");
  for (const id of [...access.switchChecks, ...inScope.flatMap(s => s.sourceRefs),
    ...additionalChecks.flatMap(s => s.sourceAndTestRefs ?? [])]) {
    if (id === "AGENTS.md") assert.ok(lstatSync("AGENTS.md").isFile());
    else if (id === "modules/application/use-cases/ingestion-acquisition") assert.ok(read(id + "/index.ts").length);
    else assert.ok(read(id).length, id);
  }
  assert.deepEqual(new Set(families.flatMap(f => f.scenarios)), new Set(inScope.map(s => s.scenarioId)));
  assert.deepEqual(new Set(families.flatMap(f => f.additional)), new Set(additionalChecks.map(s => s.name)));
  for (const family of families) assert.ok(family.checks && family.recovery);
});

const excludedView = /\/(?:ArtifactUploadForm|ArtifactScrapeForm|AssetStudioManager|LanPairingForm|SystemRunWorkflow|UserLibraryFeature|EffectiveAssetProjectionsFeature)\.tsx$/;
const unroutedCalls = new Set([
  "ArtifactUploadForm", "ArtifactScrapeForm", "AssetStudioManager", "LanPairingForm",
  "SystemRunWorkflow", "EffectiveAssetProjectionsPage", "UserLibraryPage",
]);
const control = /^(?:button|input|textarea|select|a|summary|details|form|dialog|[A-Z].*(?:Button|Control|Dialog|Menu|Tab|Input|Field|Form|Toolbar|Editor|Picker|Selector|Switcher|Status|Tabs|Modal|Actions|Toggle|Combobox|Action|Link|LinkButton|Panel|Bridge))$/;
function controlSignature(node: ts.JsxOpeningElement | ts.JsxSelfClosingElement, tree: ts.SourceFile) {
  const tag = node.tagName.getText(tree);
  const props = node.attributes.properties.filter(ts.isJsxAttribute);
  const names = props.map(p => p.name.getText(tree));
  const literal = (name: string) => {
    const value = props.find(p => p.name.getText(tree) === name)?.initializer;
    return value && ts.isStringLiteral(value) && /^[a-z][a-z0-9-]{0,32}$/.test(value.text) ? value.text : undefined;
  };
  const handlers = props.filter(p => /^on[A-Z]/.test(p.name.getText(tree))).map(p => {
    const callback = p.initializer && ts.isJsxExpression(p.initializer) ? p.initializer.expression : undefined;
    const body = callback && ts.isArrowFunction(callback) ? callback.body : callback;
    const action = body && (ts.isAwaitExpression(body) || ts.isVoidExpression(body)) ? body.expression : body;
    const task = action && ts.isCallExpression(action) ? action.expression : action;
    const identifier = task && (ts.isIdentifier(task) || ts.isPropertyAccessExpression(task)) ? task.getText(tree) : "";
    return p.name.getText(tree) + (/^[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*$/.test(identifier) ? "=" + identifier : "");
  });
  const role = literal("role");
  const type = ["button", "input"].includes(tag) ? literal("type") : undefined;
  const semanticRole = role && /^(button|menu|status|alert|combobox|tab|tree|dialog|switch|listbox|toolbar|group)/.test(role);
  const status = names.includes("aria-live") || props.some(p => p.name.getText(tree) === "className" && /\bui-(?:status|alert|feedback)\b/.test(p.initializer?.getText(tree) ?? ""));
  if (!control.test(tag) && !handlers.length && !semanticRole && !status) return;
  const scope = names.filter(name => /^(?:disabled|hidden|inert|readOnly|required|href|aria-(?:disabled|busy|expanded|pressed|current|selected|invalid|describedby|haspopup|live))$/.test(name));
  const attributes = [...handlers, ...scope].sort();
  const parent = ts.findAncestor(node, n =>
    (ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n) || ts.isMethodDeclaration(n))
    && !!n.name && ts.isIdentifier(n.name) && /^[A-Z]/.test(n.name.text));
  const prefix = parent && (ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent) || ts.isMethodDeclaration(parent))
    ? parent.name?.getText(tree) + "." : "";
  return prefix + tag + (status ? "[feedback]" : "") + (type ? "[type=" + type + "]" : "") + (role ? "[role=" + role + "]" : "") + (attributes.length ? "(" + attributes.join(",") + ")" : "");
}

// Each declaration belongs to its original source even where a list renders it many times.
function summary(name: string, read: Reader) {
  const tree = ts.createSourceFile(name, read(name).toString("utf8"), ts.ScriptTarget.Latest, true);
  const counts = new Map<string, number>();
  function walk(n: ts.Node) {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText(tree);
      assert.ok(!unroutedCalls.has(tag), name + " mounts " + tag);
      if (name.startsWith("apps/thin-client/")) assert.notEqual(tag, "CollapsiblePanel", name);
      const signature = controlSignature(n, tree);
      if (signature) counts.set(signature, (counts.get(signature) ?? 0) + 1);
    }
    ts.forEachChild(n, walk);
  }
  walk(tree);
  return Object.fromEntries(counts);
}

function rendererFiles(root: string) {
  const candidates: string[] = [];
  const folders = [root];
  let total = 0;
  while (folders.length) {
    const folder = folders.pop()!;
    assert.ok(lstatSync(folder).isDirectory());
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      assert.ok(++total <= 4000 && !item.isSymbolicLink());
      const file = folder + "/" + item.name;
      if (item.isDirectory() && !["__tests__", "tests", "fixtures", "__fixtures__", "stories"].includes(item.name)) {
        folders.push(file);
      } else if (item.isFile() && /\.tsx?$/.test(file) && !/\.(?:spec|test|stories)\./.test(file)) {
        candidates.push(file);
      }
    }
  }
  assert.ok(candidates.length <= 800);
  return candidates;
}

// Resolve only inspected local source. Ignore type use, unused imports and barrel re-exports.
// Value reachability is a structural witness, not a runtime assertion about visibility or permission.
function hostOwners(files: string[], read: Reader, access: Access) {
  const name = (id: string) => path.posix.normalize(id).replace(/^\//, "");
  const inputs = new Map(files.map(file => [file, read(file).toString("utf8")]));
  const options: ts.CompilerOptions = {
    jsx: ts.JsxEmit.ReactJSX, moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.Latest, types: [], noLib: true,
  };
  const program = ts.createProgram(files, options, {
    getCurrentDirectory: () => "/", getCanonicalFileName: name, getNewLine: () => "\n",
    useCaseSensitiveFileNames: () => true, getDefaultLibFileName: () => "", writeFile: () => assert.fail(),
    fileExists: file => inputs.has(name(file)), readFile: file => inputs.get(name(file)),
    getSourceFile(file, target) {
      const input = inputs.get(name(file));
      return input === undefined ? undefined : ts.createSourceFile(file, input, target, true);
    },
  });
  const checker = program.getTypeChecker();
  const refs = new Map<string, Set<string>>();
  for (const tree of program.getSourceFiles()) {
    const links = new Set<string>();
    refs.set(name(tree.fileName), links);
    function visit(node: ts.Node) {
      if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const value = checker.getSymbolAtLocation(node.arguments[0])?.valueDeclaration;
        if (value) links.add(name(value.getSourceFile().fileName));
      }
      if (ts.isIdentifier(node)) {
        const symbol = checker.getSymbolAtLocation(node);
        if (symbol && (symbol.flags & ts.SymbolFlags.Alias)) {
          const value = checker.getAliasedSymbol(symbol).valueDeclaration;
          if (value) links.add(name(value.getSourceFile().fileName));
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  return Object.entries(access.navigation).map(([host, route]) => {
    const used = new Set<string>();
    const root = host === "Desktop" ? roots[0] : roots[1];
    function follow(file: string) {
      assert.ok(refs.has(file), file);
      if (used.has(file)) return;
      used.add(file);
      for (const target of refs.get(file)!) follow(target);
    }
    follow(root + "/App.tsx");
    for (const page of Object.values(route.pages)) follow(root + "/pages/" + page + ".tsx");
    return { host, used };
  });
}

test("control declarations have owner, host scope and access checks or an explicit exclusion", async () => {
  const { read, access } = await load();
  const recorded = new Map(access.owners.map(owner => [owner.source, owner]));
  assert.equal(recorded.size, access.owners.length);
  const files = roots.flatMap(rendererFiles);
  const links = hostOwners(files, read, access);
  const hostsFor = (name: string) => links.filter(row => row.used.has(name)).map(row => row.host);
  assert.equal(new Set(access.commands.map(command => command.source)).size, 13);
  for (const command of access.commands) assert.deepEqual(command.hosts, hostsFor(command.source), command.source);
  for (const name of files.filter(file => file.endsWith(".tsx"))) {
    const actual = summary(name, read);
    if (!Object.keys(actual).length) continue;
    const owner = recorded.get(name);
    assert.ok(owner, name);
    assert.deepEqual(actual, owner.summary, name);
    assert.ok(owner.groups.length && owner.groups.every(key => Object.hasOwn(access.families, key)), name);
    const excluded = excludedView.test(name) || name === "apps/thin-client/src/components/ui/CollapsiblePanel.tsx";
    assert.equal(owner.groups.includes("unmounted"), excluded, name);
    const expectedHosts = hostsFor(name);
    assert.equal(expectedHosts.length === 0, excluded, name);
    assert.deepEqual(owner.hosts, expectedHosts, name);
    recorded.delete(name);
  }
  assert.deepEqual([...recorded.keys()], []);
});

// The redesign plan was published at c14d8282c90afc00a7213047c3d9490edcfee830.
// Verify its immutable census separately from the independently refreshed one.
function publishedCensus(raw: Buffer): Previous {
  // The original single-line JSON has one final LF. A checkout can make it CRLF.
  const bytes = raw.subarray(-2).equals(Buffer.from("\r\n"))
    ? Buffer.concat([raw.subarray(0, -2), Buffer.from("\n")])
    : raw;
  assert.equal(bytes.length, 411_263);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),
    "b659d65da827f31445859207f8fab9b2e54d51d873a2adb0abde75bc0d60b5c9");
  return JSON.parse(bytes.toString("utf8")) as Previous;
}

test("the discovery comparison rejects truncated and substituted census bytes", () => {
  assert.throws(() => publishedCensus(Buffer.alloc(0)), assert.AssertionError);
  assert.throws(() => publishedCensus(Buffer.alloc(411_263)), assert.AssertionError);
});

test("all 39 original scenarios remain linked, with changed assertions and additional host specs flagged", async () => {
  const { api, read, plan, access } = await load();
  const history = publishedCensus(read(discoveryPath));
  const current = JSON.parse(read(censusPath).toString("utf8")) as Previous;
  const ledger = JSON.parse(read(coveragePath).toString("utf8")) as { scenarios: { id: string; required_behavior: string[] }[] };
  const hostSpecs = readdirSync(hostDir).filter(file => file.endsWith(".e2e.spec.ts")).map(file => hostDir + "/" + file);
  const changed: string[] = [];
  const sources = new Set<string>();
  for (const source of history.sources) {
    assert.ok(!sources.has(source.path));
    sources.add(source.path);
    if (api.sourceFacts(source.path, read(source.path)).sha256 !== source.facts.sha256) changed.push(source.path);
  }
  assert.deepEqual(changed.sort(), [...plan.inventory.discoveryDrift.changedSourceDigests, ...access.updatedReferences.map(row => row.source)].sort());
  assert.deepEqual(hostSpecs.sort(), [...history.host_spec_files, ...plan.inventory.discoveryDrift.addedHostSpecs].sort());
  assert.equal(sources.size, plan.inventory.discoveryDrift.earlierSourceFiles);
  assert.deepEqual(current.host_spec_files.slice().sort(), hostSpecs);
  assert.deepEqual(current.sources.map(s => s.path).sort(), [...sources, ...plan.inventory.discoveryDrift.addedHostSpecs].sort());
  const owners = ({ id, hosts, host_definitions, behavior_links }: Previous["scenarios"][number]) =>
    ({ id, hosts, host_definitions, behavior_links });
  assert.deepEqual(current.scenarios.map(owners), history.scenarios.map(owners));
  const ids = plan.inventory.scenarios.map(s => s.scenarioId);
  assert.equal(ids.length, 39);
  assert.equal(new Set(ids).size, 39);
  assert.deepEqual(ids, history.scenarios.map(s => s.id));
  assert.deepEqual(ids, ledger.scenarios.map(s => s.id));
  let total = 0;
  history.scenarios.forEach((scenario, index) => {
    assert.deepEqual(scenario.hosts, plan.inventory.scenarios[index].hosts);
    const expected = ledger.scenarios[index].required_behavior;
    assert.equal(expected.length, plan.inventory.scenarios[index].behaviorRows);
    assert.equal(expected.length, scenario.behavior_links.length);
    assert.ok(scenario.host_definitions.length && scenario.host_definitions.every(file => hostSpecs.includes(file)));
    expected.forEach((_, position) => {
      const link = scenario.behavior_links.find(item => item.behavior_index === position);
      assert.ok(link?.assertion_sources.length && link.assertion_sources.every(file => sources.has(file)));
      total++;
    });
  });
  assert.equal(total, 131);
});
