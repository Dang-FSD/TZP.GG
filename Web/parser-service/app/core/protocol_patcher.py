"""Python 3.12+ `imp` compatibility shim & Blizzard SC2 patch auto-fallback.

Both Blizzard's `s2protocol` and `zephyrus-sc2-parser` rely on the removed
Python 2/3 stdlib module `imp` to dynamically load `protocolXXXXX.py` files,
and raise an exception whenever Blizzard ships a new game build whose exact
protocol file is not yet bundled.

Calling `install_protocol_patches()` once at startup:
1. Registers a clean `importlib`-backed `imp` shim in `sys.modules`.
2. Routes `zephyrus_sc2_parser`'s protocol loader to the modern `s2protocol`.
3. Wraps `versions.build(build_version)` to fall back to the nearest lower
   (or latest) protocol build if an unknown patch is encountered.
"""

from __future__ import annotations

import importlib.util
import logging
import os
import re
import sys
import types
from types import ModuleType
from typing import Any

logger = logging.getLogger(__name__)

_PATCHED = False
_PROTOCOL_FILE_RE = re.compile(r"^protocol(\d+)\.py$")


def install_imp_shim() -> None:
    """Install a minimal `imp` module shim using `importlib` for Python 3.12+."""
    if "imp" in sys.modules:
        return

    imp_mod = types.ModuleType("imp")
    imp_mod.PY_SOURCE = 1  # type: ignore[attr-defined]

    def find_module(name: str, path: list[str] | None = None) -> tuple[Any, str, tuple[str, str, int]]:
        search_dirs = path if path is not None else sys.path
        for directory in search_dirs:
            candidate = os.path.join(directory, f"{name}.py")
            if os.path.isfile(candidate):
                fp = open(candidate, "rb")  # noqa: SIM115 - caller closes fp
                return fp, candidate, (".py", "rb", 1)
        raise ImportError(f"No module named {name!r} in {search_dirs}")

    def load_module(
        name: str,
        file: Any,
        pathname: str,
        description: tuple[str, str, int],
    ) -> ModuleType:
        if file is not None and not getattr(file, "closed", True):
            file.close()
        spec = importlib.util.spec_from_file_location(name, pathname)
        if spec is None or spec.loader is None:
            raise ImportError(f"Cannot load module {name!r} from {pathname!r}")
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
        return module

    imp_mod.find_module = find_module  # type: ignore[attr-defined]
    imp_mod.load_module = load_module  # type: ignore[attr-defined]
    sys.modules["imp"] = imp_mod


def _extract_available_builds(base_path: str) -> list[int]:
    builds: list[int] = []
    for fname in os.listdir(base_path):
        match = _PROTOCOL_FILE_RE.match(fname)
        if match:
            builds.append(int(match.group(1)))
    builds.sort()
    return builds


def resolve_protocol_build(
    requested_build: int,
    available_builds: list[int],
) -> tuple[int, bool]:
    """Resolve requested build to exact match or nearest safe fallback.

    Returns:
        (resolved_build, used_fallback)
    """
    if not available_builds:
        raise RuntimeError("No s2protocol protocolXXXXX.py definitions found.")

    if requested_build in available_builds:
        return requested_build, False

    lower_builds = [b for b in available_builds if b <= requested_build]
    if lower_builds:
        return lower_builds[-1], True

    # Replay is older than our earliest bundled build; use earliest available.
    return available_builds[0], True


def install_protocol_patches() -> None:
    """Idempotently install Python 3.12 shim and patch-resilient protocol loader."""
    global _PATCHED
    if _PATCHED:
        return

    install_imp_shim()

    import s2protocol.versions as s2_versions

    s2_base_path = os.path.dirname(s2_versions.__file__)
    available_builds = _extract_available_builds(s2_base_path)
    original_build = s2_versions.build

    def resilient_build(build_version: int) -> ModuleType:
        resolved, used_fallback = resolve_protocol_build(int(build_version), available_builds)
        if used_fallback:
            logger.warning(
                "SC2 base build %s not found in s2protocol; falling back to protocol%05d",
                build_version,
                resolved,
            )
        return original_build(resolved)

    s2_versions.build = resilient_build  # type: ignore[assignment]

    # Also redirect zephyrus_sc2_parser's bundled s2protocol_fixed to modern s2protocol
    try:
        import zephyrus_sc2_parser.s2protocol_fixed.versions as z_versions

        z_versions.build = resilient_build  # type: ignore[assignment]
        z_versions.latest = s2_versions.latest  # type: ignore[assignment]
        z_versions.list_all = s2_versions.list_all  # type: ignore[assignment]
    except Exception as exc:  # noqa: BLE001 - defensive optional patch
        logger.debug("Could not patch zephyrus s2protocol_fixed: %s", exc)

    _PATCHED = True
    logger.info(
        "Installed SC2 protocol patches (latest available build: %s)",
        available_builds[-1] if available_builds else "none",
    )
