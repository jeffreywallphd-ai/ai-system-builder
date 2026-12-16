"""Receipt representation/recovery checks use only isolated synthetic stores."""
import copy
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from control_plane.common import digest, read_json
from control_plane.contracts import ControlError
from control_plane.records import Records, STORAGE_SCHEMA as ARCHIVE_STORAGE_SCHEMA, MAX_ARCHIVE_INPUT_BYTES, MAX_JSON, MAX_ARCHIVES
from control_plane.receipt_storage import ReceiptObjects, REFERENCE_SCHEMA, STORAGE_SCHEMA
from control_plane.storage import canonical_bytes
from test_control_plane_archives import archive_request
from test_control_plane_delivery import Fixture


def synthetic_receipt(identity, label="failed synthetic attempt", passed=False):
    value = {"schema_version": "execution-receipt-v1", "work_id": identity,
        "spec_digest": "1" * 64, "authority_digest": "2" * 64, "source_digest": "3" * 64,
        "head": "4" * 40, "plan": {"selected": [], "plan_digest": "5" * 64},
        "attempts": [{"check_id": "documentation", "status": "passed" if passed else "failed", "synthetic": label}],
        "environment": {"python": "synthetic", "platform": "synthetic"}, "source_stable": passed,
        "qualification": "passed" if passed else "failed", "recorded_at": "2026-01-01T00:00:00Z"}
    value["receipt_digest"] = digest(value)
    return value


def work(identity):
    return {"spec": {"work_id": identity}, "status": "verifying", "claim": None,
        "receipts": [synthetic_receipt(identity)], "reviews": [], "events": []}


def request(records):
    state = records.load()
    return {"schema_version": "receipt-storage-migration-v1", "expected_revision": state["revision"],
        "expected_state_digest": digest(state), "authority_ref": "synthetic-representation-repair"}


class ReceiptStorageTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="cp-receipts-")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.records = Records(self.root)
        self.records.mutate(lambda s: s["work_items"].update({"work-a": work("work-a"), "work-b": work("work-b")}))

    def migrate(self, **kwargs):
        return self.records.externalize_receipts(request(self.records), **kwargs)

    def reference(self):
        return read_json(self.records.path)["state"]["work_items"]["work-a"]["receipts"][0]

    def blob(self):
        return ReceiptObjects(self.root).leaf(self.reference()["object_digest"])[0]

    def inventory(self):
        return {p.relative_to(self.root).as_posix(): p.read_bytes() for p in self.root.rglob("*") if p.is_file() and p.name != "mutation.lock"}

    def test_migration_preserves_exact_work_statuses_claims_order_and_failed_evidence(self):
        self.records.mutate(lambda s: s["work_items"]["work-a"]["receipts"].append(synthetic_receipt("work-a", "later", True)))
        before = self.records.load()
        result = self.migrate()
        after = self.records.load()
        self.assertEqual(before["work_items"], after["work_items"])
        self.assertEqual([digest(w) for w in before["work_items"].values()], [digest(w) for w in after["work_items"].values()])
        self.assertEqual(after["revision"], before["revision"] + 1)
        self.assertEqual(read_json(self.records.path)["schema_version"], STORAGE_SCHEMA)
        ref = self.reference()
        self.assertEqual(ref["schema_version"], REFERENCE_SCHEMA)
        self.assertNotEqual(ref["object_digest"], ref["receipt_digest"])
        self.assertEqual(self.blob().read_bytes(), canonical_bytes(before["work_items"]["work-a"]["receipts"][0]))
        self.assertFalse(result["history_removed"])
        self.assertFalse(result["qualification_changed"])
        self.assertEqual(read_json(self.records.index)["state_digest"], digest(after))

    def test_append_creates_one_new_object_and_preserves_original_bytes(self):
        self.migrate()
        before = self.blob().read_bytes()
        directory = self.blob().parent
        count = len(list(directory.glob("*.json")))
        self.records.mutate(lambda s: s["work_items"]["work-a"]["receipts"].append(synthetic_receipt("work-a", "second")))
        self.assertEqual(len(list(directory.glob("*.json"))), count + 1)
        self.assertEqual(self.blob().read_bytes(), before)
        self.assertEqual(len(self.records.load()["work_items"]["work-a"]["receipts"]), 2)

    def test_legacy_values_stay_inline_and_completed_archive_stays_complete_only(self):
        legacy = {"qualification": "failed", "legacy": [1, True, None]}
        malformed_new = {"schema_version": "execution-receipt-v1", "qualification": []}
        self.records.mutate(lambda s: s["work_items"]["work-b"]["receipts"].extend([legacy, malformed_new]))
        self.migrate()
        wire = read_json(self.records.path)
        self.assertEqual(wire["state"]["work_items"]["work-b"]["receipts"][1:], [legacy, malformed_new])
        with self.assertRaises(ControlError):
            self.records.archive_completed(archive_request(self.records, ["work-a"]))
        self.records.mutate(lambda s: s["work_items"]["work-a"].update(status="complete"))
        before = self.records.load()["work_items"]["work-a"]
        self.records.archive_completed(archive_request(self.records, ["work-a"]))
        self.assertEqual(self.records.load()["work_items"]["work-a"], before)
        original = self.records.path.read_bytes()
        with self.assertRaises(ControlError):
            self.records.mutate(lambda s: s["work_items"]["work-a"]["receipts"].clear())
        self.assertEqual(self.records.path.read_bytes(), original)

    def test_archived_legacy_objects_and_current_receipts_share_original_budgets(self):
        self.records.mutate(lambda s: s["work_items"]["work-b"].update(status="complete"))
        self.records.archive_completed(archive_request(self.records, ["work-b"]))
        before = self.records.load()["work_items"]
        self.assertEqual(read_json(self.records.path)["schema_version"], ARCHIVE_STORAGE_SCHEMA)
        with patch("control_plane.records.MAX_ARCHIVE_INPUT_BYTES", 1):
            with self.assertRaises(ControlError):
                self.migrate()
        self.migrate()
        self.assertEqual(self.records.load()["work_items"], before)
        with patch("control_plane.records.MAX_ARCHIVES", 1), self.assertRaises(ControlError):
            self.records.load()

    def test_approved_byte_allowance_keeps_the_exact_combined_boundary_and_atomic_refusal(self):
        self.assertEqual(MAX_ARCHIVE_INPUT_BYTES, 128 * 1024 * 1024)
        self.assertEqual(MAX_JSON, 8 * 1024 * 1024)
        self.assertEqual(MAX_ARCHIVES, 2048)
        self.records.mutate(lambda s: s["work_items"]["work-b"].update(status="complete"))
        self.records.archive_completed(archive_request(self.records, ["work-b"]))
        self.migrate()
        before = self.records.load()["work_items"]
        inventory = self.inventory()
        archive_bytes = sum(p.stat().st_size for p in self.records._archive_directory().glob("*.json"))
        store = ReceiptObjects(self.root)
        wire = read_json(self.records.path)["state"]["work_items"]
        refs = store.references(wire)
        self.assertEqual(len(refs), 1)
        total = archive_bytes + sum(store.leaf(ref["object_digest"])[1].st_size for _, _, ref in refs)
        with patch("control_plane.records.MAX_ARCHIVE_INPUT_BYTES", total):
            self.assertEqual(self.records.load()["work_items"], before)
            self.records.preflight_mutation(lambda s: None)
            with self.assertRaises(ControlError):
                self.records.preflight_mutation(lambda s: s["work_items"]["work-a"]["receipts"].append(
                    synthetic_receipt("work-a", "must not be published")))
        self.assertEqual(self.inventory(), inventory)
        with patch("control_plane.records.MAX_ARCHIVE_INPUT_BYTES", total - 1), \
                patch.object(self.records, "_read_archive") as archive_read, patch.object(store.__class__, "read") as receipt_read:
            with self.assertRaises(ControlError):
                self.records.load()
            archive_read.assert_not_called()
            receipt_read.assert_not_called()
        self.assertEqual(self.inventory(), inventory)

    def test_stale_duplicate_unknown_and_malformed_migrations_do_not_publish(self):
        good = request(self.records)
        for bad in [{**good, "expected_revision": True}, {**good, "expected_state_digest": "0" * 64},
                    {**good, "command": "never executed"}, {**good, "authority_ref": "../foreign"}]:
            before = self.inventory()
            with self.assertRaises(ControlError):
                self.records.externalize_receipts(bad)
            self.assertEqual(self.inventory(), before)
        self.migrate()
        before = self.inventory()
        with self.assertRaises(ControlError):
            self.migrate()
        self.assertEqual(self.inventory(), before)

    def test_missing_corrupt_linked_and_misbound_objects_fail_closed(self):
        self.migrate()
        path = self.blob()
        original = path.read_bytes()
        path.write_bytes(original.replace(b"failed synthetic attempt", b"altered synthetic attempt"))
        with self.assertRaises(ControlError):
            self.records.load()
        path.write_bytes(original)
        alias = path.with_name("synthetic-link.json")
        os.link(path, alias)
        with self.assertRaises(ControlError):
            self.records.load()
        alias.unlink()
        path.unlink()
        with self.assertRaises(ControlError):
            self.records.load()
        path.write_bytes(original)
        ref = self.reference()
        for bad in [{**ref, "work_id": "work-b"}, {**ref, "receipt_digest": "0" * 64}, {**ref, "object_digest": "../foreign"}]:
            with self.assertRaises(ControlError):
                ReceiptObjects(self.root).read(bad, "work-a")

    def test_reparse_ancestor_refuses(self):
        self.migrate()
        directory = self.blob().parent
        original = Path.lstat
        def substituted(path):
            info = original(path)
            if path == directory:
                return SimpleNamespace(st_mode=info.st_mode, st_file_attributes=0x400)
            return info
        with patch.object(Path, "lstat", substituted), self.assertRaises(ControlError):
            self.records.load()

    def test_old_envelopes_cannot_hide_new_receipt_references(self):
        self.migrate()
        wire = read_json(self.records.path)
        wire["schema_version"] = ARCHIVE_STORAGE_SCHEMA
        wire["storage_digest"] = digest({k: v for k, v in wire.items() if k != "storage_digest"})
        self.records.path.write_bytes(canonical_bytes(wire))
        with self.assertRaises(ControlError):
            self.records.load()

    def test_each_recovery_boundary_preserves_exact_original_values(self):
        for phase in ("archives", "journal", "state"):
            with self.subTest(phase=phase), tempfile.TemporaryDirectory(prefix="cp-receipt-recovery-") as name:
                records = Records(Path(name))
                records.mutate(lambda s: s["work_items"].update({"work-a": work("work-a")}))
                before = records.load()["work_items"]
                with self.assertRaises(OSError):
                    records.externalize_receipts(request(records), fault_after=phase)
                if phase == "archives":
                    records.externalize_receipts(request(records))
                else:
                    self.assertTrue(records._recover())
                    self.assertFalse(records._recover())
                self.assertEqual(records.load()["work_items"], before)

    def test_preflight_publishes_no_state_journal_snapshot_or_receipt_object(self):
        self.migrate()
        before = self.inventory()
        self.records.preflight_mutation(lambda s: s["work_items"]["work-a"]["receipts"].append(synthetic_receipt("work-a", "capacity only")))
        self.assertEqual(self.inventory(), before)
        with patch("control_plane.records.MAX_ARCHIVE_INPUT_BYTES", 1), self.assertRaises(ControlError):
            self.records.preflight_mutation(lambda s: None)
        self.assertEqual(self.inventory(), before)

    def test_physical_capacity_denial_preserves_every_file_before_object_publication(self):
        before = self.inventory()
        with patch("control_plane.records.MAX_JSON", 128), self.assertRaises(ControlError):
            self.migrate()
        self.assertEqual(self.inventory(), before)

    def test_duplicate_references_are_independent_and_budgeted_before_hydration(self):
        self.migrate()
        original = self.records.load()["work_items"]["work-a"]["receipts"][0]
        self.records.mutate(lambda s: s["work_items"]["work-a"]["receipts"].append(copy.deepcopy(original)))
        loaded = self.records.load()["work_items"]["work-a"]["receipts"]
        loaded[0]["attempts"][0]["synthetic"] = "caller-local mutation"
        self.assertEqual(loaded[1], original)
        self.assertEqual(self.records.load()["work_items"]["work-a"]["receipts"], [original, original])
        with patch("control_plane.records.MAX_ARCHIVE_INPUT_BYTES", 1), patch.object(ReceiptObjects, "read") as read:
            with self.assertRaises(ControlError):
                self.records.load()
            read.assert_not_called()

    def test_existing_different_object_is_preserved_and_never_overwritten(self):
        self.migrate()
        next_receipt = synthetic_receipt("work-a", "new actual synthetic attempt")
        path, _ = ReceiptObjects(self.root).leaf(digest(next_receipt))
        path.write_bytes(b'{"unknown":"preserve this synthetic object"}\n')
        before = self.inventory()
        with self.assertRaises(ControlError):
            self.records.mutate(lambda s: s["work_items"]["work-a"]["receipts"].append(next_receipt))
        self.assertEqual(self.inventory(), before)

    def test_oversized_objects_and_unknown_reference_fields_refuse(self):
        self.migrate()
        original = self.blob().read_bytes()
        with patch("control_plane.receipt_storage.MAX_JSON", len(original) - 1), self.assertRaises(ControlError):
            self.records.load()
        before = self.inventory()
        with self.assertRaises(ControlError):
            ReceiptObjects(self.root).read({**self.reference(), "unknown": "not allowed"}, "work-a")
        self.assertEqual(self.inventory(), before)

    def test_file_in_directory_position_is_preserved_without_publication(self):
        directory = self.root / ".local-codex/control-plane/receipts"
        directory.write_bytes(b"preserve this synthetic file")
        before = self.inventory()
        with self.assertRaises(ControlError):
            self.migrate()
        self.assertEqual(self.inventory(), before)

    def test_changed_directory_identity_never_publishes_a_live_reference(self):
        store = ReceiptObjects(self.root)
        directory, _ = store.directory()
        directory.mkdir()
        original = self.records.path.read_bytes()
        receipt = synthetic_receipt("work-a", "new isolated publication")
        leaf, raced = store.leaf, False
        def replace_before_create(identity):
            nonlocal raced
            path, info = leaf(identity)
            if not raced and info is None:
                raced = True
                directory.rename(directory.with_name("receipts-original"))
                directory.mkdir()
            return path, info
        with patch.object(store, "leaf", replace_before_create), self.assertRaises(ControlError):
            store.publish({digest(receipt): canonical_bytes(receipt)})
        self.assertEqual(self.records.path.read_bytes(), original)
        self.assertEqual(self.records.load()["work_items"]["work-a"]["receipts"], [synthetic_receipt("work-a")])
