import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { createControlPlaneTestEnvironment } from "./control-plane-test-environment.mjs";

test("contributor control plane passes focused behavioral qualification", () => {
  const temporary = path.resolve(".local-codex/t");
  mkdirSync(temporary, { recursive: true });
  const python = process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3");
  const result = spawnSync(python, ["-B", "dev-tools/helpers/run_control_plane_tests.py"], { windowsHide: true,
    encoding: "utf8", env: createControlPlaneTestEnvironment(process.env, temporary), timeout: 1500000,
  });
  assert.equal(result.status, 0, `Contributor qualification failed.\n${result.stdout}\n${result.stderr}`);
});

const pause = () => new Promise(resolve => setImmediate(resolve));

test("review polling uses one sixty-second timer and manual refresh remains immediate", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), {runScripts: "outside-only", url: "http://127.0.0.1:8766"});
  const {window} = dom, timers = [];
  let requests = 0, finish;
  window.setInterval = (callback, delay) => {timers.push({callback, delay}); return 1;};
  window.fetch = () => {requests++; return new Promise(resolve => {finish = resolve;});};
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    assert.equal(requests, 1);
    assert.deepEqual(timers.map(timer => timer.delay), [60_000]);
    window.document.querySelector("#refresh").click();
    finish({ok: false}); await pause(); await pause();
    assert.equal(requests, 2, "A manual request must not wait for the next automatic interval.");
    finish({ok: false}); await pause();
    assert.equal(requests, 2, "No retry loop may multiply refreshes after a failure.");
  } finally {window.close();}
});
test("fixed stories group exact tasks without parent qualification and reject corrupt ownership on refresh", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const chunks = ["first", "second"].map((id, index) => ({ id, chunk_number: index + 1, title: `${id} task`,
    outcome: index ? "<img src=x onerror=alert(1)>" : "A bounded local outcome", status: index ? "planned" : "completed",
    story_id: "stable", criteria_ids: ["host-check"], is_next: Boolean(index), work_support: { status: index ? "not-recorded" : "legacy-record" } }));
  let response = { schema_version: "development-review-v1", source_digest: "story-one", repository_id: "story-fixture",
    roadmaps: [{ id: "owner", title: "Useful roadmap", objective: "A stable outcome", status: "executing", evidence_policy: "control-plane-v1", current_increment: "one",
      increments: [{ id: "one", number: 1, title: "Useful increment", objective: "Deliver the approved stories", status: "implementing",
        chunks_complete: 1, chunks_planned: 2, chunks, story_tracking_digest: "a".repeat(64),
        stories: [{ id: "stable", title: "Fixed story", outcome: "Keep its original outcome", task_ids: ["first", "second"], tasks_complete: 1, tasks_planned: 2 },
          { id: "empty", title: "Future story", outcome: "Keep another fixed outcome", task_ids: [], tasks_complete: 0, tasks_planned: 0 }],
        criteria: [{ id: "host-check", description: "Actual host still needs qualification", outcome: "pending", qualification: "controlled-environment" }] }] }],
    work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.equal(window.document.querySelectorAll(".story").length, 2);
    assert.equal(window.document.querySelectorAll(".story .work-chunk").length, 2);
    assert.match(window.document.querySelector(".story summary").textContent, /Fixed story · 1 \/ 2 tasks/);
    assert.match(window.document.querySelector(".increment").textContent, /0 \/ 2 stories have all planned tasks recorded complete/);
    assert.match(window.document.querySelector(".increment").textContent, /0 \/ 1 criteria passed/);
    assert.equal(window.document.querySelectorAll("img").length, 0);
    window.document.querySelector(".story summary").click(); await pause();
    assert.equal(window.document.querySelector(".story").open, true);
    response.source_digest = "story-two"; response.roadmaps[0].increments[0].chunks[1].title = "Expanded task detail";
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(window.document.querySelector(".story").open, true);
    assert.match(window.document.querySelector(".story").textContent, /Expanded task detail/);
    for (const mutate of [i => { i.stories[0].task_ids.push("first"); }, i => { i.chunks[0].story_id = "empty"; },
      i => { i.stories[0].tasks_complete = 2; }, i => { i.stories[0].task_ids = ["foreign"]; }, i => { i.stories = null; }]) {
      const invalid = structuredClone(response); mutate(invalid.roadmaps[0].increments[0]); invalid.source_digest = "corrupt-story";
      window.fetch = async () => ({ ok: true, json: async () => invalid });
      window.document.querySelector("#refresh").click(); await pause();
      assert.equal(window.document.querySelector("#connection").textContent, "Connection interrupted");
      assert.match(window.document.querySelector(".story").textContent, /Expanded task detail/);
      assert.equal(window.document.querySelectorAll("img").length, 0);
    }
  } finally { window.close(); }
});
const dashboardRollup = (measured = {}, estimated = {}) => ({
  measured: { input_tokens: null, output_tokens: null, cached_input_tokens: null, reasoning_output_tokens: null, ...measured },
  estimated: { input_tokens: null, output_tokens: null, cached_input_tokens: null, reasoning_output_tokens: null, ...estimated },
  intervals: 1, coarse_intervals: 0, unavailable_fields: { input_tokens: 0, output_tokens: 0, cached_input_tokens: 0, reasoning_output_tokens: 0 },
  purpose_attribution: { declared: 1, inferred: 0, unavailable: 0 }, provenance: ["host-reported"],
});
function dashboardFixture() {
  const parent = dashboardRollup({ input_tokens: 100, output_tokens: 20, cached_input_tokens: 30, reasoning_output_tokens: 5 }, { output_tokens: 0 });
  const child = dashboardRollup(); child.purpose_attribution = { declared: 0, inferred: 1, unavailable: 0 };
  const own = structuredClone(parent); own.intervals = 3; own.purpose_attribution = { declared: 2, inferred: 1, unavailable: 0 };
  own.unavailable_fields = { input_tokens: 2, output_tokens: 1, cached_input_tokens: 2, reasoning_output_tokens: 2 };
  return { status: "enabled", coverage: "partial-or-unavailable", last_updated: "2026-11-24T12:00:00Z", known_own_subtotal: own,
    agents_observed: 2, agents_shown: 2, missing_reported_parents: 0, warnings: ["coverage-of-unreported-agents-and-intervals-unknown"],
    agents: [{ alias: "agent-0123456789ab", parent_alias: null, role: "parent", role_basis: "reported-parent-links", own_usage: parent },
      { alias: "agent-abcdef012345", parent_alias: "agent-0123456789ab", role: "child", role_basis: "reported-parent-links", own_usage: child }],
    purpose: { implementation: parent, review: child }, unaggregated_scopes: { "includes-descendants": dashboardRollup(), unknown: dashboardRollup() },
    storage: { bytes: 3456, maximum_bytes: 4194304, stream_cursors: 2, maximum_stream_cursors: 4096, recent_detail: 3, recent_detail_compacted: 0 },
    trends: { daily: [{ period: "2026-11-24", usage: own }], weekly: [{ period: "2026-11-23", usage: own }], quarterly: [{ period: "2026-Q4", usage: own }] } };
}

function scopedReportFixture(input = 100) {
  const pair = (amount = null, milliseconds = null) => {
    const count = amount === null ? 0 : 1;
    const tokens = dashboardRollup(amount === null ? {} : { input_tokens: amount, output_tokens: 20, cached_input_tokens: 10, reasoning_output_tokens: 5 });
    tokens.intervals = count; tokens.purpose_attribution = { declared: count, inferred: 0, unavailable: 0 };
    tokens.phase_attribution = { declared: count, inferred: 0, unavailable: 0 }; tokens.provenance = count ? ["host-reported"] : [];
    return { tokens, time: { measured_ms: null, estimated_ms: milliseconds, intervals: count, unavailable_intervals: 0,
      coarse_intervals: 0, attribution: { declared: count, inferred: 0, unavailable: 0 } } };
  };
  const phases = Object.fromEntries(["pre_review", "review_fixes", "post_review_other", "mixed", "unknown", "legacy_unknown"].map(phase => [phase, pair()]));
  phases.pre_review = pair(input, 800); phases.review_fixes = pair(40, 200);
  const combined = pair(input + 40, 1000); combined.tokens.measured.output_tokens = 40; combined.tokens.intervals = 2;
  combined.tokens.measured.cached_input_tokens = 20; combined.tokens.measured.reasoning_output_tokens = 10;
  combined.tokens.purpose_attribution.declared = combined.tokens.phase_attribution.declared = 2;
  combined.time.intervals = combined.time.attribution.declared = 2;
  return { schema_version: "planning-scope-report-v1", status: "recorded", coverage: "partial-or-unavailable", phases,
    all_purposes: combined, direct_scope: structuredClone(combined), trends: Object.fromEntries([["daily", "2026-11-24"],
      ["weekly", "2026-11-23"], ["quarterly", "2026-Q4"]].map(([name, period]) => [name, [{ period, implementation: structuredClone(phases.pre_review), review_fixes: structuredClone(phases.review_fixes) }]])) };
}

