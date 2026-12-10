"""Exercise actual publication/read/recovery at the same JSON byte boundary."""
import argparse
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from test_roadmap import roadmap, security_impact
import test_work_chunk_refinement as refinement


class PublicationSizeTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="roadmap-size-")
        self.addCleanup(self.temporary.cleanup)
        self.repo = Path(self.temporary.name).resolve()
        self.state = roadmap.initial_state(self.repo, {
            "name": "Publication boundary", "slug": "publication-boundary", "objective": "Preserve every approved record."
        })
        roadmap.write_project_files(self.repo, self.state)
        self.event = {"type": "discovery-recorded", "summary": "A bounded publication fixture.", "sources": [],
                      "constraints": ["a" * 3500, "b" * 3500, "c" * 3500],
                      "securityImpact": security_impact(), "decisionRequired": False}
        self.event_file = self.repo / "event.json"
        self.event_file.write_text(json.dumps(self.event), encoding="utf8")
        self.clock = mock.patch.object(roadmap, "now_utc", return_value="2026-11-23T00:00:00Z")
        self.clock.start(); self.addCleanup(self.clock.stop)
        self.updated = roadmap.apply_event(copy.deepcopy(self.state), copy.deepcopy(self.event))
        roadmap.validate_state_shape(self.repo, self.updated)
        self.args = argparse.Namespace(repo=str(self.repo), state=self.state["paths"]["state"],
                                       event_file=str(self.event_file), dry_run=False)

    def snapshot(self):
        return {name: (self.repo / name).read_bytes() for name in self.state["paths"].values()}

    def journal(self):
        with roadmap.publication_lock(self.repo, self.args.state) as path:
            return path

    def fits_compact_only(self):
        envelope = {"before": roadmap.fingerprint(self.state), "successor": self.updated,
                    "previousReport": self.state["paths"]["report"]}
        budget = len(roadmap.canonical_json(envelope).encode("utf8")) + 16
        pretty = (json.dumps(self.updated, indent=2, ensure_ascii=True, sort_keys=True) + "\n").encode("utf8")
        self.assertGreater(len(pretty), budget)
        self.assertLess(len((self.repo / self.args.state).read_bytes()), budget)
        self.assertLess(self.event_file.stat().st_size, budget)
        return budget

    def test_cli_compacts_large_state_without_losing_history(self):
        self.assertEqual(roadmap.MAX_JSON_BYTES, 1048576)
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.fits_compact_only()):
            result = roadmap.command_apply(self.args)
            _, actual = roadmap.load_state(self.repo, self.args.state)
            self.assertEqual(actual, self.updated)
            self.assertEqual(roadmap.fingerprint(actual), roadmap.fingerprint(self.updated))
            roadmap.ensure_documents_match(self.repo, actual)
            self.assertFalse(self.journal().exists())
            self.assertFalse(result["dryRun"])
            raw = (self.repo / self.args.state).read_bytes()
            self.assertLessEqual(len(raw.replace(b"\n", b"\r\n")), roadmap.MAX_JSON_BYTES)

    def test_unpublishable_state_and_envelope_refuse_before_managed_or_journal_writes(self):
        compact = len((roadmap.canonical_json(self.updated) + "\n").encode("utf8"))
        for cap in (compact - 1, compact + 2):
            for dry_run in (True, False):
                with self.subTest(cap=cap, dry_run=dry_run):
                    before = self.snapshot(); args = copy.copy(self.args); args.dry_run = dry_run
                    with mock.patch.object(roadmap, "MAX_JSON_BYTES", cap), mock.patch.object(roadmap, "MAX_PUBLICATION_BYTES", cap), self.assertRaises(roadmap.RoadmapError):
                        roadmap.command_apply(args)
                    self.assertEqual(self.snapshot(), before)
                    self.assertFalse(self.journal().exists())


    def parts_cap(self):
        return len((roadmap.canonical_json(self.updated) + "\n").encode("utf8")) - 1

    def test_companion_publication_and_both_original_readers_keep_complete_history(self):
        before = copy.deepcopy(self.state)
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.parts_cap()):
            result = roadmap.command_apply(self.args)
            _, actual = roadmap.load_state(self.repo, self.args.state)
            self.assertEqual(actual, self.updated)
            self.assertEqual(roadmap.fingerprint(actual), roadmap.fingerprint(self.updated))
            roadmap.ensure_documents_match(self.repo, actual)
            index = json.loads((self.repo / self.args.state).read_text(encoding="utf8"))
            self.assertEqual(index["storageVersion"], roadmap.storage_codec().PARTS_VERSION)
            for part in index["parts"]:
                raw = roadmap.read_record_part(self.repo, self.args.state, part["sha256"])
                self.assertEqual(len(raw), part["contentBytes"])
                self.assertLessEqual(len(raw), roadmap.MAX_JSON_BYTES)
            self.assertFalse(self.journal().exists())
            self.assertFalse(result["dryRun"])
        self.assertEqual(before, self.state)

    def test_all_actual_record_sets_preflight_before_any_part_or_index_write(self):
        before = self.snapshot()
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.parts_cap()):
            invalid = {"content": "{}", "parts": {"f" * 64: "unreferenced"}}
            with mock.patch.object(roadmap, "publication_journal_files", return_value=invalid), \
                 mock.patch.object(roadmap, "atomic_write") as writes, self.assertRaises(roadmap.RoadmapError):
                roadmap.command_apply(self.args)
            writes.assert_not_called()
        self.assertEqual(self.snapshot(), before)
        self.assertFalse((self.repo / Path(self.args.state).parent / "record-parts").exists())

    def test_companion_parts_precede_journal_and_original_recovery_repairs_both_index_positions(self):
        for stage in ("journal", "state", "roadmap"):
            with self.subTest(stage=stage):
                # A fresh independent fixture for each crash boundary.
                self.setUp()
                original = roadmap.atomic_write
                journal = self.journal()
                target = journal if stage == "journal" else self.repo / self.state["paths"]["state" if stage == "state" else "roadmap"]
                before = self.snapshot()
                def interrupted(path, content):
                    if path == target: raise OSError("synthetic publication interruption")
                    original(path, content)
                with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.parts_cap()):
                    with mock.patch.object(roadmap, "atomic_write", side_effect=interrupted), self.assertRaises(OSError):
                        roadmap.command_apply(self.args)
                    directory = self.repo / Path(self.args.state).parent / "record-parts"
                    preserved = {p.name: roadmap.read_record_part(self.repo, self.args.state, p.stem) for p in directory.iterdir() if p.suffix == ".json"}
                    self.assertTrue(preserved)
                    self.assertFalse(any(name.endswith(".tmp") for name in preserved))
                    if stage == "journal":
                        self.assertEqual(self.snapshot(), before); self.assertFalse(journal.exists())
                        roadmap.command_apply(self.args)
                    else:
                        self.assertTrue(journal.exists())
                        recovered = roadmap.read_json(journal, "journal", stored=True,
                            read_part=lambda key: roadmap.read_record_part(self.repo, self.args.state, key))
                        self.assertEqual(recovered["successor"], self.updated)
                        roadmap.command_render(self.args)
                    _, actual = roadmap.load_state(self.repo, self.args.state)
                    self.assertEqual(actual, self.updated)
                    roadmap.ensure_documents_match(self.repo, actual)
                    self.assertFalse(journal.exists())
                    for name, content in preserved.items(): self.assertEqual(roadmap.read_record_part(self.repo, self.args.state, name[:-5]), content)


    def test_recovery_admits_the_actual_journal_and_successor_before_any_write(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.parts_cap()):
            files = roadmap.state_publication_files(self.updated)
            recovery = roadmap.publication_journal_files(roadmap.fingerprint(self.state), self.updated, self.state["paths"]["report"])
            parts = roadmap.preflight_record_parts(files, recovery)
            state_cost = len(files["content"]) + files["content"].count("\n") + sum(map(len, files["parts"].values()))
            union_cost = sum(len(row["content"]) + row["content"].count("\n") for row in (files, recovery)) + sum(map(len, parts.values()))
            self.assertGreater(union_cost, state_cost)
            roadmap.prepare_record_parts(self.repo, self.args.state, files, recovery)
            journal = self.journal(); roadmap.atomic_write(journal, recovery["content"])
            before, original = self.snapshot(), journal.read_bytes()
            with mock.patch.object(roadmap, "MAX_PUBLICATION_BYTES", state_cost), self.assertRaises(roadmap.RoadmapError):
                roadmap.recover_publication(self.repo, journal, self.args.state)
            self.assertEqual(self.snapshot(), before); self.assertEqual(journal.read_bytes(), original)
            # The original intact envelope can recover under its actual valid budget.
            roadmap.recover_publication(self.repo, journal, self.args.state)
            self.assertEqual(roadmap.load_state(self.repo, self.args.state)[1], self.updated)
            self.assertFalse(journal.exists())

    def test_occupied_bad_parts_are_not_replaced_or_used_as_recovery_proof(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.parts_cap()):
            files = roadmap.state_publication_files(self.updated)
            key = next(iter(files["parts"]))
            selected = roadmap.record_part_path(self.repo, self.args.state, key, create=True)
            selected.write_bytes(b"foreign occupied bytes")
            before = self.snapshot()
            with self.assertRaises(roadmap.RoadmapError): roadmap.command_apply(self.args)
            self.assertEqual(selected.read_bytes(), b"foreign occupied bytes")
            self.assertEqual(self.snapshot(), before)
            self.assertFalse(self.journal().exists())

    def test_part_identity_occupied_during_publish_is_never_overwritten(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.parts_cap()):
            files = roadmap.state_publication_files(self.updated)
            key, content = next(iter(files["parts"].items()))
            target = roadmap.record_part_path(self.repo, self.args.state, key, create=True)
            method = "rename" if roadmap.os.name == "nt" else "link"
            original = getattr(roadmap.os, method)
            before = self.snapshot()

            def race(source, destination, *args, **kwargs):
                if Path(destination) == target:
                    target.write_bytes(b"independently occupied identity")
                return original(source, destination, *args, **kwargs)

            with mock.patch.object(roadmap.os, method, side_effect=race), self.assertRaises(roadmap.RoadmapError):
                roadmap.prepare_record_parts(self.repo, self.args.state, files)
            self.assertEqual(target.read_bytes(), b"independently occupied identity")
            self.assertNotEqual(target.read_bytes(), content.encode("ascii"))
            self.assertEqual(self.snapshot(), before)
            self.assertFalse(any(target.parent.glob(".record-part-*.tmp")))

    def test_missing_or_changed_recovery_part_preserves_journal_and_managed_state(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.parts_cap()):
            files = roadmap.state_publication_files(self.updated)
            recovery = roadmap.publication_journal_files(roadmap.fingerprint(self.state), self.updated,
                                                       self.state["paths"]["report"])
            roadmap.prepare_record_parts(self.repo, self.args.state, files, recovery)
            journal = self.journal(); roadmap.atomic_write(journal, recovery["content"])
            key = next(iter(recovery["parts"]))
            target = roadmap.record_part_path(self.repo, self.args.state, key)
            original, saved_journal, before = target.read_bytes(), journal.read_bytes(), self.snapshot()
            for content in (None, b"corrupt recovery part"):
                if content is None: target.unlink()
                else: target.write_bytes(content)
                with self.assertRaises(roadmap.RoadmapError):
                    roadmap.recover_publication(self.repo, journal, self.args.state)
                self.assertEqual(self.snapshot(), before)
                self.assertEqual(journal.read_bytes(), saved_journal)
                target.write_bytes(original)
            roadmap.recover_publication(self.repo, journal, self.args.state)
            self.assertEqual(roadmap.load_state(self.repo, self.args.state)[1], self.updated)
            self.assertFalse(journal.exists())

    def test_small_state_keeps_pretty_json_and_crlf_boundary_uses_complete_compact_json(self):
        self.assertEqual((self.repo / self.args.state).read_text(encoding="utf8"),
                         json.dumps(self.state, indent=2, ensure_ascii=True, sort_keys=True) + "\n")
        pretty = json.dumps(self.updated, indent=2, ensure_ascii=True, sort_keys=True) + "\n"
        cap = len(pretty.encode("utf8"))
        self.assertGreater(len(pretty.replace("\n", "\r\n").encode("utf8")), cap)
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", cap):
            roadmap.command_apply(self.args)
            raw = (self.repo / self.args.state).read_bytes()
            self.assertEqual(raw, (roadmap.canonical_json(self.updated) + "\n").encode("utf8"))
            self.assertLessEqual(len(raw.replace(b"\n", b"\r\n")), cap)
            self.assertEqual(roadmap.load_state(self.repo, self.args.state)[1], self.updated)

    def test_init_refuses_an_unreadable_recovery_envelope_before_creating_managed_files(self):
        root = self.repo / "fresh"; root.mkdir()
        config = {"name": "Fresh", "slug": "fresh", "objective": "Keep initialization recoverable."}
        config_path = root / "config.json"; config_path.write_text(json.dumps(config), encoding="utf8")
        state = roadmap.initial_state(root, config)
        cap = len(roadmap.canonical_json(state).encode("utf8")) + 2
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", cap), self.assertRaises(roadmap.RoadmapError):
            roadmap.command_init(argparse.Namespace(repo=str(root), config=str(config_path)))
        self.assertTrue(all(not (root / name).exists() for name in state["paths"].values()))
        with roadmap.publication_lock(root, state["paths"]["state"]) as journal:
            self.assertFalse(journal.exists())

    def test_compact_publication_recovers_the_original_journal_after_interruption(self):
        original = roadmap.atomic_write
        def interrupted(path, content):
            if path == self.repo / self.args.state: raise OSError("synthetic interrupted state publication")
            original(path, content)
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.fits_compact_only()):
            with mock.patch.object(roadmap, "atomic_write", side_effect=interrupted), self.assertRaises(OSError):
                roadmap.command_apply(self.args)
            journal = self.journal()
            self.assertTrue(journal.exists())
            self.assertLessEqual(journal.stat().st_size, roadmap.MAX_JSON_BYTES)
            roadmap.read_json(journal, "publication journal")
            roadmap.command_render(self.args)
            _, actual = roadmap.load_state(self.repo, self.args.state)
            self.assertEqual(actual, self.updated)
            roadmap.ensure_documents_match(self.repo, actual)
            self.assertFalse(journal.exists())

    def test_render_dry_run_and_apply_share_the_same_state_admission(self):
        # A legal Unicode state may fit its input encoding while ensure_ascii
        # serialization needs more bytes. Neither render mode may publish it.
        state = copy.deepcopy(self.updated)
        state["discovery"]["constraints"] = [chr(0x4e00 + n) * 1000 for n in range(3)]
        roadmap.validate_state_shape(self.repo, state)
        source = json.dumps(state, ensure_ascii=False, separators=(",", ":")) + "\n"
        (self.repo / self.args.state).write_text(source, encoding="utf8")
        for name, content in roadmap.document_contents(state).items(): roadmap.atomic_write(self.repo / name, content)
        cap = len(source.encode("utf8")) + 16
        for dry_run in (True, False):
            with self.subTest(dry_run=dry_run):
                before = self.snapshot(); args = copy.copy(self.args); args.dry_run = dry_run
                with mock.patch.object(roadmap, "MAX_JSON_BYTES", cap), self.assertRaises(roadmap.RoadmapError):
                    roadmap.command_render(args)
                self.assertEqual(self.snapshot(), before)

    def test_refused_recovery_keeps_the_existing_journal_and_all_managed_bytes(self):
        state = copy.deepcopy(self.updated); state["discovery"]["constraints"] = [chr(0x4e00 + n) * 1000 for n in range(3)]
        journal = self.journal(); envelope = {"before": roadmap.fingerprint(self.state), "successor": state,
                                           "previousReport": self.state["paths"]["report"]}
        raw = json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))
        journal.write_text(raw, encoding="utf8"); before = self.snapshot(); old_journal = journal.read_bytes()
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", len(old_journal) + 16), self.assertRaises(roadmap.RoadmapError):
            roadmap.command_render(self.args)
        self.assertEqual(journal.read_bytes(), old_journal)
        self.assertEqual(self.snapshot(), before)


