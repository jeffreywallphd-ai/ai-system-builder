"""Window visibility only; callers retain commands, streams and lifecycle policy."""
from __future__ import annotations

import os
import subprocess


def background_process_options(creationflags=None, *, inherit_standard_streams=False):
    """Hide Windows consoles, including launchers which pass STARTUPINFO on.

    Never add a shell, detach a process, alter its handles or widen its limits.
    POSIX keeps the original default options.
    """
    options = {"stdin": 0, "stdout": 1, "stderr": 2} if inherit_standard_streams else {}
    if os.name != "nt":
        if creationflags is not None: options["creationflags"] = creationflags
        return options
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = subprocess.SW_HIDE
    options.update(creationflags=(creationflags or 0) | subprocess.CREATE_NO_WINDOW, startupinfo=startup)
    return options
