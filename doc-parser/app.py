import asyncio
import base64
import io
import json
import os
import threading
import time
import urllib.request
import wave
import zipfile
from contextlib import asynccontextmanager
from typing import Any, Literal

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

MAX_FILE_BYTES = 15 * 1024 * 1024
MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_PDF_PAGES = 60
MAX_VISION_IMAGES = 8
MIN_VISION_IMAGE_W = 120
MIN_VISION_IMAGE_H = 80
MAX_VLM_EDGE = 1280

OLLAMA_BASE_URL = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
VLM_MODEL = os.environ.get("VLM_MODEL", "qwen2.5vl:3b")
ASR_MODEL = os.environ.get("ASR_MODEL", "base")
ASR_INITIAL_PROMPT = "以下是教培老师的中文排课、改课、记课、课时与课酬指令，例如：明天晚上七点给小明排一节高中数学一对一。"
_asr_lock = threading.Lock()
_asr_model: Any = None

SUPPORTED_FORMATS = ["pdf", "docx", "xlsx", "png", "jpg", "jpeg", "webp", "bmp", "md", "markdown", "txt", "csv", "json"]

VLM_PROMPT = (
    "你是教培教师工作台的多模态文档理解助手。请仔细阅读这张图片（可能是教务文档、表格、流程图、柱状图/折线图或聊天截图）：\n"
    "1. 如果是表格或数据图表（柱状图/折线图/饼图等），请将核心数据还原为清晰的 Markdown 表格，并在下方用 1-2 句话概括趋势或结论；\n"
    "2. 如果是流程图或结构图，请按先后步骤与条件分支整理为结构化条目；\n"
    "3. 如果是文字通知或截图，请准确提炼全部关键规则、数字、日期与条件，绝不编造图中不存在的信息。\n"
    "请直接输出整理好的简体中文 Markdown，不要寒暄或解释。"
)


