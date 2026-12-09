"""Application configuration via environment variables."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    # Disable/minimize thinking tokens by default so structured coaching returns in ~3-8s
    gemini_thinking_budget: int = 0
    gemini_timeout_ms: int = 30_000
    gemini_max_retries: int = 2
    internal_api_secret: str = "dev-internal-secret-change-me"
    default_locale: Literal["vi", "en"] = "vi"
    parser_version: str = "0.3.0"
    prompt_version: str = "v2.0-synced-rank"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
