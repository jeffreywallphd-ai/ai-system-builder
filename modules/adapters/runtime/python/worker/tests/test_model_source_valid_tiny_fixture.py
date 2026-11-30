"""Portable inert boundary checks. No model weights, runtime or network."""
import hashlib
import importlib
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from modules.adapters.runtime.python.worker.tests import model_source_valid_tiny_fixture as subject


class ValidTinyFixtureTests(unittest.TestCase):
    def setUp(self):
        self.owner = TemporaryDirectory(prefix="source-inputs-")
        self.addCleanup(self.owner.cleanup)
        self.root = Path(self.owner.name).resolve()
        self.data = {"config.json": b'{"controlled":true}', "model.safetensors": b"inert bytes; not model weights"}
        self.pins = {name: (len(data), hashlib.sha256(data).hexdigest()) for name, data in self.data.items()}
        (self.root / "input.json").write_text('{"fixture":true}', encoding="utf8")
        for name, data in self.data.items():
            (self.root / name).write_bytes(data)

    def read(self):
        return subject._read_files(str(self.root), self.pins)

    def test_captures_exact_bytes_without_modifying_or_retaining_handles(self):
        before = {name: (self.root / name).stat() for name in self.data}
        handles, original = [], Path.open
        def opened(path, *args, **kwargs):
            result = original(path, *args, **kwargs)
            if path.parent == self.root and args and args[0] == "rb": handles.append(result)
            return result
        with patch.object(Path, "open", opened):
            self.assertEqual(self.read(), self.data)
        self.assertEqual(len(handles), 2)
        self.assertTrue(all(handle.closed for handle in handles))
        for name, data in self.data.items():
            self.assertEqual((self.root / name).read_bytes(), data)
            self.assertEqual(subject._identity((self.root / name).stat()), subject._identity(before[name]))

    def test_public_profile_pins_match_existing_typescript_and_are_immutable(self):
        root = Path(__file__).resolve().parents[6]
        source = (root / "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts").read_text(encoding="utf8")
        pairs = re.findall(r'"([a-z_.]+)": Object\.freeze\(\[(\d+), "([a-f0-9]{64})"\]', source)
        self.assertEqual(dict(subject.TINY_FILES), {name: (int(size), digest) for name, size, digest in pairs})
        self.assertEqual((len(subject.TINY_FILES), sum(row[0] for row in subject.TINY_FILES.values())), (6, 24240))
        with self.assertRaises(TypeError): subject.TINY_FILES["untrusted"] = (1, "a" * 64)

    def test_public_selector_has_no_effect_by_default_and_uses_only_fixed_pins(self):
        self.assertIsNone(subject.valid_tiny_fixture_contents({}, None))
        environment = {subject.INPUT_SETTING: str(self.root), "AISB_MODEL_SOURCE_FIXTURE_HOST": "owned-runtime-v1"}
        captured = {"controlled": b"not a model"}
        with patch.object(subject, "_read_files", return_value=captured) as read:
            self.assertIs(subject.valid_tiny_fixture_contents(environment, ("127.0.0.1", 43111)), captured)
            read.assert_called_once_with(str(self.root), subject.TINY_FILES)

    def test_partial_wrong_remote_or_unowned_selector_refuses_before_file_io(self):
        base = {subject.INPUT_SETTING: str(self.root), "AISB_MODEL_SOURCE_FIXTURE_HOST": "owned-runtime-v1"}
        for environment, host in [({subject.INPUT_SETTING: str(self.root)}, None),
                ({**base, "AISB_MODEL_SOURCE_FIXTURE_HOST": "other"}, ("127.0.0.1", 43111)),
                (base, None), (base, ["127.0.0.1", 43111]), (base, ("0.0.0.0", 43111)),
                (base, ("127.0.0.1", True)), (base, ("127.0.0.1", 80))]:
            with self.subTest(host=host), patch.object(subject, "_read_files") as read:
                with self.assertRaises(ValueError): subject.valid_tiny_fixture_contents(environment, host)
                read.assert_not_called()

    def test_import_does_not_read_configured_inputs_or_import_model_libraries(self):
        with patch.dict(os.environ, {subject.INPUT_SETTING: str(self.root)}), \
                patch.object(Path, "lstat", side_effect=AssertionError("No input IO on import")):
            importlib.reload(subject)

    def test_invalid_path_forms_refuse_without_inspecting_unrelated_paths(self):
        for value in ("", "relative/input", "//remote/input", "\\\\remote\\input", str(self.root) + "\n", 4):
            with self.subTest(value=value), patch.object(subject, "_plain") as inspect:
                with self.assertRaises(ValueError): subject._read_files(value, self.pins)
                inspect.assert_not_called()

    def test_extra_or_missing_entries_are_not_silently_adopted(self):
        extra = self.root / "unexpected.bin"; extra.write_bytes(b"unrelated")
        with self.assertRaises(ValueError): self.read()
        self.assertEqual(extra.read_bytes(), b"unrelated"); extra.unlink()
        (self.root / "input.json").unlink()
        with self.assertRaises(ValueError): self.read()

    def test_unexpected_directory_entry_stops_immediately_and_closes_iterator(self):
        class Scan:
            reads, closed = 0, False
            def __enter__(self): return self
            def __exit__(self, *args): self.closed = True
            def __iter__(self): return self
            def __next__(self):
                self.reads += 1
                if self.reads > 1: raise AssertionError("Do not enumerate an unbounded unrelated directory.")
                return SimpleNamespace(name="unexpected")
        scan = Scan()
        with patch.object(subject.os, "scandir", return_value=scan), self.assertRaises(ValueError): self.read()
        self.assertEqual(scan.reads, 1)
        self.assertTrue(scan.closed)

    def test_size_hash_file_and_total_limits_refuse(self):
        file = self.root / "config.json"
        original = file.read_bytes(); file.write_bytes(b"x" * (len(original) + 1))
        with self.assertRaises(ValueError): self.read()
        file.write_bytes(b"x" * len(original))
        with self.assertRaises(ValueError): self.read()
        file.write_bytes(original)
        with patch.object(subject, "MAX_FILE_BYTES", 1), self.assertRaises(ValueError): self.read()
        with patch.object(subject, "MAX_TOTAL_BYTES", 1), self.assertRaises(ValueError): self.read()

    def test_nonregular_marker_and_model_are_rejected(self):
        for name in ("input.json", "config.json"):
            file = self.root / name; data = file.read_bytes(); file.unlink(); file.mkdir()
            with self.assertRaises(ValueError): self.read()
            file.rmdir(); file.write_bytes(data)

    def test_hardlinks_are_rejected_without_deleting_either_link(self):
        file = self.root / "config.json"; alias = self.root.parent / (self.root.name + "-owned-link")
        os.link(file, alias)
        self.addCleanup(lambda: alias.unlink(missing_ok=True))
        with self.assertRaises(ValueError): self.read()
        self.assertEqual(file.read_bytes(), alias.read_bytes())

    def test_reparse_attributes_on_a_model_or_parent_are_rejected(self):
        original = Path.lstat
        for denied in (self.root, self.root / "config.json"):
            def inspect(path, *args, **kwargs):
                info = original(path, *args, **kwargs)
                if path != denied: return info
                return SimpleNamespace(st_mode=info.st_mode, st_file_attributes=0x400)
            with self.subTest(parent=denied == self.root), patch.object(Path, "lstat", inspect):
                with self.assertRaises(ValueError): self.read()

    def test_changed_file_is_refused_and_original_read_handle_closes(self):
        original = Path.open; handles = []; file = self.root / "config.json"
        class ChangingStream:
            def __init__(self, stream): self.stream = stream
            def __enter__(self): return self
            def __exit__(self, *args): self.stream.close()
            def fileno(self): return self.stream.fileno()
            def read(self, count):
                data = self.stream.read(count)
                before = file.stat()
                with original(file, "wb") as writer: writer.write(b"x" * len(data))
                os.utime(file, ns=(before.st_atime_ns, before.st_mtime_ns + 1000000))
                return data
        def opened(path, *args, **kwargs):
            stream = original(path, *args, **kwargs)
            if path == file and args and args[0] == "rb":
                handles.append(stream); return ChangingStream(stream)
            return stream
        with patch.object(Path, "open", opened), self.assertRaises(ValueError): self.read()
        self.assertEqual(len(handles), 1); self.assertTrue(handles[0].closed)

    def test_public_errors_do_not_disclose_private_path_or_contents(self):
        environment = {subject.INPUT_SETTING: str(self.root), "AISB_MODEL_SOURCE_FIXTURE_HOST": "owned-runtime-v1"}
        with patch.object(subject, "_read_files", side_effect=OSError("private-path-and-data")):
            with self.assertRaisesRegex(ValueError, "^Fixed Tiny fixture inputs are unavailable\\.$"):
                subject.valid_tiny_fixture_contents(environment, ("127.0.0.1", 43111))


if __name__ == "__main__": unittest.main()
