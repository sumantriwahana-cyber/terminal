from __future__ import annotations
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    app_name: str = "QUANTUM AI Broker Trading Terminal"
    environment: str = "development"
    debug: bool = True
    database_url: str = "sqlite:///./quantum.db"
    secret_key: str = "CHANGE_ME_use_openssl_rand_hex_32"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    refresh_token_expire_days: int = 30
    cors_origins: str = "http://localhost:3000"
    mt5_gateway_url: str = "http://127.0.0.1:8765"
    mt5_gateway_token: str = ""
    data_stale_seconds: int = 20
    simulated_enabled: bool = True  # SIMULATED mode only; never used for LIVE accounts

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

@lru_cache
def get_settings() -> Settings:
    return Settings()
