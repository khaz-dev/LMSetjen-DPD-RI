"""
RAG (Retrieval-Augmented Generation) Document Indexer & Hybrid Retriever for Manta AI.
Extracts text from:
- Course syllabus & VariantItem descriptions
- PDF files (via pypdf)
- PowerPoint presentations .pptx (via python-pptx, including speaker notes)
- Word documents .docx (via zipfile + XML)
- SCORM 1.2 / H5P packages (HTML, imsmanifest.xml, H5P content.json, VTT/SRT subtitles)

Supports hybrid retrieval: fast token/BM25-style keyword scoring + optional Gemini vector cosine similarity.
"""

import hashlib
import json
import logging
import os
import re
import xml.etree.ElementTree as ET
import zipfile
from typing import Any, Dict, List, Optional

import numpy as np
import requests
from django.conf import settings

from api import models as api_models

logger = logging.getLogger("api")

EMBEDDING_MODELS = ["gemini-embedding-001", "text-embedding-004"]


def _clean_text(text: str) -> str:
    if not text:
        return ""
    return re.sub(r"\s+", " ", text).strip()


def _strip_html(html_text: str) -> str:
    if not html_text:
        return ""
    no_scripts = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html_text, flags=re.DOTALL | re.IGNORECASE)
    no_tags = re.sub(r"<[^>]+>", " ", no_scripts)
    return _clean_text(no_tags)


def _resolve_local_media_path(file_url: str) -> Optional[str]:
    """Resolve a MEDIA_URL or relative path safely to an existing file inside MEDIA_ROOT."""
    if not file_url:
        return None
    media_root = os.path.abspath(str(settings.MEDIA_ROOT))
    raw = str(file_url).strip().split("?")[0]

    # Strip scheme/host if full URL
    if "://" in raw:
        idx = raw.find("/media/")
        if idx != -1:
            raw = raw[idx:]
        else:
            return None

    media_url = str(getattr(settings, "MEDIA_URL", "/media/"))
    if raw.startswith(media_url):
        rel = raw[len(media_url):]
    elif raw.startswith("/media/"):
        rel = raw[len("/media/"):]
    else:
        rel = raw.lstrip("/\\")

    candidate = os.path.abspath(os.path.join(media_root, rel))
    try:
        if os.path.commonpath([media_root, candidate]) != media_root:
            return None
    except ValueError:
        return None
    if os.path.isfile(candidate):
        return candidate
    return None


def extract_text_from_pdf(file_path: str, max_pages: int = 40) -> str:
    try:
        from pypdf import PdfReader
        reader = PdfReader(file_path)
        texts = []
        for page in reader.pages[:max_pages]:
            txt = page.extract_text() or ""
            if txt.strip():
                texts.append(txt.strip())
        return _clean_text("\n".join(texts))
    except Exception as exc:
        logger.warning(f"PDF extraction failed for {file_path}: {exc}")
        return ""


def extract_text_from_pptx(file_path: str) -> str:
    try:
        from pptx import Presentation
        prs = Presentation(file_path)
        texts = []
        for idx, slide in enumerate(prs.slides, 1):
            slide_parts = []
            for shape in slide.shapes:
                if getattr(shape, "has_text_frame", False) and shape.text_frame:
                    t = shape.text_frame.text.strip()
                    if t:
                        slide_parts.append(t)
                if getattr(shape, "has_table", False) and shape.table:
                    for row in shape.table.rows:
                        row_txt = " | ".join(c.text.strip() for c in row.cells if c.text.strip())
                        if row_txt:
                            slide_parts.append(row_txt)
            if getattr(slide, "has_notes_slide", False) and slide.notes_slide and slide.notes_slide.notes_text_frame:
                notes = slide.notes_slide.notes_text_frame.text.strip()
                if notes:
                    slide_parts.append(f"Catatan: {notes}")
            if slide_parts:
                texts.append(f"Slide {idx}: " + " ".join(slide_parts))
        return _clean_text("\n".join(texts))
    except Exception as exc:
        logger.warning(f"PPTX extraction failed for {file_path}: {exc}")
        return ""