test("Roadmaps scoped effort stays small, separates review fixes and preserves disclosures and navigation on optional corruption", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom; let requests = 0, timers = 0;
  const report = scopedReportFixture();
  let response = { schema_version: "development-review-v1", repository_id: "scoped-fixture", source_digest: "scoped-one",
    planning_metrics: { schema_version: "planning-metrics-summary-v1", status: "enabled", coverage: "partial-or-unavailable", time_unit: "agent-effort-ms", live_activity_capture: false,
      repository_unattributed: structuredClone(report.phases.unknown), all_scoped_usage: structuredClone(report.all_purposes) },
    roadmaps: [{ id: "owner", title: "Useful roadmap", status: "executing", current_increment: "one", scoped_metrics: structuredClone(report), increments: [{ id: "one", number: 1,
      title: "Useful increment", objective: "Keep approved outcomes", status: "implementing", scoped_metrics: structuredClone(report), chunks_complete: 0, chunks_planned: 1, story_tracking_digest: "a".repeat(64),
      chunks: [{ id: "first", chunk_number: 1, title: "Useful task", outcome: "Original task", status: "planned", story_id: "fixed", criteria_ids: ["host"], is_next: true }],
      stories: [{ id: "fixed", title: "Fixed story", outcome: "A useful outcome", task_ids: ["first"], tasks_complete: 0, tasks_planned: 1, scoped_metrics: structuredClone(report) }],
      criteria: [{ id: "host", description: "Actual host remains pending", qualification: "controlled-environment", outcome: "pending" }] }] }], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  response.roadmaps[0].scoped_metrics.direct_scope = structuredClone(report.phases.unknown);
  response.roadmaps[0].increments[0].scoped_metrics.direct_scope = structuredClone(report.phases.unknown);
  window.fetch = async () => { requests++; return { ok: true, json: async () => structuredClone(response) }; }; window.setInterval = () => { timers++; return 1; };
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    const headline = window.document.querySelector(".card > .scoped-metrics");
    assert.match(headline.textContent, /Implementation tokens \(input \/ output\): 100 \/ 20 measured/);
    assert.match(headline.textContent, /0m 0.8s estimated/);
    assert.match(headline.textContent, /Post-review implementation fixes/);
    assert.equal(window.document.querySelectorAll(".planning-unassigned").length, 1);
    assert.match(window.document.querySelector(".increment").textContent, /0 \/ 1 criteria passed/);
    headline.querySelector("summary").click(); await pause(); assert.equal(headline.querySelector("details").open, true);
    window.document.querySelector("#theme-toggle").click(); assert.equal(window.document.documentElement.dataset.theme, "light");
    response.source_digest = "scoped-two";
    const next = scopedReportFixture(150), parent = response.roadmaps[0], increment = parent.increments[0];
    parent.scoped_metrics = structuredClone(next); increment.scoped_metrics = structuredClone(next); increment.stories[0].scoped_metrics = structuredClone(next);
    parent.scoped_metrics.direct_scope = structuredClone(next.phases.unknown); increment.scoped_metrics.direct_scope = structuredClone(next.phases.unknown);
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(window.document.querySelector(".card > .scoped-metrics details").open, true);
    assert.match(window.document.querySelector(".card > .scoped-metrics").textContent, /150 \/ 20 measured/);
    for (const corrupt of [value => { value.phases.pre_review.time.estimated_ms = -1; }, value => { value.phases.pre_review.tokens.measured.input_tokens = "<img src=x onerror=alert(1)>"; },
      value => { value.trends.daily = Array(8).fill(value.trends.daily[0]); }, value => { value.phases = null; }]) {
      response.source_digest += "-bad"; response.roadmaps[0].scoped_metrics = scopedReportFixture(); corrupt(response.roadmaps[0].scoped_metrics);
      window.document.querySelector("#refresh").click(); await pause();
      assert.equal(window.document.querySelector("#connection").textContent, "Live · JSON connected");
      assert.match(window.document.querySelector(".card > .scoped-metrics").textContent, /Unavailable/);
      assert.equal(window.document.querySelectorAll(".work-chunk").length, 1); assert.equal(window.document.querySelectorAll("img").length, 0);
    }
    response.source_digest += "-omitted"; response.planning_metrics = { status: "omitted", coverage: "unavailable" };
    response.diagnostics = [{ code: "projection.optional-metrics-omitted" }];
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(window.document.querySelector("#error").textContent, /Saved work and technical evidence remain unchanged/);
    assert.doesNotMatch(window.document.querySelector("#error").textContent, /Some records are unavailable/);
    assert.equal(timers, 1); assert.equal(requests, 7);
  } finally { window.close(); }
});
test("phase dashboard keeps implementation exclusive and filters all bounded periods and agents without new polling", async () => {
  const dom = new JSDOM(readFileSync('dev-tools/review-site/index.html', 'utf8'), { runScripts: 'outside-only', url: 'http://127.0.0.1:8766' });
  const { window } = dom; const value = dashboardFixture(); let requests = 0, timers = 0;
  const phaseKeys = ['pre_review', 'review_fixes', 'post_review_other', 'mixed', 'unknown', 'legacy_unknown'];
  const inputs = [30,20,10,5,15,20], outputs = [6,4,2,1,3,4], caches = [9,6,3,1,5,6], reasoning = [1,1,1,0,1,1];
  value.implementation_phases = Object.fromEntries(phaseKeys.map((key,index) => [key, { ...dashboardRollup({input_tokens:inputs[index],output_tokens:outputs[index],cached_input_tokens:caches[index],reasoning_output_tokens:reasoning[index]}, index === 0 ? {output_tokens:0} : {}), phase_attribution: {declared:index<3?1:0,inferred:0,unavailable:index<3?0:1} }]));
  value.agents[0].implementation_phases = structuredClone(value.implementation_phases);
  for (const rows of Object.values(value.trends)) for (const row of rows) row.implementation_phases = structuredClone(value.implementation_phases);
  const response = { schema_version:'development-review-v1', repository_id:'phases', source_digest:'first', roadmaps:[], work_items:[], evaluations:[], feedback:[], diagnostics:[], token_usage:value };
  window.fetch = async () => { requests++; return {ok:true,json:async()=>structuredClone(response)}; };
  window.setInterval = () => {timers++;return 1;};
  try {
    window.eval(readFileSync('dev-tools/review-site/app.js','utf8'));await pause();window.document.querySelector('[data-view="token_usage"]').click();await pause();
    const find = caption => [...window.document.querySelectorAll('table')].find(table=>table.caption?.textContent===caption);
    const phases = [...find('Implementation phase counts').querySelectorAll('tbody tr')];
    assert.deepEqual([...phases[0].children].slice(0,2).map(node=>node.textContent),['Implementation','30 / 6']);
    assert.match(phases[1].textContent,/Post-review implementation fixes20 \/ 4/);
    assert.match(phases[5].textContent,/Legacy implementation/);
    assert.ok(![...find('Own usage by purpose').querySelectorAll('tbody tr')].some(row=>row.children[0].textContent==='Implementation'));
    const previous = requests; const filter = window.document.querySelector('#usage-phase-filter');filter.value='review_fixes';filter.dispatchEvent(new window.Event('change'));
    for (const title of ['Daily','Weekly','Quarterly']) assert.deepEqual([...find(`${title} input and output`).querySelector('tbody tr').children].slice(1,3).map(node=>node.textContent),['20','4']);
    assert.match(find('Own usage by reported agent').textContent,/20 \/ 4/);
    assert.equal(requests,previous);assert.equal(timers,1);
    for (const corrupt of [v=>{v.implementation_phases.pre_review.measured.input_tokens=31;},v=>{v.implementation_phases.extra='<img src=x>';},v=>{v.implementation_phases.pre_review.phase_attribution.declared=Infinity;}]) {
      const saved=structuredClone(value);corrupt(value);response.source_digest+='x';window.document.querySelector('#refresh').click();await pause();
      assert.deepEqual([...window.document.querySelectorAll('#summary strong')].map(node=>node.textContent),Array(4).fill('Unavailable'));
      assert.equal(window.document.querySelectorAll('img').length,0);Object.assign(value,saved);
    }
    window.document.querySelector('[data-view="work_items"]').click();assert.equal(window.document.querySelector('#heading').textContent,'Work items');
  } finally {window.close();}
});
test("token dashboard navigates existing bounded pages and keeps statuses subsets roles and themes honest", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom; const urls = []; let timers = 0;
  const usage = dashboardFixture();
  window.fetch = async url => {
    urls.push(url); const requested = new URL(url, window.location.href).searchParams.get('view');
    const size = requested === "roadmaps" ? 3 : 25, work = requested === "work_items";
    return { ok: true, json: async () => ({ schema_version: "development-review-v1", repository_id: "dashboard-fixture", source_digest: url,
      disclosure_digest: 'a'.repeat(64), roadmaps: [], work_items: work ? [{ id: "existing", title: "Existing work", source: "execution", status: "active", outcome: {} }] : [],
      evaluations: [], feedback: [], diagnostics: [], token_usage: structuredClone(usage),
      totals: { roadmaps: 0, work_items: 1, evaluations: 0, feedback: 0 }, work_item_roadmaps: [],
      pagination: { view: requested, page: 1, page_size: size, total_records: work ? 1 : 0, total_pages: 1, roadmap: "", increment: "", work: "" } }) };
  };
  window.setInterval = () => { timers++; return 1; };
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    window.document.querySelector('[data-view="token_usage"]').click(); await pause();
    assert.equal(window.document.querySelector('#heading').textContent, 'Token usage');
    assert.equal(window.document.querySelector('[data-view="token_usage"]').getAttribute('aria-current'), 'page');
    assert.equal(window.document.querySelector('.toolbar').hidden, true);
    assert.deepEqual([...window.document.querySelectorAll('#summary strong')].map(n => n.textContent), ['100', '20', 'Unavailable', '0']);
    const body = window.document.querySelector('.usage-dashboard').textContent;
    for (const label of ['Selected local response counters', 'Coverage is partial', 'usage session-start', 'Adapter readiness alone is not live capture', 'Cached input (subset)', 'Reasoning output (subset)', 'Daily trends', 'Weekly trends', 'Quarterly trends', '2026-Q4', 'Has reported children', 'Reported child', 'Supplying measurements']) assert.ok(body.includes(label), label);
    const rows = [...window.document.querySelectorAll('.usage-table')][0].querySelectorAll('tbody tr');
    assert.deepEqual([...rows[2].children].map(n => n.textContent), ['Cached input (subset)', '30', 'Unavailable', '2']);
    assert.deepEqual([...rows[3].children].map(n => n.textContent), ['Reasoning output (subset)', '5', 'Unavailable', '2']);
    for (const table of window.document.querySelectorAll('.usage-table')) {
      assert.ok(table.caption.textContent); assert.equal(table.parentElement.tabIndex, 0);
      assert.equal(table.parentElement.getAttribute('role'), 'region');
      assert.ok([...table.querySelectorAll('thead th')].every(n => n.scope === 'col'));
    }
    window.document.querySelector('#theme-toggle').click(); assert.equal(window.document.documentElement.dataset.theme, 'light');
    assert.equal(window.document.querySelector('#heading').textContent, 'Token usage');
    window.document.querySelector('[data-view="work_items"]').click(); await pause();
    assert.equal(window.document.querySelector('#heading').textContent, 'Work items');
    assert.equal(window.document.querySelector('.toolbar').hidden, false);
    assert.match(window.document.querySelector('#items').textContent, /Existing work/);
    assert.ok(window.document.querySelector('.token-usage')); assert.equal(window.document.querySelector('.usage-dashboard'), null);
    window.document.querySelector('[data-view="token_usage"]').click(); await pause();
    assert.equal(window.document.querySelector('#heading').textContent, 'Token usage');
    assert.ok(urls.every(url => url.startsWith('/api/review?view=')));
    assert.ok(urls.includes('/api/review?view=work_items&page=1')); assert.ok(urls.every(url => !url.includes('view=token_usage')));
    assert.equal(timers, 1);
    const css = readFileSync('dev-tools/review-site/style.css', 'utf8');
    assert.match(css, /\.usage-table-wrap\{[^}]*overflow-x:auto/);
    assert.match(css, /\.usage-table-wrap:focus-visible\{[^}]*var\(--focus\)/);
    assert.match(css, /\.toolbar\[hidden\]\{display:none\}/);
  } finally { window.close(); }
});
test("token dashboard stays useful offline and rejects malformed numeric dates roles and excess rows inertly", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  window.fetch = async () => { throw new Error('synthetic unavailable'); }; window.setInterval = () => 1;
  try {
    window.eval(readFileSync('dev-tools/review-site/app.js', 'utf8')); await pause();
    window.document.querySelector('[data-view="token_usage"]').click(); await pause();
    assert.equal(window.document.querySelector('#heading').textContent, 'Token usage');
    assert.match(window.document.querySelector('#items').textContent, /Usage data is missing or could not be validated/);
    assert.deepEqual([...window.document.querySelectorAll('#summary strong')].map(n => n.textContent), Array(4).fill('Unavailable'));
    window.document.querySelector('[data-view="roadmaps"]').click();
    assert.equal(window.document.querySelector('#heading').textContent, 'Roadmaps');
    assert.match(window.document.querySelector('#items').textContent, /Review data unavailable/);
    const response = { schema_version: 'development-review-v1', repository_id: 'fixture', source_digest: 'first', roadmaps: [], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
    window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
    window.document.querySelector('[data-view="token_usage"]').click(); await pause();
    const corruptions = [undefined, { status: 'disabled' }, { status: 'unavailable' }];
    const change = mutate => { const value = dashboardFixture(); mutate(value); corruptions.push(value); };
    change(v => { v.known_own_subtotal.measured.input_tokens = Infinity; });
    change(v => { v.known_own_subtotal.measured.cached_input_tokens = '<img src=x>'; });
    change(v => { v.trends.quarterly = Array(9).fill(v.trends.quarterly[0]); });
    change(v => { v.trends.daily[0].period = '2026-02-30'; });
    change(v => { v.trends.weekly[0].period = '2026-11-24'; });
    change(v => { v.trends.quarterly[0].period = '<img src=x>'; });
    change(v => { v.agents[0].role = 'synthetic-private-role'; });
    change(v => { v.agents[0].alias = 'synthetic-private-identifier'; });
    change(v => { v.purpose = Object.fromEntries([['__proto__', v.known_own_subtotal]]); });
    change(v => { v.last_updated = 'synthetic-private-path'; });
    change(v => { v.agents = Array(17).fill(v.agents[0]); v.agents_shown = 17; });
    for (const value of corruptions) {
      response.token_usage = value; response.source_digest += 'x';
      window.document.querySelector('#refresh').click(); await pause();
      assert.deepEqual([...window.document.querySelectorAll('#summary strong')].map(n => n.textContent), Array(4).fill('Unavailable'));
      assert.match(window.document.querySelector('#items').textContent, /Supplying measurements/);
      assert.doesNotMatch(window.document.querySelector('#items').textContent, /synthetic-private/);
      assert.equal(window.document.querySelectorAll('img').length, 0);
      assert.match(window.document.querySelector('#connection').textContent, /Live/);
    }
    window.document.querySelector('[data-view="work_items"]').click();
    assert.equal(window.document.querySelector('#heading').textContent, 'Work items');
  } finally { window.close(); }
});
test("optional token usage shows bounded trends and preserves work when telemetry is absent or malformed", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const counts = { input_tokens: 100, output_tokens: 20 };
  const usage = { measured: counts, estimated: { input_tokens: null, output_tokens: 0 }, coarse_intervals: 1 };
  const response = { schema_version: "development-review-v1", repository_id: "fixture", source_digest: "first", roadmaps: [],
    work_items: [], evaluations: [], feedback: [], diagnostics: [], token_usage: { status: "enabled", known_own_subtotal: usage,
      agents_observed: 2, agents_shown: 1, warnings: ["reported-parent-counters-missing"], purpose: { review: usage },
      agents: [{ alias: "agent-0123456789ab", parent_alias: "agent-abcdef012345", own_usage: usage }],
      trends: { daily: [{ period: "2026-11-24", usage }], weekly: [{ period: "2026-11-23", usage }], quarterly: [{ period: "2026-Q4", usage }] } } };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    window.document.querySelector('[data-view="work_items"]').click();
    const panel = () => window.document.querySelector('.token-usage');
    assert.match(panel().textContent, /reported input \/ output 100 \/ 20/);
    assert.match(panel().textContent, /Quarterly reported trends/);
    assert.match(panel().textContent, /2026-Q4/);
    assert.match(panel().textContent, /estimated unknown \/ 0/);
    assert.match(panel().textContent, /Some reported parents have no counters/);
    assert.match(panel().textContent, /parent agent-abcdef012345/);
    for (const corrupt of [{ status: "disabled" }, { status: "unavailable" }, { ...response.token_usage, agents_observed: Infinity },
      { ...response.token_usage, agents: [{ alias: '<img src=x>', own_usage: usage }] },
      { ...response.token_usage, trends: { quarterly: Array(9).fill({ period: "2026-Q4", usage }) } }]) {
      response.token_usage = corrupt; response.source_digest += "x";
      window.document.querySelector('#refresh').click(); await pause();
      assert.match(panel().textContent, /usage · unavailable/);
      assert.match(window.document.querySelector('#connection').textContent, /Live/);
      assert.equal(window.document.querySelectorAll('img').length, 0);
    }
  } finally { window.close(); }
});
const humanIssue = (needed, prevents, action) => ({
  action_owner: "human", summary: "Internal technical summary stays off the page.", prevents, required_action: action,
  plain_language: { needed, prevents, action, responsible_role: "Repository owner", user_action: action,
    done_when: "The agent has checked and recorded the requested result." },
});

