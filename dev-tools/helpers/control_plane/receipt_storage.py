"""Immutable receipt objects; representation never supplies qualification."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import stat

from .common import MAX_JSON, digest, fields, identifier, refuse
from .storage import canonical_bytes

REFERENCE_SCHEMA = "execution-receipt-reference-v1"
STORAGE_SCHEMA = "development-state-storage-v2"
_HEX = re.compile(r"[a-f0-9]{64}")


def supported(receipt, work_id):
    if (not isinstance(receipt, dict) or receipt.get("schema_version") != "execution-receipt-v1"
            or receipt.get("work_id") != work_id or receipt.get("qualification") not in ("passed", "failed")
            or type(receipt.get("source_stable")) is not bool or not isinstance(receipt.get("attempts"), list)
            or not isinstance(receipt.get("receipt_digest"), str)):
        return False
    try:
        return receipt["receipt_digest"] == digest({k: v for k, v in receipt.items() if k != "receipt_digest"})
    except (TypeError, ValueError, RecursionError):
        return False


class ReceiptObjects:
    def __init__(self, root: Path):
        self.root = root.resolve()

    def directory(self):
        current = self.root
        identities = []
        for component in (None, ".local-codex", "control-plane", "receipts"):
            if component is not None:
                current = current / component
            try:
                info = current.lstat()
            except FileNotFoundError:
                break
            if not stat.S_ISDIR(info.st_mode) or current.is_symlink() or getattr(info, "st_file_attributes", 0) & 0x400:
                refuse("receipt.path", "Receipt ancestors must be regular non-reparse directories.")
            identities.append((current, info.st_dev, info.st_ino))
        return self.root / ".local-codex/control-plane/receipts", identities

    @staticmethod
    def signature(info):
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or
                getattr(info, "st_file_attributes", 0) & 0x400 or not 0 < info.st_size <= MAX_JSON):
            refuse("receipt.path", "Receipt objects must be bounded regular single-link non-reparse files.")
        return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns

    def leaf(self, identity):
        if not isinstance(identity, str) or not _HEX.fullmatch(identity):
            refuse("receipt.reference", "The immutable receipt identity is invalid.")
        directory, _ = self.directory()
        path = directory / (identity + ".json")
        try:
            info = path.lstat()
        except FileNotFoundError:
            return path, None
        self.signature(info)
        return path, info

    @staticmethod
    def reference(value, work_id):
        keys = {"schema_version", "work_id", "receipt_digest", "object_digest"}
        fields(value, keys, keys)
        if (value["schema_version"] != REFERENCE_SCHEMA or value["work_id"] != identifier(work_id) or
                any(not isinstance(value[k], str) or not _HEX.fullmatch(value[k]) for k in ("receipt_digest", "object_digest"))):
            refuse("receipt.reference", "The immutable receipt reference is invalid.")

    @staticmethod
    def references(work_items):
        result = []
        for work_id, work in work_items.items():
            if not isinstance(work, dict):
                continue
            receipts = work.get("receipts", [])
            if not isinstance(receipts, list):
                refuse("receipt.reference", "Receipt order must remain a list.")
            for index, receipt in enumerate(receipts):
                if isinstance(receipt, dict) and receipt.get("schema_version") == REFERENCE_SCHEMA:
                    ReceiptObjects.reference(receipt, work_id)
                    result.append((work_id, index, receipt))
        return result

    def read(self, reference, work_id):
        self.reference(reference, work_id)
        path, before = self.leaf(reference["object_digest"])
        if before is None:
            refuse("receipt.unavailable", "Immutable receipt evidence is missing; preserve its reference.")
        expected = self.signature(before)
        try:
            with path.open("rb") as stream:
                if self.signature(os.fstat(stream.fileno())) != expected:
                    refuse("receipt.integrity", "Receipt evidence changed before reading.")
                raw = stream.read(before.st_size + 1)
                after = os.fstat(stream.fileno())
            _, named = self.leaf(reference["object_digest"])
            if named is None or len(raw) != before.st_size or self.signature(after) != expected or self.signature(named) != expected:
                refuse("receipt.integrity", "Receipt evidence changed while reading.")
            def unique(pairs):
                value = {}
                for key, child in pairs:
                    if key in value:
                        raise ValueError("duplicate field")
                    value[key] = child
                return value
            value = json.loads(raw, object_pairs_hook=unique, parse_constant=lambda _: (_ for _ in ()).throw(ValueError("nonfinite")))
        except (OSError, ValueError, UnicodeError, RecursionError):
            refuse("receipt.integrity", "Immutable receipt evidence is unreadable or malformed.")
        if (hashlib.sha256(raw).hexdigest() != reference["object_digest"] or digest(value) != reference["object_digest"]
                or not supported(value, work_id) or value["receipt_digest"] != reference["receipt_digest"]):
            refuse("receipt.integrity", "Immutable receipt evidence failed its exact identity check.")
        return value

    def check_budget(self, work_items, archive_bytes, archive_count, maximum_bytes, maximum_count, payloads=None):
        refs = self.references(work_items)
        if archive_count + len(refs) > maximum_count:
            refuse("receipt.capacity", "Combined immutable history exceeds its existing object bound.")
        total = archive_bytes
        for _, _, ref in refs:
            _, info = self.leaf(ref["object_digest"])
            raw = (payloads or {}).get(ref["object_digest"])
            if info is None and raw is None:
                refuse("receipt.unavailable", "Immutable receipt evidence is missing; preserve its reference.")
            total += info.st_size if info is not None else len(raw)
            if total > maximum_bytes:
                refuse("receipt.capacity", "Combined immutable history exceeds its existing byte bound.")
        return refs

    def inflate(self, work_items, references):
        result = dict(work_items)
        copied = set()
        for work_id, index, ref in references:
            if work_id not in copied:
                result[work_id] = {**work_items[work_id], "receipts": list(work_items[work_id]["receipts"])}
                copied.add(work_id)
            # Read separately: repeated references must not share mutable values.
            result[work_id]["receipts"][index] = self.read(ref, work_id)
        return result

    def prepare(self, stored, archived_ids):
        wire = dict(stored["state"] if stored.get("schema_version") in {"development-state-storage-v1", STORAGE_SCHEMA} else stored)
        items, payloads = dict(wire["work_items"]), {}
        for work_id, work in items.items():
            if work_id in archived_ids or not isinstance(work, dict) or not isinstance(work.get("receipts"), list):
                continue
            receipts = []
            for receipt in work["receipts"]:
                if not supported(receipt, work_id):
                    receipts.append(receipt)
                    continue  # Legacy values remain inline and unchanged.
                raw = canonical_bytes(receipt)
                if len(raw) > MAX_JSON:
                    refuse("receipt.capacity", "An execution receipt exceeds its unchanged file bound.")
                identity = digest(receipt)
                ref = {"schema_version": REFERENCE_SCHEMA, "work_id": work_id,
                       "receipt_digest": receipt["receipt_digest"], "object_digest": identity}
                _, info = self.leaf(identity)
                if info is not None:
                    if self.read(ref, work_id) != receipt:
                        refuse("receipt.integrity", "Existing receipt evidence cannot be replaced.")
                else:
                    payloads[identity] = raw
                receipts.append(ref)
            items[work_id] = {**work, "receipts": receipts}
        wire["work_items"] = items
        result = {"schema_version": STORAGE_SCHEMA, "state": wire}
        result["storage_digest"] = digest(result)
        return result, payloads

    def publish(self, payloads):
        directory, parents = self.directory()
        directory.mkdir(parents=True, exist_ok=True)
        for path, device, inode in parents:
            current = path.lstat()
            if (current.st_dev, current.st_ino) != (device, inode):
                refuse("receipt.path", "Receipt storage ancestry changed.")
        _, parents = self.directory()
        for identity, raw in payloads.items():
            path, info = self.leaf(identity)
            if info is None:
                try:
                    with path.open("xb") as stream:
                        stream.write(raw)
                        stream.flush()
                        os.fsync(stream.fileno())
                except FileExistsError:
                    pass  # Validate the winning immutable object; never replace it.
            receipt = json.loads(raw)
            ref = {"schema_version": REFERENCE_SCHEMA, "work_id": receipt["work_id"],
                   "receipt_digest": receipt["receipt_digest"], "object_digest": identity}
            if self.read(ref, receipt["work_id"]) != receipt:
                refuse("receipt.integrity", "Immutable receipt evidence did not publish intact.")
            self.directory()
            for parent, device, inode in parents:
                current = parent.lstat()
                if (current.st_dev, current.st_ino) != (device, inode):
                    refuse("receipt.path", "Receipt storage ancestry changed during publication.")
