"""
Validation utilities for Tugas Isian (OpenAssignment) answers.
- Layer 1: Deterministic rule-based anti-gibberish, anti-spam, and min-word/char checks.
- Layer 2: Optional Google Gemini semantic relevance check against the question prompt.
"""

from difflib import SequenceMatcher
import json
import logging
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import requests
from django.conf import settings

logger = logging.getLogger('api')

KEYBOARD_SMASH_PATTERNS = (
    "asdf", "qwer", "zxcv", "hjkl", "uiop", "fdsa", "rewq", "vcxz", "lkjh", "poiu",
    "1234", "4321", "abcd", "xyz"
)

PLACEHOLDER_PHRASES = (
    "menyusul", "belum tahu", "tidak tahu", "gak tahu", "ga tahu",
    "kurang tahu", "coba-coba", "coba coba", "lorem ipsum", "n/a",
    "tidak ada ide", "belum ada ide", "kosong dulu", "isi nanti"
)


def _count_words(text: str) -> List[str]:
    return re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9'-]+", text)


def _is_gibberish_word(word: str) -> bool:
    """Heuristic check for a single alphabetic word (>= 4 chars) to catch keyboard smashes."""
    letters_only = re.sub(r"[^A-Za-zÀ-ÖØ-öø-ÿ]", "", word).lower()
    if len(letters_only) < 4:
        return False

    # Check common keyboard smash substrings
    for pat in KEYBOARD_SMASH_PATTERNS:
        if pat in letters_only and len(letters_only) <= 8:
            return True

    # Must contain at least one vowel (works for Indonesian & English)
    if not re.search(r"[aeiouàáâäèéêëìíîïòóôöùúûü]", letters_only):
        return True

    # Excessive consecutive consonants (6+ in a row is almost never a valid Indonesian/English word)
    if re.search(r"[bcdfghjklmnpqrstvwxyz]{6,}", letters_only):
        return True

    # Single character repeated 3+ times inside a word (e.g. "baaaagus", "halloooo" -> allow 2, flag 4+)
    if re.search(r"(.)\1{3,}", letters_only):
        return True

    return False