test("review pages navigate exact slices, retain disclosure choices and reject corrupt paging or joins", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const roads = Array.from({ length: 7 }, (_, n) => ({ id: `road-${n}`, title: `Roadmap ${n}`, objective: "Keep complete details",
    status: n < 4 ? "executing" : "completed", evidence_policy: "declarative-legacy", increments: [{ id: "one", number: 1,
      title: "Increment", objective: "Preserve criteria", status: "implementing", actively_worked: n === 1,
      chunks_complete: 0, chunks_planned: 6, criteria: [{ id: "guard", description: "Full acceptance detail", outcome: "pending" }],
      chunks: Array.from({ length: 6 }, (_, c) => ({ id: `chunk-${c}`, chunk_number: c + 1, title: `Component ${n}/${c}`,
        created_at: "2026-11-10T00:00:00Z", outcome: "Keep the result", status: "planned", is_next: c === 0, criteria_ids: ["guard"], tests: [] })) }] }));
  const works = roads.flatMap(r => r.increments.flatMap(i => i.chunks.map(c => ({ id: `${r.id}/${i.id}/${c.id}`, source: "roadmap-chunk",
    roadmap_id: r.id, increment_id: i.id, chunk_id: c.id, increment_number: i.number, chunk_number: c.chunk_number, created_at: c.created_at }))));
  roads[0].increments[0].criteria[0].supporting_work = [{ status: "reviewed-local-snapshot", work_id: "older-support-work",
    scope: "Recorded local source support", limitations: ["Current parent qualification remains pending"], receipt_digest: "a".repeat(64), review_digest: "b".repeat(64) }];
  works.push({ id: "older-support-work", source: "execution", title: "Older supporting execution", status: "complete", outcome: { success: "Preserve the reviewed source" } });
  let mutate = null, lastResponse, identityRevision = 0;
  const urls = [];
  window.fetch = async url => {
    urls.push(url);
    const query = new URL(url, window.location.href).searchParams, view = query.get("view"), size = view === "roadmaps" ? 3 : 25;
    const parent = query.get("roadmap") || "", increment = query.get("increment") || "", work = query.get("work") || "";
    const all = (view === "roadmaps" ? roads : view === "work_items" ? works : []).filter(row => (!parent || (view === "roadmaps" ? row.id : row.roadmap_id) === parent) && (!work || row.id === work));
    const pages = Math.max(1, Math.ceil(all.length / size)), page = Math.min(Number(query.get("page")), pages);
    const selected = all.slice((page - 1) * size, page * size);
    const response = { schema_version: "development-review-v1", repository_id: "pages-fixture", source_digest: `${url}-${all.length}-${identityRevision}-${roads.map(r => r.status).join(",")}-${mutate ? "invalid" : "valid"}`,
      disclosure_digest: identityRevision.toString(16).padStart(64, "0"),
      work_item_format: "roadmap-chunk-refs-v1", roadmaps: view === "roadmaps" ? selected : [], work_items: view === "work_items" ? selected : [],
      evaluations: [], feedback: [], diagnostics: [], totals: { roadmaps: roads.length, work_items: works.length, evaluations: 0, feedback: 0 },
      pagination: { view, page, page_size: size, total_records: all.length, total_pages: pages, roadmap: parent, increment, work },
      work_item_roadmaps: view === "work_items" ? roads.filter(r => selected.some(w => w.roadmap_id === r.id)).map(r => ({ ...r,
        increments: r.increments.map(i => ({ ...i, chunks: i.chunks.filter(c => selected.some(w => w.id === `${r.id}/${i.id}/${c.id}`)) })) })) : [] };
    lastResponse = structuredClone(response);
    if (mutate) mutate(response);
    return { ok: true, json: async () => structuredClone(response) };
  };
  window.setInterval = () => 1;
  const button = text => [...window.document.querySelectorAll("button")].find(b => b.textContent === text);
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.match(window.document.querySelector(".page-count").textContent, /Page 1 of 3.*7 records/);
    assert.equal(button("Previous page").disabled, true);
    assert.equal(window.document.querySelectorAll("article.card").length, 3);
    assert.equal(window.document.querySelectorAll("details.increment")[1].open, true);
    window.document.querySelector("details.increment > summary").click(); await pause();
    window.document.querySelector("details.local-support > summary").click(); await pause();
    button("View supporting work").click(); await pause();
    assert.match(urls.at(-1), /view=work_items&page=1&work=older-support-work$/);
    assert.equal(window.document.querySelectorAll("article.card").length, 1);
    assert.match(window.document.querySelector("#items").textContent, /Older supporting execution/);
    window.document.querySelector('[data-view="roadmaps"]').click(); await pause();
    button("Next page").click(); await pause();
    assert.match(window.document.querySelector("#open-roadmaps").textContent, /Roadmap 3/);
    assert.match(window.document.querySelector("#completed-roadmaps").textContent, /Roadmap 4.*Roadmap 5/);
    button("Previous page").click(); await pause();
    assert.equal(window.document.querySelector("details.increment").open, true);
    button("Next page").click(); await pause();
    roads.push(structuredClone(roads[0])); identityRevision++;
    window.document.querySelector("#refresh").click(); await pause();
    roads.pop(); identityRevision++;
    window.document.querySelector("#refresh").click(); await pause();
    button("Previous page").click(); await pause();
    assert.equal(window.document.querySelector("details.increment").open, false);
    window.document.querySelector("details.increment > summary").click(); await pause();
    roads[0].status = "ready"; window.document.querySelector("#refresh").click(); await pause();
    assert.equal(window.document.querySelector("details.increment").open, true);
    window.document.querySelector('[data-view="work_items"]').click(); await pause();
    assert.equal(window.document.querySelectorAll("article.card").length, 25);
    button("Next page").click(); await pause();
    assert.equal(window.document.querySelectorAll("article.card").length, 18);
    assert.equal(button("Next page").disabled, true);
    assert.match(window.document.querySelector("#items").textContent, /Full acceptance detail/);
    button("View parent increment").click(); await pause();
    assert.match(urls.at(-1), /view=roadmaps&page=1&roadmap=road-4/);
    assert.equal(window.document.querySelector("details.increment").open, true);
    button("Show all roadmaps").click(); await pause();
    const retained = window.document.querySelector("#items").textContent;
    for (const change of [v => { delete v.pagination; }, v => { v.pagination.total_pages++; },
      v => { v.pagination.page_size = 1000; }, v => { v.pagination.page = true; },
      v => { v.pagination.view = "work_items"; }, v => { v.pagination.extra = "synthetic-private-note"; },
      v => { v.roadmaps.pop(); }, v => { v.totals.roadmaps = -1; }]) {
      mutate = change; window.document.querySelector("#refresh").click(); await pause();
      assert.equal(window.document.querySelector("#connection").textContent, "Connection interrupted");
      assert.equal(window.document.querySelector("#items").textContent, retained);
      assert.doesNotMatch(window.document.body.textContent, /synthetic-private-note/);
    }
    mutate = null; window.document.querySelector('[data-view="work_items"]').click(); await pause();
    const workRetained = window.document.querySelector("#items").textContent;
    for (const change of [v => { v.work_item_roadmaps = []; }, v => { v.work_items[0].roadmap_id = "foreign"; },
      v => { v.work_item_roadmaps.unshift({ ...v.work_item_roadmaps[0], increments: [] }); },
      v => { v.work_items[0].chunk_number = true; }, v => { v.work_items[0] = { ...v.work_items[1] }; }]) {
      mutate = change; window.document.querySelector("#refresh").click(); await pause();
      assert.equal(window.document.querySelector("#connection").textContent, "Connection interrupted");
      assert.equal(window.document.querySelector("#items").textContent, workRetained);
    }
    assert.equal(lastResponse.pagination.view, "work_items");
    mutate = null; window.document.querySelector("#refresh").click(); await pause();
    button("Next page").click(); await pause();
    works.splice(0); window.document.querySelector("#refresh").click(); await pause();
    assert.match(window.document.querySelector(".page-count").textContent, /Page 1 of 1.*0 records/);
    assert.equal(button("Previous page").disabled, true); assert.equal(button("Next page").disabled, true);
    assert.equal(window.document.querySelectorAll("article.card").length, 0);
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(urls.at(-1), /view=work_items&page=1$/);
  } finally { window.close(); }
});

