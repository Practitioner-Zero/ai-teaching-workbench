from huggingface_hub import snapshot_download
from model_config import MODEL_ID, MODEL_PATH, REVISION

if __name__ == "__main__":
    snapshot_download(
        repo_id=MODEL_ID, revision=REVISION, local_dir=MODEL_PATH,
        allow_patterns=["config.json", "model.safetensors", "sentencepiece.bpe.model",
                        "special_tokens_map.json", "tokenizer.json", "tokenizer_config.json"],
        max_workers=2,
    )
    print(f"Downloaded {MODEL_ID}@{REVISION} to {MODEL_PATH}")
