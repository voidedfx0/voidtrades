import secrets
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    bridge_token: str = ""
    allowed_origin: str = ""
    mt5_terminal_path: str = ""
    bridge_host: str = "127.0.0.1"
    bridge_port: int = 8787

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    def validate_security(self) -> None:
        if len(self.bridge_token) < 32:
            raise RuntimeError("VOIDTRADES_BRIDGE_TOKEN must contain at least 32 characters.")


settings = Settings()


def token_matches(candidate: str) -> bool:
    return bool(settings.bridge_token) and secrets.compare_digest(
        candidate.encode("utf-8"), settings.bridge_token.encode("utf-8")
    )