test("review UI expands canonical chunk references and preserves refresh navigation and inert text", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const chunk = { id: "piece", chunk_number: 1, title: "Build a component", outcome: "<img src=x onerror=alert(1)>",
    created_at: "2026-11-10T00:00:00Z", status: "planned", is_next: true, criteria_ids: ["guard"], tests: [], summary: "" };
  const reference = { id: "owner/one/piece", source: "roadmap-chunk", roadmap_id: "owner", increment_id: "one", chunk_id: "piece",
    increment_number: 1, chunk_number: 1, created_at: chunk.created_at };
  let response = { schema_version: "development-review-v1", work_item_format: "roadmap-chunk-refs-v1", repository_id: "reference-fixture", source_digest: "reference-one",
    roadmaps: [{ id: "owner", title: "Useful roadmap", objective: "A useful system", status: "executing", evidence_policy: "control-plane-v1", current_increment: "one",
      increments: [{ id: "one", number: 1, title: "Useful increment", objective: "A component", status: "implementing", chunks_complete: 0, chunks_planned: 1,
        chunks: [chunk], criteria: [{ id: "guard", description: "Preserve the guard", outcome: "pending", qualification: "controlled-environment" }] }] }],
    work_items: [reference], evaluations: [], feedback: [], diagnostics: [] };
  const requests = [];
  window.fetch = async (url, options) => { requests.push({ url, options }); return { ok: true, json: async () => structuredClone(response) }; };
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.equal(requests[0].url, "/api/review?view=roadmaps&page=1");
    assert.equal(requests[0].options.headers["X-Review-Work-Items"], "roadmap-chunk-refs-v1");
    assert.equal(requests[0].options.credentials, "omit");
    window.document.querySelector('[data-view="work_items"]').click();
    assert.match(window.document.querySelector("#items").textContent, /Build a component/);
    assert.match(window.document.querySelector("#items").textContent, /<img src=x onerror=alert\(1\)>/);
    assert.equal(window.document.querySelectorAll("img").length, 0);
    response.roadmaps[0].increments[0].chunks[0].title = "Current component";
    response.source_digest = "reference-two";
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(window.document.querySelector("#items").textContent, /Current component/);
    const parent = [...window.document.querySelectorAll("button")].find(button => button.textContent === "View parent increment");
    assert.ok(parent); parent.click(); await pause();
    assert.equal(window.document.querySelector("details.increment").open, true);
    for (const mutate of [v => { v.work_item_format = "unknown"; }, v => { v.work_items = []; },
      v => { v.work_items.push({ ...v.work_items[0] }); }, v => { v.work_items[0].roadmap_id = "foreign"; },
      v => { v.work_items[0].extra = "synthetic-private-note"; }, v => { v.work_items[0].chunk_number = true; }]) {
      const invalid = structuredClone(response); mutate(invalid); invalid.source_digest += "-invalid";
      window.fetch = async () => ({ ok: true, json: async () => invalid });
      window.document.querySelector("#refresh").click(); await pause();
      assert.equal(window.document.querySelector("#connection").textContent, "Connection interrupted");
      assert.match(window.document.querySelector("#items").textContent, /Current component/);
      assert.doesNotMatch(window.document.body.textContent, /synthetic-private-note/);
      assert.equal(window.document.querySelectorAll("img").length, 0);
    }
  } finally { window.close(); }
});

test("review notices distinguish bounded history, description maintenance and actual record failures", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const response = { schema_version: "development-review-v1", source_digest: "notice", roadmaps: [], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    const error = window.document.querySelector("#error");
    const limit = { code: "projection.execution-records-truncated", total: 272, shown: 271 };
    response.diagnostics = [limit];
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(error.textContent, /newest 271 of 272.*Older records remain saved.*Your action: None/);
    assert.doesNotMatch(error.textContent, /unavailable|recovery|could not be loaded/);
    response.diagnostics.push({ code: "projection.user-description-unavailable" });
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(error.textContent, /newest 271 of 272.*Some descriptions need an update/);
    response.diagnostics.push({ code: "projection.local-state-unavailable", detail: "synthetic-private-note" });
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(error.textContent, /newest 271 of 272.*Some records are unavailable/);
    for (const malformed of [{ shown: -1, total: 3 }, { shown: 3, total: 2 }, { shown: 2, total: 2 }, { shown: "<img src=x>", total: 3 }, { shown: 0.5, total: 3 }]) {
      response.diagnostics = [{ ...limit, ...malformed }];
      window.document.querySelector("#refresh").click(); await pause();
      assert.match(error.textContent, /Some records are unavailable/);
      assert.doesNotMatch(error.textContent, /newest|<img|synthetic-private-note/);
    }
    response.diagnostics = [];
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(error.hidden, true);
    assert.equal(error.textContent, "");
    assert.equal(window.document.querySelectorAll("img").length, 0);
  } finally { window.close(); }
});

test("JSON review UI refreshes, navigates and renders hostile text inertly", async () => {
  const html = readFileSync("dev-tools/review-site/index.html", "utf8");
  const script = readFileSync("dev-tools/review-site/app.js", "utf8");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  let response = { schema_version: "development-review-v1", source_digest: "first-fingerprint", roadmaps: [{ id: "fixture", title: "<img src=x onerror=alert(1)>", objective: "A useful outcome", status: "executing", current_increment: "one", increments: [{ id: "one", number: 1, title: "Deliver outcome", objective: "Complete the user task", status: "implementing", chunks_complete: 0, chunks_planned: 1, criteria: [{ id: "works", description: "User can complete the task", outcome: "missing" }] }] }], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  window.eval(script);
  await pause();
  assert.equal(window.document.querySelectorAll("img").length, 0);
  assert.equal(window.document.querySelector(".card-heading h3").textContent, "<img src=x onerror=alert(1)>");
  assert.equal(window.document.querySelector(".increment").open, false);
  response.source_digest = "updated-fingerprint";
  response.roadmaps[0].title = "Updated JSON outcome";
  window.document.querySelector("#refresh").click();
  await pause();
  assert.equal(window.document.querySelector(".card-heading h3").textContent, "Updated JSON outcome");
  window.document.querySelector('[data-view="work_items"]').click();
  assert.match(window.document.querySelector("#items").textContent, /No work items yet/);
  window.document.querySelector('[data-view="roadmaps"]').click();
  window.fetch = async () => { throw new Error("synthetic-private-detail"); };
  window.document.querySelector("#refresh").click();
  await pause();
  assert.equal(window.document.querySelector("#error").hidden, false);
  assert.equal(window.document.querySelector("#connection").textContent, "Connection interrupted");
  assert.doesNotMatch(window.document.body.textContent, /synthetic-private-detail/);
  response.source_digest = "recovered-fingerprint";
  response.roadmaps[0].title = "Recovered JSON outcome";
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.document.querySelector("#refresh").click(); await pause();
  assert.equal(window.document.querySelector("#connection").textContent, "Live · JSON connected");
  assert.equal(window.document.querySelector(".card-heading h3").textContent, "Recovered JSON outcome");
  assert.equal(window.document.querySelector("#error").textContent, "");
  assert.equal(window.document.querySelector("#error").hidden, true);
  window.close();
});

test("review increments default closed and preserve manual choices through polling and navigation", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const increment = id => ({ id, number: 1, title: id, objective: "Inspect requirements", status: "verifying", chunks_complete: 0, chunks_planned: 0, criteria: [] });
  const response = { schema_version: "development-review-v1", repository_id: "repository-a", source_digest: "disclosure-one", roadmaps: [
    { id: "first", title: "First", status: "executing", current_increment: "one", increments: [increment("one"), increment("two")] },
    { id: "second", title: "Second", status: "executing", current_increment: "one", increments: [increment("one")] },
  ], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  const panels = () => [...window.document.querySelectorAll("details.increment")];
  async function refresh() { response.source_digest += "x"; window.document.querySelector("#refresh").click(); await pause(); }
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.deepEqual(panels().map(p => p.open), [false, false, false], "saved current pointers are not active source work");
    panels()[1].querySelector("summary").click(); await pause();
    assert.deepEqual(panels().map(p => p.open), [false, true, false]);
    await refresh();
    assert.deepEqual(panels().map(p => p.open), [false, true, false]);
    window.document.querySelector('[data-view="work_items"]').click();
    window.document.querySelector('[data-view="roadmaps"]').click();
    assert.deepEqual(panels().map(p => p.open), [false, true, false]);
    panels()[1].querySelector("summary").click(); await pause(); await refresh();
    assert.deepEqual(panels().map(p => p.open), [false, false, false]);
    panels()[0].querySelector("summary").click(); await pause();
    assert.equal(panels()[0].open, true);
    response.repository_id = "repository-b"; await refresh();
    assert.deepEqual(panels().map(p => p.open), [false, false, false]);
  } finally { window.close(); }
});

test("review increments autoopen only exact active work and collapse on release unless manually opened", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const response = { schema_version: "development-review-v1", repository_id: "active-repository", source_digest: "active-one", roadmaps: ["first", "second"].map(id => ({
    id, title: id, status: "executing", current_increment: "same", increments: [{ id: "same", number: 1, title: "Shared increment label", status: "verifying", actively_worked: id === "first", chunks_complete: 0, chunks_planned: 0, criteria: [] }],
  })), work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
  const panels = () => [...window.document.querySelectorAll("details.increment")];
  async function refresh() { response.source_digest += "x"; window.document.querySelector("#refresh").click(); await pause(); }
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.deepEqual(panels().map(p => p.open), [true, false]);
    // Let the browser's initial programmatic toggle event settle. It must not
    // turn the automatic open into an enduring user-open preference.
    await new Promise(resolve => setTimeout(resolve, 10));
    response.roadmaps[0].increments[0].actively_worked = false; await refresh();
    assert.deepEqual(panels().map(p => p.open), [false, false]);
    panels()[0].querySelector("summary").click(); await pause();
    response.roadmaps[1].increments[0].actively_worked = true; await refresh();
    assert.deepEqual(panels().map(p => p.open), [true, true]);
    panels()[1].querySelector("summary").click(); await pause(); await refresh();
    assert.deepEqual(panels().map(p => p.open), [true, false], "manual close wins over automatic activity");
    response.roadmaps[1].increments[0].actively_worked = false; await refresh();
    assert.deepEqual(panels().map(p => p.open), [true, false]);
  } finally { window.close(); }
});

test("review increments linked navigation opens only its exact roadmap and retains that user choice", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const response = { schema_version: "development-review-v1", repository_id: "navigation-repository", source_digest: "navigation-one", roadmaps: ["first", "first-copy"].map(id => ({
    id, title: id, status: "ready", current_increment: "same", increments: [{ id: "same", number: 1, title: "Target", status: "pending", chunks_complete: 0, chunks_planned: 0, criteria: [] }],
  })), work_items: [{ id: "chunk", source: "roadmap-chunk", roadmap_id: "first", increment_id: "same", title: "Work", criteria: [], criteria_ids: [] }], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    window.document.querySelector('[data-view="work_items"]').click();
    [...window.document.querySelectorAll("button")].find(b => b.textContent === "View parent increment").click();
    assert.deepEqual([...window.document.querySelectorAll("details.increment")].map(p => p.open), [true, false]);
    window.document.querySelector('[data-view="roadmaps"]').click();
    assert.deepEqual([...window.document.querySelectorAll("details.increment")].map(p => p.open), [true, false]);
    const previous = window.document.querySelector("details.increment");
    previous.querySelector("summary").click();
    window.document.querySelector('[data-view="work_items"]').click();
    [...window.document.querySelectorAll("button")].find(b => b.textContent === "View parent increment").click();
    previous.dispatchEvent(new window.Event("toggle"));
    response.source_digest += "x"; window.document.querySelector("#refresh").click(); await pause();
    assert.deepEqual([...window.document.querySelectorAll("details.increment")].map(p => p.open), [true, false], "new explicit navigation wins over a detached panel's queued toggle");
  } finally { window.close(); }
});

test("review increments in merged history retain manual choices without inferred activity", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const increment = { id: "same", number: 1, title: "Historical increment", status: "verifying", actively_worked: true, criteria: [], chunks: [] };
  const response = { schema_version: "development-review-v1", repository_id: "history-repository", source_digest: "history-one", roadmaps: [{
    id: "owner", title: "Owner", status: "executing", increments: [], merged_history: [{ id: "history", title: "Archived roadmap", summary: "History only", increments: [increment], criterion_owners: [] }],
  }], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
  async function refresh() { response.source_digest += "x"; window.document.querySelector("#refresh").click(); await pause(); }
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.equal(window.document.querySelector(".merged-history").open, false);
    assert.equal(window.document.querySelector("details.increment").open, false, "history does not infer current activity");
    window.document.querySelector(".merged-history > summary").click();
    window.document.querySelector("details.increment > summary").click(); await pause(); await refresh();
    assert.equal(window.document.querySelector(".merged-history").open, true);
    assert.equal(window.document.querySelector("details.increment").open, true);
    window.document.querySelector("details.increment > summary").click(); await pause(); await refresh();
    assert.equal(window.document.querySelector(".merged-history").open, true);
    assert.equal(window.document.querySelector("details.increment").open, false);
    response.roadmaps[0].merged_history[0].id = "different-history"; await refresh();
    assert.equal(window.document.querySelector(".merged-history").open, false);
    assert.equal(window.document.querySelector("details.increment").open, false);
  } finally { window.close(); }
});

