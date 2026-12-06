import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import useAxios from "../../../utils/useAxios";
import Toast from "../../plugin/Toast";
import UserData from "../../plugin/UserData";
import LessonNavigationButtons from "../../../components/CourseDetail/LessonNavigationButtons";

const PLACEHOLDER_PHRASES = [
    "menyusul", "belum tahu", "tidak tahu", "gak tahu", "ga tahu",
    "kurang tahu", "coba-coba", "coba coba", "lorem ipsum", "n/a",
    "tidak ada ide", "belum ada ide", "kosong dulu", "isi nanti",
];

function countWords(text) {
    const matches = (text || "").trim().match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9'-]+/g);
    return matches ? matches.length : 0;
}

function normalizeForCompare(text) {
    return (text || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}

function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function checkClientLayer1Hint(text, q) {
    const cleaned = (text || "").trim();
    if (!cleaned) return null;
    const minChars = q.min_chars || 20;
    const minWords = q.min_words || 5;
    const words = cleaned.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9'-]+/g) || [];

    if (cleaned.length < minChars) {
        return `Minimal ${minChars} karakter (saat ini ${cleaned.length})`;
    }
    if (words.length < minWords) {
        return `Minimal ${minWords} kata (saat ini ${words.length})`;
    }
    if (/(.)\1{4,}/.test(cleaned)) {
        return "Terdeteksi karakter berulang yang tidak wajar.";
    }
    if (words.length >= 4) {
        const uniqueRatio = new Set(words.map((w) => w.toLowerCase())).size / words.length;
        if (uniqueRatio < 0.35) {
            return "Terlalu banyak mengulang kata yang sama.";
        }
    }
    const normAns = normalizeForCompare(cleaned);
    const normQ = normalizeForCompare(q.question_text);
    if (normQ && normQ.length > 12 && (normAns === normQ || (normAns.length <= normQ.length + 5 && normQ.includes(normAns)))) {
        return "Mohon isi dengan jawaban Anda sendiri, bukan menyalin teks pertanyaan.";
    }
    if (words.length <= 12) {
        const lower = cleaned.toLowerCase();
        for (const phrase of PLACEHOLDER_PHRASES) {
            const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) {
                return "Jawaban terdeteksi masih berupa pengisi sementara. Mohon tulis rencana yang konkret.";
            }
        }
    }
    return null;
}

function computeDuplicateHints(questions, answers) {
    const dupMap = {};
    const seen = [];
    questions.forEach((q, idx) => {
        const qid = String(q.question_id);
        const norm = normalizeForCompare(answers[qid] || "");
        if (norm.length < 15) return;

        const tokens = new Set(norm.split(" ").filter(Boolean));
        for (const prev of seen) {
            if (norm === prev.norm) {
                dupMap[qid] = `Jawaban ini sama persis dengan Pertanyaan ${prev.num}. Mohon sesuaikan dengan konteks pertanyaan ini.`;
                return;
            }
            if (tokens.size >= 4 && prev.tokens.size >= 4) {
                let overlap = 0;
                tokens.forEach((t) => {
                    if (prev.tokens.has(t)) overlap += 1;
                });
                const sim = overlap / Math.max(tokens.size, prev.tokens.size);
                if (sim >= 0.85) {
                    dupMap[qid] = `Jawaban ini terlalu mirip dengan Pertanyaan ${prev.num}. Mohon tulis jawaban yang spesifik.`;
                    return;
                }
            }
        }
        seen.push({ num: idx + 1, norm, tokens });
    });
    return dupMap;
}