class VerificationCapacityTests(Fixture):
    def test_predictably_full_store_denies_before_executing_checks(self):
        self.repository()
        self.put("docs/result.md", "completed\n")
        before = self.work.records.path.read_bytes()
        with patch("control_plane.records.MAX_JSON", len(before) + 512), patch("control_plane.work.execute") as execute:
            with self.assertRaises(ControlError):
                self.work.verify("fixture-work", "author-run", self.claim)
            execute.assert_not_called()
        self.assertEqual(self.work.records.path.read_bytes(), before)

    def test_only_actual_attempts_enter_the_qualified_receipt(self):
        self.repository()
        self.work.records.externalize_receipts(request(self.work.records))
        result = self.verify()
        self.assertEqual(result["qualification"], "passed")
        work = self.work.records.load()["work_items"]["fixture-work"]
        self.assertEqual(len(work["receipts"]), 1)
        self.assertEqual(work["receipts"][0]["attempts"][0]["status"], "passed")
        self.assertNotIn("m" * 400, json.dumps(work))

    def test_review_completion_and_completed_archive_read_the_original_receipt(self):
        self.repository()
        self.work.records.externalize_receipts(request(self.work.records))
        result = self.verify()
        self.review(result)
        self.work.complete('fixture-work', 'author-run', self.claim)
        before = self.work.records.load()['work_items']['fixture-work']
        self.assertEqual(before['status'], 'complete')
        self.assertEqual(len(before['receipts']), 1)
        self.assertEqual(before['receipts'][0]['receipt_digest'], result['receipt_digest'])
        self.work.records.archive_completed(archive_request(self.work.records, ['fixture-work']))
        self.assertEqual(self.work.records.load()['work_items']['fixture-work'], before)


if __name__ == "__main__":
    unittest.main()
