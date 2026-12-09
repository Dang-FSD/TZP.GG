"""Unit tests for Python 3.12 imp shim and SC2 patch auto-fallback."""

from app.core.protocol_patcher import install_protocol_patches, resolve_protocol_build


def test_resolve_protocol_build_exact_and_fallbacks():
    available = [80000, 90000, 95000, 98745]

    assert resolve_protocol_build(95000, available) == (95000, False)
    # Future Blizzard patch falls back to latest known lower build
    assert resolve_protocol_build(105000, available) == (98745, True)
    # Mid-range missing hotfix falls back to nearest lower build
    assert resolve_protocol_build(92500, available) == (90000, True)
    # Ancient replay falls back to earliest available build
    assert resolve_protocol_build(50000, available) == (80000, True)


def test_s2protocol_and_zephyrus_import_and_future_fallback():
    install_protocol_patches()
    import s2protocol.versions as s2_versions
    import zephyrus_sc2_parser

    latest_mod = s2_versions.latest()
    fallback_mod = s2_versions.build(999999)

    assert latest_mod.__name__.startswith("protocol")
    assert fallback_mod.__name__ == latest_mod.__name__
    assert callable(zephyrus_sc2_parser.parse_replay)