class ParseBase64Request(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    filename: str = Field(min_length=1, max_length=255)
    contentBase64: str = Field(min_length=1)
    visionMode: Literal["vlm", "ocr"] = "vlm"


def _clean_cell(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).replace("\r\n", " ").replace("\n", " ").replace("|", "\\|").strip()
    return " ".join(text.split())


def _rows_to_markdown_table(rows: list[list[Any]]) -> str:
    normalized = [[_clean_cell(c) for c in row] for row in rows]
    normalized = [row for row in normalized if any(cell for cell in row)]
    if not normalized:
        return ""
    width = max(len(row) for row in normalized)
    padded = [row + [""] * (width - len(row)) for row in normalized]
    header = padded[0]
    body = padded[1:]
    lines = [
        "| " + " | ".join(header) + " |",
        "| " + " | ".join(["---"] * width) + " |",
    ]
    for row in body:
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def _check_vlm_ready() -> bool:
    try:
        with urllib.request.urlopen(f"{OLLAMA_BASE_URL}/api/tags", timeout=2) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        models = [m.get("name", "") for m in data.get("models", [])]
        return any(name == VLM_MODEL or name.startswith(VLM_MODEL + ":") for name in models)
    except Exception:
        return False


def _run_vlm_on_pil(img: Image.Image) -> str:
    rgb = img.convert("RGB")
    w, h = rgb.size
    if max(w, h) > MAX_VLM_EDGE:
        scale = MAX_VLM_EDGE / float(max(w, h))
        rgb = rgb.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    rgb.save(buf, format="JPEG", quality=88)
    img_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    payload = {
        "model": VLM_MODEL,
        "stream": False,
        "options": {"temperature": 0.1, "num_predict": 1024},
        "messages": [
            {
                "role": "user",
                "content": VLM_PROMPT,
                "images": [img_b64],
            }
        ],
    }
    req = urllib.request.Request(
        f"{OLLAMA_BASE_URL}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    content = str(data.get("message", {}).get("content", "")).strip()
    return content


def _run_ocr_on_pil(ocr_engine: Any, img: Image.Image) -> str:
    import numpy as np

    rgb = img.convert("RGB")
    result, _ = ocr_engine(np.array(rgb))
    if not result:
        return ""
    entries = []
    for item in result:
        box, text, score = item[0], str(item[1]).strip(), float(item[2])
        if not text or score < 0.45:
            continue
        ys = [pt[1] for pt in box]
        xs = [pt[0] for pt in box]
        y_center = (min(ys) + max(ys)) / 2.0
        height = max(12.0, max(ys) - min(ys))
        entries.append((y_center, min(xs), height, text))
    if not entries:
        return ""
    entries.sort(key=lambda e: (e[0], e[1]))
    lines: list[list[tuple[float, str]]] = []
    line_ys: list[float] = []
    for y_center, x_left, height, text in entries:
        placed = False
        for idx, ly in enumerate(line_ys):
            if abs(y_center - ly) <= height * 0.65:
                lines[idx].append((x_left, text))
                placed = True
                break
        if not placed:
            lines.append([(x_left, text)])
            line_ys.append(y_center)
    rendered = []
    for line in lines:
        line.sort(key=lambda pair: pair[0])
        rendered.append("  ".join(text for _, text in line))
    return "\n".join(rendered).strip()


def _understand_image(img: Image.Image, ocr_engine: Any, vision_mode: str) -> tuple[str, str]:
    """Returns (extracted_markdown, actual_engine_used)."""
    if vision_mode == "vlm":
        try:
            text = _run_vlm_on_pil(img)
            if text:
                return text, VLM_MODEL
        except Exception:
            pass
        # Fallback to RapidOCR if VLM is temporarily unavailable
        return _run_ocr_on_pil(ocr_engine, img), "rapidocr-fallback"
    return _run_ocr_on_pil(ocr_engine, img), "rapidocr"


def _parse_pdf(data: bytes, ocr_engine: Any, vision_mode: str) -> tuple[str, dict[str, Any]]:
    import pymupdf

    doc = pymupdf.open(stream=data, filetype="pdf")
    try:
        total_pages = min(len(doc), MAX_PDF_PAGES)
        sections: list[str] = []
        table_count = 0
        vision_images = 0
        used_engines: set[str] = set()

        for page_idx in range(total_pages):
            page = doc[page_idx]
            page_parts: list[str] = []
            table_rects = []

            try:
                finder = page.find_tables()
                for tbl in finder.tables:
                    extracted = tbl.extract()
                    md_table = _rows_to_markdown_table(extracted)
                    if md_table:
                        table_count += 1
                        table_rects.append(pymupdf.Rect(tbl.bbox))
                        page_parts.append(md_table)
            except Exception:
                pass

            blocks = page.get_text("blocks")
            text_blocks: list[tuple[float, float, str]] = []
            for blk in blocks:
                if len(blk) < 5:
                    continue
                rect = pymupdf.Rect(blk[0], blk[1], blk[2], blk[3])
                txt = str(blk[4]).strip()
                if not txt:
                    continue
                if any(rect.intersects(tr) and rect.intersect(tr).get_area() > rect.get_area() * 0.5 for tr in table_rects):
                    continue
                text_blocks.append((blk[1], blk[0], txt))
            text_blocks.sort(key=lambda b: (b[0], b[1]))
            page_text = "\n\n".join(txt for _, _, txt in text_blocks).strip()

            # Scanned page fallback
            if len(page_text.replace(" ", "").replace("\n", "")) < 30 and not table_rects and vision_images < MAX_VISION_IMAGES:
                pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2))
                img = Image.open(io.BytesIO(pix.tobytes("png")))
                extracted_text, engine = _understand_image(img, ocr_engine, vision_mode)
                if extracted_text:
                    vision_images += 1
                    used_engines.add(engine)
                    page_text = extracted_text
            else:
                for img_info in page.get_images(full=True):
                    if vision_images >= MAX_VISION_IMAGES:
                        break
                    xref = img_info[0]
                    try:
                        base_img = doc.extract_image(xref)
                        img_bytes = base_img.get("image")
                        if not img_bytes:
                            continue
                        pil_img = Image.open(io.BytesIO(img_bytes))
                        if pil_img.width < MIN_VISION_IMAGE_W or pil_img.height < MIN_VISION_IMAGE_H:
                            continue
                        extracted_text, engine = _understand_image(pil_img, ocr_engine, vision_mode)
                        if extracted_text:
                            vision_images += 1
                            used_engines.add(engine)
                            page_parts.append(f"### 第 {page_idx + 1} 页图表/图片理解\n{extracted_text}")
                    except Exception:
                        continue

            combined = "\n\n".join(part for part in [page_text, *page_parts] if part.strip()).strip()
            if combined:
                if total_pages > 1:
                    sections.append(f"## 第 {page_idx + 1} 页\n{combined}")
                else:
                    sections.append(combined)

        markdown = "\n\n".join(sections).strip()
        engine_label = "+".join(sorted(used_engines)) if used_engines else "text"
        return markdown, {"pages": total_pages, "tables": table_count, "ocrImages": vision_images, "visionEngine": engine_label}
    finally:
        doc.close()