function OpenAssignmentPlayer({ variantItem, courseTitle, studentName, onSubmitted, curriculumNav }) {
    const containerRef = useRef(null);
    const questionCardRefs = useRef({});
    const textareaRefs = useRef({});
    const questions = useMemo(
        () => (Array.isArray(variantItem?.open_assignment_questions) ? variantItem.open_assignment_questions : []),
        [variantItem?.open_assignment_questions]
    );
    const existingSubmission = variantItem?.open_assignment_submission || null;
    const draftStorageKey = variantItem?.variant_item_id
        ? `open_assignment_draft_${variantItem.variant_item_id}`
        : null;

    const [answers, setAnswers] = useState({});
    const [aiFeedbackMap, setAiFeedbackMap] = useState({});
    const [questionErrors, setQuestionErrors] = useState({});
    const [submitting, setSubmitting] = useState(false);
    const [submitSuccess, setSubmitSuccess] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [draftRestored, setDraftRestored] = useState(false);
    const [inlineBanner, setInlineBanner] = useState(null);

    const autoResizeTextarea = useCallback((el) => {
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(Math.max(el.scrollHeight, 76), 240)}px`;
    }, []);

    useEffect(() => {
        const handleFullscreenChange = () => {
            const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
            setIsFullscreen(isFs);
        };
        document.addEventListener("fullscreenchange", handleFullscreenChange);
        document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
        return () => {
            document.removeEventListener("fullscreenchange", handleFullscreenChange);
            document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
        };
    }, []);

    const toggleFullscreen = useCallback(() => {
        const isCurrentlyFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        if (!isCurrentlyFs) {
            const target = containerRef.current;
            if (!target) return;
            if (target.requestFullscreen) {
                target.requestFullscreen().catch((err) => {
                    console.warn("[OpenAssignmentPlayer] Enter fullscreen error:", err);
                });
            } else if (target.webkitRequestFullscreen) {
                target.webkitRequestFullscreen();
            }
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch((err) => {
                    console.warn("[OpenAssignmentPlayer] Exit fullscreen error:", err);
                });
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            }
        }
    }, []);

    // Load initial answers & AI feedback from submission, and restore local draft if present
    useEffect(() => {
        const initial = {};
        const fbMap = {};
        const existingList = existingSubmission?.answers || [];
        const existingMap = {};
        existingList.forEach((a) => {
            const qid = String(a.question_id);
            existingMap[qid] = a.answer_text || "";
            if (a.ai_feedback) {
                fbMap[qid] = a.ai_feedback;
            }
        });

        let savedDraft = null;
        if (draftStorageKey) {
            try {
                const rawDraft = localStorage.getItem(draftStorageKey);
                if (rawDraft) {
                    const parsed = JSON.parse(rawDraft);
                    if (parsed && typeof parsed === "object") {
                        savedDraft = parsed;
                    }
                }
            } catch {
                savedDraft = null;
            }
        }

        let usedDraft = false;
        questions.forEach((q) => {
            const qid = String(q.question_id);
            const serverText = existingMap[qid] || "";
            const draftText = savedDraft && typeof savedDraft[qid] === "string" ? savedDraft[qid] : null;
            if (draftText !== null && draftText !== serverText) {
                initial[qid] = draftText;
                usedDraft = true;
            } else {
                initial[qid] = serverText;
            }
        });

        setAnswers(initial);
        setAiFeedbackMap(fbMap);
        setDraftRestored(usedDraft);
        setQuestionErrors({});
        setInlineBanner(null);
        setSubmitSuccess(Boolean(existingSubmission?.is_completed));

        setTimeout(() => {
            Object.values(textareaRefs.current).forEach((el) => autoResizeTextarea(el));
        }, 30);
    }, [variantItem?.variant_item_id, existingSubmission, questions, draftStorageKey, autoResizeTextarea]);

    const duplicateHints = useMemo(() => computeDuplicateHints(questions, answers), [questions, answers]);

    const hasUnsavedEdits = useMemo(() => {
        if (!submitSuccess || !existingSubmission?.answers) return false;
        const savedMap = {};
        existingSubmission.answers.forEach((a) => {
            savedMap[String(a.question_id)] = (a.answer_text || "").trim();
        });
        return questions.some((q) => {
            const qid = String(q.question_id);
            return (answers[qid] || "").trim() !== (savedMap[qid] || "");
        });
    }, [submitSuccess, existingSubmission, questions, answers]);

    const readiness = useMemo(() => {
        let readyCount = 0;
        questions.forEach((q) => {
            const qid = String(q.question_id);
            const val = (answers[qid] || "").trim();
            if (!val) {
                if (q.is_required === false) readyCount += 1;
                return;
            }
            const l1Hint = checkClientLayer1Hint(val, q);
            const dupHint = duplicateHints[qid];
            if (!l1Hint && !dupHint) {
                readyCount += 1;
            }
        });
        return { readyCount, total: questions.length };
    }, [questions, answers, duplicateHints]);

    const handleChange = (questionId, value, targetEl) => {
        const qid = String(questionId);
        if (targetEl) autoResizeTextarea(targetEl);
        setAnswers((prev) => {
            const next = { ...prev, [qid]: value };
            if (draftStorageKey) {
                try {
                    localStorage.setItem(draftStorageKey, JSON.stringify(next));
                } catch {
                    // ignore storage quota errors
                }
            }
            return next;
        });
        setInlineBanner(null);
        if (questionErrors[qid]) {
            setQuestionErrors((prev) => {
                const next = { ...prev };
                delete next[qid];
                return next;
            });
        }
    };

    const handleResetToSaved = () => {
        const existingMap = {};
        (existingSubmission?.answers || []).forEach((a) => {
            existingMap[String(a.question_id)] = a.answer_text || "";
        });
        const resetAnswers = {};
        questions.forEach((q) => {
            const qid = String(q.question_id);
            resetAnswers[qid] = existingMap[qid] || "";
        });
        setAnswers(resetAnswers);
        setDraftRestored(false);
        setQuestionErrors({});
        setInlineBanner(null);
        if (draftStorageKey) {
            try {
                localStorage.removeItem(draftStorageKey);
            } catch {
                // ignore
            }
        }
        setTimeout(() => {
            Object.values(textareaRefs.current).forEach((el) => autoResizeTextarea(el));
        }, 20);
    };

    const handlePrintPdf = () => {
        const printWin = window.open("", "_blank", "width=900,height=700");
        if (!printWin) {
            Toast().fire({
                icon: "warning",
                title: "Pop-up Diblokir",
                text: "Izinkan pop-up browser untuk mencetak atau menyimpan PDF Tugas Isian.",
            });
            return;
        }
        const userInfo = UserData();
        const participantName =
            studentName ||
            userInfo?.full_name ||
            userInfo?.username ||
            "Peserta";

        const updatedLabel = existingSubmission?.updated_at
            ? new Date(existingSubmission.updated_at).toLocaleString("id-ID", {
                  dateStyle: "long",
                  timeStyle: "short",
              })
            : new Date().toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" });

        const rowsHtml = questions
            .map((q, idx) => {
                const qid = String(q.question_id);
                const ans = (answers[qid] || "").trim() || "(Belum diisi)";
                return `
                    <div class="qa-card">
                        <div class="q-title"><span class="q-num">${idx + 1}</span> ${escapeHtml(q.question_text)}</div>
                        ${q.helper_text ? `<div class="q-helper">${escapeHtml(q.helper_text)}</div>` : ""}
                        <div class="q-answer">${escapeHtml(ans).replace(/\n/g, "<br/>")}</div>
                    </div>
                `;
            })
            .join("");

        printWin.document.write(`
            <!DOCTYPE html>
            <html lang="id">
            <head>
                <meta charset="utf-8" />
                <title>${escapeHtml(variantItem?.title || "Tugas Isian")} - ${escapeHtml(courseTitle || "LMS Setjen DPD RI")}</title>
                <style>
                    body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 32px; line-height: 1.6; }
                    .doc-header { border-bottom: 2px solid #0f766e; padding-bottom: 12px; margin-bottom: 20px; }
                    .doc-org { font-size: 12px; text-transform: uppercase; letter-spacing: 0.6px; color: #0f766e; font-weight: 700; }
                    .doc-title { font-size: 20px; font-weight: 700; margin: 4px 0; color: #0f172a; }
                    .doc-meta { font-size: 12px; color: #475569; }
                    .qa-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin-bottom: 14px; page-break-inside: avoid; }
                    .q-title { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
                    .q-num { display: inline-block; background: #0f766e; color: #fff; border-radius: 50%; width: 20px; height: 20px; text-align: center; line-height: 20px; font-size: 11px; margin-right: 6px; }
                    .q-helper { font-size: 12px; font-style: italic; color: #64748b; margin-bottom: 8px; }
                    .q-answer { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px; font-size: 13.5px; color: #0f172a; white-space: pre-wrap; }
                    @media print { body { margin: 18mm; } }
                </style>
            </head>
            <body>
                <div class="doc-header">
                    <div class="doc-org">LMS Sekretariat Jenderal DPD RI</div>
                    <div class="doc-title">${escapeHtml(variantItem?.title || "Tugas Isian")}</div>
                    <div class="doc-meta">
                        Peserta: <strong>${escapeHtml(participantName)}</strong> &bull;
                        ${courseTitle ? `Kursus: <strong>${escapeHtml(courseTitle)}</strong> &bull; ` : ""}
                        Disimpan pada: ${escapeHtml(updatedLabel)}
                    </div>
                </div>
                ${rowsHtml}
                <script>window.onload = function() { window.print(); };</script>
            </body>
            </html>
        `);
        printWin.document.close();
    };

    const scrollToFirstError = (errObj) => {
        const firstBadQ = questions.find((q) => errObj[String(q.question_id)]);
        if (firstBadQ) {
            const el = questionCardRefs.current[String(firstBadQ.question_id)];
            if (el && el.scrollIntoView) {
                el.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitting || questions.length === 0) return;

        setSubmitting(true);
        setQuestionErrors({});
        setInlineBanner(null);

        try {
            const payload = {
                variant_item_id: variantItem.variant_item_id,
                answers: questions.map((q) => ({
                    question_id: q.question_id,
                    answer_text: answers[String(q.question_id)] || "",
                })),
            };

            const res = await useAxios.post("student/open-assignment/submit/", payload);
            setSubmitSuccess(true);
            setDraftRestored(false);
            if (Array.isArray(res?.data?.submission?.answers)) {
                const newFb = {};
                res.data.submission.answers.forEach((a) => {
                    if (a.ai_feedback) {
                        newFb[String(a.question_id)] = a.ai_feedback;
                    }
                });
                setAiFeedbackMap(newFb);
            }
            if (draftStorageKey) {
                try {
                    localStorage.removeItem(draftStorageKey);
                } catch {
                    // ignore
                }
            }
            const successMsg = res?.data?.message || "Jawaban Anda berhasil disimpan dan pelajaran ditandai selesai.";
            setInlineBanner({
                type: "success",
                title: "Tugas Isian Tersimpan",
                text: successMsg,
            });
            if (!isFullscreen) {
                Toast().fire({
                    icon: "success",
                    title: "Tugas Isian Tersimpan",
                    text: successMsg,
                });
            }
            if (onSubmitted) {
                await onSubmitted(res?.data);
            }
        } catch (err) {
            const data = err?.response?.data;
            const qErrors = data?.question_errors && typeof data.question_errors === "object" ? data.question_errors : {};
            if (Object.keys(qErrors).length > 0) {
                setQuestionErrors(qErrors);
                setTimeout(() => scrollToFirstError(qErrors), 80);
            }
            const errTitle = data?.validation_layer === "ai_relevance" ? "Periksa Relevansi & Kejelasan Jawaban" : "Periksa Kembali Jawaban";
            const errText = data?.error || "Beberapa jawaban belum memenuhi kriteria penulisan.";
            setInlineBanner({
                type: "danger",
                title: errTitle,
                text: `${errText}${Object.keys(qErrors).length > 0 ? ` (${Object.keys(qErrors).length} pertanyaan perlu diperbaiki)` : ""}`,
            });
            if (!isFullscreen) {
                Toast().fire({
                    icon: "warning",
                    title: errTitle,
                    text: errText,
                });
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            ref={containerRef}
            className={`open-assignment-player-box bg-white shadow-sm border d-flex flex-column ${isFullscreen ? "is-fullscreen p-3 p-md-4" : "rounded-3 p-3 p-md-4"}`}
            style={{
                height: isFullscreen ? "100vh" : "520px",
                minHeight: isFullscreen ? "100vh" : "380px",
                maxHeight: isFullscreen ? "100vh" : "540px",
                width: "100%",
                overflow: "hidden",
                backgroundColor: "#ffffff",
                color: "#1e293b",
            }}
        >
            <div className="open-assignment-inner d-flex flex-column flex-grow-1 overflow-hidden">
                {/* Fixed Header */}
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-2 border-bottom flex-shrink-0">
                    <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                        <div className="d-flex align-items-center flex-wrap gap-2 mb-1">
                            <span className="badge bg-primary-subtle text-primary border border-primary-subtle px-2 py-1">
                                <i className="fas fa-file-signature me-1"></i>Tugas Isian
                            </span>
                            {submitSuccess && (
                                <span className="badge bg-success-subtle text-success border border-success-subtle px-2 py-1">
                                    <i className="fas fa-check-circle me-1"></i>Selesai &amp; Tersimpan
                                </span>
                            )}
                            <span
                                className={`badge border px-2 py-1 ${
                                    readiness.readyCount === readiness.total && readiness.total > 0
                                        ? "bg-success-subtle text-success border-success-subtle"
                                        : "bg-light text-secondary"
                                }`}
                            >
                                <i className="fas fa-tasks me-1"></i>
                                {readiness.readyCount}/{readiness.total} Siap
                            </span>
                            {draftRestored && (
                                <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2 py-1">
                                    <i className="fas fa-history me-1"></i>Draf lokal
                                </span>
                            )}
                        </div>
                        <h5 className="fw-bold text-dark mb-0">{variantItem?.title || "Tugas Isian"}</h5>
                    </div>

                    <div className="d-flex align-items-center gap-2 ms-auto flex-shrink-0">
                        {draftRestored && existingSubmission && (
                            <button
                                type="button"
                                className="btn btn-outline-warning btn-sm"
                                onClick={handleResetToSaved}
                                title="Kembalikan ke jawaban terakhir yang tersimpan di server"
                            >
                                <i className="fas fa-undo me-1"></i>
                                <span className="d-none d-md-inline">Reset Draf</span>
                            </button>
                        )}
                        {submitSuccess && (
                            <button
                                type="button"
                                className="btn btn-outline-teal btn-sm d-inline-flex align-items-center gap-1"
                                onClick={handlePrintPdf}
                                title="Cetak atau simpan salinan PDF Tugas Isian Anda"
                            >
                                <i className="fas fa-print"></i>
                                <span className="d-none d-md-inline">Cetak / PDF</span>
                            </button>
                        )}
                        {existingSubmission?.updated_at && (
                            <div className="text-muted small text-end d-none d-lg-block me-1">
                                <div>Terakhir diperbarui:</div>
                                <div className="fw-semibold">
                                    {new Date(existingSubmission.updated_at).toLocaleString("id-ID", {
                                        dateStyle: "medium",
                                        timeStyle: "short",
                                    })}
                                </div>
                            </div>
                        )}
                        <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                            onClick={toggleFullscreen}
                            title={isFullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}
                        >
                            <i className={`fas ${isFullscreen ? "fa-compress" : "fa-expand"}`}></i>
                            <span className="d-none d-md-inline">{isFullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}</span>
                        </button>
                    </div>
                </div>

                {/* Inline Feedback Banner */}
                {inlineBanner && (
                    <div
                        className={`alert alert-${inlineBanner.type} py-2 px-3 mb-2 small d-flex align-items-center justify-content-between gap-2 flex-shrink-0`}
                        role="alert"
                    >
                        <div>
                            <i className={`fas ${inlineBanner.type === "success" ? "fa-check-circle" : "fa-exclamation-triangle"} me-2`}></i>
                            <strong>{inlineBanner.title}:</strong> {inlineBanner.text}
                        </div>
                        <button
                            type="button"
                            className="btn-close btn-sm"
                            aria-label="Tutup"
                            onClick={() => setInlineBanner(null)}
                        ></button>
                    </div>
                )}

                {questions.length === 0 ? (
                    <div className="alert alert-info mb-0">
                        <i className="fas fa-info-circle me-2"></i>
                        Belum ada pertanyaan yang ditambahkan oleh instruktur untuk Tugas Isian ini.
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="d-flex flex-column flex-grow-1 overflow-hidden">
                        {/* Mini Question Navigator */}
                        {questions.length > 1 && (
                            <div className="d-flex align-items-center flex-wrap gap-1 pb-2 mb-2 border-bottom flex-shrink-0">
                                <span className="text-muted small me-1" style={{ fontSize: "12px" }}>
                                    Pertanyaan:
                                </span>
                                {questions.map((q, idx) => {
                                    const qid = String(q.question_id);
                                    const val = (answers[qid] || "").trim();
                                    const hasServerErr = Boolean(questionErrors[qid]);
                                    const hasWarn = !hasServerErr && Boolean(duplicateHints[qid] || (val && checkClientLayer1Hint(val, q)));
                                    const isReady = !hasServerErr && !hasWarn && (val.length > 0 || q.is_required === false);

                                    let btnClass = "btn-outline-secondary";
                                    if (hasServerErr) btnClass = "btn-danger text-white";
                                    else if (hasWarn) btnClass = "btn-warning text-dark";
                                    else if (isReady) btnClass = "btn-success text-white";

                                    return (
                                        <button
                                            key={`nav-${qid}`}
                                            type="button"
                                            className={`btn btn-sm py-0 px-2 fw-semibold ${btnClass}`}
                                            style={{ fontSize: "11.5px", minWidth: "28px", height: "24px", borderRadius: "6px" }}
                                            onClick={() => {
                                                const el = questionCardRefs.current[qid];
                                                if (el && el.scrollIntoView) {
                                                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                                                }
                                            }}
                                            title={`Lompat ke Pertanyaan ${idx + 1}${hasServerErr ? " (Perlu diperbaiki)" : hasWarn ? " (Periksa kembali)" : isReady ? " (Siap)" : " (Belum diisi)"}`}
                                        >
                                            {idx + 1}
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {/* Scrollable Questions Area */}
                        <div className="flex-grow-1 overflow-auto pe-1">
                            <div className="d-flex flex-column gap-3 pb-2">
                                {questions.map((q, idx) => {
                                    const qid = String(q.question_id);
                                    const val = answers[qid] || "";
                                    const wc = countWords(val);
                                    const cc = val.trim().length;
                                    const serverErr = questionErrors[qid];
                                    const dupHint = !serverErr ? duplicateHints[qid] : null;
                                    const clientHint = !serverErr && !dupHint ? checkClientLayer1Hint(val, q) : null;
                                    const activeWarning = dupHint || clientHint;
                                    const aiFb = aiFeedbackMap[qid];

                                    return (
                                        <div
                                            key={qid}
                                            ref={(el) => {
                                                questionCardRefs.current[qid] = el;
                                            }}
                                            className={`p-3 rounded-3 border ${
                                                serverErr
                                                    ? "border-danger bg-danger-subtle bg-opacity-10"
                                                    : activeWarning
                                                    ? "border-warning bg-warning-subtle bg-opacity-10"
                                                    : "bg-light bg-opacity-50"
                                            }`}
                                        >
                                            <div className="d-flex align-items-start gap-2 mb-2">
                                                <span
                                                    className="badge bg-primary text-white rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0"
                                                    style={{ width: "24px", height: "24px", fontSize: "12px" }}
                                                >
                                                    {idx + 1}
                                                </span>
                                                <div className="flex-grow-1">
                                                    <div className="fw-semibold text-dark" style={{ fontSize: "14px" }}>
                                                        {q.question_text}
                                                        {q.is_required !== false && (
                                                            <span className="text-danger ms-1" title="Wajib diisi">*</span>
                                                        )}
                                                    </div>
                                                    {q.helper_text && (
                                                        <div className="text-muted fst-italic small mt-1">
                                                            {q.helper_text}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <textarea
                                                ref={(el) => {
                                                    textareaRefs.current[qid] = el;
                                                }}
                                                className={`form-control form-control-sm mt-2 ${serverErr ? "is-invalid" : ""}`}
                                                rows={3}
                                                style={{ resize: "vertical", overflowY: "auto" }}
                                                placeholder="Tuliskan jawaban Anda dalam kalimat atau paragraf yang jelas..."
                                                value={val}
                                                onChange={(e) => handleChange(qid, e.target.value, e.target)}
                                                disabled={submitting}
                                            />

                                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-2 small">
                                                <div className="flex-grow-1">
                                                    {serverErr ? (
                                                        <div className="text-danger fw-semibold">
                                                            <i className="fas fa-exclamation-circle me-1"></i>
                                                            {serverErr}
                                                            {q.helper_text && (
                                                                <div className="text-muted fw-normal mt-1" style={{ fontSize: "12px" }}>
                                                                    <i className="fas fa-lightbulb text-warning me-1"></i>
                                                                    Petunjuk pengisian: {q.helper_text}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : activeWarning ? (
                                                        <span className="text-warning-emphasis">
                                                            <i className="fas fa-info-circle me-1"></i>
                                                            {activeWarning}
                                                        </span>
                                                    ) : cc > 0 ? (
                                                        <div>
                                                            <span className="text-success">
                                                                <i className="fas fa-check me-1"></i>Format penulisan baik
                                                            </span>
                                                            {submitSuccess && aiFb && (
                                                                <div className="text-muted mt-1" style={{ fontSize: "12px" }}>
                                                                    <i className="fas fa-robot text-teal me-1"></i>
                                                                    {aiFb}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-muted">
                                                            Minimal {q.min_words || 5} kata ({q.min_chars || 20} karakter)
                                                            {q.enable_ai_check !== false ? " • Dicek relevansi AI" : ""}
                                                        </span>
                                                    )}
                                                </div>
                                                <span className="text-muted flex-shrink-0">
                                                    {wc} kata &bull; {cc} karakter
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Fixed Footer */}
                        <div className="px-3 py-2 border-top d-flex align-items-center justify-content-between flex-wrap gap-2 mt-3 flex-shrink-0" style={{ background: "#ffffff", borderColor: "#e2e8f0" }}>
                            <div className="text-muted small" style={{ flex: "1 1 220px", minWidth: 0 }}>
                                {hasUnsavedEdits ? (
                                    <span className="text-warning-emphasis fw-semibold">
                                        <i className="fas fa-pen-nib me-1"></i>
                                        Ada perubahan yang belum dikirim. Klik simpan untuk memperbarui.
                                    </span>
                                ) : (
                                    <span>
                                        <i className="fas fa-shield-alt text-primary me-1"></i>
                                        Draf tersimpan otomatis di browser &amp; dapat diedit kembali setelah dikirim.
                                    </span>
                                )}
                            </div>
                            <div className="d-flex align-items-center gap-2 flex-wrap ms-auto flex-shrink-0">
                                <LessonNavigationButtons
                                    curriculumNav={curriculumNav}
                                    isCurrentCompleted={Boolean(submitSuccess || existingSubmission || variantItem?.is_completed || curriculumNav?.isCurrentCompleted)}
                                    compact={true}
                                    renderMiddle={
                                        <button
                                            type="submit"
                                            className={`btn btn-sm py-1 px-3 fw-semibold d-inline-flex align-items-center gap-2 ${
                                                hasUnsavedEdits ? "btn-warning text-dark" : "btn-primary"
                                            }`}
                                            disabled={submitting}
                                            style={{ fontSize: "11.5px" }}
                                        >
                                            {submitting ? (
                                                <>
                                                    <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                                                    <span>Memvalidasi &amp; Menyimpan...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <i className={`fas ${hasUnsavedEdits ? "fa-save" : "fa-paper-plane"}`}></i>
                                                    <span>
                                                        {hasUnsavedEdits
                                                            ? "Simpan Perubahan Jawaban"
                                                            : submitSuccess
                                                            ? "Perbarui Jawaban"
                                                            : "Kirim & Selesaikan Tugas Isian"}
                                                    </span>
                                                </>
                                            )}
                                        </button>
                                    }
                                />
                            </div>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}

export default OpenAssignmentPlayer;
