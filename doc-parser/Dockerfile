FROM python:3.11-slim
WORKDIR /app
ARG PIP_INDEX_URL=https://mirrors.cloud.tencent.com/pypi/simple
RUN pip install --no-cache-dir -i ${PIP_INDEX_URL} fastapi uvicorn pillow pymupdf python-docx openpyxl rapidocr-onnxruntime faster-whisper numpy
COPY app.py ./
EXPOSE 18083
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "18083", "--workers", "1", "--no-access-log"]