def validate_layer1_rule_based(
    answer_text: str,
    question_text: str,
    min_words: int = 5,
    min_chars: int = 20,
    is_required: bool = True,
) -> Tuple[bool, Optional[str], int]:
    """
    Layer 1 deterministic validation.
    Returns (is_valid, error_message, word_count).
    """
    cleaned = (answer_text or "").strip()
    words = _count_words(cleaned)
    word_count = len(words)

    if not cleaned:
        if is_required:
            return False, "Pertanyaan ini wajib diisi.", 0
        return True, None, 0

    if len(cleaned) < min_chars:
        return False, f"Jawaban terlalu singkat (minimal {min_chars} karakter, saat ini {len(cleaned)} karakter).", word_count

    if word_count < min_words:
        return False, f"Jawaban minimal terdiri dari {min_words} kata agar jelas dan bermakna (saat ini {word_count} kata).", word_count

    # Ensure there are real alphabetic words, not just numbers/symbols
    alpha_words = [w for w in words if re.search(r"[A-Za-zÀ-ÖØ-öø-ÿ]{2,}", w)]
    min_alpha_words = max(2, min_words // 2)
    if len(alpha_words) < min_alpha_words:
        return False, "Jawaban harus berupa kalimat yang mengandung kata-kata yang jelas, bukan hanya angka atau simbol.", word_count

    # Repeated character runs anywhere in text (e.g. "aaaaaa", "......", "111111")
    if re.search(r"(.)\1{4,}", cleaned):
        return False, "Jawaban mengandung karakter berulang yang tidak wajar.", word_count

    # Repeated identical words spam (e.g. "test test test test test")
    if word_count >= 4:
        unique_ratio = len(set(w.lower() for w in words)) / word_count
        if unique_ratio < 0.35:
            return False, "Jawaban terlalu banyak mengulang kata yang sama. Mohon tulis jawaban yang bermakna.", word_count

    # Gibberish / keyboard smash ratio across words >= 4 chars
    long_alpha_words = [w for w in alpha_words if len(re.sub(r"[^A-Za-z]", "", w)) >= 4]
    if long_alpha_words:
        gibberish_count = sum(1 for w in long_alpha_words if _is_gibberish_word(w))
        if gibberish_count / len(long_alpha_words) > 0.4:
            return False, "Jawaban terdeteksi mengandung kata acak atau tidak valid. Mohon tulis kalimat yang jelas.", word_count

    # Copy-paste of the question prompt
    norm_ans = re.sub(r"[^a-z0-9\s]", "", cleaned.lower()).strip()
    norm_q = re.sub(r"[^a-z0-9\s]", "", (question_text or "").lower()).strip()
    if norm_q and len(norm_q) > 12 and (norm_ans == norm_q or (len(norm_ans) <= len(norm_q) + 5 and norm_ans in norm_q)):
        return False, "Mohon isi dengan jawaban Anda sendiri, bukan menyalin teks pertanyaan.", word_count

    # Evasive / placeholder phrases check (when answer is short or dominated by filler)
    if word_count <= 12:
        for phrase in PLACEHOLDER_PHRASES:
            if re.search(rf"\b{re.escape(phrase)}\b", cleaned.lower()):
                return False, "Jawaban terdeteksi hanya berupa pengisi sementara/belum spesifik. Mohon tuliskan rencana atau jawaban yang konkret.", word_count

    return True, None, word_count


def check_cross_question_duplicates(
    questions: List[Any],
    answer_map: Dict[str, str],
    similarity_threshold: float = 0.85,
) -> Dict[str, str]:
    """
    Detect identical or near-identical answers across different questions in the same submission.
    Returns {question_id: error_message} for any duplicated answers.
    """
    errors: Dict[str, str] = {}
    seen: List[Tuple[int, str, str]] = []  # (order, qid, normalized_text)

    for idx, q in enumerate(questions, start=1):
        qid = str(q.question_id)
        raw = (answer_map.get(qid) or "").strip()
        if not raw:
            continue
        norm = re.sub(r"[^a-z0-9\s]", "", raw.lower()).strip()
        if len(norm) < 15:
            continue

        for prev_order, _prev_qid, prev_norm in seen:
            if norm == prev_norm or SequenceMatcher(None, norm, prev_norm).ratio() >= similarity_threshold:
                errors[qid] = (
                    f"Jawaban ini sama atau terlalu mirip dengan jawaban pada Pertanyaan {prev_order}. "
                    "Mohon isi dengan jawaban spesifik sesuai konteks pertanyaan ini."
                )
                break

        if qid not in errors:
            seen.append((getattr(q, "order", idx) or idx, qid, norm))

    return errors


def validate_layer2_ai_relevance(
    answer_text: str,
    question_text: str,
    helper_text: str = "",
) -> Tuple[bool, str]:
    """
    Layer 2 AI relevance check using Google Gemini API.
    Returns (is_relevant, feedback_message).
    Fails open (returns True) if API key is missing or Gemini is unreachable/rate-limited
    so participants are never blocked by external API outages.
    """
    cleaned = (answer_text or "").strip()
    if not cleaned:
        return True, ""

    api_key = os.environ.get("GEMINI_API_KEY") or getattr(settings, "GEMINI_API_KEY", None)
    if not api_key:
        return True, "Pemeriksaan AI dilewati (API key tidak tersedia)."

    prompt = (
        "Anda adalah validator jawaban peserta pelatihan ASN di LMS Setjen DPD RI.\n"
        "Tugas Anda menilai apakah jawaban peserta:\n"
        "1. Berupa kalimat/paragraf yang bermakna dan masuk akal (bukan omong kosong, kata acak, atau spam).\n"
        "2. Relevan atau menjawab konteks pertanyaan yang diberikan (meskipun singkat atau sederhana, selama nyambung dengan pertanyaan, anggap RELEVAN).\n\n"
        f"Pertanyaan: {question_text}\n"
        f"Petunjuk: {helper_text or '-'}\n"
        f"Jawaban Peserta: {cleaned}\n\n"
        'Balas HANYA dengan JSON valid tanpa markdown: {"relevant": true/false, "reason": "alasan singkat maksimal 1 kalimat dalam Bahasa Indonesia"}'
    )

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": 180,
        },
    }

    models_to_try = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"]
    for model_name in models_to_try:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={api_key}"
            resp = requests.post(url, json=payload, timeout=8.0)
            if resp.status_code != 200:
                logger.info(f"[OpenAssignment AI] Model {model_name} status {resp.status_code}: {resp.text[:150]}")
                continue

            data = resp.json()
            candidates = data.get("candidates", [])
            if not candidates or "content" not in candidates[0]:
                continue
            parts = candidates[0]["content"].get("parts", [])
            if not parts or "text" not in parts[0]:
                continue

            raw_text = parts[0]["text"].strip()
            # Strip markdown code fences if present
            raw_text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.MULTILINE).strip()
            parsed = json.loads(raw_text)
            is_rel = bool(parsed.get("relevant", True))
            reason = str(parsed.get("reason", "")).strip()
            return is_rel, reason
        except Exception as e:
            logger.warning(f"[OpenAssignment AI] Model {model_name} error: {e}")
            continue

    return True, "Pemeriksaan AI dilewati (layanan sibuk)."


