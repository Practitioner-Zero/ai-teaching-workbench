import os
from pathlib import Path

MODEL_ID = "BAAI/bge-reranker-v2-m3"
REVISION = "953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e"
MODEL_PATH = Path(os.environ.get(
    "RERANK_MODEL_PATH",
    str(Path(__file__).resolve().parents[3] / ".local-data/models/bge-reranker-v2-m3"),
))