def extract_text_from_docx(file_path: str) -> str:
    try:
        with zipfile.ZipFile(file_path, "r") as zf:
            if "word/document.xml" not in zf.namelist():
                return ""
            xml_bytes = zf.read("word/document.xml")
            root = ET.fromstring(xml_bytes)
            texts = [el.text for el in root.iter() if el.text and el.text.strip()]
            return _clean_text(" ".join(texts))
    except Exception as exc:
        logger.warning(f"DOCX extraction failed for {file_path}: {exc}")
        return ""


def _extract_strings_from_json(obj: Any, collected: List[str], limit: int = 300) -> None:
    if len(collected) >= limit:
        return
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in {"text", "title", "label", "description", "question", "answer", "content", "caption"} and isinstance(v, str):
                cleaned = _strip_html(v)
                if len(cleaned) > 3:
                    collected.append(cleaned)
            else:
                _extract_strings_from_json(v, collected, limit)
    elif isinstance(obj, list):
        for item in obj:
            _extract_strings_from_json(item, collected, limit)


def extract_text_from_scorm_or_h5p(learning_module: Any) -> str:
    """Extract readable text from extracted SCORM/H5P directory or its zip archive."""
    if not learning_module:
        return ""
    texts: List[str] = []
    if getattr(learning_module, "judul", None):
        texts.append(learning_module.judul)
    if getattr(learning_module, "deskripsi", None):
        texts.append(_strip_html(learning_module.deskripsi))

    media_root = os.path.abspath(str(settings.MEDIA_ROOT))
    extracted_dir = None
    if getattr(learning_module, "extracted_path", None):
        cand = os.path.abspath(os.path.join(media_root, str(learning_module.extracted_path).lstrip("/\\")))
        if cand.startswith(media_root) and os.path.isdir(cand):
            extracted_dir = cand
    if not extracted_dir:
        cand = os.path.join(media_root, "learning_modules", f"extracted_{learning_module.id}")
        if os.path.isdir(cand):
            extracted_dir = cand

    allowed_exts = {".html", ".htm", ".txt", ".vtt", ".srt"}
    if extracted_dir:
        file_count = 0
        for root, _, files in os.walk(extracted_dir):
            for fname in files:
                if file_count >= 40:
                    break
                lower = fname.lower()
                fpath = os.path.join(root, fname)
                try:
                    if lower == "content.json":
                        with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                            data = json.load(f)
                        _extract_strings_from_json(data, texts)
                        file_count += 1
                    elif lower == "imsmanifest.xml":
                        with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                            xml_txt = f.read()
                        texts.append(_strip_html(xml_txt))
                        file_count += 1
                    elif os.path.splitext(lower)[1] in allowed_exts:
                        with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                            raw = f.read(100_000)
                        cleaned = _strip_html(raw) if lower.endswith((".html", ".htm")) else _clean_text(raw)
                        if len(cleaned) > 20:
                            texts.append(cleaned)
                        file_count += 1
                except Exception:
                    continue
    elif getattr(learning_module, "file_zip", None):
        try:
            zip_path = learning_module.file_zip.path
            if os.path.isfile(zip_path):
                with zipfile.ZipFile(zip_path, "r") as zf:
                    for name in zf.namelist()[:40]:
                        lower = name.lower()
                        if lower.endswith("content.json"):
                            data = json.loads(zf.read(name).decode("utf-8", errors="ignore"))
                            _extract_strings_from_json(data, texts)
                        elif lower.endswith(("imsmanifest.xml", ".html", ".htm", ".txt")):
                            raw = zf.read(name)[:100_000].decode("utf-8", errors="ignore")
                            cleaned = _strip_html(raw)
                            if len(cleaned) > 20:
                                texts.append(cleaned)
        except Exception as exc:
            logger.warning(f"SCORM/H5P zip extraction failed for module {learning_module.id}: {exc}")

    return _clean_text("\n".join(texts))


