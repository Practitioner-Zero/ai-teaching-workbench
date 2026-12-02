FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi uvicorn pillow pymupdf python-docx openpyxl rapidocr-onnxruntime faster-whisper numpy
COPY app.py ./
EXPOSE 18083
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "18083", "--workers", "1", "--no-access-log"]
