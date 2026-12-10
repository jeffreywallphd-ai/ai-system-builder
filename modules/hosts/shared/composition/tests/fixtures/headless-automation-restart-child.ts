import assert from "node:assert/strict";
import {lstatSync, readFileSync, realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../../adapters/persistence/sqlite";
import {composeHeadlessHostAutomation} from "../../composeHeadlessHostAutomation";
import {hostAutomationFixture} from "../headless-host-automation.fixture";

async function run() {
  const [, , phase, root, ...extra] = process.argv;
  assert.ok(["reserved", "issued", "unconfirmed"].includes(phase) && root && extra.length === 0);
  assert.equal(path.dirname(root), realpathSync(tmpdir())); assert.equal(realpathSync(root), root);
  assert.match(path.basename(root), /^aisb-chat-restart-[a-zA-Z0-9]+$/);
  const marker = path.join(root, ".owner"), stat = lstatSync(marker), owner = process.env.AISB_RESTART_TEST_OWNER;
  assert.ok(stat.isFile() && stat.nlink === 1 && stat.size === 36 && realpathSync(marker) === marker && owner && /^[a-f0-9-]{36}$/.test(owner));
  assert.equal(readFileSync(marker, "utf8"), owner);
  const policy = resolveLocalSqliteDatabasePolicy({dataRootDirectory: root, databaseFileName: "chat-test.sqlite3"});
  assert.equal(lstatSync(policy.persistenceRootDirectory, {throwIfNoEntry: false}), undefined);
  const db = await openLocalSqliteDatabase({policy}); assert.equal(db.checkHealth().journalMode, "wal");
  const f = hostAutomationFixture(db.documents), assembly = composeHeadlessHostAutomation(f.options);
  const admitted = await assembly.admission.acquire(f.owner); assert.equal(admitted.kind, "admitted");
  if (admitted.kind !== "admitted") assert.fail();
  const exit = () => process.stdout.write("owned admission state saved\n", () => process.exit(73));
  if (phase === "reserved") {exit(); return;}
  const result = await admitted.lease.call({async invoke() {
    if (phase === "issued") {exit(); return new Promise<never>(() => {});}
    return "synthetic accepted work";
  }, async isSettled() {return false;}}, new AbortController().signal);
  assert.equal(result.kind, "unconfirmed"); assert.equal((await assembly.inspect()).phase, "unconfirmed");
  exit(); // Deliberately skip lease/database cleanup; only this new owned child exits.
}
void run().catch(() => {process.stderr.write("The owned admission restart fixture did not qualify.\n"); process.exitCode = 1;});
