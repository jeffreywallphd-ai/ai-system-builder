"""Read canonical roadmap values, keeping storage bytes distinct from authority."""
from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path
import re
import stat

from .common import relative, refuse
from .contracts import ControlError
from .storage import confined_path

MAX_STATE_BYTES = 1024 * 1024
CODEC = "skills/manage-implementation-roadmaps/scripts/roadmap_storage.py"


def decode_roadmap_bytes(root: Path, raw: bytes, *, state_name: str | None = None) -> dict:
    """Plain records need no codec; v1/v2 trees require the current fixed sibling."""
    try:
        if type(raw) is not bytes or len(raw) > MAX_STATE_BYTES:
            raise ValueError("bounded state required")

        def unique(pairs):
            result = {}
            for key, value in pairs:
                if key in result:
                    raise ValueError("duplicate key")
                result[key] = value
            return result

        value = json.loads(raw.decode("utf8"), object_pairs_hook=unique,
                           parse_constant=lambda _: (_ for _ in ()).throw(ValueError("nonfinite")))
        if type(value) is not dict:
            raise ValueError("state object required")
        if "storageVersion" not in value:
            return value
        path = confined_path(root, CODEC)
        info = path.lstat()
        if (not stat.S_ISREG(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400 or
                info.st_size > 128 * 1024):
            raise ValueError("bounded regular codec required")
        spec = importlib.util.spec_from_file_location("_canonical_roadmap_storage", path)
        if spec is None or spec.loader is None:
            raise ValueError("codec required")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        def read_part(digest):
            if (state_name is None or not re.fullmatch(r"\.implementation-roadmaps/[a-z0-9]+(?:-[a-z0-9]+)*/state\.json", state_name)
                    or type(digest) is not str or not re.fullmatch(r"[0-9a-f]{64}", digest)):
                raise ValueError("original state required")
            part_name = (Path(state_name).parent / "record-parts" / (digest + ".json")).as_posix()
            part_root = root
            if os.name == "nt" and not str(part_root).startswith("\\\\?\\"):
                absolute = str(part_root.resolve())
                part_root = Path("\\\\?\\UNC\\" + absolute[2:] if absolute.startswith("\\\\") else "\\\\?\\" + absolute)
            def original_path():
                cursor, parents = part_root, []
                for segment in Path(part_name).parts[:-1]:
                    cursor = cursor / segment
                    info = cursor.lstat()
                    if (not stat.S_ISDIR(info.st_mode) or stat.S_ISLNK(info.st_mode) or
                            getattr(info, "st_file_attributes", 0) & 0x400):
                        raise ValueError("original regular parent required")
                    parents.append((info.st_dev, info.st_ino))
                return confined_path(part_root, part_name), parents
            selected, before_parents = original_path()
            before = selected.lstat()
            if (not stat.S_ISREG(before.st_mode) or stat.S_ISLNK(before.st_mode) or
                    getattr(before, "st_file_attributes", 0) & 0x400):
                raise ValueError("bounded regular part required")
            descriptor = os.open(selected, os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0))
            with os.fdopen(descriptor, "rb") as stream:
                opened = os.fstat(stream.fileno())
                content = stream.read(MAX_STATE_BYTES + 1)
                ending = os.fstat(stream.fileno())
            after_path, after_parents = original_path()
            after = after_path.lstat()
            identity = lambda value: (value.st_dev, value.st_ino, value.st_size, value.st_mtime_ns)
            if (before_parents != after_parents or not stat.S_ISREG(opened.st_mode) or len(content) > MAX_STATE_BYTES or
                    identity(before) != identity(opened) or identity(opened) != identity(ending) or identity(opened) != identity(after)):
                raise ValueError("original part changed")
            return content
        return module.read_record_bytes(raw, maximum=MAX_STATE_BYTES, read_part=read_part if state_name is not None else None)
    except ControlError:
        raise
    except (OSError, ValueError, TypeError, ImportError, AttributeError, SyntaxError, RecursionError, UnicodeError):
        refuse("roadmap.storage-unavailable", "The canonical roadmap storage is missing, malformed or exceeds its bound; original bytes were preserved.")


def read_roadmap_state(root: Path, name: str) -> dict:
    name = relative(name)
    if not re.fullmatch(r"\.implementation-roadmaps/[a-z0-9]+(?:-[a-z0-9]+)*/state\.json", name):
        refuse("roadmap.state-path", "Use the exact canonical roadmap state path.")
    try:
        with confined_path(root, name).open("rb") as stream:
            raw = stream.read(MAX_STATE_BYTES + 1)
    except OSError:
        refuse("roadmap.storage-unavailable", "The canonical roadmap state could not be read; original bytes were preserved.")
    return decode_roadmap_bytes(root, raw, state_name=name)
