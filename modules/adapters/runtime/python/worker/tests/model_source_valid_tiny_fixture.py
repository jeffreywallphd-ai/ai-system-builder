"""Fixed local test inputs, not a provider, loader or production entry point."""
import hashlib
import os
from pathlib import Path
import stat
from types import MappingProxyType


INPUT_SETTING = "AISB_MODEL_SOURCE_FIXTURE_PINNED_INPUT"
# Kept identical to GENERATED_TINY_MODEL_INPUT_FILES; a conformance test guards
# the language boundary. No caller can substitute this public fixture profile.
TINY_FILES = MappingProxyType({
    "config.json": (709, "765462b5e836b625df446296362da03c198aed7d48e78348c52f5ae774201759"),
    "generation_config.json": (139, "4990c5a029c760527166fd23b4a271b708f4103e65f8d72c7fd82c3e473478db"),
    "model.safetensors": (20296, "7456621de2dc70bc6d15842f06fb4979fdf6f69883d5c8b32b36ca417ca0a8f0"),
    "special_tokens_map.json": (105, "24a2eb7fafa590e021f00c12ba04ce24c08cf42708f302ed2d75651eabd1e1f9"),
    "tokenizer.json": (2322, "09d6a42fb7d65f00830f96a7b196eb3632de4254cf188df91689cd32307aaed1"),
    "tokenizer_config.json": (669, "c21328e6f6657edc1445c8fe0a8816cd98f8f6af9aa913df01b75f6e76ca5f04"),
})
MAX_FILE_BYTES = 1024 * 1024
MAX_TOTAL_BYTES = 1024 * 1024
_MESSAGE = "Fixed Tiny fixture inputs are unavailable."


def _need(value):
    if value is not True:
        raise ValueError(_MESSAGE)


def _plain(path, directory):
    current = Path(path.anchor)
    for index, part in enumerate(path.parts[1:]):
        current = current / part
        info = current.lstat()
        _need(not stat.S_ISLNK(info.st_mode) and not getattr(info, "st_file_attributes", 0) & 0x400)
        _need(stat.S_ISDIR(info.st_mode) if directory or index < len(path.parts) - 2 else stat.S_ISREG(info.st_mode))
    _need(path.resolve() == path)
    return path.lstat()


def _identity(info):
    # Windows path and handle ctime use different semantics. Preserve ctime
    # within each API, and require the remaining identity across both APIs.
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_nlink


def _entries(path, expected):
    names = set()
    # A mistaken path must not materialize an arbitrarily large directory list.
    # Public expected names are exactly the six files and their input marker.
    with os.scandir(path) as entries:
        for entry in entries:
            _need(entry.name in expected and entry.name not in names)
            names.add(entry.name)
    _need(names == expected)


def _read_files(raw, pins):
    """Private controlled-test seam; the public selector always supplies TINY_FILES."""
    _need(type(raw) is str and 0 < len(raw) <= 2048 and not raw.startswith(("\\\\", "//"))
          and not any(ord(char) < 32 or ord(char) == 127 for char in raw))
    path = Path(raw)
    _need(path.is_absolute() and ".." not in path.parts and ":" not in raw[len(path.anchor):])
    before_root = _plain(path, True)
    expected = set(pins) | {"input.json"}
    _entries(path, expected)
    marker = _plain(path / "input.json", False)
    _need(marker.st_nlink == 1 and 0 < marker.st_size <= 8192)
    contents, total = {}, 0
    for name, (size, digest) in pins.items():
        _need(Path(name).name == name and 0 < size <= MAX_FILE_BYTES)
        file = path / name
        before = _plain(file, False)
        _need(before.st_nlink == 1 and before.st_size == size)
        with file.open("rb") as stream:
            opened = os.fstat(stream.fileno())
            _need(_identity(opened) == _identity(before))
            data = stream.read(size + 1)
            after = os.fstat(stream.fileno())
        current = _plain(file, False)
        _need(all(_identity(value) == _identity(before) for value in (opened, after, current))
              and before.st_ctime_ns == current.st_ctime_ns and opened.st_ctime_ns == after.st_ctime_ns)
        _need(len(data) == size and hashlib.sha256(data).hexdigest() == digest)
        contents[name] = data
        total += len(data)
        _need(total <= MAX_TOTAL_BYTES)
    current_root = _plain(path, True)
    _need(_identity(before_root) == _identity(current_root) and before_root.st_ctime_ns == current_root.st_ctime_ns)
    _entries(path, expected)
    return contents


def valid_tiny_fixture_contents(environment, selected_host):
    """Read only an explicit, fixed local input under the existing test host mode."""
    raw = environment.get(INPUT_SETTING)
    if raw is None:
        return None
    _need(environment.get("AISB_MODEL_SOURCE_FIXTURE_HOST") == "owned-runtime-v1"
          and type(selected_host) is tuple and len(selected_host) == 2 and selected_host[0] == "127.0.0.1"
          and type(selected_host[1]) is int and 1024 <= selected_host[1] <= 65535)
    try:
        return _read_files(raw, TINY_FILES)
    except (OSError, RuntimeError, ValueError):
        raise ValueError(_MESSAGE) from None
