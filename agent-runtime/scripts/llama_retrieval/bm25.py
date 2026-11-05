"""Shared LlamaIndex BM25 implementation for the service and offline evaluation."""
from llama_index.core.schema import TextNode
from llama_index.retrievers.bm25 import BM25Retriever


def token_text(tokens):
    return " ".join("term_" + token for token in tokens)


def compare(payload):
    documents = [doc for doc in payload["documents"] if doc["tokens"]]
    if not documents:
        return [[] for _ in payload["queries"]]
    retriever = BM25Retriever.from_defaults(
        nodes=[TextNode(id_=doc["id"], text=token_text(doc["tokens"])) for doc in documents],
        language="en", skip_stemming=True, similarity_top_k=len(documents),
        token_pattern=r"(?u)\b\w+\b",
    )
    rankings = []
    for tokens in payload["queries"]:
        if not tokens:
            rankings.append([])
            continue
        hits = retriever.retrieve(token_text(list(dict.fromkeys(tokens))))
        # A zero-score top-k result is not retrieval evidence.
        hits = [hit for hit in hits if hit.score is not None and hit.score > 0]
        hits.sort(key=lambda hit: (-hit.score, hit.node.node_id))
        rankings.append([hit.node.node_id for hit in hits][:payload["candidateLimit"]])
    return rankings
