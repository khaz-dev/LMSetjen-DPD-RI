"""
Dynamic LLM & Function Calling Service for Manta AI (LMS Setjen DPD RI).
Provides:
1. Structured JSON generation via Gemini API (`responseMimeType: application/json`).
2. Dynamic Course/Chapter Summarizer grounded in actual DB syllabus & lesson descriptions.
3. Dynamic Practice Quiz & Flashcard Generator grounded in actual DB course content.
4. Gemini Function Calling (Tool Use) orchestrator for multi-intent conversational queries.
"""

import json
import logging
import re
from typing import Any, Callable, Dict, List, Optional, Tuple

import requests

logger = logging.getLogger("api")

GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.1-flash-lite", "gemini-flash-latest"]
GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"


def _strip_html(text: str) -> str:
    if not text:
        return ""
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", text)).strip()


def _call_gemini_raw(
    api_key: str,
    payload: Dict[str, Any],
    timeout: float = 12.0,
) -> Optional[Dict[str, Any]]:
    """Call Gemini generateContent across fallback models and return parsed JSON response."""
    if not api_key:
        return None

    for model_name in GEMINI_MODELS:
        try:
            url = f"{GEMINI_BASE_URL}/{model_name}:generateContent?key={api_key}"
            resp = requests.post(url, json=payload, timeout=timeout)
            if resp.status_code == 200:
                return resp.json()
            logger.info(f"Gemini model {model_name} returned {resp.status_code}: {resp.text[:150]}")
        except Exception as exc:
            logger.warning(f"Gemini model {model_name} call error: {exc}")
            continue
    return None


def generate_structured_json(
    prompt: str,
    api_key: str,
    temperature: float = 0.4,
    max_output_tokens: int = 900,
    timeout: float = 12.0,
) -> Optional[Dict[str, Any]]:
    """Request structured JSON output from Gemini API."""
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": max_output_tokens,
            "responseMimeType": "application/json",
        },
    }
    data = _call_gemini_raw(api_key, payload, timeout=timeout)
    if not data:
        return None

    try:
        candidates = data.get("candidates", [])
        parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
        raw_text = parts[0].get("text", "").strip() if parts else ""
        if not raw_text:
            return None
        # Strip accidental markdown code fences if present
        if raw_text.startswith("```"):
            raw_text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.DOTALL).strip()
        return json.loads(raw_text)
    except Exception as exc:
        logger.warning(f"Failed to parse Gemini structured JSON: {exc}")
        return None


def _build_course_syllabus_text(course: Any, variants: List[Any], items: List[Any]) -> str:
    """Build concise plain-text syllabus context from DB Course, Variant, and VariantItem."""
    if not course:
        return ""
    lines = [f"Judul Pelatihan: {course.title}"]
    desc = _strip_html(getattr(course, "description", "") or "")
    if desc:
        lines.append(f"Deskripsi: {desc[:500]}")

    if variants:
        lines.append("Daftar Bab:")
        for v in variants[:8]:
            lines.append(f"- {v.title}")

    if items:
        lines.append("Daftar Modul/Materi:")
        for it in items[:15]:
            it_desc = _strip_html(getattr(it, "description", "") or "")
            snippet = f" — {it_desc[:160]}" if it_desc else ""
            lines.append(f"- [{it.item_type}] {it.title}{snippet}")

    return "\n".join(lines)


def generate_dynamic_summary(
    course: Any,
    chapter_title: Optional[str],
    variants: List[Any],
    items: List[Any],
    api_key: Optional[str],
) -> Optional[Dict[str, Any]]:
    """
    Generate a dynamic course/chapter summary (topic_label, takeaways, action_steps)
    grounded in actual database course & syllabus content.
    Returns None if api_key is absent or LLM call fails.
    """
    if not api_key or not course:
        return None

    syllabus_text = _build_course_syllabus_text(course, variants, items)
    focus_chapter = f"\nFokus khusus pada bab: {chapter_title}" if chapter_title else ""

    prompt = (
        "Anda adalah Manta AI, asisten pembelajaran ASN di LMS Sekretariat Jenderal DPD RI.\n"
        "Berdasarkan data silabus pelatihan aktual berikut, buatlah rangkuman pembelajaran dalam format JSON.\n"
        f"{syllabus_text}{focus_chapter}\n\n"
        "Kembalikan JSON dengan skema persis seperti ini:\n"
        "{\n"
        '  "topic_label": "Judul topik ringkas (string)",\n'
        '  "takeaways": ["3 sampai 4 poin kunci utama yang spesifik terhadap materi pelatihan ini"],\n'
        '  "action_steps": ["2 sampai 3 langkah implementasi nyata bagi pegawai Setjen DPD RI"]\n'
        "}"
    )

    parsed = generate_structured_json(prompt, api_key=api_key, temperature=0.35, max_output_tokens=800)
    if not isinstance(parsed, dict):
        return None

    takeaways = parsed.get("takeaways")
    action_steps = parsed.get("action_steps")
    if not isinstance(takeaways, list) or not takeaways or not isinstance(action_steps, list) or not action_steps:
        return None

    return {
        "topic_label": str(parsed.get("topic_label") or chapter_title or f"Intisari {course.title}").strip(),
        "takeaways": [str(t).strip() for t in takeaways[:4] if str(t).strip()],
        "action_steps": [str(s).strip() for s in action_steps[:3] if str(s).strip()],
    }


