FROM python:3.11-slim
WORKDIR /app
ARG PIP_INDEX_URL=https://mirrors.cloud.tencent.com/pypi/simple
RUN pip install --no-cache-dir -i ${PIP_INDEX_URL} fastapi uvicorn numpy
COPY app.py ./
EXPOSE 19530
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "19530", "--workers", "1", "--no-access-log"]
