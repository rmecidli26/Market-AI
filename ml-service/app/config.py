import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    database_url: str = os.getenv(
        "ML_DATABASE_URL",
        "postgresql://{u}:{p}@{h}:{port}/{db}".format(
            u=os.getenv("POSTGRES_USER", "marketai"), p=os.getenv("POSTGRES_PASSWORD", ""),
            h=os.getenv("POSTGRES_HOST", "localhost"), port=os.getenv("POSTGRES_PORT", "5432"),
            db=os.getenv("POSTGRES_DB", "marketai"),
        ),
    )
    model_dir: str = os.getenv("ML_MODEL_DIR", "./models")
    internal_api_key: str = os.getenv("ML_INTERNAL_API_KEY", "")


settings = Settings()