test("review increments do not share remembered choices across ambiguous public identities", async t => {
  for (const kind of ["duplicate increments", "normalized public IDs", "duplicate roadmaps", "duplicate history"]) {
    await t.test(kind, async () => {
      const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
      const { window } = dom;
      const id = kind === "normalized public IDs" ? "x".repeat(80) : "same";
      const increment = title => ({ id, number: 1, title, status: "pending", chunks_complete: 0, chunks_planned: 0, criteria: [] });
      let roadmaps = [{ id: "owner", title: "Owner", status: "ready", increments: [increment("First"), increment("Second")] }];
      if (kind === "duplicate roadmaps") roadmaps = ["First", "Second"].map(title => ({ id: "owner", title, status: "ready", increments: [increment(title)] }));
      if (kind === "duplicate history") roadmaps = [{ id: "owner", title: "Owner", status: "ready", increments: [], merged_history: ["First", "Second"].map(title => ({ id: "history", title, summary: "History only", increments: [increment(title)], criterion_owners: [] })) }];
      const response = { schema_version: "development-review-v1", repository_id: "ambiguous-repository", source_digest: "ambiguous-one", roadmaps, work_items: [], evaluations: [], feedback: [], diagnostics: [] };
      window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
      const panels = () => [...window.document.querySelectorAll("details.increment")];
      try {
        window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
        if (kind === "duplicate history") window.document.querySelector(".merged-history > summary").click();
        panels()[0].querySelector("summary").click(); await pause();
        assert.deepEqual(panels().map(p => p.open), [true, false], "one user gesture opens only that actual row");
        response.source_digest += "x"; window.document.querySelector("#refresh").click(); await pause();
        assert.deepEqual(panels().map(p => p.open), [false, false], "an ambiguous key cannot transfer a remembered open to another row");
        if (kind === "duplicate history") assert.deepEqual([...window.document.querySelectorAll(".merged-history")].map(p => p.open), [false, false]);
      } finally { window.close(); }
    });
  }
});

test("review increments discard saved choices and navigation focus when an identity becomes ambiguous", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const increment = { id: "same", number: 1, title: "Target", status: "pending", chunks_complete: 0, chunks_planned: 0, criteria: [] };
  const response = { schema_version: "development-review-v1", repository_id: "changed-identity-repository", source_digest: "unique-one", roadmaps: [{ id: "owner", title: "Owner", status: "ready", increments: [increment] }], work_items: [{ id: "chunk", source: "roadmap-chunk", roadmap_id: "owner", increment_id: "same", title: "Work", criteria: [], criteria_ids: [] }], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
  const panels = () => [...window.document.querySelectorAll("details.increment")];
  async function refresh() { response.source_digest += "x"; window.document.querySelector("#refresh").click(); await pause(); }
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    panels()[0].querySelector("summary").click(); await pause(); await refresh();
    assert.equal(panels()[0].open, true);
    response.roadmaps[0].increments.push({ ...increment, title: "Ambiguous duplicate", actively_worked: true }); await refresh();
    assert.deepEqual(panels().map(p => p.open), [false, false]);
    window.document.querySelector('[data-view="work_items"]').click();
    [...window.document.querySelectorAll("button")].find(b => b.textContent === "View parent increment").click();
    assert.deepEqual(panels().map(p => p.open), [false, false], "navigation cannot pick an ambiguous target");
    response.roadmaps[0].increments.pop(); await refresh();
    assert.equal(panels()[0].open, false, "the earlier choice is not resurrected after ambiguity disappears");
    panels()[0].querySelector("summary").click(); await pause(); await refresh();
    assert.equal(panels()[0].open, true, "unique identities retain new manual choices normally");
  } finally { window.close(); }
});

test("review work items expose chunk progress, criterion links and parent navigation", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const criterion = { id: "works", description: "User completes the task. Safe cleanup remains required.", outcome: "passed", evidence_summary: "Actual criterion evidence",
    requirements: [{ text: "User completes the task." }, { text: "Safe cleanup remains required." }],
    blockers: [humanIssue("Private test access is needed", "The authorized publication test cannot execute", "Configure the approved credential store")] };
  const chunk = { id: "chunk", chunk_number: 1, title: "Implement the journey", outcome: "Recover from an error", status: "planned", is_next: true, criteria_ids: ["works"], completed_at: "", summary: "", tests: [] };
  let response = { schema_version: "development-review-v1", source_digest: "chunk-first", roadmaps: [{ id: "trace", title: "Trace workflow", objective: "Review useful work", status: "executing", evidence_policy: "declarative-legacy", current_increment: "increment", increments: [{ id: "increment", number: 1, title: "Deliver outcome", objective: "Complete the task", status: "implementing", chunks_complete: 0, chunks_planned: 1, chunks: [chunk], criteria: [criterion] }] }], work_items: [{ ...chunk, id: "trace/increment/chunk", source: "roadmap-chunk", roadmap_id: "trace", roadmap_title: "Trace workflow", increment_id: "increment", increment_title: "Deliver outcome", evidence_policy: "declarative-legacy", criteria: [criterion] }], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    assert.equal(window.document.querySelectorAll(".work-chunk").length, 1);
    assert.match(window.document.querySelector(".work-chunk").textContent, /1 \/ 1 linked criteria passed/);
    assert.match(window.document.querySelector(".work-chunk").textContent, /planned/);
    [...window.document.querySelectorAll("button")].find(b => b.textContent === "View these work items").click();
    assert.equal(window.document.querySelector("h1").textContent, "Work items");
    assert.equal(window.document.querySelectorAll("article").length, 1);
    assert.match(window.document.querySelector("article").textContent, /Trace workflow.*Deliver outcome/);
    assert.equal(window.document.querySelectorAll(".criterion-requirements > li").length, 2);
    assert.match(window.document.querySelector(".criterion-blockers").textContent, /Your action: Configure the approved credential store/);
    assert.equal(window.document.querySelector(".card-heading > .status").textContent, "planned");
    assert.match(window.document.querySelector("article").textContent, /Historical roadmap declaration/);
    [...window.document.querySelectorAll("button")].find(b => b.textContent === "View parent increment").click();
    assert.equal(window.document.querySelector("h1").textContent, "Roadmaps");
    assert.equal(window.document.querySelector(".increment").open, true);
    response.source_digest = "chunk-completed";
    response.work_items[0].status = "completed";
    response.work_items[0].tests = ["Focused verification passed"];
    window.document.querySelector('[data-view="work_items"]').click();
    window.document.querySelector("#refresh").click();
    await pause();
    assert.equal(window.document.querySelector(".card-heading > .status").textContent, "completed");
    assert.match(window.document.querySelector("article").textContent, /Focused verification passed/);
    response.source_digest = "deduplicated-linked-criteria";
    response.work_items[0].criteria = [{ id: "works", outcome: "passed" }];
    window.document.querySelector("#refresh").click();
    await pause();
    assert.equal(window.document.querySelectorAll(".criterion-requirements > li").length, 2);
    assert.match(window.document.querySelector(".criterion-blockers").textContent, /The authorized publication test cannot execute/);
    assert.match(window.document.querySelector("article").textContent, /Actual criterion evidence/);
    response.source_digest = "foreign-parent-rich-legacy-fallback";
    response.work_items[0].roadmap_id = "foreign";
    response.work_items[0].criteria = [{ id: "works", outcome: "passed", description: "Legacy fallback source remains visible." }];
    window.document.querySelector("#refresh").click();
    await pause();
    assert.match(window.document.querySelector(".criterion-requirements").textContent, /Legacy fallback source remains visible/);
    assert.equal(window.document.querySelectorAll(".criterion-blockers").length, 0);
  } finally { window.close(); }
});

test("review support stays separate from qualification and navigates safely", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), {
    runScripts: "outside-only", url: "http://127.0.0.1:8766",
  });
  const { window } = dom;
  const support = {
    work_id: "reviewed-component", status: "reviewed-local-snapshot",
    receipt_digest: "a".repeat(64), review_digest: "b".repeat(64),
    scope: "<img src=x onerror=alert(1)>", limitations: ["Reference budget still pending"],
  };
  const criteria = [
    {
      id: "reference-and-accessibility-qualification", title: "Automated reference checks",
      description: "Actual automated qualification", outcome: "pending",
      evaluation_mode: "agent-executable-technical", qualification: "controlled-environment",
      supporting_work: [support, { ...support, work_id: "unverified-component", status: "unverified-support" }],
    },
    { id: "recorded-later", description: "Not yet qualified", outcome: "missing" },
    { id: "failed-check", description: "Failure stays visible", outcome: "failed" },
  ];
  const chunk = {
    id: "chunk", chunk_number: 1, title: "Complete qualification", outcome: "Gather actual proof",
    status: "planned", criteria_ids: criteria.map(c => c.id), tests: [],
  };
  const response = {
    schema_version: "development-review-v1", source_digest: "support-snapshot",
    roadmaps: [{
      id: "trace", title: "Trace support", status: "executing", current_increment: "one",
      increments: [{
        id: "one", number: 1, title: "Qualify outcome", objective: "Preserve evidence authority",
        status: "verifying", chunks_complete: 0, chunks_planned: 1, chunks: [chunk], criteria,
      }],
    }],
    work_items: [{ id: "reviewed-component", title: "Reviewed component", status: "complete" }],
    evaluations: [], feedback: [], diagnostics: [],
  };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    assert.deepEqual(
      [...window.document.querySelectorAll(".criteria > li > .status")].map(e => e.textContent),
      ["technical check pending", "qualification not recorded", "failed"],
    );
    assert.match(window.document.querySelector(".increment").textContent, /0 \/ 1 tasks · 0 \/ 3 criteria passed/);
    assert.match(window.document.querySelector(".increment").textContent, /1 \/ 3 criteria have reviewed local implementation support/);
    assert.equal(window.document.querySelector(".work-chunk summary .status").textContent, "planned");
    assert.match(window.document.querySelector(".local-support > summary").textContent, /^1 reviewed local work records/);
    assert.match(window.document.querySelector(".local-support").textContent, /unverified support/);
    assert.match(window.document.querySelector(".local-support").textContent, /Current whole-candidate qualification is not asserted/);
    assert.match(window.document.querySelector(".criteria").textContent, /Agent-executable technical check.*Human acceptance is offline/);
    assert.equal(window.document.querySelectorAll("img").length, 0);
    [...window.document.querySelectorAll("button")].find(b => b.textContent === "View supporting work").click();
    assert.equal(window.document.querySelector("h1").textContent, "Work items");
    assert.equal(window.document.querySelector("#search").value, "reviewed-component");
    assert.equal(window.document.querySelectorAll("article").length, 1);
    assert.equal(window.document.querySelector("h2").textContent, "Reviewed component");
    assert.equal(window.document.querySelector(".card-heading > .status").textContent, "completed");
  } finally { window.close(); }
});

