"""Offline comparison worker. Input is synthetic, pre-tokenized data from TypeScript."""
import json
import sys

from llama_retrieval.bm25 import compare


if __name__ == "__main__":
    print(json.dumps(compare(json.load(sys.stdin)), ensure_ascii=True))