def batch_validate_layer2_ai(items: List[Dict[str, Any]]) -> Dict[str, Tuple[bool, str]]:
    """
    Validates multiple (question_id, question_text, helper_text, answer_text) in a single Gemini call
    to keep submission fast and economical. Falls back to True on error.
    """
    non_empty = [it for it in items if (it.get("answer_text") or "").strip()]
    if not non_empty:
        return {}

    api_key = os.environ.get("GEMINI_API_KEY") or getattr(settings, "GEMINI_API_KEY", None)
    if not api_key:
        return {str(it["question_id"]): (True, "") for it in non_empty}

    qa_blocks = []
    for it in non_empty:
        qa_blocks.append(
            f'- ID: "{it["question_id"]}"\n'
            f'  Pertanyaan: {it["question_text"]}\n'
            f'  Petunjuk: {it.get("helper_text") or "-"}\n'
            f'  Jawaban: {it["answer_text"].strip()}'
        )

    prompt = (
        "Anda adalah validator kualitas jawaban peserta pelatihan ASN di LMS Setjen DPD RI.\n"
        "Evaluasi setiap pasangan Pertanyaan & Jawaban berikut.\n"
        "Anggap relevant=true jika:\n"
        "1. Jawaban berupa kalimat/paragraf yang bermakna dan nyambung dengan konteks pertanyaan.\n"
        "2. Jawaban cukup spesifik/substantif sesuai petunjuk (meskipun singkat).\n\n"
        "Anggap relevant=false jika:\n"
        "- Jawaban tidak nyambung dengan pertanyaan, ngawur/asal ketik, atau mengulang kata tidak bermakna.\n"
        "- Jawaban hanya basa-basi/klise yang terlalu umum dan tidak menjawab inti pertanyaan "
        "(misal: 'akan saya laksanakan dengan baik', 'sesuai aturan yang berlaku', 'semoga berjalan lancar') "
        "padahal pertanyaan meminta tujuan, perubahan, kegiatan konkret, indikator, waktu, atau sumber daya.\n\n"
        + "\n".join(qa_blocks)
        + '\n\nBalas HANYA dengan JSON array valid tanpa markdown: '
        '[{"id": "<ID>", "relevant": true/false, "reason": "alasan singkat + saran perbaikan spesifik maksimal 1-2 kalimat dalam Bahasa Indonesia"}]'
    )

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": 500,
        },
    }

    models_to_try = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"]
    for model_name in models_to_try:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={api_key}"
            resp = requests.post(url, json=payload, timeout=12.0)
            if resp.status_code != 200:
                logger.info(f"[OpenAssignment AI Batch] Model {model_name} status {resp.status_code}")
                continue
            data = resp.json()
            candidates = data.get("candidates", [])
            if not candidates or "content" not in candidates[0]:
                continue
            parts = candidates[0]["content"].get("parts", [])
            if not parts or "text" not in parts[0]:
                continue
            raw_text = parts[0]["text"].strip()
            raw_text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.MULTILINE).strip()
            parsed = json.loads(raw_text)
            if isinstance(parsed, list):
                result: Dict[str, Tuple[bool, str]] = {}
                for entry in parsed:
                    qid = str(entry.get("id", ""))
                    if qid:
                        result[qid] = (bool(entry.get("relevant", True)), str(entry.get("reason", "")).strip())
                return result
        except Exception as e:
            logger.warning(f"[OpenAssignment AI Batch] Model {model_name} error: {e}")
            continue

    return {str(it["question_id"]): (True, "") for it in non_empty}