test("review groups roadmaps by top-level completion while preserving original creation order", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const roadmap = (id, status, created_at, incrementStatus = "completed") => ({
    id, title: id, status, created_at, updated_at: "2099-01-01T00:00:00Z", completed_at: "2099-01-01T00:00:00Z",
    increments: [{ id: "one", number: 1, title: "Keep recorded detail", status: incrementStatus, chunks_complete: 0, chunks_planned: 0, criteria: [] }],
  });
  // The API supplies normalized creation order, including identity ties and undated last.
  // Partitioning must preserve this order; updates and completion dates are irrelevant.
  let response = {
    schema_version: "development-review-v1", source_digest: "section-first",
    roadmaps: [
      roadmap("new-completed", "completed", "2026-10-22T12:00:00.000000Z", "verifying"),
      roadmap("new-open", "executing", "2026-10-22T11:00:00.000000Z"),
      roadmap("tie-a-open", "blocked", "2026-10-21T10:00:00.000000Z"),
      roadmap("tie-b-open", "implementation-complete-qualification-pending", "2026-10-21T10:00:00.000000Z"),
      roadmap("tie-c-complete", "complete", "2026-10-21T10:00:00.000000Z"),
      roadmap("tie-d-final", "final-approved", "2026-10-21T10:00:00.000000Z"),
      roadmap("old-ready", "roadmap-ready-to-close", "2026-10-20T10:00:00.000000Z"),
      roadmap("undated-complete", "completed", null),
      roadmap("undated-open", "ready", null),
    ], work_items: [], evaluations: [], feedback: [], diagnostics: [],
  };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  const ids = selector => [...window.document.querySelectorAll(`${selector} .card-heading .record-id`)].map(n => n.textContent);
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    assert.deepEqual([...window.document.querySelectorAll("#items > .roadmap-section > h2")].map(n => n.textContent), ["Open Roadmaps", "Completed Roadmaps"]);
    assert.deepEqual(ids("#open-roadmaps"), ["new-open", "tie-a-open", "tie-b-open", "old-ready", "undated-open"]);
    assert.deepEqual(ids("#completed-roadmaps"), ["new-completed", "tie-c-complete", "tie-d-final", "undated-complete"]);
    assert.deepEqual([...window.document.querySelectorAll("#completed-roadmaps .card-heading > .status")].map(n => n.textContent), ["completed", "completed", "completed", "completed"]);
    assert.doesNotMatch(window.document.querySelector("#items").textContent, /final approved/);
    assert.equal(window.document.querySelector("#open-roadmaps").getAttribute("aria-labelledby"), "open-roadmaps-heading");
    assert.equal(window.document.querySelector("#completed-roadmaps").getAttribute("aria-labelledby"), "completed-roadmaps-heading");
    assert.equal(window.document.querySelectorAll(".card-heading h3").length, 9);
    assert.equal(window.document.querySelectorAll(".increment h4").length, 18);
    assert.match(window.document.querySelector("#completed-roadmaps .increment").textContent, /Keep recorded detail.*verifying/);
    assert.equal(window.document.querySelectorAll(".metric strong")[2].textContent, "4");
    response.roadmaps[1].status = "completed";
    response.source_digest = "section-regrouped";
    window.document.querySelector("#refresh").click();
    await pause();
    assert.deepEqual(ids("#completed-roadmaps"), ["new-completed", "new-open", "tie-c-complete", "tie-d-final", "undated-complete"]);
    assert.deepEqual(ids("#open-roadmaps"), ["tie-a-open", "tie-b-open", "old-ready", "undated-open"]);
    assert.equal(response.roadmaps[1].created_at, "2026-10-22T11:00:00.000000Z");
  } finally { window.close(); }
});

test("roadmap section filtering and empty states preserve navigation and dynamic refresh", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  let response = {
    schema_version: "development-review-v1", source_digest: "filter-first",
    roadmaps: [
      { id: "open", title: "Open outcome", status: "executing", increments: [] },
      { id: "done", title: "Completed outcome", status: "completed", increments: [] },
    ], work_items: [], evaluations: [], feedback: [], diagnostics: [],
  };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  const search = value => { window.document.querySelector("#search").value = value; window.document.querySelector("#search").dispatchEvent(new window.Event("input")); };
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    search("Completed outcome");
    assert.equal(window.document.querySelectorAll("#items article").length, 1);
    assert.match(window.document.querySelector("#open-roadmaps .empty").textContent, /No matching open roadmaps/);
    assert.equal(window.document.querySelector("#completed-roadmaps .card-heading h3").textContent, "Completed outcome");
    search("no-match");
    assert.equal(window.document.querySelectorAll("#items article").length, 0);
    assert.match(window.document.querySelector("#completed-roadmaps .empty").textContent, /No matching completed roadmaps/);
    search("");
    response.roadmaps = [response.roadmaps[1]];
    response.source_digest = "only-completed";
    window.document.querySelector("#refresh").click();
    await pause();
    assert.match(window.document.querySelector("#open-roadmaps .empty").textContent, /No open roadmaps/);
    window.document.querySelector('[data-view="work_items"]').click();
    assert.equal(window.document.querySelectorAll(".roadmap-section").length, 0);
    assert.match(window.document.querySelector("#items").textContent, /No work items yet/);
    window.document.querySelector('[data-view="roadmaps"]').click();
    response.roadmaps = [];
    response.source_digest = "no-roadmaps";
    window.document.querySelector("#refresh").click();
    await pause();
    assert.equal(window.document.querySelectorAll(".roadmap-section").length, 2);
    assert.match(window.document.querySelector("#completed-roadmaps .empty").textContent, /No completed roadmaps yet/);
    assert.equal(window.document.querySelectorAll("#items article").length, 0);
  } finally { window.close(); }
});

test("review defaults dark and remembers only a valid explicit color preference", async () => {
  for (const stored of [null, "dark", "light", "<img src=x onerror=alert(1)>", "LIGHT"]) {
    const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
    const { window } = dom;
    if (stored !== null) window.localStorage.setItem("aisb-review-theme-v1", stored);
    window.fetch = async () => ({ ok: true, json: async () => ({ schema_version: "development-review-v1", source_digest: "theme", roadmaps: [], work_items: [], evaluations: [], feedback: [], diagnostics: [] }) });
    window.setInterval = () => 1;
    try {
      assert.equal(window.document.documentElement.dataset.theme, "dark");
      window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
      await pause();
      const expected = stored === "light" ? "light" : "dark";
      assert.equal(window.document.documentElement.dataset.theme, expected);
      assert.equal(window.localStorage.getItem("aisb-review-theme-v1"), stored, "initial default is not an explicit user choice");
      const button = window.document.querySelector("header #theme-toggle");
      assert.equal(button.type, "button");
      assert.equal(button.textContent, expected === "dark" ? "Light mode" : "Dark mode");
      assert.match(button.getAttribute("aria-label"), new RegExp(`Current theme: ${expected}`));
      button.click();
      const next = expected === "dark" ? "light" : "dark";
      assert.equal(window.document.documentElement.dataset.theme, next);
      assert.equal(window.localStorage.getItem("aisb-review-theme-v1"), next);
      assert.match(button.getAttribute("aria-label"), new RegExp(`Switch to ${expected} mode`));
      assert.equal(window.document.querySelectorAll("img").length, 0);
      assert.equal(window.document.querySelectorAll(".roadmap-section").length, 2);
      button.click();
      assert.equal(window.document.documentElement.dataset.theme, expected);
      assert.equal(window.localStorage.getItem("aisb-review-theme-v1"), expected);
    } finally { window.close(); }
  }
});

test("review theme storage failure leaves theme action and live navigation usable", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  Object.defineProperty(window, "localStorage", { get() { throw new Error("synthetic-private-storage-detail"); } });
  window.fetch = async () => ({ ok: true, json: async () => ({ schema_version: "development-review-v1", source_digest: "theme-no-storage", roadmaps: [], work_items: [], evaluations: [], feedback: [], diagnostics: [] }) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    assert.equal(window.document.documentElement.dataset.theme, "dark");
    window.document.querySelector("#theme-toggle").click();
    assert.equal(window.document.documentElement.dataset.theme, "light");
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(window.document.querySelector("#connection").textContent, "Live · JSON connected");
    window.document.querySelector('[data-view="work_items"]').click();
    assert.equal(window.document.querySelector("h1").textContent, "Work items");
    assert.doesNotMatch(window.document.body.textContent, /synthetic-private-storage-detail/);
  } finally { window.close(); }
});

test("consolidated security history stays inspectable and searchable without a duplicate execution card", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const criteria = [{ id: "native-check", description: "Actual native proof", outcome: "pending" }];
  const owner = { id: "security-findings-refresh", title: "Unified security delivery", status: "blocked", current_increment: "current",
    blocker_count: 1, blockers: [humanIssue("A permitted independent review is needed.", "This review needs an allowed independent reviewer.", "Arrange the permitted review of Assets access controls.")],
    increments: [{ id: "current", number: 1, title: "Current authority", status: "blocked", criteria, chunks_planned: 0, chunks_complete: 0 }],
    merged_history: [{ id: "security-vulnerability-remediation", title: "Legacy <img src=x onerror=alert(1)>", status: "blocked",
      summary: "Keep completed history and current pending proof separate", increments: [{ id: "old", number: 5, title: "Legacy runtime", status: "blocked", criteria,
        chunks: [{ title: "Historical chunk", status: "completed", summary: "Recorded earlier" }] }],
      criterion_owners: [{ increment_id: "old", criterion_id: "old-check", owner_increment_id: "current", owner_criterion_id: "native-check",
        related_owners: [{ increment_id: "current", criterion_id: "other-check" }], summary: "Native proof remains required" }] }],
  };
  window.fetch = async () => ({ ok: true, json: async () => ({ schema_version: "development-review-v1", source_digest: "merged",
    roadmaps: [owner], work_items: [], evaluations: [], feedback: [], diagnostics: [] }) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.equal(window.document.querySelectorAll("article.card").length, 1);
    assert.equal(window.document.querySelectorAll("img").length, 0);
    const history = window.document.querySelector(".merged-history");
    assert.match(history.textContent, /Historical chunk: completed/);
    assert.equal(history.querySelector(".status").textContent, "archived pending");
    assert.match(history.textContent, /no legacy or current qualification pass is inferred/i);
    assert.match(history.textContent, /Required companion checks: current\/other-check/);
    assert.equal(window.document.querySelector(".card-heading > .status").textContent, "blocked");
    const search = window.document.querySelector("#search");
    search.value = "security-vulnerability-remediation"; search.dispatchEvent(new window.Event("input"));
    assert.equal(window.document.querySelectorAll("article.card").length, 1);
    [...window.document.querySelectorAll(".merged-history button")].find(b => b.textContent === "View owning increment").click();
    assert.equal(search.value, "security-findings-refresh");
    assert.equal(window.document.querySelectorAll("#open-roadmaps article.card").length, 1);
    assert.equal(window.document.querySelectorAll("#completed-roadmaps article.card").length, 0);
    assert.equal([...window.document.querySelectorAll(".increment")].find(d => d.querySelector("summary").textContent.includes("Current authority")).open, true);
  } finally { window.close(); }
});