def generate_dynamic_quiz_and_flashcards(
    course: Any,
    items: List[Any],
    topic_query: str,
    api_key: Optional[str],
) -> Optional[Dict[str, Any]]:
    """
    Generate fresh practice quiz question + 3-4 flashcards grounded in actual DB course content
    (without leaking official Pre/Post-Test answer keys).
    Returns None if api_key is absent or LLM call fails.
    """
    if not api_key or not course:
        return None

    syllabus_text = _build_course_syllabus_text(course, [], items)
    prompt = (
        "Anda adalah Manta AI, tutor pembelajaran ASN di LMS Setjen DPD RI.\n"
        "Berdasarkan silabus pelatihan berikut, buatkan 1 soal latihan pilihan ganda BARU (bukan menyalin soal ujian resmi) "
        "dan 3 kartu flashcard konsep kunci dalam Bahasa Indonesia.\n"
        f"Permintaan topik pengguna: {topic_query}\n"
        f"{syllabus_text}\n\n"
        "Kembalikan JSON valid dengan skema persis:\n"
        "{\n"
        '  "quiz": {\n'
        '    "topic": "Topik soal",\n'
        '    "question": "Pertanyaan pilihan ganda yang menguji pemahaman konsep",\n'
        '    "choices": [\n'
        '      {"key": "A", "text": "..."},\n'
        '      {"key": "B", "text": "..."},\n'
        '      {"key": "C", "text": "..."},\n'
        '      {"key": "D", "text": "..."}\n'
        "    ],\n"
        '    "correct_key": "A",\n'
        '    "explanation": "Pembahasan pedagogis mengapa jawaban tersebut tepat"\n'
        "  },\n"
        '  "deck_topic": "Judul dek flashcard",\n'
        '  "cards": [\n'
        "    {\n"
        '      "front_title": "Judul konsep singkat",\n'
        '      "front_prompt": "Pertanyaan pemicu di sisi depan kartu",\n'
        '      "back_summary": "Penjelasan ringkas dan jelas di sisi belakang kartu",\n'
        '      "key_takeaway": "1 kalimat inti aksi ASN",\n'
        '      "tag": "Konsep Utama"\n'
        "    }\n"
        "  ]\n"
        "}"
    )

    parsed = generate_structured_json(prompt, api_key=api_key, temperature=0.5, max_output_tokens=1100)
    if not isinstance(parsed, dict):
        return None

    quiz = parsed.get("quiz")
    cards = parsed.get("cards")
    if not isinstance(quiz, dict) or not isinstance(cards, list) or not cards:
        return None

    choices = quiz.get("choices") or []
    if len(choices) < 3 or quiz.get("correct_key") not in {"A", "B", "C", "D"}:
        return None

    return {
        "quiz": quiz,
        "deck_topic": str(parsed.get("deck_topic") or course.title).strip(),
        "cards": cards[:4],
    }


MANTA_TOOL_DECLARATIONS = [
    {
        "name": "get_my_learning_status",
        "description": "Ambil daftar kursus terdaftar, persentase progres belajar, dan jumlah sertifikat milik pengguna saat ini.",
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "get_asn_jp_status",
        "description": "Hitung akumulasi Jam Pelajaran (JP) ASN pengguna terhadap target wajib 20 JP per tahun dan rencana belajar.",
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "search_courses",
        "description": "Cari pelatihan atau kursus aktif yang tersedia di katalog LMS Setjen DPD RI berdasarkan kata kunci.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {"type": "STRING", "description": "Kata kunci topik pelatihan yang dicari."}
            },
            "required": ["query"],
        },
    },
    {
        "name": "search_lessons",
        "description": "Cari modul, bab, atau materi pembelajaran spesifik di dalam silabus kursus LMS.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {"type": "STRING", "description": "Kata kunci materi atau bab yang dicari."}
            },
            "required": ["query"],
        },
    },
    {
        "name": "summarize_course",
        "description": "Buat ringkasan intisari materi pelatihan dan langkah aksi kerja untuk kursus yang sedang dibuka atau disebutkan.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "topic_hint": {"type": "STRING", "description": "Nama kursus atau bab yang ingin dirangkum."}
            },
        },
    },
    {
        "name": "generate_quiz_or_flashcards",
        "description": "Buat latihan kuis pilihan ganda interaktif atau flashcard pemahaman materi untuk pengguna.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "topic": {"type": "STRING", "description": "Topik pelatihan atau materi latihan."},
                "mode": {"type": "STRING", "description": "'quiz' untuk kuis pilihan ganda atau 'flashcards' untuk kartu belajar."},
            },
        },
    },
]