def chunk_text(text: str, chunk_size: int = 750, overlap: int = 120) -> List[str]:
    cleaned = _clean_text(text)
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chunks = []
    start = 0
    n = len(cleaned)
    while start < n:
        end = min(n, start + chunk_size)
        if end < n:
            # Break at nearest whitespace to avoid cutting words
            space_idx = cleaned.rfind(" ", start + int(chunk_size * 0.6), end)
            if space_idx > start:
                end = space_idx
        part = cleaned[start:end].strip()
        if part:
            chunks.append(part)
        if end >= n:
            break
        start = max(end - overlap, start + 1)
    return chunks


def get_gemini_embedding(text: str, api_key: Optional[str]) -> List[float]:
    """Compute vector embedding via Gemini API; returns [] on failure."""
    if not api_key or not text:
        return []
    for model_name in EMBEDDING_MODELS:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:embedContent?key={api_key}"
            resp = requests.post(
                url,
                json={"content": {"parts": [{"text": text[:2000]}]}},
                timeout=8.0,
            )
            if resp.status_code == 200:
                values = resp.json().get("embedding", {}).get("values", [])
                if isinstance(values, list) and values:
                    return values
        except Exception:
            continue
    return []


def _extract_item_text(item: Any) -> Dict[str, str]:
    """Return {'source_type': ..., 'text': ...} for a VariantItem."""
    parts = [item.title or ""]
    if getattr(item, "description", None):
        parts.append(_strip_html(item.description))

    source_type = "syllabus"
    if getattr(item, "learning_module_id", None) and item.learning_module:
        source_type = "h5p" if item.learning_module.module_type == "h5p" else "scorm"
        mod_txt = extract_text_from_scorm_or_h5p(item.learning_module)
        if mod_txt:
            parts.append(mod_txt)
    elif getattr(item, "file", None):
        local_path = _resolve_local_media_path(item.file)
        if local_path:
            ext = os.path.splitext(local_path)[1].lower()
            if ext == ".pdf":
                source_type = "pdf"
                parts.append(extract_text_from_pdf(local_path))
            elif ext in {".pptx", ".ppt"}:
                source_type = "pptx"
                parts.append(extract_text_from_pptx(local_path))
            elif ext == ".docx":
                source_type = "docx"
                parts.append(extract_text_from_docx(local_path))
            elif ext in {".txt", ".vtt", ".srt", ".md"}:
                source_type = "transcript"
                try:
                    with open(local_path, "r", encoding="utf-8", errors="ignore") as f:
                        parts.append(_clean_text(f.read(100_000)))
                except Exception:
                    pass

    return {"source_type": source_type, "text": _clean_text("\n".join(p for p in parts if p))}


