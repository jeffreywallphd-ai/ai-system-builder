/** Test-only PostgreSQL owner. Importing creates no connection or container. */
import {randomBytes} from "node:crypto";
import {lstat, open, realpath} from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import {openPostgresDatabase, resolvePostgresPoolConfig} from "../../../../modules/adapters/persistence/postgres";
import type {ModelQualificationDatabaseFactory} from "../../../../modules/hosts/shared/composition/tests/headless-model-download-root-fixture";
import type {DatabaseOperator} from "../visual-composer/managed-reference-database.mjs";

const REFERENCE = /^\.local-codex\/managed-reference\/([a-f0-9]{16})\/private-state\.json$/;
const MESSAGE = "Managed model test persistence is unavailable.";
const need: (value: unknown) => asserts value = value => {if (value !== true) throw Error(MESSAGE);};
type Pool = Pick<pg.Pool, "query" | "end" | "on">;
type Owner = {close: () => Promise<void>; settled?: Promise<void>; closed: boolean};

async function readOwned(root: string, relative: string): Promise<string> {
  const target = path.resolve(root, relative); need(target.startsWith(root + path.sep));
  for (let current = target; current !== root; current = path.dirname(current)) {
    const facts = await lstat(current); need(!facts.isSymbolicLink()); need(await realpath(current) === current);
    if (current !== target) need(facts.isDirectory());
  }
  const before = await lstat(target, {bigint: true});
  need(before.isFile() && before.nlink === 1n && before.size > 0n && before.size <= 4096n);
  const handle = await open(target, "r");
  try {
    const opened = await handle.stat({bigint: true});
    need(opened.isFile() && opened.nlink === 1n && opened.dev === before.dev && opened.ino === before.ino && opened.size === before.size);
    const buffer = Buffer.alloc(4097), {bytesRead} = await handle.read(buffer, 0, buffer.length, 0);
    const after = await handle.stat({bigint: true}), named = await lstat(target, {bigint: true});
    need(BigInt(bytesRead) === before.size && after.size === before.size && after.mtimeNs === before.mtimeNs && after.nlink === 1n
      && named.isFile() && named.dev === before.dev && named.ino === before.ino && named.nlink === 1n && !named.isSymbolicLink()
      && await realpath(target) === target);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {await handle.close();}
}

/** Dependency hooks are Source-owned unit fixtures only, never CLI settings. */
export function createManagedTrainingPostgresFactory(repositoryRoot: string, reference: string, dependencies: {
  execute?: DatabaseOperator; createPool?: (config: pg.PoolConfig) => Pool; openStore?: typeof openPostgresDatabase;
} = {}) {
  need(path.isAbsolute(repositoryRoot) && path.resolve(repositoryRoot) === repositoryRoot && !/^[\\/]{2}/.test(repositoryRoot) && REFERENCE.test(reference));
  const createPool = dependencies.createPool ?? (config => new pg.Pool(config));
  const openStore = dependencies.openStore ?? openPostgresDatabase;
  let phase: "new" | "opening" | "ready" | "closing" | "closed" | "unconfirmed" = "new";
  let stage: "admission" | "reference" | "container" | "credential" | "database" | "migration" | "runtime-role" | "runtime-store" | "ready" | "retirement" | "closed" = "admission";
  const owners: Owner[] = [];
  let invalid = false;
  const current = () => need(!invalid);
  let closing: Promise<void> | undefined, databaseRemoved = false, roleRemoved = false;
  const own = (close: () => Promise<void>) => {const value: Owner = {close, closed: false}; owners.push(value); return value;};
  const retire = async (owner: Owner) => {await (owner.settled ??= Promise.resolve().then(owner.close)); owner.closed = true;};
  const retireAll = async () => {
    let failed = false;
    for (const owner of [...owners].reverse()) if (!owner.closed) {try {await retire(owner);} catch {failed = true;}}
    need(!failed);
  };
  const inspect = () => Object.freeze({phase, stage, openOwners: owners.filter(owner => !owner.closed).length, databaseRemoved, roleRemoved});
  const factory: ModelQualificationDatabaseFactory = async folder => {
    need(phase === "new"); phase = "opening";
    try {
      const {IMAGE, assertRestrictedDatabase, docker} = await import("../visual-composer/managed-reference-database.mjs");
      const execute = dependencies.execute ?? docker;
      need(await realpath(repositoryRoot) === repositoryRoot && await realpath(folder) === folder);
      need((await lstat(folder)).isDirectory() && !(await lstat(folder)).isSymbolicLink());
      stage = "reference";
      const raw = await readOwned(repositoryRoot, reference), fixture = JSON.parse(raw);
      need(fixture && typeof fixture === "object" && Object.keys(fixture).sort().join(",") ===
        "container,id,image,name,phase,port,readiness,schema_version");
      const id = REFERENCE.exec(reference)![1]!;
      need(fixture.schema_version === "managed-reference-database-v1" && fixture.id === id && fixture.name === `aisb-qualification-${id}`
        && fixture.image === IMAGE && /^[a-f0-9]{64}$/.test(fixture.container) && fixture.phase === "ready"
        && fixture.readiness === "tcp-authenticated-select-1" && Number.isInteger(fixture.port) && fixture.port >= 1024 && fixture.port <= 65535);
      const currentReference = async () => {
        current(); need(await readOwned(repositoryRoot, reference) === raw); current();
        const values = JSON.parse(execute(["inspect", fixture.container]));
        need(Array.isArray(values) && values.length === 1 && values[0].Id === fixture.container && values[0].Name === "/" + fixture.name);
        assertRestrictedDatabase(values[0], fixture);
        need(values[0].State?.Running === true);
      };
      stage = "container"; await currentReference();
      stage = "credential";
      const secret = await readOwned(repositoryRoot, reference.replace("private-state.json", "postgres.env"));
      const password = /^POSTGRES_PASSWORD=([a-f0-9]{64})$/m.exec(secret)?.[1]; need(typeof password === "string");
      const nonce = randomBytes(8).toString("hex"), database = `aisb_model_${nonce}`, role = `aisb_model_runtime_${nonce}`;
      const runtimePassword = randomBytes(32).toString("hex");
      const adminUrl = `postgresql://postgres:${password}@127.0.0.1:${fixture.port}/qualification_admin`;
      const pool = (connectionString: string) => {
        current();
        const original = createPool({connectionString, max: 1, connectionTimeoutMillis: 5000, statement_timeout: 30000});
        const owner = own(original.end.bind(original)), originalQuery = original.query.bind(original);
        // pg emits idle-client errors outside awaited queries. Consume no raw
        // error/client data; a sticky fence prevents subsequent SQL or removal.
        original.on("error", () => {invalid = true; if (phase !== "closed") phase = "unconfirmed";});
        return {owner, async query(sql: string, values?: unknown[]) {
          current(); const result = await originalQuery(sql, values); current(); return result;
        }};
      };
      stage = "database"; const administrative = pool(adminUrl), query = administrative.query;
      const roleRow = async () => (await query("SELECT oid::text AS oid FROM pg_roles WHERE rolname=$1", [role])).rows;
      const databaseRow = async () => (await query("SELECT oid::text AS oid, datdba::text AS owner FROM pg_database WHERE datname=$1", [database])).rows;
      const oid = (value: unknown) => typeof value === "string" && /^[1-9][0-9]{0,9}$/.test(value);
      await query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${runtimePassword}'`);
      const roles = await roleRow(); need(roles.length === 1 && oid(roles[0].oid)); const roleOid = roles[0].oid;
      await query(`CREATE DATABASE ${database} OWNER postgres`);
      const databases = await databaseRow(); need(databases.length === 1 && oid(databases[0].oid) && oid(databases[0].owner));
      const databaseOid = databases[0].oid, databaseOwner = databases[0].owner;
      await query(`REVOKE CONNECT ON DATABASE ${database} FROM PUBLIC`); await query(`GRANT CONNECT ON DATABASE ${database} TO ${role}`);
      const databaseUrl = adminUrl.replace(/\/qualification_admin$/, `/${database}`);
      stage = "migration"; current(); const migration = await openStore({config: resolvePostgresPoolConfig({DATABASE_URL: databaseUrl, POSTGRES_SSL_MODE: "disable"})});
      const migrationOwner = own(migration.close.bind(migration)); current(); await retire(migrationOwner);
      const setup = pool(databaseUrl);
      await setup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
      await setup.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
      await setup.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`);
      await retire(setup.owner);
      const runtimeUrl = `postgresql://${role}:${runtimePassword}@127.0.0.1:${fixture.port}/${database}`;
      stage = "runtime-role"; const verification = pool(runtimeUrl);
      const flags = (await verification.query("SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname=current_user")).rows;
      need(flags.length === 1 && ["rolsuper", "rolcreatedb", "rolcreaterole", "rolreplication", "rolbypassrls"].every(key => flags[0][key] === false));
      const tables = (await verification.query("SELECT c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)=current_user AS owns_table FROM pg_class c WHERE c.oid='organization_documents'::regclass")).rows;
      need(tables.length === 1 && tables[0].relrowsecurity === true && tables[0].relforcerowsecurity === true && tables[0].owns_table === false);
      need((await verification.query("SELECT COUNT(*)::int AS count FROM organization_documents")).rows[0]?.count === 0);
      await retire(verification.owner);
      stage = "runtime-store"; current(); const runtime = await openStore({config: resolvePostgresPoolConfig({DATABASE_URL: runtimeUrl, POSTGRES_SSL_MODE: "disable"}), migrate: false});
      const runtimeOwner = own(runtime.close.bind(runtime)); current(); need(typeof runtime.documents.publishWithStableReads === "function");
      phase = "ready"; stage = "ready";
      const close = () => closing ??= (async () => {
        phase = "closing"; stage = "retirement";
        try {
          await retire(runtimeOwner); await currentReference();
          const liveDatabase = await databaseRow(), liveRole = await roleRow();
          need(liveDatabase.length === 1 && liveDatabase[0].oid === databaseOid && liveDatabase[0].owner === databaseOwner
            && liveRole.length === 1 && liveRole[0].oid === roleOid);
          need((await query("SELECT COUNT(*)::int AS count FROM pg_stat_activity WHERE datname=$1", [database])).rows[0]?.count === 0);
          await query(`DROP DATABASE ${database}`); need((await databaseRow()).length === 0); databaseRemoved = true;
          const finalRole = await roleRow(); need(finalRole.length === 1 && finalRole[0].oid === roleOid);
          await query(`DROP ROLE ${role}`); need((await roleRow()).length === 0); roleRemoved = true;
          await retireAll(); current(); phase = "closed"; stage = "closed";
        } catch {phase = "unconfirmed"; try {await retireAll();} catch {} throw Error(MESSAGE);}
      })();
      return Object.freeze({documents: runtime.documents, close});
    } catch {
      // Failed/partial acquisition closes known connection owners, but does not
      // discover or adopt objects after an ambiguous CREATE acknowledgement.
      phase = "unconfirmed"; try {await retireAll();} catch {} throw Error(MESSAGE);
    }
  };
  return Object.freeze({open: factory, inspect});
}