def _parse_docx(data: bytes, ocr_engine: Any, vision_mode: str) -> tuple[str, dict[str, Any]]:
    from docx import Document
    from docx.oxml.table import CT_Tbl
    from docx.oxml.text.paragraph import CT_P
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    doc = Document(io.BytesIO(data))
    parts: list[str] = []
    table_count = 0
    vision_images = 0
    used_engines: set[str] = set()

    for child in doc.element.body.iterchildren():
        if isinstance(child, CT_P):
            para = Paragraph(child, doc)
            txt = para.text.strip()
            if not txt:
                continue
            style_name = (para.style.name if para.style else "") or ""
            if style_name.startswith("Heading "):
                level_str = style_name.replace("Heading ", "").strip()
                level = int(level_str) if level_str.isdigit() else 2
                level = max(1, min(4, level))
                parts.append(f"{'#' * level} {txt}")
            else:
                parts.append(txt)
        elif isinstance(child, CT_Tbl):
            tbl = Table(child, doc)
            rows = [[cell.text for cell in row.cells] for row in tbl.rows]
            md_table = _rows_to_markdown_table(rows)
            if md_table:
                table_count += 1
                parts.append(md_table)

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            media_files = [name for name in zf.namelist() if name.startswith("word/media/")]
            img_texts: list[str] = []
            for name in media_files:
                if vision_images >= MAX_VISION_IMAGES:
                    break
                ext = os.path.splitext(name)[1].lower()
                if ext not in (".png", ".jpg", ".jpeg", ".webp", ".bmp"):
                    continue
                try:
                    pil_img = Image.open(io.BytesIO(zf.read(name)))
                    if pil_img.width < MIN_VISION_IMAGE_W or pil_img.height < MIN_VISION_IMAGE_H:
                        continue
                    extracted_text, engine = _understand_image(pil_img, ocr_engine, vision_mode)
                    if extracted_text:
                        vision_images += 1
                        used_engines.add(engine)
                        img_texts.append(extracted_text)
                except Exception:
                    continue
            if img_texts:
                parts.append("## 文档内图表与图片理解\n" + "\n\n".join(img_texts))
    except Exception:
        pass

    engine_label = "+".join(sorted(used_engines)) if used_engines else "text"
    return "\n\n".join(parts).strip(), {"pages": 1, "tables": table_count, "ocrImages": vision_images, "visionEngine": engine_label}


def _parse_xlsx(data: bytes) -> tuple[str, dict[str, Any]]:
    import openpyxl

    wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    try:
        sections: list[str] = []
        table_count = 0
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            rows = [list(row) for row in ws.iter_rows(values_only=True)]
            md_table = _rows_to_markdown_table(rows)
            if md_table:
                table_count += 1
                sections.append(f"## {sheet_name}\n{md_table}")
        return "\n\n".join(sections).strip(), {"pages": len(wb.sheetnames), "tables": table_count, "ocrImages": 0, "visionEngine": "spreadsheet"}
    finally:
        wb.close()


def _parse_image(data: bytes, ocr_engine: Any, vision_mode: str) -> tuple[str, dict[str, Any]]:
    img = Image.open(io.BytesIO(data))
    text, engine = _understand_image(img, ocr_engine, vision_mode)
    return text, {"pages": 1, "tables": 0, "ocrImages": 1, "visionEngine": engine}


def _parse_plain_text(data: bytes) -> tuple[str, dict[str, Any]]:
    for encoding in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return data.decode(encoding).strip(), {"pages": 1, "tables": 0, "ocrImages": 0, "visionEngine": "text"}
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace").strip(), {"pages": 1, "tables": 0, "ocrImages": 0, "visionEngine": "text"}


def parse_document_bytes(filename: str, data: bytes, ocr_engine: Any, vision_mode: str = "vlm") -> dict[str, Any]:
    started = time.perf_counter()
    ext = os.path.splitext(filename)[1].lower().lstrip(".")
    if ext not in SUPPORTED_FORMATS:
        raise ValueError(f"UNSUPPORTED_FORMAT:{ext}")

    if ext == "pdf":
        markdown, stats = _parse_pdf(data, ocr_engine, vision_mode)
    elif ext == "docx":
        markdown, stats = _parse_docx(data, ocr_engine, vision_mode)
    elif ext == "xlsx":
        markdown, stats = _parse_xlsx(data)
    elif ext in ("png", "jpg", "jpeg", "webp", "bmp"):
        markdown, stats = _parse_image(data, ocr_engine, vision_mode)
    else:
        markdown, stats = _parse_plain_text(data)

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return {
        "filename": filename,
        "format": ext,
        "markdown": markdown,
        "stats": {**stats, "chars": len(markdown), "elapsedMs": elapsed_ms},
    }


def _create_ocr_engine():
    from rapidocr_onnxruntime import RapidOCR

    engine = RapidOCR()
    _run_ocr_on_pil(engine, Image.new("RGB", (64, 32), color=(255, 255, 255)))
    return engine


class TranscribeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    audioBase64: str = Field(min_length=16, max_length=14_000_000)
    language: str = Field(default="zh", min_length=2, max_length=10)