test("review color tokens preserve text and control contrast in both themes", () => {
  const css = readFileSync("dev-tools/review-site/style.css", "utf8");
  const luminance = hex => {
    const value = hex.length === 4 ? hex.slice(1).split("").map(c => c + c).join("") : hex.slice(1);
    const channels = [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  for (const [name, pattern] of [["dark", /:root\{([^}]+)\}/], ["light", /:root\[data-theme="light"\]\{([^}]+)\}/]]) {
    const tokens = Object.fromEntries([...css.match(pattern)[1].matchAll(/--([a-z-]+):(#[0-9a-f]+)/g)].map(m => [m[1], m[2]]));
    const contrast = (a, b) => { const values = [luminance(tokens[a]), luminance(tokens[b])].sort((x, y) => x - y); return (values[1] + 0.05) / (values[0] + 0.05); };
    for (const [foreground, background] of [["ink", "card"], ["muted", "card"], ["muted", "aside"], ["green", "paper"], ["neutral-ink", "neutral-bg"], ["good-ink", "good-bg"], ["danger", "bad-bg"], ["error-ink", "error-bg"], ["mark-ink", "mark-bg"]]) {
      assert.ok(contrast(foreground, background) >= 4.5, `${name} ${foreground}/${background} text contrast`);
    }
    assert.ok(contrast("focus", "paper") >= 3, `${name} focus contrast`);
    assert.ok(contrast("line", "card") >= 3, `${name} control boundary contrast`);
  }
  assert.doesNotMatch(css, /filter\s*:\s*invert/);
});

test("review requirement bullets retain shared context, one qualification and canonical fallback", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), {
    runScripts: "outside-only", url: "http://127.0.0.1:8766",
  });
  const { window } = dom;
  const description = "Models load safely. Memory, staging and cleanup stay bounded.";
  const criterion = { id: "bounded", description, outcome: "pending", evaluation_mode: "agent-executable-technical",
    blockers: [humanIssue("Private test access is needed.", "The real private publication test cannot run without an authorized credential.", "Configure the private test repository through the approved credential store.")],
    qualification: "controlled-environment", requirements: [
      { text: "Models load safely." }, { text: "Memory,", children: [{ text: "staging and cleanup stay bounded." }] },
    ] };
  let response = {
    schema_version: "development-review-v1", source_digest: "requirements-first",
    roadmaps: [{ id: "fixture", title: "Readable criteria", status: "blocked", current_increment: "one", increments: [
      { id: "one", number: 1, title: "Qualify actual behavior", status: "blocked", objective: "Keep canonical requirements",
        chunks_complete: 0, chunks_planned: 0, criteria: [criterion] },
    ] }], work_items: [], evaluations: [], feedback: [], diagnostics: [],
  };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    assert.equal(window.document.querySelectorAll(".criteria > li > .status").length, 1);
    assert.equal(window.document.querySelector(".criteria > li > .status").textContent, "technical check pending");
    assert.equal(window.document.querySelectorAll(".criterion-requirements > li").length, 2);
    assert.equal(window.document.querySelectorAll(".requirement-children > li").length, 1);
    assert.equal(window.document.querySelectorAll(".criterion-requirements .status").length, 0);
    assert.equal(window.document.querySelector(".original-criterion p").textContent, description);
    const blockers = window.document.querySelector(".criterion-blockers");
    assert.equal(blockers.querySelector("h5").textContent, "Blockers");
    assert.match(blockers.textContent, /Why it matters: The real private publication test cannot run/);
    assert.match(blockers.textContent, /Your action: Configure the private test repository/);
    assert.equal(blockers.querySelectorAll(".status,details").length, 0);
    assert.ok(window.document.querySelector(".criterion-requirement-body").compareDocumentPosition(blockers) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.match(window.document.querySelector(".increment").textContent, /0 \/ 0 tasks · 0 \/ 1 criteria passed/);
    response = structuredClone(response);
    response.source_digest = "requirements-fallback";
    response.roadmaps[0].increments[0].criteria[0].requirements = [{ text: "Silently omit resource requirements." }];
    window.document.querySelector("#refresh").click();
    await pause();
    assert.equal(window.document.querySelector(".criterion-requirements").textContent, description);
    assert.equal(window.document.querySelectorAll(".criterion-requirements > li").length, 1);
    assert.doesNotMatch(window.document.body.textContent, /Silently omit/);
    response.source_digest = "requirements-hostile";
    const hostile = "<img src=x onerror=alert(1)> remains inert.";
    response.roadmaps[0].increments[0].criteria[0].description = hostile;
    response.roadmaps[0].increments[0].criteria[0].requirements = [{ text: hostile }];
    window.document.querySelector("#refresh").click();
    await pause();
    assert.equal(window.document.querySelectorAll("img").length, 0);
    assert.equal(window.document.querySelector(".criterion-requirements").textContent, hostile);
    assert.equal(window.document.querySelector(".criteria > li > .status").textContent, "technical check pending");
  } finally { window.close(); }
});

test("review shows full proposal details and honest preapproval or queued chunk planning", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), {
    runScripts: "outside-only", url: "http://127.0.0.1:8766",
  });
  const { window } = dom;
  let response = {
    schema_version: "development-review-v1", source_digest: "draft-proposal",
    roadmaps: [{ id: "proposal", title: "Complete proposal", status: "roadmap-review", current_increment: "none",
      increments: [{ id: "first", number: 1, title: "Useful workflows", status: "pending", objective: "Build actual tests",
        chunks_complete: 0, chunks_planned: 0, chunks: [], chunk_plan_pending_approval: true,
        criteria: [{ id: "behavior", description: "Safe behavior remains required.", outcome: "missing" }],
        proposal: { work_packages: [{ id: "public-ui", title: "Create actual UI tests", outcome: "Run and fix defects through real host UI." }],
          depends_on: ["prior-daily-journeys"], deliverables: ["Source-bound coverage report"], verification: ["Execute current UI regressions"],
          excluded: ["<img src=x onerror=alert(1)> external effects"], rollback: "Restore the secure prior path" },
      }] }], work_items: [], evaluations: [], feedback: [], diagnostics: [],
  };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    const body = () => window.document.querySelector(".increment").textContent;
    assert.match(body(), /Implementation task plan is created after roadmap approval/);
    assert.doesNotMatch(body(), /0 \/ 0 tasks|No task plan recorded/);
    assert.match(body(), /Create actual UI tests/);
    assert.match(body(), /Depends on increments/);
    assert.match(body(), /prior-daily-journeys/);
    assert.match(body(), /Source-bound coverage report/);
    assert.match(body(), /Execute current UI regressions/);
    assert.match(body(), /Restore the secure prior path/);
    assert.equal(window.document.querySelectorAll(".proposal-detail .status,.work-chunk").length, 0);
    assert.equal(window.document.querySelectorAll("img").length, 0);
    response = structuredClone(response);
    response.source_digest = "approved-queued-proposal";
    response.roadmaps[0].status = "increment-research";
    response.roadmaps[0].increments[0].chunk_plan_pending_approval = false;
    response.roadmaps[0].increments[0].chunk_plan_pending_start = true;
    window.document.querySelector("#refresh").click();
    await pause();
    assert.match(body(), /Implementation task plan is created when this increment starts/);
    assert.doesNotMatch(body(), /after roadmap approval|0 \/ 0 tasks/);
    assert.match(body(), /0 \/ 1 criteria passed/);
    response.source_digest = "active-missing-plan";
    response.roadmaps[0].increments[0].status = "verifying";
    response.roadmaps[0].increments[0].chunk_plan_pending_start = false;
    window.document.querySelector("#refresh").click();
    await pause();
    assert.match(body(), /No task plan recorded for this increment/);
  } finally { window.close(); }
});

test("roadmap labels distinguish queued pending, in-progress, approval and actual blockers", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), {
    runScripts: "outside-only", url: "http://127.0.0.1:8766",
  });
  const { window } = dom;
  const response = { schema_version: "development-review-v1", source_digest: "status-labels",
    roadmaps: [
      { id: "queued", title: "Queued", status: "ready", blocker_count: 0, increments: [] },
      { id: "active", title: "Active", status: "executing", blocker_count: 0, increments: [] },
      { id: "proposal", title: "Proposal", status: "roadmap-review", blocker_count: 0, increments: [] },
      { id: "real-gap", title: "Real gap", status: "blocked", blocker_count: 1, increments: [],
        blockers: [{ id: "review-access", ...humanIssue("An allowed independent review is needed.", "This review requires the repository owner to arrange access.", "Arrange the permitted independent review.") }] },
      { id: "stale-label", title: "No actual blocker", status: "blocked", blocker_count: 0, current_increment: "none", increments: [] },
      { id: "qualification", title: "Qualification", status: "implementation-complete-qualification-pending", blocker_count: 0, increments: [] },
      { id: "finalize", title: "Finalize", status: "roadmap-ready-to-close", blocker_count: 0, increments: [] },
      { id: "done", title: "Done", status: "completed", blocker_count: 0, increments: [] },
    ], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8"));
    await pause();
    assert.deepEqual([...window.document.querySelectorAll(".card-heading > .status")].map(n => n.textContent),
      ["pending", "in progress", "awaiting approval", "blocked", "status review needed", "pending qualification", "ready to finalize", "completed"]);
    assert.equal(response.roadmaps[0].status, "ready");
    assert.equal(response.roadmaps[4].status, "blocked");
    assert.match(window.document.querySelector(".status-review-note").textContent, /The agent must review this status/);
    assert.match(window.document.querySelector(".roadmap-blockers").textContent, /An allowed independent review is needed/);
    assert.match(window.document.querySelector(".roadmap-blockers").textContent, /Your action: Arrange the permitted independent review/);
    assert.equal(window.document.querySelector(".roadmap-blockers").querySelectorAll("details").length, 0);
    const legend = window.document.querySelector(".roadmap-status-legend");
    assert.equal(legend.getAttribute("aria-labelledby"), "roadmap-status-key");
    assert.equal(window.document.querySelector("#items").firstElementChild, legend);
    assert.equal(window.document.querySelector(".roadmap-section").id, "open-roadmaps");
    for (const text of ["technical check pending", "Qualification not recorded", "This does not mean its test failed", "Reviewed local support", "the parent roadmap is not thereby qualified", "Paused for approval", "Ready to finalize"])
      assert.ok(legend.textContent.includes(text), text);
    assert.match(window.document.querySelector("#summary").textContent, /1In progress/);
    assert.match(window.document.querySelector("#summary").textContent, /1Human actions needed/);
  } finally { window.close(); }
});

test("review assigns agent work and human blockers clearly without displaying technical source text", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const issue = { id: "safe-restart", action_owner: "agent", summary: "Private technical staging-fence implementation detail.",
    prevents: "Internal ownership proof is not composed.", required_action: "Internal native qualification specification.",
    plain_language: { needed: "Finish the safe restart checks for low-memory mode.", responsible_role: "Coding agent",
      prevents: "The software must protect temporary model files before another low-memory test can start.",
      user_action: "None. The agent will finish the code and tests.", action: "Finish and test file protection, disk limits and worker shutdown.",
      done_when: "The restart and cleanup tests pass without changing completed model accuracy results." } };
  let response = { schema_version: "development-review-v1", source_digest: "agent-pending-first",
    roadmaps: [{ id: "low-memory", title: "Low-memory mode", status: "executing", blocker_count: 0, blockers: [], pending_work: [issue], current_increment: "one",
      increments: [{ id: "one", number: 1, title: "Safe restart", status: "verifying", chunks_complete: 0, chunks_planned: 0, criteria: [
        { id: "checked", description: "Required tests remain pending.", evaluation_mode: "agent-executable-technical", outcome: "pending", blockers: [], pending_work: [issue] } ] }] }],
    work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    assert.equal(window.document.querySelectorAll(".criterion-blockers,.roadmap-blockers,.blocker-technical-details").length, 0);
    for (const section of [".roadmap-pending-work", ".criterion-pending-work"]) {
      const text = window.document.querySelector(section).textContent;
      assert.match(text, /Who will act: Coding agent/);
      assert.match(text, /Your action: None/);
      assert.match(text, /Agent work: Finish and test file protection/);
      assert.match(text, /Complete when: The restart and cleanup tests pass/);
    }
    assert.doesNotMatch(window.document.body.textContent, /staging-fence|ownership proof|native qualification specification/);
    assert.equal(window.document.querySelector(".card-heading > .status").textContent, "in progress");
    assert.equal(window.document.querySelector(".criteria > li > .status").textContent, "technical check pending");
    response = structuredClone(response); response.source_digest = "human-needed";
    const human = humanIssue("A permitted independent review is needed.", "This review needs an allowed reviewer.", "Arrange an allowed reviewer for the named access-control change.");
    response.roadmaps[0].status = "blocked"; response.roadmaps[0].blocker_count = 1;
    response.roadmaps[0].blockers = [human]; response.roadmaps[0].increments[0].criteria[0].blockers = [human];
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(window.document.querySelector(".criterion-blockers").textContent, /Who will act: Repository owner/);
    assert.match(window.document.querySelector(".criterion-blockers").textContent, /Your action: Arrange an allowed reviewer/);
    assert.equal(window.document.querySelector(".card-heading > .status").textContent, "blocked");
    response.source_digest = "hostile-copy";
    response.roadmaps[0].increments[0].criteria[0].pending_work[0].plain_language.needed = "<img src=x onerror=alert(1)> remains inert.";
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(window.document.querySelectorAll("img").length, 0);
    assert.match(window.document.querySelector(".criterion-pending-work").textContent, /<img src=x/);
    response.source_digest = "stale-copy";
    response.roadmaps[0].increments[0].criteria[0].pending_work[0].plain_language = { needed: "Unsupported incomplete copy" };
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(window.document.querySelector(".criterion-pending-work").textContent, /Clear action instructions are not yet available/);
    assert.doesNotMatch(window.document.body.textContent, /Unsupported incomplete copy|staging-fence/);
  } finally { window.close(); }
});