class EncodedPublicationTests(unittest.TestCase):
    def setUp(self):
        fixture = refinement.WorkChunkRefinementTests()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        self.engine = fixture.engine
        self.repo = self.engine.repo
        self.state = copy.deepcopy(self.engine.state)
        # Repeated full plans, not discarded history, are the real growth case.
        plan = copy.deepcopy(self.state["increments"][0]["plan"])
        for chunk in plan["chunks"]:
            chunk["outcome"] = "A measured outcome. " * 150
        plan = {k: v for k, v in plan.items() if k not in {"fingerprint", "recordedAt"}}
        event = fixture.event()
        event["plan"] = plan
        self.state = roadmap.apply_event(self.state, event)
        roadmap.write_project_files(self.repo, self.state)
        self.event = fixture.event()
        self.event["expectedPlanDigest"] = roadmap.fingerprint(self.state["increments"][0]["plan"])
        self.event["plan"] = copy.deepcopy(plan)
        self.event["plan"]["chunks"].append({**copy.deepcopy(plan["chunks"][-1]), "id": "additional-outcome"})
        self.event_file = self.repo / "refinement.json"
        self.event_file.write_text(json.dumps(self.event), encoding="utf8")
        clock = mock.patch.object(roadmap, "now_utc", return_value="2026-11-24T00:00:00Z")
        clock.start(); self.addCleanup(clock.stop)
        self.updated = roadmap.apply_event(copy.deepcopy(self.state), copy.deepcopy(self.event))
        roadmap.validate_state_shape(self.repo, self.updated)
        envelope = {"before": roadmap.fingerprint(self.state), "successor": self.updated,
                    "previousReport": self.state["paths"]["report"]}
        codec = roadmap.storage_codec()
        self.cap = max(len((self.repo / self.state["paths"]["state"]).read_bytes()),
                       self.event_file.stat().st_size,
                       len(codec.encode_record(envelope).encode("ascii"))) + 32
        self.assertLess(self.cap, len(roadmap.canonical_json(self.updated)))
        self.args = argparse.Namespace(repo=str(self.repo), state=self.state["paths"]["state"],
                                       event_file=str(self.event_file), dry_run=False)

    def snapshot(self):
        return {name: (self.repo / name).read_bytes() for name in self.state["paths"].values()}

    def journal(self):
        with roadmap.publication_lock(self.repo, self.args.state) as path:
            return path

    def interrupt(self):
        original = roadmap.atomic_write
        def write(path, content):
            if path == self.repo / self.args.state:
                raise OSError("synthetic interrupted encoded publication")
            original(path, content)
        with mock.patch.object(roadmap, "atomic_write", side_effect=write), self.assertRaises(OSError):
            roadmap.command_apply(self.args)
        return self.journal()

    def test_actual_refinement_dry_run_and_encoded_publication_preserve_authority(self):
        before = self.snapshot()
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.cap):
            dry = copy.copy(self.args); dry.dry_run = True
            roadmap.command_apply(dry)
            self.assertEqual(before, self.snapshot())
            self.assertFalse(self.journal().exists())
            roadmap.command_apply(self.args)
            raw = (self.repo / self.args.state).read_bytes()
            self.assertEqual(json.loads(raw)["storageVersion"], "roadmap-record-tree-v1")
            actual = roadmap.load_state(self.repo, self.args.state)[1]
            self.assertEqual(actual, self.updated)
            self.assertEqual(actual["roadmapApproval"], self.state["roadmapApproval"])
            self.assertTrue(roadmap.approval_is_current(actual))
            self.assertEqual(roadmap.fingerprint(actual), roadmap.fingerprint(self.updated))
            roadmap.ensure_documents_match(self.repo, actual)

    def test_whole_encoded_journal_recovers_exact_successor(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.cap):
            journal = self.interrupt()
            self.assertEqual(json.loads(journal.read_bytes())["storageVersion"], "roadmap-record-tree-v1")
            self.assertLessEqual(journal.stat().st_size, self.cap)
            roadmap.command_render(self.args)
            self.assertEqual(roadmap.load_state(self.repo, self.args.state)[1], self.updated)
            roadmap.ensure_documents_match(self.repo, self.updated)
            self.assertFalse(journal.exists())

    def test_v2_dry_run_and_interrupted_recovery_preserve_exact_authority(self):
        codec = roadmap.storage_codec()
        envelope = {"before": roadmap.fingerprint(self.state), "successor": self.updated,
                    "previousReport": self.state["paths"]["report"]}
        # Lower the fixture cap only: both state and the WHOLE journal must fit.
        encoded = codec.encode_record(envelope, maximum=len(codec.encode_record(self.updated)) - 1)
        self.assertEqual(json.loads(encoded)["storageVersion"], codec.STRING_VERSION)
        cap = len(encoded) + 2
        self.assertLess(self.event_file.stat().st_size, cap)
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", cap):
            roadmap.atomic_write(self.repo / self.args.state, roadmap.state_publication_content(self.state))
            before = self.snapshot(); dry = copy.copy(self.args); dry.dry_run = True
            roadmap.command_apply(dry)
            self.assertEqual(self.snapshot(), before)
            self.assertFalse(self.journal().exists())
            journal = self.interrupt(); retained = journal.read_bytes()
            self.assertEqual(json.loads(retained)["storageVersion"], codec.STRING_VERSION)
            self.assertEqual(self.snapshot(), before)
            corrupt = json.loads(retained); corrupt["contentSha256"] = "0" * 64
            raw = codec.canonical(corrupt).encode("ascii"); journal.write_bytes(raw)
            with self.assertRaises(roadmap.RoadmapError): roadmap.command_render(self.args)
            self.assertEqual(journal.read_bytes(), raw); self.assertEqual(self.snapshot(), before)
            journal.write_bytes(retained)
            roadmap.command_render(self.args)
            actual = roadmap.load_state(self.repo, self.args.state)[1]
            self.assertEqual(actual, self.updated)
            self.assertEqual(actual["roadmapApproval"], self.state["roadmapApproval"])
            self.assertTrue(roadmap.approval_is_current(actual))
            self.assertEqual(json.loads((self.repo / self.args.state).read_bytes())["storageVersion"], codec.STRING_VERSION)
            roadmap.ensure_documents_match(self.repo, actual)
            self.assertFalse(journal.exists())

    def test_corrupt_encoded_recovery_retains_original_managed_and_journal_bytes(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.cap):
            journal = self.interrupt()
            value = json.loads(journal.read_bytes()); value["contentSha256"] = "0" * 64
            raw = (json.dumps(value, sort_keys=True, separators=(",", ":")) + "\n").encode()
            journal.write_bytes(raw); before = self.snapshot()
            with self.assertRaises(roadmap.RoadmapError):
                roadmap.command_render(self.args)
            self.assertEqual(journal.read_bytes(), raw)
            self.assertEqual(self.snapshot(), before)

    def test_encoded_recovery_does_not_overwrite_a_changed_predecessor(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.cap):
            journal = self.interrupt(); retained = journal.read_bytes()
            changed = copy.deepcopy(self.state); changed["name"] = "Externally changed predecessor"
            (self.repo / self.args.state).write_text(roadmap.state_publication_content(changed), encoding="ascii")
            before = self.snapshot()
            with self.assertRaises(roadmap.RoadmapError): roadmap.command_render(self.args)
            self.assertEqual(journal.read_bytes(), retained)
            self.assertEqual(self.snapshot(), before)

    def test_oversize_encoded_journal_is_retained_without_partial_recovery(self):
        with mock.patch.object(roadmap, "MAX_JSON_BYTES", self.cap):
            journal = self.interrupt(); retained = journal.read_bytes(); before = self.snapshot()
            with mock.patch.object(roadmap, "MAX_JSON_BYTES", len(retained) - 1), self.assertRaises(roadmap.RoadmapError):
                roadmap.command_render(self.args)
            self.assertEqual(journal.read_bytes(), retained)
            self.assertEqual(self.snapshot(), before)

    def test_missing_codec_keeps_plain_reads_but_never_adopts_encoded_record(self):
        plain = self.repo / "plain.json"; plain.write_text('{"value":1}', encoding="utf8")
        encoded = self.repo / "encoded.json"
        raw = roadmap.storage_codec().encode_record({"value": 1}).encode("ascii")
        encoded.write_bytes(raw)
        with mock.patch.object(roadmap, "storage_codec", side_effect=roadmap.RoadmapError("codec unavailable")):
            self.assertEqual(roadmap.read_json(plain, "plain", stored=True), {"value": 1})
            with self.assertRaises(roadmap.RoadmapError):
                roadmap.read_json(encoded, "encoded", stored=True)
            # Config and event inputs are never implicitly expanded.
            self.assertIn("storageVersion", roadmap.read_json(encoded, "event"))
        self.assertEqual(encoded.read_bytes(), raw)


if __name__ == "__main__": unittest.main()