def run_gemini_with_tools(
    message: str,
    history: List[Dict[str, Any]],
    api_key: str,
    system_instruction: str,
    tool_executor: Callable[[str, Dict[str, Any]], Dict[str, Any]],
    max_rounds: int = 2,
) -> Tuple[Optional[str], List[Dict[str, Any]]]:
    """
    Execute Gemini generateContent with Function Calling (Tool Use).
    Returns (final_reply_text, list_of_tool_results) so the caller can attach
    structured UI payloads (courses, lessons, summary_card, quiz, jp_tracker, actions).
    """
    if not api_key:
        return None, []

    contents: List[Dict[str, Any]] = []
    for h in (history if isinstance(history, list) else [])[-4:]:
        if not isinstance(h, dict):
            continue
        role = "user" if h.get("role") == "user" else "model"
        text = str(h.get("content") or "").strip()
        if text:
            contents.append({"role": role, "parts": [{"text": text}]})

    contents.append({"role": "user", "parts": [{"text": message}]})

    tool_outputs: List[Dict[str, Any]] = []

    for _ in range(max_rounds + 1):
        payload = {
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "contents": contents,
            "tools": [{"functionDeclarations": MANTA_TOOL_DECLARATIONS}],
            "generationConfig": {
                "temperature": 0.5,
                "maxOutputTokens": 750,
            },
        }
        data = _call_gemini_raw(api_key, payload, timeout=14.0)
        if not data:
            return None, tool_outputs

        candidates = data.get("candidates", [])
        if not candidates:
            return None, tool_outputs

        model_content = candidates[0].get("content", {})
        parts = model_content.get("parts", [])
        if not parts:
            return None, tool_outputs

        function_calls = [p["functionCall"] for p in parts if "functionCall" in p]
        if not function_calls:
            text_parts = [p.get("text", "") for p in parts if p.get("text")]
            final_text = "\n".join(text_parts).strip()
            return (final_text or None), tool_outputs

        # Append model's functionCall turn
        contents.append({"role": "model", "parts": parts})

        # Execute each requested tool and return functionResponse turn
        response_parts = []
        for fc in function_calls:
            fn_name = fc.get("name", "")
            fn_args = fc.get("args") or {}
            try:
                res = tool_executor(fn_name, fn_args)
            except Exception as exc:
                logger.warning(f"Tool '{fn_name}' execution error: {exc}")
                res = {"error": str(exc)}

            tool_outputs.append({"name": fn_name, "result": res})
            # Send concise summary to LLM so context stays compact
            llm_view = res.get("llm_summary") if isinstance(res, dict) and "llm_summary" in res else res
            response_parts.append({
                "functionResponse": {
                    "name": fn_name,
                    "response": {"result": llm_view},
                }
            })

        contents.append({"role": "user", "parts": response_parts})

    return None, tool_outputs


def stream_gemini_text(
    message: str,
    history: List[Dict[str, Any]],
    api_key: str,
    system_instruction: str,
    timeout: float = 20.0,
):
    """
    Generator yielding incremental text chunks from Gemini streamGenerateContent?alt=sse.
    """
    if not api_key:
        return

    contents: List[Dict[str, Any]] = []
    for h in (history if isinstance(history, list) else [])[-4:]:
        if not isinstance(h, dict):
            continue
        role = "user" if h.get("role") == "user" else "model"
        text = str(h.get("content") or "").strip()
        if text:
            contents.append({"role": role, "parts": [{"text": text}]})

    contents.append({
        "role": "user",
        "parts": [{"text": f"Instruksi Sistem: {system_instruction}\n\nPertanyaan Pengguna: {message}"}],
    })

    payload = {
        "contents": contents,
        "generationConfig": {
            "temperature": 0.6,
            "maxOutputTokens": 700,
        },
    }

    for model_name in GEMINI_MODELS:
        yielded_any = False
        try:
            url = f"{GEMINI_BASE_URL}/{model_name}:streamGenerateContent?alt=sse&key={api_key}"
            with requests.post(url, json=payload, timeout=timeout, stream=True) as resp:
                if resp.status_code != 200:
                    logger.info(f"Gemini stream {model_name} returned {resp.status_code}")
                    continue
                for raw_line in resp.iter_lines(decode_unicode=True):
                    if not raw_line or not raw_line.startswith("data:"):
                        continue
                    json_str = raw_line[5:].strip()
                    if not json_str or json_str == "[DONE]":
                        continue
                    try:
                        chunk_data = json.loads(json_str)
                        candidates = chunk_data.get("candidates", [])
                        parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
                        for p in parts:
                            txt = p.get("text")
                            if txt:
                                yielded_any = True
                                yield txt
                    except Exception:
                        continue
            if yielded_any:
                return
        except Exception as exc:
            logger.warning(f"Gemini stream {model_name} error: {exc}")
            if yielded_any:
                return
            continue

