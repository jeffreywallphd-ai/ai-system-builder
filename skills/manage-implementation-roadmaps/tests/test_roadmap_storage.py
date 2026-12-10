"""Protocol, corruption, alias and bounded-allocation behavior; no runtime/model."""
import copy
import gc
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import time
import tracemalloc
import unittest
import weakref
from unittest import mock

from test_roadmap import roadmap

codec = roadmap.storage_codec()
VECTORS = Path(__file__).parent / "fixtures/roadmap-storage-vectors.json"


def rehash(value):
    value["contentSha256"] = hashlib.sha256(codec.canonical({"nodes": value["nodes"], "root": value["root"]}).encode("ascii")).hexdigest()
    return codec.canonical(value).encode("ascii")


class StorageCodecTests(unittest.TestCase):
    def test_successful_and_failed_decodes_release_temporary_recursive_buffers(self):
        value = {"items": [{"text": "x" * 100000}, {"text": "y" * 100000}]}
        raw = codec.encode_record(value).encode("ascii")
        envelope = json.loads(raw)
        codec.preflight(envelope)
        original_quoted = codec.quoted
        emitters = []
        def observe(item):
            frame = sys._getframe(1)
            if frame.f_code.co_name == "emit":
                emitters.append(weakref.ref(frame.f_locals["emit"]))
            return original_quoted(item)
        enabled = gc.isenabled()
        gc.disable()
        try:
            with mock.patch.object(codec, "quoted", new=observe):
                for _ in range(4):
                    self.assertEqual(codec.read_record_bytes(raw), value)
                self.assertTrue(emitters)
                self.assertTrue(all(reference() is None for reference in emitters))
                emitters.clear()
                with mock.patch.object(codec.json, "loads", side_effect=ValueError("synthetic decode refusal")):
                    with self.assertRaises(codec.StorageError):
                        codec.reconstruct(envelope)
                self.assertTrue(emitters)
                self.assertTrue(all(reference() is None for reference in emitters))
        finally:
            if enabled:
                gc.enable()

    def test_typed_values_and_protocol_vectors_roundtrip(self):
        vectors = json.loads(VECTORS.read_text(encoding="utf8"))
        self.assertEqual(vectors["schema_version"], "roadmap-storage-vectors-v1")
        self.assertGreaterEqual(len(vectors["cases"]), 6)
        for vector in vectors["cases"]:
            with self.subTest(vector=vector["id"]):
                expected = json.loads(vector["logical_json"])
                actual = codec.read_record_bytes(vector["encoded_ascii"].encode("ascii"))
                self.assertEqual(roadmap.fingerprint(actual), roadmap.fingerprint(expected))
                self.assertEqual(codec.encode_record(expected, maximum=vector.get("maximum_bytes", codec.MAX_PHYSICAL_BYTES)), vector["encoded_ascii"])
        values = codec.read_record_bytes(codec.encode_record({"x": [1, 1.0, -0.0, 2**80, 5e-324]}).encode())["x"]
        self.assertIs(type(values[0]), int); self.assertIs(type(values[1]), float)
        self.assertEqual(struct.pack(">d", values[2]), bytes.fromhex("8000000000000000"))
        self.assertEqual(values[3], 2**80); self.assertEqual(values[4], 5e-324)

    def test_repeated_values_are_independent_and_input_is_unchanged(self):
        shared = {"items": [1, 2]}; value = {"left": shared, "right": shared}
        before = codec.canonical(value)
        actual = codec.read_record_bytes(codec.encode_record(value).encode())
        actual["left"]["items"].append(3)
        self.assertEqual(actual["right"]["items"], [1, 2]); self.assertEqual(codec.canonical(value), before)
        self.assertIsNot(actual["left"], actual["right"])

    def test_legacy_and_crlf_physical_records_keep_their_values(self):
        value = {"simple": [1, None, True]}
        self.assertEqual(codec.read_record_bytes(json.dumps(value).encode()), value)
        encoded = codec.encode_record(value)
        self.assertEqual(codec.read_record_bytes(encoded.replace("\n", "\r\n").encode()), value)
        for raw in (b" " * (1048576 + 1), b"\xef\xbb\xbf{}", b"{\xff}"):
            with self.assertRaises(codec.StorageError): codec.read_record_bytes(raw)

    def test_duplicate_keys_noncanonical_bytes_unknown_version_and_hash_are_refused(self):
        valid = codec.encode_record({"a": [1, 2]}).encode()
        duplicate = valid.replace(b'{"contentSha256":', b'{"storageVersion":"roadmap-record-tree-v1","contentSha256":', 1)
        version = json.loads(valid); version["storageVersion"] = "unknown"
        bad_hash = json.loads(valid); bad_hash["contentSha256"] = "0" * 64
        for raw in (duplicate, b" " + valid, valid + b"\n", codec.canonical(version).encode(), codec.canonical(bad_hash).encode(), b'{"a":1,"a":2}'):
            with self.subTest(raw_size=len(raw)), self.assertRaises(codec.StorageError): codec.read_record_bytes(raw)

    def test_graph_corruption_is_refused_even_when_the_untrusted_hash_is_recomputed(self):
        valid = json.loads(codec.encode_record({"x": [1, 2], "y": {"z": True}}))
        for change in ("forward", "root-array", "duplicate-node", "unused", "extra-field", "raw-number", "bool-index"):
            value = copy.deepcopy(valid)
            root = value["nodes"][-1]
            if change == "forward": root["value"][0][1] = ["ref", len(value["nodes"]) - 1]
            elif change == "root-array": root.update(kind="array", value=[])
            elif change == "duplicate-node": value["nodes"].insert(0, copy.deepcopy(value["nodes"][0])); value["root"][1] += 1
            elif change == "unused": root["value"] = []
            elif change == "extra-field": root["unknown"] = True
            elif change == "raw-number": root["value"][0][1] = 1
            else: value["root"][1] = True
            with self.subTest(change=change), self.assertRaises(codec.StorageError): codec.read_record_bytes(rehash(value))

    def test_invalid_numeric_atoms_never_reconstruct(self):
        valid = json.loads(codec.encode_record({"value": 1}))
        for atom in (["integer", "-0"], ["integer", "01"], ["integer", "1\n"], ["integer", "1" * 4301],
                     ["float", "7ff0000000000000"], ["float", "7ff8000000000000"], ["float", "0000000000000000\n"]):
            value = copy.deepcopy(valid); value["nodes"][-1]["value"][0][1] = atom
            with self.subTest(atom_tag=atom[0]), mock.patch.object(codec, "reconstruct", side_effect=AssertionError("No reconstruction")), self.assertRaises(codec.StorageError):
                codec.read_record_bytes(rehash(value))

    def test_weighted_expansion_depth_and_cycles_are_refused_before_allocation(self):
        tree = []
        for _ in range(18): tree = [tree, tree]
        with self.assertRaises(codec.StorageError): codec.encode_record({"tree": tree})
        nodes = [{"kind": "array", "value": []}]
        for index in range(1, 20): nodes.append({"kind": "array", "value": [["ref", index - 1], ["ref", index - 1]]})
        nodes.append({"kind": "object", "value": [["tree", ["ref", len(nodes) - 1]]]})
        value = {"storageVersion": codec.VERSION, "contentSha256": "0" * 64, "root": ["ref", len(nodes) - 1], "nodes": nodes}
        with mock.patch.object(codec, "reconstruct", side_effect=AssertionError("No reconstruction")), self.assertRaises(codec.StorageError):
            codec.read_record_bytes(rehash(value))
        deep = {}
        for _ in range(65): deep = {"child": deep}
        with self.assertRaises(codec.StorageError): codec.encode_record(deep)
        cycle = {}; cycle["self"] = cycle
        with self.assertRaises(codec.StorageError): codec.encode_record(cycle)

    def test_nonfinite_unsupported_and_unpublishable_input_is_refused(self):
        for value in ({"v": math.inf}, {"v": math.nan}, {"v": object()}, {1: "not a JSON key"}, {"v": "x" * 3000}):
            with self.subTest(value_kind=type(value).__name__), self.assertRaises(codec.StorageError):
                codec.encode_record(value, maximum=1000)

    def test_bounded_container_ceiling_has_measured_python_allocation_overhead(self):
        tree = []
        for _ in range(17): tree = [tree, tree]
        raw = codec.encode_record({"tree": tree}).encode()
        self.assertLess(len(raw), 10000)
        self.assertEqual(codec.preflight(json.loads(raw))[1], codec.MAX_CONTAINERS)
        tracemalloc.start(); started = time.monotonic()
        try:
            value = codec.read_record_bytes(raw)
            _, peak = tracemalloc.get_traced_memory()
        finally: tracemalloc.stop()
        self.assertIsInstance(value["tree"], list)
        print(json.dumps({"measurement": "bounded-roadmap-container-ceiling", "expanded_containers": codec.MAX_CONTAINERS,
                          "encoded_bytes": len(raw), "python_tracked_peak_bytes": peak,
                          "elapsed_ms": round((time.monotonic() - started) * 1000, 3), "scope": "Python tracked allocations, not process RSS"}))

    def test_v1_is_preferred_and_v2_only_recovers_physical_overflow(self):
        value = {"items": [{"id": n, "text": "A useful repeated value. " * 30} for n in range(20)]}
        before = codec.canonical(value)
        original = codec.encode_record(value)
        self.assertEqual(json.loads(original)["storageVersion"], codec.VERSION)
        encoded = codec.encode_record(value, maximum=4000)
        self.assertEqual(json.loads(encoded)["storageVersion"], codec.STRING_VERSION)
        self.assertLess(len(encoded), 4000)
        self.assertEqual(codec.read_record_bytes(encoded.encode()), value)
        self.assertEqual(codec.preflight(json.loads(original)), codec.preflight(json.loads(encoded)))
        self.assertEqual(codec.canonical(value), before)
        self.assertEqual(codec.encode_record(value), original)
        with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
            codec.encode_record(value, maximum=len(encoded))  # Reserve one extra byte for CRLF.
        self.assertEqual(codec.encode_record(value, maximum=len(encoded) + 1), encoded)
        with mock.patch.object(codec, "pool_string_values", side_effect=AssertionError("No non-size fallback")):
            for bad in ({"x": math.nan}, {"x": object()}, {"x": "a" * (codec.MAX_EXPANDED_BYTES + 1)}):
                with self.subTest(kind=type(bad["x"]).__name__), self.assertRaises(codec.StorageError):
                    codec.encode_record(bad)

    def test_pooling_counts_unique_containers_not_expanded_aliases_or_keys(self):
        shared = {"text": "x" * 1000}
        value = {"items": [shared] * 20}
        encoded = codec.encode_record(value)
        self.assertEqual(json.loads(encoded)["storageVersion"], codec.VERSION)
        with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
            codec.encode_record(value, maximum=len(encoded) - 1)
        key = "long field " * 70
        with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
            codec.encode_record({"items": [{key: n} for n in range(20)]}, maximum=4000)

    def test_tight_repeated_text_records_fit_without_a_new_format_or_larger_bound(self):
        for topics, padding in ((200, 37), (1200, 39)):
            with self.subTest(topics=topics):
                labels = [f"Topic {n:04d} " + "x" * padding for n in range(topics)]
                value = {"history": [{"id": n, "label": labels[n % topics],
                    "shared": "A longer repeated record value. " * 6} for n in range(topics * 2)]}
                before = codec.canonical(value)
                original = json.loads(codec.encode_record(value))
                self.assertEqual(original["storageVersion"], codec.VERSION)
                nodes, root = codec.pool_string_values(original["nodes"], original["root"])
                legacy = rehash({"storageVersion": codec.STRING_VERSION, "contentSha256": "", "nodes": nodes, "root": root}) + b"\n"
                maximum = len(legacy) - 100
                packed = codec.encode_record(value, maximum=maximum)
                self.assertEqual(json.loads(packed)["storageVersion"], codec.STRING_VERSION)
                self.assertLess(len(packed), maximum)
                self.assertEqual(codec.read_record_bytes(packed.encode(), maximum=maximum), value)
                self.assertEqual(codec.canonical(value), before)
                self.assertEqual(codec.preflight(original), codec.preflight(json.loads(packed)))
                self.assertEqual(codec.encode_record(value, maximum=maximum), packed)
                with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
                    codec.encode_record(value, maximum=len(packed))
                self.assertEqual(codec.encode_record(value, maximum=len(packed) + 1), packed)
                # Previously successful v1 and v2 encodings keep their bytes.
                self.assertEqual(codec.encode_record(value, maximum=len(legacy) + 1).encode(), legacy)

    def test_tighter_pooling_keeps_duplicate_containers_independent_and_limits_fail_closed(self):
        labels = [f"Topic {n:04d} " + "x" * 37 for n in range(200)]
        rows = [{"id": n, "label": label, "shared": "A longer repeated record value. " * 6}
            for n, label in enumerate(labels)]
        value = {"history": rows + [dict(row, id=row["id"] + 200) for row in rows], "left": [1], "right": [1]}
        original = json.loads(codec.encode_record(value))
        nodes, root = codec.pool_string_values(original["nodes"], original["root"])
        legacy = rehash({"storageVersion": codec.STRING_VERSION, "contentSha256": "", "nodes": nodes, "root": root}) + b"\n"
        packed = codec.encode_record(value, maximum=len(legacy) - 100)
        restored = codec.read_record_bytes(packed.encode())
        restored["left"].append(2)
        self.assertEqual(restored["right"], [1]); self.assertEqual(value["left"], [1])
        for limit in (100, 1000):
            with self.assertRaises(codec.StorageError): codec.encode_record(value, maximum=limit)
        corrupt = json.loads(packed); corrupt["contentSha256"] = "0" * 64
        with mock.patch.object(codec, "reconstruct", side_effect=AssertionError("No corrupt reconstruction")):
            with self.assertRaises(codec.StorageError): codec.read_record_bytes(codec.canonical(corrupt).encode())

    def test_shared_container_reference_packing_recovers_whole_journal_capacity(self):
        labels = [f"Record {n:04d}: " + "x" * 60 for n in range(1200)]
        rows = [{"id": n, "label": labels[n % len(labels)], "empty": [], "options": {}}
                for n in range(2400)]
        value = {"before": "a" * 64, "previousReport": "docs/tmp/synthetic-report.md",
                 "successor": {"history": rows, "left": [1, -0.0, 2**80], "right": [1, -0.0, 2**80]}}
        before = codec.canonical(value)
        original = codec.encode_record(value)
        graph = json.loads(original)
        self.assertEqual(graph["storageVersion"], codec.VERSION)
        old_candidates = []
        for bounded in (False, True):
            nodes, root = codec.pool_string_values(graph["nodes"], graph["root"], bounded_leaves=bounded)
            old_candidates.append(rehash({"storageVersion": codec.STRING_VERSION,
                "contentSha256": "", "nodes": nodes, "root": root}) + b"\n")
        maximum = min(map(len, old_candidates))
        with mock.patch.object(codec, "pack_reference_order", wraps=codec.pack_reference_order) as packing:
            encoded = codec.encode_record(value, maximum=maximum)
            self.assertEqual(packing.call_count, 1)
        self.assertLess(len(encoded) + 1, maximum)
        self.assertEqual(codec.preflight(json.loads(encoded)), codec.preflight(graph))
        self.assertEqual(codec.encode_record(value, maximum=maximum), encoded)
        self.assertEqual(codec.canonical(value), before)
        restored = codec.read_record_bytes(encoded.encode("ascii"), maximum=maximum)
        self.assertEqual(codec.canonical(restored), before)
        restored["successor"]["history"][0]["empty"].append("local edit")
        restored["successor"]["history"][0]["options"]["local"] = True
        restored["successor"]["left"].append(2)
        self.assertEqual(restored["successor"]["history"][1]["empty"], [])
        self.assertEqual(restored["successor"]["history"][1]["options"], {})
        self.assertEqual(len(restored["successor"]["right"]), 3)
        self.assertEqual(struct.pack(">d", restored["successor"]["right"][1]), bytes.fromhex("8000000000000000"))
        with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
            codec.encode_record(value, maximum=len(encoded))
        self.assertEqual(codec.encode_record(value, maximum=len(encoded) + 1), encoded)
        # Any previously successful representation returns before the new fallback.
        with mock.patch.object(codec, "pack_reference_order", side_effect=AssertionError("No successful-byte rewrite")):
            self.assertEqual(codec.encode_record(value), original)
            for candidate in old_candidates:
                successful = codec.encode_record(value, maximum=len(candidate) + 1)
                self.assertIn(successful.encode("ascii"), old_candidates)
        corrupt = json.loads(encoded)
        corrupt["nodes"][-1]["value"][0][1] = ["ref", len(corrupt["nodes"]) - 1]
        with mock.patch.object(codec, "reconstruct", side_effect=AssertionError("No corrupt reconstruction")):
            with self.assertRaises(codec.StorageError):
                codec.read_record_bytes(rehash(corrupt))

    def test_string_nodes_are_closed_unique_reachable_and_versioned(self):
        valid = {"storageVersion": codec.STRING_VERSION, "contentSha256": "", "root": ["ref", 1],
                 "nodes": [{"kind": "string", "value": "text"}, {"kind": "object", "value": [["a", ["ref", 0]]]}]}
        self.assertEqual(codec.read_record_bytes(rehash(valid)), {"a": "text"})
        for cause in ("old-version", "numeric", "nested-ref", "extra-field", "duplicate", "unused", "string-root", "forward"):
            value = copy.deepcopy(valid)
            if cause == "old-version": value["storageVersion"] = codec.VERSION
            elif cause == "numeric": value["nodes"][0]["value"] = 123
            elif cause == "nested-ref": value["nodes"][0]["value"] = ["ref", 0]
            elif cause == "extra-field": value["nodes"][0]["other"] = True
            elif cause == "duplicate":
                value["nodes"].insert(0, copy.deepcopy(value["nodes"][0])); value["root"][1] += 1
            elif cause == "unused": value["nodes"][-1]["value"] = []
            elif cause == "string-root": value["nodes"] = value["nodes"][:1]; value["root"] = ["ref", 0]
            else: value["nodes"][-1]["value"][0][1] = ["ref", 1]
            with self.subTest(cause=cause), mock.patch.object(codec, "reconstruct", side_effect=AssertionError("No reconstruction")), self.assertRaises(codec.StorageError):
                codec.read_record_bytes(rehash(value))

    def test_string_references_charge_every_expanded_use_before_reconstruction(self):
        nodes = [{"kind": "string", "value": "\U0001f600" * 1000},
                 {"kind": "array", "value": [["ref", 0]] * 1000},
                 {"kind": "object", "value": [["items", ["ref", 1]]]}]
        value = {"storageVersion": codec.STRING_VERSION, "contentSha256": "", "root": ["ref", 2], "nodes": nodes}
        with mock.patch.object(codec, "reconstruct", side_effect=AssertionError("No reconstruction")), self.assertRaisesRegex(codec.StorageError, "expansion-bound"):
            codec.read_record_bytes(rehash(value))
        # A leaf is not a container and does not add a logical nesting level.
        for containers in (64, 65):
            nodes = [{"kind": "string", "value": "leaf"}]
            for n in range(1, containers): nodes.append({"kind": "array", "value": [["ref", n - 1]]})
            nodes.append({"kind": "object", "value": [["value", ["ref", len(nodes) - 1]]]})
            value = {"storageVersion": codec.STRING_VERSION, "contentSha256": "", "root": ["ref", len(nodes) - 1], "nodes": nodes}
            if containers == 64:
                raw = rehash(value); self.assertEqual(codec.preflight(json.loads(raw))[1:], (64, 64))
                codec.read_record_bytes(raw)
            else:
                with self.assertRaisesRegex(codec.StorageError, "expansion-bound"): codec.read_record_bytes(rehash(value))