def index_course_content(
    course: Any,
    embed: bool = False,
    api_key: Optional[str] = None,
) -> int:
    """Index course description, variants, and lesson files into CourseContentChunk."""
    if not course:
        return 0

    created_or_updated = 0

    def _upsert_chunks(variant: Any, item: Any, source_type: str, source_title: str, raw_text: str) -> None:
        nonlocal created_or_updated
        chunks = chunk_text(raw_text)
        for idx, ch in enumerate(chunks):
            c_hash = hashlib.sha256(f"{source_type}:{source_title}:{ch}".encode("utf-8")).hexdigest()
            existing = api_models.CourseContentChunk.objects.filter(
                course=course,
                variant_item=item,
                chunk_index=idx,
            ).first()
            if existing and existing.content_hash == c_hash:
                if embed and not existing.embedding and api_key:
                    existing.embedding = get_gemini_embedding(ch, api_key)
                    existing.save(update_fields=["embedding", "updated_at"])
                continue

            vec = get_gemini_embedding(ch, api_key) if (embed and api_key) else []
            if existing:
                existing.variant = variant
                existing.source_type = source_type
                existing.source_title = source_title[:255]
                existing.content = ch
                existing.content_hash = c_hash
                if vec:
                    existing.embedding = vec
                existing.save()
            else:
                api_models.CourseContentChunk.objects.create(
                    course=course,
                    variant=variant,
                    variant_item=item,
                    source_type=source_type,
                    source_title=source_title[:255],
                    chunk_index=idx,
                    content=ch,
                    content_hash=c_hash,
                    embedding=vec,
                )
            created_or_updated += 1

        # Remove stale trailing chunks if content became shorter (both overview & lesson)
        api_models.CourseContentChunk.objects.filter(
            course=course,
            variant_item=item,
            chunk_index__gte=len(chunks),
        ).delete()

    # 1. Course overview chunk
    course_overview = _clean_text(f"{course.title}. {_strip_html(getattr(course, 'description', '') or '')}")
    if course_overview:
        _upsert_chunks(None, None, "syllabus", course.title, course_overview)

    # 2. Lesson & module chunks
    items = (
        api_models.VariantItem.objects.filter(variant__course=course)
        .select_related("variant", "learning_module")
        .order_by("variant__order", "order")
    )
    for it in items:
        extracted = _extract_item_text(it)
        if extracted["text"]:
            title_label = f"{it.variant.title} — {it.title}" if it.variant else it.title
            _upsert_chunks(it.variant, it, extracted["source_type"], title_label, extracted["text"])

    return created_or_updated


def _cosine_similarity(v1: List[float], v2: List[float]) -> float:
    if not v1 or not v2 or len(v1) != len(v2):
        return 0.0
    a = np.asarray(v1, dtype=np.float32)
    b = np.asarray(v2, dtype=np.float32)
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom <= 1e-9:
        return 0.0
    return float(np.dot(a, b) / denom)


def retrieve_relevant_chunks(
    query: str,
    course: Any = None,
    top_k: int = 4,
    api_key: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Hybrid retrieval across CourseContentChunk:
    - Lazy-indexes `course` on first query if no chunks exist yet.
    - Combines normalized keyword overlap with optional cosine vector similarity.
    """
    if not query or not query.strip():
        return []

    if course and not api_models.CourseContentChunk.objects.filter(course=course).exists():
        try:
            index_course_content(course, embed=False)
        except Exception as exc:
            logger.warning(f"Lazy RAG indexing failed for course {course.id}: {exc}")

    qs = api_models.CourseContentChunk.objects.select_related("course", "variant_item")
    if course:
        qs = qs.filter(course=course)
    else:
        qs = qs.filter(course__platform_status="Published", course__is_published_version=True)

    candidates = list(qs[:200])
    if not candidates:
        return []

    tokens = [t for t in re.sub(r"[^\w\s]", " ", query.lower()).split() if len(t) > 2]
    has_embeddings = any(bool(c.embedding) for c in candidates)
    query_vec = get_gemini_embedding(query, api_key) if (has_embeddings and api_key) else []

    scored = []
    for ch in candidates:
        c_lower = ch.content.lower()
        t_lower = (ch.source_title or "").lower()
        kw_hits = sum(2 if tok in t_lower else (1 if tok in c_lower else 0) for tok in tokens)
        kw_score = kw_hits / max(1, len(tokens) * 2)
        vec_score = _cosine_similarity(query_vec, ch.embedding) if (query_vec and ch.embedding) else 0.0
        total_score = (0.55 * kw_score + 0.45 * vec_score) if query_vec else kw_score
        if total_score > 0:
            scored.append((total_score, ch))

    scored.sort(key=lambda x: x[0], reverse=True)
    results = []
    for score, ch in scored[:top_k]:
        results.append({
            "chunk_id": ch.id,
            "course_title": ch.course.title if ch.course else "",
            "course_slug": ch.course.slug if ch.course else "",
            "source_type": ch.source_type,
            "source_title": ch.source_title,
            "content": ch.content,
            "score": round(float(score), 3),
        })
    return results