def _get_asr_model():
    global _asr_model
    if _asr_model is not None:
        return _asr_model
    with _asr_lock:
        if _asr_model is not None:
            return _asr_model
        from pathlib import Path
        from faster_whisper import WhisperModel
        local_dir = Path(__file__).resolve().parent / ".models" / f"faster-whisper-{ASR_MODEL}"
        if local_dir.exists() and (local_dir / "model.bin").exists():
            _asr_model = WhisperModel(str(local_dir), device="cpu", compute_type="int8", local_files_only=True)
        else:
            _asr_model = WhisperModel(ASR_MODEL, device="cpu", compute_type="int8")
        return _asr_model


def _decode_wav_to_16k_float32(raw: bytes) -> tuple[np.ndarray, float]:
    with wave.open(io.BytesIO(raw), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        nframes = wf.getnframes()
        pcm = wf.readframes(nframes)
    if sampwidth != 2 or channels < 1 or framerate < 8000:
        raise ValueError("UNSUPPORTED_WAV_FORMAT")
    samples = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        samples = samples.reshape(-1, channels).mean(axis=1)
    duration_sec = len(samples) / float(framerate)
    if framerate != 16000 and len(samples) > 1:
        target_len = max(1, int(round(len(samples) * 16000.0 / framerate)))
        x_old = np.linspace(0.0, 1.0, len(samples), endpoint=False)
        x_new = np.linspace(0.0, 1.0, target_len, endpoint=False)
        samples = np.interp(x_new, x_old, samples).astype(np.float32)
    return samples, duration_sec


def transcribe_wav_bytes(raw: bytes, language: str = "zh") -> dict[str, Any]:
    started = time.perf_counter()
    audio, duration_sec = _decode_wav_to_16k_float32(raw)
    if duration_sec < 0.15:
        return {"text": "", "durationSec": round(duration_sec, 2), "elapsedMs": int((time.perf_counter() - started) * 1000), "model": ASR_MODEL}
    model = _get_asr_model()
    segments, _info = model.transcribe(
        audio,
        language=language,
        beam_size=3,
        vad_filter=True,
        initial_prompt=ASR_INITIAL_PROMPT if language.startswith("zh") else None,
    )
    text = "".join(seg.text for seg in segments).strip()
    return {
        "text": text,
        "durationSec": round(duration_sec, 2),
        "elapsedMs": int((time.perf_counter() - started) * 1000),
        "model": ASR_MODEL,
    }


class LocalOnlyMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            peer = scope.get("client")
            allow_docker = os.environ.get("DOC_PARSER_ALLOW_DOCKER_NET") == "1"
            allowed = peer and (
                peer[0] in ("127.0.0.1", "::1")
                or (allow_docker and peer[0].startswith(("10.", "172.", "192.168.")))
            )
            if not allowed:
                return await JSONResponse({"code": "LOCAL_ONLY"}, 403)(scope, receive, send)
        return await self.app(scope, receive, send)


def create_app():
    @asynccontextmanager
    async def lifespan(api: FastAPI):
        api.state.ocr = await asyncio.to_thread(_create_ocr_engine)
        yield

    api = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    api.add_middleware(LocalOnlyMiddleware)

    @api.get("/health")
    async def health():
        vlm_ready = await asyncio.to_thread(_check_vlm_ready)
        return {
            "ready": True,
            "vlmModel": VLM_MODEL,
            "vlmReady": vlm_ready,
            "ocrEngine": "rapidocr-onnxruntime",
            "asrModel": ASR_MODEL,
            "asrLoaded": _asr_model is not None,
            "formats": SUPPORTED_FORMATS,
        }

    @api.post("/parse")
    async def parse_base64(payload: ParseBase64Request):
        try:
            raw = base64.b64decode(payload.contentBase64, validate=True)
        except Exception:
            raise HTTPException(status_code=400, detail="INVALID_BASE64")
        if len(raw) == 0 or len(raw) > MAX_FILE_BYTES:
            raise HTTPException(status_code=413, detail="FILE_TOO_LARGE")
        try:
            result = await asyncio.to_thread(
                parse_document_bytes, payload.filename, raw, api.state.ocr, payload.visionMode
            )
        except ValueError as err:
            raise HTTPException(status_code=400, detail=str(err))
        except Exception:
            raise HTTPException(status_code=422, detail="DOCUMENT_PARSE_FAILED")
        return result

    @api.post("/transcribe")
    async def transcribe_audio(payload: TranscribeRequest):
        try:
            raw = base64.b64decode(payload.audioBase64, validate=True)
        except Exception:
            raise HTTPException(status_code=400, detail="INVALID_BASE64")
        if len(raw) == 0 or len(raw) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="AUDIO_TOO_LARGE")
        try:
            return await asyncio.to_thread(transcribe_wav_bytes, raw, payload.language)
        except ValueError as err:
            raise HTTPException(status_code=400, detail=str(err))
        except Exception as err:
            raise HTTPException(status_code=500, detail=f"ASR_FAILED:{type(err).__name__}")

    return api


app = create_app()