class CompanionRecordTests(unittest.TestCase):
    def value(self):
        shared = {"empty": [], "options": {}, "minus": -0.0}
        return {"history": [{"id": index, "label": str(index) + ":" + "x" * 160, "shared": shared}
                            for index in range(90)], "right": shared}

    def bundle(self):
        value = self.value()
        with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
            codec.encode_record(value, maximum=8192)
        files = codec.encode_record_files(value, maximum=8192)
        self.assertGreater(len(files["parts"]), 1)
        return value, files, json.loads(files["content"])

    def read(self, files, maximum=8192):
        return codec.read_record_bytes(files["content"].encode("ascii"), maximum=maximum,
                                       read_part=lambda key: files["parts"][key].encode("ascii"))

    def test_bounded_companions_keep_every_value_hash_and_independent_alias(self):
        value, files, index = self.bundle()
        self.assertEqual(index["storageVersion"], codec.PARTS_VERSION)
        self.assertEqual(codec.encode_record_files(value, maximum=8192), files)
        self.assertEqual(codec.canonical(self.read(files)), codec.canonical(value))
        self.assertLessEqual(sum(len(v) for v in files["parts"].values()) + len(files["content"]), codec.MAX_RECORD_BYTES)
        for part in index["parts"]:
            raw = files["parts"][part["sha256"]].encode("ascii")
            self.assertLessEqual(len(raw), 8192)
            self.assertEqual(len(raw), part["contentBytes"])
            self.assertEqual(hashlib.sha256(raw).hexdigest(), part["sha256"])
            self.assertNotIn(b"\n", raw)
        restored = self.read(files)
        restored["history"][0]["shared"]["empty"].append("local")
        self.assertEqual(restored["history"][1]["shared"]["empty"], [])
        self.assertEqual(restored["right"]["empty"], [])
        self.assertEqual(struct.pack(">d", restored["right"]["minus"]), bytes.fromhex("8000000000000000"))
        raw = files["content"].replace("\n", "\r\n").encode("ascii")
        self.assertEqual(codec.canonical(codec.read_record_bytes(raw, maximum=8192,
            read_part=lambda key: files["parts"][key].encode("ascii"))), codec.canonical(value))

    def test_successful_single_file_bytes_and_no_resolver_behavior_stay_unchanged(self):
        value = {"plain": [1, "two"]}
        files = codec.encode_record_files(value)
        self.assertEqual(files, {"content": codec.encode_record(value), "parts": {}})
        self.assertEqual(codec.read_record_bytes(files["content"].encode("ascii"),
            read_part=lambda _: self.fail("No part read for a legacy record")), value)
        _, files, _ = self.bundle()
        with self.assertRaisesRegex(codec.StorageError, "parts-index"):
            codec.read_record_bytes(files["content"].encode("ascii"), maximum=8192)

    def test_malformed_declarations_refuse_before_part_access(self):
        _, files, index = self.bundle()
        for cause in ("field", "version", "path", "duplicate", "bytes", "nodes", "boolean", "root", "parts"):
            mutated = copy.deepcopy(index)
            if cause == "field": mutated["path"] = "../other.json"
            elif cause == "version": mutated["treeVersion"] = codec.PARTS_VERSION
            elif cause == "path": mutated["parts"][0]["sha256"] = "../other"
            elif cause == "duplicate": mutated["parts"].append(mutated["parts"][0])
            elif cause == "bytes": mutated["parts"][0]["contentBytes"] = 8193
            elif cause == "nodes": mutated["nodeCount"] += 1
            elif cause == "boolean": mutated["parts"][0]["nodeCount"] = True
            elif cause == "root": mutated["root"] = ["ref", mutated["nodeCount"]]
            else: mutated["parts"] *= 9
            with self.subTest(cause=cause), self.assertRaises(codec.StorageError):
                codec.read_record_bytes(codec.canonical(mutated).encode("ascii"), maximum=8192,
                    read_part=lambda _: self.fail("Invalid declaration must not read a part"))

    def test_missing_corrupt_and_noncanonical_parts_cannot_return_partial_state(self):
        _, files, index = self.bundle()
        key = index["parts"][0]["sha256"]
        for cause in ("missing", "corrupt", "nonbytes", "newline"):
            def read(actual):
                if actual != key: return files["parts"][actual].encode("ascii")
                if cause == "missing": raise OSError("private path must not escape")
                if cause == "corrupt": return b"corrupt"
                if cause == "nonbytes": return files["parts"][actual]
                return (files["parts"][actual] + "\n").encode("ascii")
            with self.subTest(cause=cause), self.assertRaises(codec.StorageError) as raised:
                codec.read_record_bytes(files["content"].encode("ascii"), maximum=8192, read_part=read)
            self.assertNotIn("private path", str(raised.exception))

    def test_existing_limits_remain_enforced_across_parts(self):
        _, files, _ = self.bundle()
        total = len(files["content"]) + sum(map(len, files["parts"].values()))
        with mock.patch.object(codec, "MAX_RECORD_BYTES", total - 1):
            with self.assertRaisesRegex(codec.StorageError, "expansion-bound"):
                self.read(files)
        with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
            codec.encode_record_files({"single": "x" * 10000}, maximum=8192)
        huge = {"values": ["x" * 10000 + str(index) for index in range(30)]}
        with self.assertRaisesRegex(codec.StorageError, "physical-bound"):
            codec.encode_record_files(huge, maximum=8192)

if __name__ == "__main__": unittest.main()