test("review presents plain requirement bullets and actions without a technical accordion or outcome change", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const criterion = { id: "safe-loading", description: "Load a model only when enough memory is free.",
    requirements: [{ text: "Keep the approved memory guard." }, { text: "Refuse loading when memory is too low." }],
    user_instructions: { owner: "agent", next_action: "Test the memory check.", completion_proof: "Required tests pass and have a separate review." },
    qualification: "controlled-environment", evaluation_mode: "agent-executable-technical", outcome: "pending", evidence_recorded: true,
    technical_description: "Internal diagnostic must remain off the page." };
  const response = { schema_version: "development-review-v1", presentation_view: "user-v1", source_digest: "plain-user-view",
    roadmaps: [{ id: "safe-models", title: "Safe model loading", objective: "Keep model loading safe.", user_scope: ["Use the current approved limits."],
      status: "executing", blocker_count: 0, current_increment: "one", increments: [{ id: "one", number: 1, title: "Test safe loading", objective: "Test the guard.",
        status: "verifying", user_scope: ["Keep completed accuracy checks closed."], chunks: [], chunks_complete: 0, chunks_planned: 0, criteria: [criterion] }] }],
    work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    const body = window.document.body;
    assert.equal(window.document.querySelectorAll(".original-criterion").length, 0);
    assert.match(body.textContent, /Agent work: Test the memory check/);
    assert.match(body.textContent, /Complete when: Required tests pass and have a separate review/);
    assert.match(body.textContent, /Evidence is recorded/);
    assert.equal(window.document.querySelectorAll(".criterion-requirement-body li").length, 2);
    assert.equal(window.document.querySelectorAll(".user-scope li").length, 2);
    response.source_digest = "maximum-user-bullet";
    criterion.requirements.push({ text: "x".repeat(1500) });
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(window.document.querySelectorAll(".criterion-requirement-body li").length, 3);
    response.source_digest = "unicode-user-bounds";
    criterion.requirements = [{ text: "\u{1f600}".repeat(1500) }];
    criterion.user_instructions.next_action = "\u{1f600}".repeat(2000);
    criterion.user_instructions.completion_proof = "\u{1f600}".repeat(2000);
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(Array.from(window.document.querySelector(".criterion-requirement-body li span").textContent).length, 1500);
    assert.equal(window.document.querySelectorAll(".original-criterion").length, 0);
    assert.match(body.textContent, /Agent work:/);
    assert.doesNotMatch(body.textContent, /Internal diagnostic/);
    assert.equal(window.document.querySelector(".criteria > li > .status").textContent, "technical check pending");
    response.source_digest = "description-recovery";
    response.diagnostics = [{ code: "projection.user-description-unavailable" }];
    criterion.description = "The agent must update this description.";
    criterion.requirements = [{ text: "<img src=x onerror=alert(1)> remains inert." }];
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(window.document.querySelector("#error").textContent, /The agent will update them. Your action: None/);
    assert.equal(window.document.querySelectorAll("img,.criterion-blockers").length, 0);
    assert.equal(window.document.querySelector(".criteria > li > .status").textContent, "technical check pending");
  } finally { window.close(); }
});


test("nested review controller honors approved progress and preserves bounded refusal", () => {
  const body = readFileSync(new URL(import.meta.url), "utf8");
  assert(Buffer.byteLength(body) <= 512 * 1024);
  const source = ts.createSourceFile("control-plane-guard.mjs", body, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const matches = source.statements.filter(statement => ts.isExpressionStatement(statement) &&
    ts.isCallExpression(statement.expression) && statement.expression.expression.getText(source) === "test" &&
    ts.isStringLiteral(statement.expression.arguments[0]) &&
    statement.expression.arguments[0].text === "contributor control plane passes focused behavioral qualification");
  assert.equal(matches.length, 1);
  const callback = matches[0].expression.arguments[1]; assert(ts.isArrowFunction(callback));
  const budgetSource = `
import ast, json, sys
from pathlib import Path
sys.path.insert(0, str(Path.cwd() / "dev-tools/helpers"))
from control_plane import catalog
import run_focused_checks
plan = catalog.plan(Path.cwd(), [], ["review-site", "control-plane"], "runner-budget-fixture")
limits = {item["id"]: item["timeout"] for item in plan["selected"]}
dom_plan = catalog.plan(Path.cwd(), ["dev-tools/review-site/app.js"], ["review-site", "control-plane"], "runner-budget-dom-fixture")
dom = next(item for item in dom_plan["selected"] if item["id"] == "review-site")
assert any(item.startswith("--test-skip-pattern=") for item in dom["argv"])
tree = ast.parse(Path("dev-tools/helpers/run_focused_checks.py").read_text())
calls = [node for node in ast.walk(tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name) and node.func.value.id == "subprocess" and node.func.attr == "run"]
assert len(calls) == 1
value = next(item.value for item in calls[0].keywords if item.arg == "timeout")
if isinstance(value, ast.Constant):
    intermediate = value.value
    ordinary = [value.value] * 3
else:
    assert isinstance(value, ast.Call) and isinstance(value.func, ast.Name) and value.func.id == "profile_command_timeout"
    assert len(value.args) == 1 and ast.unparse(value.args[0]) == "args.profile"
    keywords = {item.arg: ast.unparse(item.value) for item in value.keywords}
    assert keywords == {"regression_test": "regression_test", "argv": "argv"}
    intermediate = run_focused_checks.profile_command_timeout("review-site", argv=list(run_focused_checks.REVIEW_SITE_FULL_COMMAND))
    ordinary = [run_focused_checks.profile_command_timeout(item) for item in [None, "asset-authoring-ui", "review-site-suffix", "review-site"]]
print(json.dumps({"controller": limits["control-plane"], "outer": limits["review-site"], "intermediate": intermediate, "ordinary": ordinary, "dom": dom["timeout"]}))
`;
  const python = process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3");
  const planned = spawnSync(python, ["-B", "-c", budgetSource], { windowsHide: true,
    encoding: "utf8", timeout: 30_000, maxBuffer: 16 * 1024,
  });
  assert.equal(planned.status, 0, "The fixed controller budget plan must be readable.");
  const budgets = JSON.parse(planned.stdout);
  const expectedArgs = ["-B", "dev-tools/helpers/run_control_plane_tests.py"];
  function exercise(elapsedMilliseconds) {
    const calls = [], folders = [];
    const callerEnvironment = Object.freeze({ PYTHON: "fixed-python", NODE_TEST_CONTEXT: "child-v8", KEEP_SETTING: "kept" });
    const sandbox = {
      assert, path, process: { env: callerEnvironment, platform: "win32" },
      createControlPlaneTestEnvironment,
      mkdirSync: (folder, options) => folders.push([folder, options.recursive]),
      spawnSync: (command, args, options) => {
        assert(Number.isSafeInteger(options.timeout) && options.timeout > 0);
        assert.equal(Object.hasOwn(options.env, "NODE_TEST_CONTEXT"), false);
        assert.equal(options.env.KEEP_SETTING, "kept");
        assert.equal(callerEnvironment.NODE_TEST_CONTEXT, "child-v8");
        calls.push({ command, args, timeout: options.timeout, temporary: options.env.TEMP, tmp: options.env.TMP });
        return { status: elapsedMilliseconds <= options.timeout ? 0 : null, stdout: "", stderr: "synthetic bounded timeout" };
      },
    };
    const invoke = () => new vm.Script(`(${callback.getText(source)})()`, { filename: "closed-controller-budget-callback" })
      .runInNewContext(sandbox, { timeout: 1_000 });
    return { calls, folders, invoke };
  }
  for (const elapsed of [203_424, 590_000, 1_190_000, 1_200_001, 1_499_999, 1_500_000]) {
    const trial = exercise(elapsed); trial.invoke();
    assert.equal(trial.calls.length, 1); assert.equal(trial.folders.length, 1);
    assert.equal(trial.calls[0].command, "fixed-python");
    assert.equal(JSON.stringify(trial.calls[0].args), JSON.stringify(expectedArgs));
    assert.equal(trial.calls[0].timeout, budgets.controller * 1000);
    assert.equal(trial.calls[0].temporary, path.resolve(".local-codex/t"));
    assert.equal(trial.calls[0].tmp, trial.calls[0].temporary); assert.equal(trial.folders[0][1], true);
  }
  const refused = exercise(1_500_001);
  assert.throws(refused.invoke, /Contributor qualification failed/);
  assert.equal(budgets.controller, 1500);
  assert.equal(budgets.intermediate, budgets.controller + 30);
  assert.equal(budgets.outer, budgets.intermediate + 30);
  assert.equal(budgets.dom, 1260);
  assert.deepEqual(budgets.ordinary, [270, 270, 270, 270]);
});

const deliveryExecution = elapsed => ({ id: "execution", source: "execution", title: "Measured work", status: "complete",
  metrics: { elapsed_ms: elapsed, check_attempts: 0, check_duration_ms: 0, verification_retries: 0, review_corrections: 0 } });

test("delivery time formats minutes, hours, precision and rounded carries without treating missing values as zero", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const response = { schema_version: "development-review-v1", source_digest: "delivery", roadmaps: [], work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) });
  window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    window.document.querySelector('[data-view="work_items"]').click();
    for (const [elapsed, expected] of [[0, "0m 0s"], [100, "0m 0.1s"], [135200, "2m 15.2s"], [59900, "0m 59.9s"],
      [59950, "1m 0s"], [60000, "1m 0s"], [3599900, "59m 59.9s"], [3599950, "1h 0m 0s"],
      [3800000, "1h 3m 20s"], [86400000, "24h 0m 0s"], [null, "pending"], [undefined, "unavailable"],
      [-1, "unavailable"], [NaN, "unavailable"], [Infinity, "unavailable"], ["60000", "unavailable"], [false, "unavailable"],
      [Number.MAX_SAFE_INTEGER + 1, "unavailable"]]) {
      response.work_items = [deliveryExecution(elapsed)]; response.source_digest += "x";
      window.document.querySelector("#refresh").click(); await pause();
      const delivery = [...window.document.querySelectorAll(".card p")].find(row => row.textContent.startsWith("Delivery time:"));
      assert.equal(delivery.textContent, `Delivery time: ${expected} · Provider cost and tokens: unavailable`, `elapsed ${elapsed}`);
    }
  } finally { window.close(); }
});

test("increment delivery displays measured sums, pending and unavailable counts separately from chunk completion", async () => {
  const dom = new JSDOM(readFileSync("dev-tools/review-site/index.html", "utf8"), { runScripts: "outside-only", url: "http://127.0.0.1:8766" });
  const { window } = dom;
  const chunk = { id: "chunk", chunk_number: 1, title: "Completed chunk", outcome: "Useful result", status: "completed", criteria_ids: [] };
  const increment = { id: "one", number: 1, title: "Increment", status: "completed", criteria: [], chunks: [chunk], chunks_complete: 1, chunks_planned: 1,
    delivery: { elapsed_ms: 3800000, timed_records: 2, pending_records: 1, unavailable_records: 1 } };
  const response = { schema_version: "development-review-v1", source_digest: "delivery-totals", roadmaps: [{ id: "roadmap", title: "Roadmap", status: "executing", increments: [increment] }],
    work_items: [], evaluations: [], feedback: [], diagnostics: [] };
  window.fetch = async () => ({ ok: true, json: async () => structuredClone(response) }); window.setInterval = () => 1;
  try {
    window.eval(readFileSync("dev-tools/review-site/app.js", "utf8")); await pause();
    const panel = () => window.document.querySelector("details.increment");
    assert.equal(panel().open, false);
    assert.match(panel().querySelector(":scope > .delivery-time").textContent, /^Delivery time: 1h 3m 20s · 2 measured · 1 pending · 1 unavailable\. Summed execution durations may overlap\.$/);
    assert.match(panel().querySelector(".work-chunk .delivery-time").textContent, /^Delivery time: Not recorded · Elapsed work time can include waiting and is not assigned to individual tasks\.$/);
    assert.equal(panel().querySelector(".work-chunk .status").textContent, "completed");
    panel().querySelector("summary").click(); await pause();
    increment.delivery = { elapsed_ms: null, timed_records: 0, pending_records: 2, unavailable_records: 1 }; response.source_digest += "x";
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(panel().open, true);
    assert.match(panel().querySelector(":scope > .delivery-time").textContent, /^Delivery time: Not recorded · 0 measured · 2 pending · 1 unavailable\.$/);
    increment.delivery = { elapsed_ms: 0, timed_records: 1, pending_records: 0, unavailable_records: 0 }; response.source_digest += "x";
    window.document.querySelector("#refresh").click(); await pause();
    assert.match(panel().querySelector(":scope > .delivery-time").textContent, /^Delivery time: 0m 0s · 1 measured/);
    increment.delivery = { elapsed_ms: "<img src=x>", timed_records: 1, pending_records: 0, unavailable_records: 0 }; response.source_digest += "x";
    window.document.querySelector("#refresh").click(); await pause();
    assert.equal(panel().querySelector(":scope > .delivery-time").textContent, "Delivery time: Not recorded.");
    assert.equal(window.document.querySelectorAll("img").length, 0);
  } finally { window.close(); }
});
