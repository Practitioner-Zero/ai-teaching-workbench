FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi uvicorn pydantic rank-bm25 llama-index-core llama-index-retrievers-bm25
COPY llama_retrieval ./llama_retrieval
EXPOSE 18084
CMD ["uvicorn", "llama_retrieval.app:app", "--host", "0.0.0.0", "--port", "18084", "--workers", "1", "--no-access-log"]
