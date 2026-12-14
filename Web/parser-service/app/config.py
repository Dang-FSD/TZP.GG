"""Application configuration via environment variables."""

from functools import lru_cache
from typing import Annotated, Any, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

DEFAULT_GEMINI_FALLBACK_MODELS: tuple[str, ...] = (
    "gemini-2.5-flash",
    "gemini-2.0-flash",
)


def _split_model_list(raw: Any) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, (list, tuple)):
        items: list[str] = []
        for entry in raw:
            items.extend(_split_model_list(entry))
        return items
    text = str(raw).replace(";", ",")
    return [part.strip() for part in text.replace("\n", ",").split(",") if part.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    gemini_api_key: str = ""
    # Fast low-latency default for structured SC2 coaching (~2-3x faster than 2.5-flash).
    gemini_model: str = "gemini-2.5-flash-lite"
    # Comma/semicolon separated fallback models tried on 429/404/not-found.
    gemini_fallback_models: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: list(DEFAULT_GEMINI_FALLBACK_MODELS)
    )
    # Total wall-clock budget (ms) across all models/retries of one Gemini
    # call; kept below the Node server timeout so we stop burning tokens
    # after the caller has already given up. <= 0 disables the budget.
    gemini_total_budget_ms: int = 38_000
    # Disable/minimize thinking tokens by default so structured coaching returns in ~3-8s
    gemini_thinking_budget: int = 0
    gemini_timeout_ms: int = 20_000
    gemini_max_retries: int = 2
    internal_api_secret: str = "dev-internal-secret-change-me"
    default_locale: Literal["vi", "en"] = "en"
    parser_version: str = "0.3.0"
    prompt_version: str = "v2.2-locale-locked"

    @field_validator("gemini_fallback_models", mode="before")
    @classmethod
    def _parse_fallback_models(cls, value: Any) -> list[str]:
        if value is None:
            return list(DEFAULT_GEMINI_FALLBACK_MODELS)
        return _split_model_list(value)

    @property
    def fallback_models(self) -> list[str]:
        return list(self.gemini_fallback_models)


def get_gemini_fallback_models(settings: Settings | None = None) -> list[str]:
    """Return the configured fallback model list (order preserved, deduped)."""
    active = settings or get_settings()
    raw = getattr(active, "gemini_fallback_models", None)
    if raw is None:
        raw = getattr(active, "fallback_models", None)
    if raw is None:
        return list(DEFAULT_GEMINI_FALLBACK_MODELS)
    return list(dict.fromkeys(_split_model_list(raw)))


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
