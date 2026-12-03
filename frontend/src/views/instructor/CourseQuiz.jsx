import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, Link } from "react-router-dom";
import Toast, { DeleteConfirmation } from "../plugin/Toast";
import apiInstance from "../../utils/axios";
import "./CourseQuiz.css";

import Sidebar from "./Partials/Sidebar";
import Header from "./Partials/Header";
import LoadingSpinner from "./Partials/LoadingSpinner";
import MinimalLoader from "./Partials/MinimalLoader";
import BaseHeader from "../partials/BaseHeader";
import Footer from "../partials/Footer";
import WorkflowStepper from "../../components/WorkflowStepper";
import { useInstructorSidebarCollapse } from "./Partials/useInstructorSidebarCollapse";

// Modern drag-and-drop library (@dnd-kit)
import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    verticalListSortingStrategy,
    useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

/**
 * Helper to format scores with up to 2 decimal places, removing unnecessary trailing zeroes
 * e.g. 70.00 -> "70", 70.10 -> "70.1", 70.01 -> "70.01"
 */
const formatScoreValue = (val) => {
    if (val === undefined || val === null || val === "") return "70";
    const num = Number(val);
    if (isNaN(num)) return String(val);
    return num.toFixed(2).replace(/\.00$/, '').replace(/(\.[0-9])0$/, '$1');
};

/**
 * Sortable Question Card Component for @dnd-kit
 * Allows drag-and-drop reordering as well as direct Up/Down step navigation
 */
function SortableQuestionCard({
    question,
    index,
    totalQuestions,
    isThisEditing,
    isReordering,
    moveQuestionUp,
    moveQuestionDown,
    handleEditQuestion,
    handleDeleteQuestion,
    handleCancelQuestionForm,
    handleCreateQuestion,
    questionForm,
    setQuestionForm,
    handleChoiceChange,
    handleAddChoice,
    handleRemoveChoice,
    handleSetChoiceCount,
    isSubmitting,
    currentQuiz,
    course,
}) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({
        id: question.question_id,
        disabled: isThisEditing || isReordering,
    });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0 : 1,
        position: "relative",
        zIndex: isDragging ? 999 : "auto",
    };

    if (isThisEditing) {
        return (
            <div
                ref={setNodeRef}
                style={style}
                id={`edit-question-${question.question_id}`}
                className="question-card question-form-card editing mb-0"
            >
                <div className="question-form-header">
                    <div className="d-flex align-items-center gap-3">
                        <div className="question-number">
                            <span>Q{index + 1}</span>
                        </div>
                        <div>
                            <h5 className="mb-0 fw-bold text-dark">
                                Edit Pertanyaan Q{index + 1}
                            </h5>
                            <small className="text-muted">
                                Ubah teks pertanyaan, pilih modul materi asal, dan tentukan bobot jawaban
                            </small>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="btn-icon"
                        onClick={handleCancelQuestionForm}
                        title="Batalkan Edit"
                    >
                        <i className="fas fa-times"></i>
                    </button>
                </div>

                <form onSubmit={handleCreateQuestion}>
                    <div className="question-form-body">
                        <div className="row g-2 mb-3">
                            <div className="col-12 col-md-7">
                                <label className="form-label">Teks Pertanyaan *</label>
                                <textarea
                                    className="form-control"
                                    rows="3"
                                    value={questionForm.question_text}
                                    onChange={(e) => setQuestionForm({ ...questionForm, question_text: e.target.value })}
                                    placeholder="Masukkan pertanyaan kuis Anda di sini..."
                                    required
                                />
                            </div>
                            <div className="col-12 col-md-5">
                                <label className="form-label">
                                    <i className="fas fa-layer-group me-1 text-teal"></i>Modul Materi Asal (Opsional)
                                </label>
                                <select
                                    className="form-select form-select-sm"
                                    value={questionForm.variant_id || ""}
                                    onChange={(e) => setQuestionForm({ ...questionForm, variant_id: e.target.value })}
                                >
                                    <option value="">-- Tanpa Modul Spesifik --</option>
                                    {course?.curriculum?.map((mod, mIdx) => (
                                        <option key={mod.variant_id || mod.id || mIdx} value={mod.variant_id || mod.id}>
                                            Modul {mIdx + 1}: {mod.title}
                                        </option>
                                    ))}
                                </select>
                                <small className="text-muted d-block mt-1" style={{ fontSize: "0.74rem" }}>
                                    Digunakan oleh Pre/Post-Test untuk mengundi soal per modul materi.
                                </small>
                            </div>
                        </div>

                        <div className="form-group mb-0">
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                <div className="d-flex align-items-center gap-2">
                                    <label className="form-label mb-0 fw-semibold">Pilihan Jawaban *</label>
                                    <span className="badge bg-light text-muted border px-2 py-1" style={{ fontSize: "0.72rem" }}>
                                        {questionForm.choices.length} Pilihan (A - {String.fromCharCode(64 + questionForm.choices.length)})
                                    </span>
                                </div>
                                <div className="d-flex align-items-center gap-1">
                                    <span className="text-muted small me-1" style={{ fontSize: "0.74rem" }}>Preset:</span>
                                    <button
                                        type="button"
                                        className={`btn btn-xs ${questionForm.choices.length === 2 ? 'btn-teal text-white' : 'btn-outline-secondary'}`}
                                        style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem" }}
                                        onClick={() => handleSetChoiceCount(2)}
                                        title="Ubah menjadi 2 Pilihan (A - B / Benar-Salah)"
                                    >
                                        2 Opsi (A-B)
                                    </button>
                                    <button
                                        type="button"
                                        className={`btn btn-xs ${questionForm.choices.length === 4 ? 'btn-teal text-white' : 'btn-outline-secondary'}`}
                                        style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem" }}
                                        onClick={() => handleSetChoiceCount(4)}
                                        title="Ubah menjadi 4 Pilihan (A - D)"
                                    >
                                        4 Opsi (A-D)
                                    </button>
                                    <button
                                        type="button"
                                        className={`btn btn-xs ${questionForm.choices.length === 5 ? 'btn-teal text-white' : 'btn-outline-secondary'}`}
                                        style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem" }}
                                        onClick={() => handleSetChoiceCount(5)}
                                        title="Ubah menjadi 5 Pilihan (A - E)"
                                    >
                                        5 Opsi (A-E)
                                    </button>
                                </div>
                            </div>

                            <div className="choices-form-list">
                                {questionForm.choices.map((choice, cIndex) => (
                                    <div
                                        key={cIndex}
                                        className={`choice-input-group ${choice.is_correct ? "is-selected-correct" : ""}`}
                                        onClick={(e) => {
                                            if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
                                                handleChoiceChange(cIndex, "is_correct", true);
                                            }
                                        }}
                                    >
                                        <div className="choice-selector">
                                            <input
                                                type="radio"
                                                id={`edit-choice-${question.question_id}-${cIndex}`}
                                                name={`correct_answer_edit_${question.question_id}`}
                                                checked={choice.is_correct}
                                                onChange={(e) => handleChoiceChange(cIndex, "is_correct", e.target.checked)}
                                            />
                                            <label
                                                htmlFor={`edit-choice-${question.question_id}-${cIndex}`}
                                                className="choice-letter"
                                            >
                                                {String.fromCharCode(65 + cIndex)}.
                                            </label>
                                        </div>
                                        <input
                                            type="text"
                                            className="form-control choice-input"
                                            value={choice.choice_text}
                                            onChange={(e) => handleChoiceChange(cIndex, "choice_text", e.target.value)}
                                            placeholder={`Pilihan ${String.fromCharCode(65 + cIndex)}`}
                                            onClick={(e) => e.stopPropagation()}
                                        />
                                        {currentQuiz?.scoring_mode === "weighted" && (
                                            <div className="d-flex align-items-center gap-1 ms-2" onClick={(e) => e.stopPropagation()}>
                                                <span className="text-muted fw-semibold" style={{ fontSize: "0.72rem", whiteSpace: "nowrap" }}>Poin:</span>
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    className="form-control form-control-sm text-center"
                                                    style={{ width: "72px", fontWeight: "700" }}
                                                    value={choice.point_weight !== undefined ? choice.point_weight : 0}
                                                    onChange={(e) => handleChoiceChange(cIndex, "point_weight", e.target.value)}
                                                    placeholder="0"
                                                    title="Bobot poin jika peserta memilih jawaban ini"
                                                />
                                            </div>
                                        )}
                                        {choice.is_correct && (
                                            <span className="badge bg-success-subtle text-success ms-2 px-2 py-1 correct-pill">
                                                <i className="fas fa-check me-1"></i>Kunci Jawaban
                                            </span>
                                        )}
                                        {questionForm.choices.length > 2 && (
                                            <button
                                                type="button"
                                                className="btn btn-remove-choice ms-1"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleRemoveChoice(cIndex);
                                                }}
                                                title={`Hapus Pilihan ${String.fromCharCode(65 + cIndex)}`}
                                            >
                                                <i className="fas fa-trash-alt"></i>
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {/* Tombol Tambah Pilihan Jawaban */}
                            <div className="d-flex flex-wrap justify-content-between align-items-center mt-2 pt-1 gap-2">
                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-teal d-inline-flex align-items-center gap-1 px-3 py-1"
                                    onClick={handleAddChoice}
                                    disabled={questionForm.choices.length >= 8}
                                    style={{ fontSize: "0.8rem", borderRadius: "6px" }}
                                >
                                    <i className="fas fa-plus"></i>
                                    <span>Tambah Pilihan Jawaban ({String.fromCharCode(65 + questionForm.choices.length)})</span>
                                </button>
                                <span className="text-muted" style={{ fontSize: "0.74rem" }}>
                                    <i className="fas fa-info-circle me-1"></i>
                                    Tandai radio bulat pada pilihan yang merupakan kunci jawaban (Maks. 8 pilihan)
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="question-form-footer">
                        <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={handleCancelQuestionForm}
                            disabled={isSubmitting}
                        >
                            Batalkan
                        </button>
                        <button
                            type="submit"
                            className="btn btn-update-course"
                            disabled={isSubmitting}
                        >
                            {isSubmitting && <span className="spinner-border spinner-border-sm me-2"></span>}
                            <i className="fas fa-save me-2"></i>
                            Perbarui Pertanyaan
                        </button>
                    </div>
                </form>
            </div>
        );
    }

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={`question-card mb-0 ${isDragging ? "is-dragging" : ""}`}
        >
            <div className="question-header">
                <div className="question-left-meta d-flex align-items-center gap-2">
                    {/* Drag Handle */}
                    <div
                        {...listeners}
                        {...attributes}
                        className="drag-handle-question"
                        title="Seret untuk mengubah urutan pertanyaan"
                        style={{ cursor: isDragging ? "grabbing" : "grab" }}
                    >
                        <i className="fas fa-grip-vertical"></i>
                    </div>

                    {/* Question Number */}
                    <div className="question-number">
                        <span>Q{index + 1}</span>
                    </div>

                    {/* Order Controls (Up / Down buttons) */}
                    <div className="question-order-controls" role="group">
                        <button
                            type="button"
                            className="question-order-btn"
                            onClick={(e) => {
                                e.stopPropagation();
                                moveQuestionUp(index);
                            }}
                            disabled={index === 0 || isReordering}
                            title="Pindahkan pertanyaan ke atas (Naik 1 soal)"
                        >
                            <i className="fas fa-arrow-up"></i>
                        </button>
                        <button
                            type="button"
                            className="question-order-btn"
                            onClick={(e) => {
                                e.stopPropagation();
                                moveQuestionDown(index);
                            }}
                            disabled={index === totalQuestions - 1 || isReordering}
                            title="Pindahkan pertanyaan ke bawah (Turun 1 soal)"
                        >
                            <i className="fas fa-arrow-down"></i>
                        </button>
                    </div>
                </div>

                <div className="question-text">
                    <div className="d-flex align-items-center gap-2 mb-1">
                        {question.variant_title && (
                            <span className="badge bg-light text-dark border px-2 py-0" style={{ fontSize: "0.72rem" }}>
                                <i className="fas fa-layer-group me-1 text-teal"></i>{question.variant_title}
                            </span>
                        )}
                    </div>
                    <h5 className="mb-0">{question.question_text}</h5>
                </div>

                <div className="question-actions">
                    <button
                        className="btn-icon"
                        onClick={() => handleEditQuestion(question)}
                        title="Edit Pertanyaan"
                        disabled={isReordering}
                    >
                        <i className="fas fa-edit"></i>
                    </button>
                    <button
                        className="btn-icon btn-danger"
                        onClick={() => handleDeleteQuestion(question.question_id)}
                        title="Hapus Pertanyaan"
                        disabled={isReordering}
                    >
                        <i className="fas fa-trash"></i>
                    </button>
                </div>
            </div>

            <div className="question-choices">
                {question.choices?.map((choice, choiceIndex) => (
                    <div
                        key={choice.choice_id || choiceIndex}
                        className={`choice-item ${choice.is_correct ? "correct" : ""}`}
                    >
                        <div className="choice-indicator">
                            {choice.is_correct ? (
                                <i className="fas fa-check-circle text-success"></i>
                            ) : (
                                <i className="fas fa-circle text-muted"></i>
                            )}
                        </div>
                        <div className="choice-text">
                            <span className="choice-label">
                                {String.fromCharCode(65 + choiceIndex)}.
                            </span>
                            {choice.choice_text}
                        </div>
                        {currentQuiz?.scoring_mode === "weighted" && (
                            <span className="badge bg-primary-subtle text-primary ms-auto me-2 px-2 py-1" style={{ fontSize: "0.72rem" }}>
                                {formatScoreValue(choice.point_weight || 0)} Poin
                            </span>
                        )}
                        {choice.is_correct && (
                            <span className={`badge bg-success-subtle text-success px-2 py-1 correct-pill ${currentQuiz?.scoring_mode === "weighted" ? "" : "ms-auto"}`}>
                                <i className="fas fa-check me-1"></i>Jawaban Benar
                            </span>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}

/**
 * Standard RFC 4180 compliant CSV parser with quote escaping support,
 * multi-line field support, and auto delimiter detection (comma, semicolon, tab).
 */
function parseCSV(text) {
    if (!text || typeof text !== "string") return [];

    // Strip UTF-8 BOM if present
    let cleanText = text.replace(/^\uFEFF/, "");

    // Detect delimiter from first line (common in Excel ID/EN: comma or semicolon)
    const firstLine = cleanText.split(/\r\n|\n|\r/)[0] || "";
    let delimiter = ",";
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semicolonCount = (firstLine.match(/;/g) || []).length;
    const tabCount = (firstLine.match(/\t/g) || []).length;

    if (semicolonCount > commaCount && semicolonCount > tabCount) {
        delimiter = ";";
    } else if (tabCount > commaCount && tabCount > semicolonCount) {
        delimiter = "\t";
    }

    const rows = [];
    let currentRow = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < cleanText.length; i++) {
        const char = cleanText[i];
        const nextChar = cleanText[i + 1];

        if (inQuotes) {
            if (char === '"' && nextChar === '"') {
                currentCell += '"';
                i++; // Skip escaped quote
            } else if (char === '"') {
                inQuotes = false;
            } else {
                currentCell += char;
            }
        } else {
            if (char === '"') {
                inQuotes = true;
            } else if (char === delimiter) {
                currentRow.push(currentCell.trim());
                currentCell = "";
            } else if (char === "\r" && nextChar === "\n") {
                currentRow.push(currentCell.trim());
                if (currentRow.some(c => c !== "")) {
                    rows.push(currentRow);
                }
                currentRow = [];
                currentCell = "";
                i++; // Skip \n
            } else if (char === "\n" || char === "\r") {
                currentRow.push(currentCell.trim());
                if (currentRow.some(c => c !== "")) {
                    rows.push(currentRow);
                }
                currentRow = [];
                currentCell = "";
            } else {
                currentCell += char;
            }
        }
    }

    if (currentCell !== "" || currentRow.length > 0) {
        currentRow.push(currentCell.trim());
        if (currentRow.some(c => c !== "")) {
            rows.push(currentRow);
        }
    }

    return rows;
}

/**
 * ✨ Helper to render formatted text with bullet points, numbered lists, bold, and callouts
 */
function renderFormattedText(text) {
    if (!text || typeof text !== "string") return null;

    const lines = text.split("\n");
    const elements = [];
    let listBuffer = [];
    let listType = null;

    const flushList = () => {
        if (listBuffer.length === 0) return;
        if (listType === "number") {
            elements.push(
                <ol key={`ol-${elements.length}`} className="quiz-desc-list numbered-list ps-3 mb-2" style={{ fontSize: "0.86rem", lineHeight: "1.65" }}>
                    {listBuffer.map((item, idx) => (
                        <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
                    ))}
                </ol>
            );
        } else {
            elements.push(
                <ul key={`ul-${elements.length}`} className="quiz-desc-list bullet-list ps-3 mb-2" style={{ fontSize: "0.86rem", lineHeight: "1.65" }}>
                    {listBuffer.map((item, idx) => (
                        <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
                    ))}
                </ul>
            );
        }
        listBuffer = [];
        listType = null;
    };

    const formatInline = (str) => {
        let escaped = str
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
        escaped = escaped.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
        escaped = escaped.replace(/\*(.*?)\*/g, "<em>$1</em>");
        escaped = escaped.replace(/`([^`]+)`/g, "<code class='quiz-desc-code'>$1</code>");
        return escaped;
    };

    lines.forEach((line, lineIdx) => {
        const trimmed = line.trim();

        if (!trimmed) {
            flushList();
            elements.push(<div key={`br-${lineIdx}`} className="quiz-desc-spacer" style={{ height: "0.4rem" }} />);
            return;
        }

        if (trimmed.startsWith(">")) {
            flushList();
            const quoteContent = formatInline(trimmed.replace(/^>\s*/, ""));
            elements.push(
                <div key={`quote-${lineIdx}`} className="quiz-desc-callout p-2 px-3 rounded mb-2 border-start border-3 border-teal bg-teal-subtle text-dark" style={{ fontSize: "0.84rem" }}>
                    <i className="fas fa-info-circle text-teal me-2"></i>
                    <span dangerouslySetInnerHTML={{ __html: quoteContent }} />
                </div>
            );
            return;
        }

        const numMatch = trimmed.match(/^(\d+)[\.\)]\s+(.*)/);
        if (numMatch) {
            if (listType && listType !== "number") flushList();
            listType = "number";
            listBuffer.push(formatInline(numMatch[2]));
            return;
        }

        const bulletMatch = trimmed.match(/^[•\-\*]\s+(.*)/);
        if (bulletMatch) {
            if (listType && listType !== "bullet") flushList();
            listType = "bullet";
            listBuffer.push(formatInline(bulletMatch[1]));
            return;
        }

        flushList();
        elements.push(
            <p key={`p-${lineIdx}`} className="mb-1" style={{ fontSize: "0.86rem", lineHeight: "1.6" }} dangerouslySetInnerHTML={{ __html: formatInline(trimmed) }} />
        );
    });

    flushList();
    return elements;
}

/**
 * ✨ Quiz Description & Instructions Editor Component (similar to LessonDescriptionEditor)
 * Provides inline quick formatting, smart list continuation on Enter, and fullscreen/modal editor with live preview.
 */
function QuizDescriptionEditor({ value = "", onChange, quizTitle = "Kuis" }) {
    const [localText, setLocalText] = useState(value || "");
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalText, setModalText] = useState(value || "");
    const [activeModalTab, setActiveModalTab] = useState("write"); // 'write' | 'preview'
    const textareaRef = useRef(null);
    const modalTextareaRef = useRef(null);

    useEffect(() => {
        setLocalText(value || "");
    }, [value]);

    const handleTextChange = (newVal) => {
        setLocalText(newVal);
        if (typeof onChange === "function") {
            onChange(newVal);
        }
    };

    const handleOpenModal = () => {
        setModalText(localText);
        setActiveModalTab("write");
        setIsModalOpen(true);
    };

    const handleApplyModal = () => {
        handleTextChange(modalText);
        setIsModalOpen(false);
    };

    // Smart Enter handler for list continuation
    const handleSmartEnter = (e, isModal = false) => {
        if (e.key === "Enter" && !e.shiftKey) {
            const ta = isModal ? modalTextareaRef.current : textareaRef.current;
            const current = isModal ? modalText : localText;
            const setFn = isModal ? setModalText : handleTextChange;
            if (!ta) return;

            const pos = ta.selectionStart;
            const lineStart = current.lastIndexOf("\n", pos - 1) + 1;
            const nextNewline = current.indexOf("\n", pos);
            const lineEnd = nextNewline === -1 ? current.length : nextNewline;
            const currentLine = current.substring(lineStart, lineEnd);

            // Empty numbered item
            const emptyNum = currentLine.match(/^(\d+)[\.\)]\s*$/);
            if (emptyNum) {
                e.preventDefault();
                const next = current.substring(0, lineStart) + current.substring(pos);
                setFn(next);
                setTimeout(() => { ta.setSelectionRange(lineStart, lineStart); }, 0);
                return;
            }

            // Empty bullet item
            const emptyBullet = currentLine.match(/^[•\-\*]\s*$/);
            if (emptyBullet) {
                e.preventDefault();
                const next = current.substring(0, lineStart) + current.substring(pos);
                setFn(next);
                setTimeout(() => { ta.setSelectionRange(lineStart, lineStart); }, 0);
                return;
            }

            // Active numbered item
            const numMatch = currentLine.match(/^(\d+)[\.\)]\s+/);
            if (numMatch && pos >= lineStart + numMatch[0].length) {
                e.preventDefault();
                const nextNum = parseInt(numMatch[1], 10) + 1;
                const insertStr = `\n${nextNum}. `;
                const next = current.substring(0, pos) + insertStr + current.substring(pos);
                setFn(next);
                setTimeout(() => { ta.setSelectionRange(pos + insertStr.length, pos + insertStr.length); }, 0);
                return;
            }

            // Active bullet item
            const bulletMatch = currentLine.match(/^[•\-\*]\s+/);
            if (bulletMatch && pos >= lineStart + bulletMatch[0].length) {
                e.preventDefault();
                const insertStr = "\n• ";
                const next = current.substring(0, pos) + insertStr + current.substring(pos);
                setFn(next);
                setTimeout(() => { ta.setSelectionRange(pos + insertStr.length, pos + insertStr.length); }, 0);
                return;
            }
        }
    };

    const applyAction = (action, isModal = false) => {
        const ta = isModal ? modalTextareaRef.current : textareaRef.current;
        const current = isModal ? modalText : localText;
        const setFn = isModal ? setModalText : handleTextChange;
        if (!ta) return;

        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const sel = current.substring(start, end);

        if (action === "bold") {
            if (sel.startsWith("**") && sel.endsWith("**") && sel.length >= 4) {
                const unwrapped = sel.substring(2, sel.length - 2);
                const next = current.substring(0, start) + unwrapped + current.substring(end);
                setFn(next);
                setTimeout(() => { ta.focus(); ta.setSelectionRange(start, start + unwrapped.length); }, 20);
            } else {
                const repl = sel ? `**${sel}**` : "**teks tebal**";
                const next = current.substring(0, start) + repl + current.substring(end);
                setFn(next);
                setTimeout(() => { ta.focus(); ta.setSelectionRange(start + 2, start + repl.length - 2); }, 20);
            }
        } else if (action === "italic") {
            const repl = sel ? `*${sel}*` : "*teks miring*";
            const next = current.substring(0, start) + repl + current.substring(end);
            setFn(next);
            setTimeout(() => { ta.focus(); ta.setSelectionRange(start + 1, start + repl.length - 1); }, 20);
        } else if (action === "bullet") {
            const lineStart = current.lastIndexOf("\n", start - 1) + 1;
            let lineEnd = current.indexOf("\n", end);
            if (lineEnd === -1) lineEnd = current.length;
            const block = current.substring(lineStart, lineEnd);
            const lines = block.split("\n");
            const allBulleted = lines.every(l => !l.trim() || /^[•\-\*]\s*/.test(l));
            const newLines = lines.map(l => {
                const cl = l.replace(/^(\d+[\.\)]\s*|[•\-\*]\s*)/, "");
                return allBulleted ? cl : `• ${cl}`;
            });
            const nextBlock = newLines.join("\n");
            const next = current.substring(0, lineStart) + nextBlock + current.substring(lineEnd);
            setFn(next);
            setTimeout(() => { ta.focus(); ta.setSelectionRange(lineStart, lineStart + nextBlock.length); }, 20);
        } else if (action === "number") {
            const lineStart = current.lastIndexOf("\n", start - 1) + 1;
            let lineEnd = current.indexOf("\n", end);
            if (lineEnd === -1) lineEnd = current.length;
            const block = current.substring(lineStart, lineEnd);
            const lines = block.split("\n");
            let cNum = 1;
            const newLines = lines.map(l => {
                const cl = l.replace(/^(\d+[\.\)]\s*|[•\-\*]\s*)/, "");
                if (cl.trim() || lines.length === 1) {
                    const res = `${cNum}. ${cl}`;
                    cNum++;
                    return res;
                }
                return l;
            });
            const nextBlock = newLines.join("\n");
            const next = current.substring(0, lineStart) + nextBlock + current.substring(lineEnd);
            setFn(next);
            setTimeout(() => { ta.focus(); ta.setSelectionRange(lineStart, lineStart + nextBlock.length); }, 20);
        } else if (action === "callout") {
            const repl = sel ? `> ${sel}` : "> Catatan: Pastikan membaca instruksi soal dengan seksama.";
            const next = current.substring(0, start) + repl + current.substring(end);
            setFn(next);
            setTimeout(() => { ta.focus(); }, 20);
        } else if (action === "template") {
            const tpl = `📌 Petunjuk Pengerjaan Kuis:\n1. Bacalah setiap butir pertanyaan dan pilihan jawaban dengan teliti.\n2. Pilihlah satu jawaban yang menurut Anda paling tepat.\n3. Periksa kembali jawaban Anda sebelum mengklik tombol Kirim Kuis.\n\n⚠️ Ketentuan Evaluasi:\n• Waktu pengerjaan berjalan otomatis saat kuis dimulai.\n• Anda memerlukan skor minimal kelulusan untuk menyelesaikan kuis ini.`;
            const next = current.trim() ? `${current}\n\n${tpl}` : tpl;
            setFn(next);
            setTimeout(() => { ta.focus(); }, 20);
        }
    };

    return (
        <div className="quiz-desc-editor-container">
            {/* Header / Toolbar Row */}
            <div className="d-flex align-items-center justify-content-between mb-1">
                <div className="d-flex align-items-center gap-1 flex-wrap">
                    <span className="quiz-compact-label mb-0 me-1">
                        <i className="fas fa-align-left text-teal me-1"></i>Petunjuk / Deskripsi Kuis:
                    </span>
                    <div className="btn-group btn-group-xs me-1">
                        <button
                            type="button"
                            className="btn btn-xs btn-outline-secondary py-0 px-1.5"
                            style={{ fontSize: "0.72rem" }}
                            onClick={() => applyAction("bullet", false)}
                            title="Sisipkan Bullet Poin (•)"
                        >
                            <i className="fas fa-list-ul text-teal"></i>
                        </button>
                        <button
                            type="button"
                            className="btn btn-xs btn-outline-secondary py-0 px-1.5"
                            style={{ fontSize: "0.72rem" }}
                            onClick={() => applyAction("number", false)}
                            title="Sisipkan Penomoran (1. 2.)"
                        >
                            <i className="fas fa-list-ol text-teal"></i>
                        </button>
                        <button
                            type="button"
                            className="btn btn-xs btn-outline-secondary py-0 px-1.5"
                            style={{ fontSize: "0.72rem" }}
                            onClick={() => applyAction("bold", false)}
                            title="Tebalkan Teks (**teks**)"
                        >
                            <i className="fas fa-bold text-teal"></i>
                        </button>
                    </div>
                    <button
                        type="button"
                        className="btn btn-xs btn-outline-amber py-0 px-1.5 text-nowrap"
                        style={{ fontSize: "0.7rem", color: "#d97706", borderColor: "#fde68a", backgroundColor: "#fffbeb" }}
                        onClick={() => applyAction("template", false)}
                        title="Gunakan Template Standar Petunjuk Kuis"
                    >
                        <i className="fas fa-magic me-1"></i>Template
                    </button>
                </div>

                <button
                    type="button"
                    className="btn btn-xs btn-outline-teal py-0 px-2 d-inline-flex align-items-center gap-1 flex-shrink-0"
                    style={{ fontSize: "0.72rem" }}
                    onClick={handleOpenModal}
                    title="Buka Editor Layar Luas dengan Pratinjau Langsung"
                >
                    <i className="fas fa-expand-alt"></i>
                    <span>Editor Luas</span>
                </button>
            </div>

            {/* Inline Textarea */}
            <textarea
                ref={textareaRef}
                className="form-control form-control-sm"
                rows="3"
                value={localText}
                onChange={(e) => handleTextChange(e.target.value)}
                onKeyDown={(e) => handleSmartEnter(e, false)}
                placeholder="Tuliskan petunjuk pengerjaan, tata tertib, atau cakupan materi kuis ini (opsional)..."
                style={{ fontSize: "0.82rem", lineHeight: "1.55" }}
            />
            <div className="d-flex justify-content-between align-items-center mt-0.5 px-0.5">
                <small className="text-muted" style={{ fontSize: "0.68rem" }}>
                    {localText ? `${localText.length} karakter` : "Opsional"} &bull; Mendukung format poin, nomor, &amp; tebal
                </small>
                {localText && (
                    <small className="text-muted" style={{ fontSize: "0.68rem" }}>
                        Format: <strong>**teks**</strong>, <em>*teks*</em>, <code>• bullet</code>
                    </small>
                )}
            </div>

            {/* Modal Editor Luas */}
            {isModalOpen && typeof document !== "undefined" && createPortal(
                <div
                    className="modal fade show d-block"
                    tabIndex="-1"
                    style={{ backgroundColor: "rgba(15, 23, 42, 0.65)", zIndex: 2147483647 }}
                >
                    <div className="modal-dialog modal-dialog-centered modal-lg">
                        <div className="modal-content shadow-lg border-0 rounded-3 overflow-hidden">
                            <div className="modal-header py-2 px-3 bg-light border-bottom">
                                <div className="d-flex align-items-center gap-2">
                                    <div className="p-1 rounded bg-teal text-white d-flex align-items-center justify-content-center" style={{ width: 28, height: 28 }}>
                                        <i className="fas fa-file-signature small"></i>
                                    </div>
                                    <div>
                                        <h6 className="modal-title fw-bold mb-0" style={{ fontSize: "0.95rem" }}>
                                            Editor Petunjuk &amp; Keterangan Kuis
                                        </h6>
                                        <small className="text-muted" style={{ fontSize: "0.75rem" }}>
                                            {quizTitle || "Kuis Tanpa Judul"}
                                        </small>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="btn-close btn-sm"
                                    onClick={() => setIsModalOpen(false)}
                                    aria-label="Close"
                                ></button>
                            </div>

                            <div className="modal-body p-3">
                                {/* Toolbar & Tab Switcher */}
                                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2 p-1.5 bg-light rounded border">
                                    <div className="d-flex align-items-center gap-1 flex-wrap">
                                        <span className="small text-muted me-1 ps-1" style={{ fontSize: "0.72rem" }}>Format:</span>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-white border py-0 px-2 text-dark bg-white"
                                            style={{ fontSize: "0.75rem" }}
                                            onClick={() => applyAction("bullet", true)}
                                            title="Sisipkan/Alihkan Bullet Poin"
                                        >
                                            <i className="fas fa-list-ul me-1 text-teal"></i>Bullet
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-white border py-0 px-2 text-dark bg-white"
                                            style={{ fontSize: "0.75rem" }}
                                            onClick={() => applyAction("number", true)}
                                            title="Sisipkan Penomoran Otomatis"
                                        >
                                            <i className="fas fa-list-ol me-1 text-teal"></i>Nomor
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-white border py-0 px-2 text-dark bg-white"
                                            style={{ fontSize: "0.75rem" }}
                                            onClick={() => applyAction("bold", true)}
                                            title="Tebalkan Teks (**teks**)"
                                        >
                                            <i className="fas fa-bold me-1 text-teal"></i>Tebal
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-white border py-0 px-2 text-dark bg-white"
                                            style={{ fontSize: "0.75rem" }}
                                            onClick={() => applyAction("italic", true)}
                                            title="Miringkan Teks (*teks*)"
                                        >
                                            <i className="fas fa-italic me-1 text-teal"></i>Miring
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-white border py-0 px-2 text-dark bg-white"
                                            style={{ fontSize: "0.75rem" }}
                                            onClick={() => applyAction("callout", true)}
                                            title="Sisipkan Catatan / Kotak Peringatan (> teks)"
                                        >
                                            <i className="fas fa-exclamation-triangle me-1 text-amber"></i>Catatan
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-white border py-0 px-2 text-dark bg-white"
                                            style={{ fontSize: "0.75rem" }}
                                            onClick={() => applyAction("template", true)}
                                            title="Gunakan Template Standar Petunjuk Kuis"
                                        >
                                            <i className="fas fa-magic me-1 text-amber"></i>Template
                                        </button>
                                    </div>

                                    {/* Tab View: Tulis vs Pratinjau */}
                                    <div className="btn-group btn-group-sm">
                                        <button
                                            type="button"
                                            className={`btn btn-sm ${activeModalTab === "write" ? "btn-teal text-white" : "btn-outline-secondary bg-white"}`}
                                            style={{ fontSize: "0.74rem", padding: "0.15rem 0.6rem" }}
                                            onClick={() => setActiveModalTab("write")}
                                        >
                                            <i className="fas fa-pen me-1"></i>Tulis
                                        </button>
                                        <button
                                            type="button"
                                            className={`btn btn-sm ${activeModalTab === "preview" ? "btn-teal text-white" : "btn-outline-secondary bg-white"}`}
                                            style={{ fontSize: "0.74rem", padding: "0.15rem 0.6rem" }}
                                            onClick={() => setActiveModalTab("preview")}
                                        >
                                            <i className="fas fa-eye me-1"></i>Pratinjau
                                        </button>
                                    </div>
                                </div>

                                {activeModalTab === "write" ? (
                                    <>
                                        <textarea
                                            ref={modalTextareaRef}
                                            className="form-control"
                                            rows="10"
                                            style={{
                                                fontSize: "0.92rem",
                                                lineHeight: 1.65,
                                                fontFamily: "inherit"
                                            }}
                                            value={modalText}
                                            onChange={(e) => setModalText(e.target.value)}
                                            onKeyDown={(e) => handleSmartEnter(e, true)}
                                            placeholder="Tuliskan petunjuk pengerjaan kuis di sini..."
                                        />
                                        <div className="d-flex justify-content-between align-items-center mt-2 px-1">
                                            <small className="text-muted" style={{ fontSize: "0.75rem" }}>
                                                {modalText ? `${modalText.length} karakter` : "0 karakter"} &bull; Tekan <strong>Enter</strong> pada nomor/bullet untuk otomatis melanjutkan baris berikutnya.
                                            </small>
                                        </div>
                                    </>
                                ) : (
                                    <div className="p-3 border rounded bg-white" style={{ minHeight: "260px", maxHeight: "380px", overflowY: "auto" }}>
                                        <div className="d-flex align-items-center gap-2 mb-2 pb-2 border-bottom">
                                            <i className="fas fa-eye text-teal"></i>
                                            <span className="fw-bold small text-dark">Pratinjau Tampilan di Layar Peserta:</span>
                                        </div>
                                        {modalText.trim() ? (
                                            <div className="quiz-desc-preview-body">
                                                {renderFormattedText(modalText)}
                                            </div>
                                        ) : (
                                            <div className="text-center py-4 text-muted">
                                                <i className="fas fa-pencil-alt fs-3 mb-2 opacity-50"></i>
                                                <p className="small mb-0">Belum ada petunjuk yang ditulis. Ketik pada tab <strong>Tulis</strong> untuk melihat hasil pratinjau di sini.</p>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="modal-footer py-2 px-3 bg-light border-top d-flex justify-content-between">
                                <span className="text-muted small" style={{ fontSize: "0.72rem" }}>
                                    <i className="fas fa-shield-alt text-teal me-1"></i>LMSetjen DPD RI &bull; Petunjuk Pembelajaran
                                </span>
                                <div className="d-flex gap-2">
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary px-3"
                                        onClick={() => setIsModalOpen(false)}
                                    >
                                        Batalkan
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-teal px-3 text-white fw-semibold d-inline-flex align-items-center gap-1"
                                        onClick={handleApplyModal}
                                    >
                                        <i className="fas fa-check"></i>
                                        <span>Terapkan ke Kuis</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}

function CourseQuiz() {
    const { course_id } = useParams();
    const navigate = useNavigate()
    const param = useParams();
    const isCollapsed = useInstructorSidebarCollapse();

    // State Management
    const [course, setCourse] = useState(null);
    const [quizzes, setQuizzes] = useState([]);
    const [currentQuiz, setCurrentQuiz] = useState(null);
    const [questions, setQuestions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Form States
    const [quizForm, setQuizForm] = useState({
        title: "",
        description: "",
        quiz_type: "quiz",
        scoring_mode: "standard",
        passing_score: 70.0,
        duration_minutes: 15,
        blueprint_rules: [],
        question_display_count: 0,
        default_choice_count: 4,
        presentation_mode: "ordered",
        is_active: true
    });

    const [questionForm, setQuestionForm] = useState({
        question_text: "",
        variant_id: "",
        choices: [
            { choice_text: "", is_correct: false, point_weight: 0 },
            { choice_text: "", is_correct: false, point_weight: 0 },
            { choice_text: "", is_correct: false, point_weight: 0 },
            { choice_text: "", is_correct: false, point_weight: 0 }
        ]
    });

    // UI States
    const [showQuizModal, setShowQuizModal] = useState(false);
    const [isAddingQuestion, setIsAddingQuestion] = useState(false);
    const [editingQuiz, setEditingQuiz] = useState(null);
    const [editingQuestion, setEditingQuestion] = useState(null);
    const [activeTab, setActiveTab] = useState("overview");
    const [quizTypeFilter, setQuizTypeFilter] = useState("all"); // Filter for quizzes in overview: 'all' | 'quiz' | 'pre_post_test'
    const [questionsAdded, setQuestionsAdded] = useState(0); // Track questions added in current session
    const [isContinuousAdd, setIsContinuousAdd] = useState(false); // Track if user wants to keep adding
    const [isReordering, setIsReordering] = useState(false); // Track if drag/reordering is in progress

    // Import & Export States
    const [showImportModal, setShowImportModal] = useState(false);
    const [showImportFormatGuide, setShowImportFormatGuide] = useState(false);
    const [importTargetQuizId, setImportTargetQuizId] = useState("");
    const [importNewQuizTitle, setImportNewQuizTitle] = useState("");
    const [importNewQuizType, setImportNewQuizType] = useState("quiz");
    const [importFile, setImportFile] = useState(null);
    const [parsedQuestions, setParsedQuestions] = useState([]);
    const [isImporting, setIsImporting] = useState(false);
    const [importProgress, setImportProgress] = useState({ current: 0, total: 0, percent: 0 });
    const [importError, setImportError] = useState("");
    const [isDragOver, setIsDragOver] = useState(false);
    const fileInputRef = useRef(null);

    // Lock background scroll on both <html> and <body> when modal is open to prevent outer page from scrolling or dragging
    useEffect(() => {
        if (showQuizModal || showImportModal) {
            const originalHtmlOverflow = document.documentElement.style.overflow;
            const originalBodyOverflow = document.body.style.overflow;
            document.documentElement.style.overflow = "hidden";
            document.body.style.overflow = "hidden";
            return () => {
                document.documentElement.style.overflow = originalHtmlOverflow;
                document.body.style.overflow = originalBodyOverflow;
            };
        }
    }, [showQuizModal, showImportModal]);

    // Candidate source quizzes for Pre/Post-Test random sampling (other modular quizzes)
    const candidateSourceQuizzes = useMemo(() => {
        return (quizzes || []).filter(q => {
            if (editingQuiz && (String(q.quiz_id) === String(editingQuiz.quiz_id) || String(q.id) === String(editingQuiz.id))) {
                return false;
            }
            if (q.quiz_type === "pre_post_test") return false;
            return true;
        });
    }, [quizzes, editingQuiz]);

    // Blueprint Rules Helpers for Pre-Test & Post-Test (sampling from modular quiz question banks)
    const addBlueprintRule = () => {
        const currentRules = quizForm.blueprint_rules || [];
        const nextStart = currentRules.length > 0
            ? Math.max(...currentRules.map(r => parseInt(r.end_num || 0) || 0)) + 1
            : 1;
        const nextEnd = nextStart + 1;
        const firstQuiz = candidateSourceQuizzes[0];
        const newRule = {
            rule_id: `rule_${Date.now()}`,
            source_quiz_id: firstQuiz?.quiz_id || firstQuiz?.id || "",
            source_quiz_title: firstQuiz?.title || "",
            start_num: nextStart,
            end_num: nextEnd,
            question_count: (nextEnd - nextStart + 1)
        };
        setQuizForm({
            ...quizForm,
            blueprint_rules: [...currentRules, newRule]
        });
    };

    const updateBlueprintRule = (index, field, value) => {
        const updated = [...(quizForm.blueprint_rules || [])];
        updated[index] = { ...updated[index], [field]: value };
        if (field === 'start_num' || field === 'end_num') {
            const s = parseInt(field === 'start_num' ? value : updated[index].start_num) || 1;
            const e = parseInt(field === 'end_num' ? value : updated[index].end_num) || s;
            updated[index].question_count = Math.max(1, e - s + 1);
        }
        if (field === 'source_quiz_id') {
            const selQuiz = candidateSourceQuizzes.find(q => String(q.quiz_id) === String(value) || String(q.id) === String(value));
            if (selQuiz) {
                updated[index].source_quiz_title = selQuiz.title;
            }
        }
        setQuizForm({ ...quizForm, blueprint_rules: updated });
    };

    const removeBlueprintRule = (index) => {
        const updated = (quizForm.blueprint_rules || []).filter((_, i) => i !== index);
        setQuizForm({ ...quizForm, blueprint_rules: updated });
    };

    const autoGenerateBlueprint = () => {
        if (!candidateSourceQuizzes || candidateSourceQuizzes.length === 0) {
            Toast().fire({
                icon: "warning",
                title: "Belum Ada Kuis Modul",
                text: "Soal Pre-Test & Post-Test diambil secara acak dari Bank Soal Kuis Modul yang sudah ada. Silakan buat kuis modul terlebih dahulu pada kursus ini."
            });
            return;
        }
        let currentNum = 1;
        const generated = candidateSourceQuizzes.map((qItem, idx) => {
            const count = 2; // Default 2 questions per source quiz bank
            const s = currentNum;
            const e = currentNum + count - 1;
            currentNum = e + 1;
            return {
                rule_id: `rule_auto_${idx}_${Date.now()}`,
                source_quiz_id: qItem.quiz_id || qItem.id,
                source_quiz_title: qItem.title,
                start_num: s,
                end_num: e,
                question_count: count
            };
        });
        setQuizForm({ ...quizForm, blueprint_rules: generated });
        Toast().fire({
            icon: "success",
            title: `Berhasil membuat ${generated.length} aturan kombinasi dari Bank Kuis!`
        });
    };

    // Configure drag sensors for @dnd-kit
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 6, // 6px movement required before drag starts (prevents accidental drags when clicking)
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );


    // Load Course and Quizzes
    useEffect(() => {
        fetchCourseData();
        fetchQuizzes();
    }, [course_id]);

    const fetchCourseData = async () => {
        try {
            const response = await apiInstance.get(`teacher/course-detail/${course_id}/`);
            setCourse(response.data);
        } catch (error) {
            Toast().fire({
                icon: "error",
                title: "Gagal memuat data kursus"
            });
            console.error(error);
        }
    };

    const fetchQuizzes = async () => {
        try {
            setLoading(true);
            const response = await apiInstance.get(`quiz/list-create/?course_id=${course_id}`);
            // Handle both array and paginated responses
            const data = Array.isArray(response.data)
                ? response.data
                : (response.data?.results || []);
            setQuizzes(Array.isArray(data) ? data : []);
        } catch (error) {
            Toast().fire({
                icon: "error",
                title: "Gagal memuat kuis"
            });
            console.error(error);
            setQuizzes([]); // Set empty array on error
        } finally {
            setLoading(false);
        }
    };

    const fetchQuestions = async (quizId) => {
        try {
            const response = await apiInstance.get(`quiz/question/list-create/?quiz_id=${quizId}`);
            // Handle both array and paginated responses
            const data = Array.isArray(response.data)
                ? response.data
                : (response.data?.results || []);
            setQuestions(Array.isArray(data) ? data : []);
        } catch (error) {
            Toast().fire({
                icon: "error",
                title: "Failed to load questions"
            });
            console.error(error);
            setQuestions([]); // Set empty array on error
        }
    };

    // Quiz Management
    const handleCreateQuiz = async (e) => {
        e.preventDefault();
        if (!quizForm.title.trim()) {
            Toast().fire({
                icon: "error",
                title: "Quiz title is required"
            });
            return;
        }

        if (quizForm.quiz_type === "quiz" && parseInt(quizForm.question_display_count || 0) > 0) {
            const totalBank = editingQuiz ? (editingQuiz.total_questions || questions.length || 0) : 0;
            if (editingQuiz && totalBank > 0 && parseInt(quizForm.question_display_count) > totalBank) {
                Toast().fire({
                    icon: "warning",
                    title: `Jumlah soal tampil (${quizForm.question_display_count}) tidak boleh melebihi jumlah bank soal (${totalBank})`
                });
                return;
            }
        }

        try {
            setIsSubmitting(true);
            const quizData = {
                ...quizForm,
                passing_score: parseFloat(String(quizForm.passing_score).replace(',', '.')) || 0,
                course_id: course_id
            };

            if (editingQuiz) {
                const response = await apiInstance.put(`quiz/detail/${editingQuiz.quiz_id}/`, quizData);
                Toast().fire({
                    icon: "success",
                    title: "Kuis berhasil diperbarui"
                });
                if (currentQuiz?.quiz_id === editingQuiz.quiz_id) {
                    setCurrentQuiz(response.data);
                }
            } else {
                await apiInstance.post("quiz/list-create/", quizData);
                Toast().fire({
                    icon: "success",
                    title: "Kuis berhasil dibuat"
                });
            }

            resetQuizForm();
            setShowQuizModal(false);
            await fetchQuizzes();
            await fetchCourseData(); // Refresh course data for workflow stepper
        } catch (error) {
            Toast().fire({
                icon: "error",
                title: "Gagal menyimpan kuis"
            });
            console.error(error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDeleteQuiz = async (quizId) => {
        const confirm = await DeleteConfirmation({
            title: "Hapus Kuis",
            text: "Apakah Anda yakin ingin menghapus kuis ini? Tindakan ini tidak dapat dibatalkan."
        });
        if (!confirm.isConfirmed) return;

        try {
            await apiInstance.delete(`quiz/detail/${quizId}/`);
            Toast().fire({
                icon: "success",
                title: "Kuis berhasil dihapus"
            });
            await fetchQuizzes();
            await fetchCourseData(); // Refresh course data for workflow stepper
            if (currentQuiz?.quiz_id === quizId) {
                setCurrentQuiz(null);
                setQuestions([]);
            }
        } catch (error) {
            Toast().fire({
                icon: "error",
                title: "Gagal menghapus kuis"
            });
            console.error(error);
        }
    };

    // Question Management
    const handleCreateQuestion = async (e) => {
        e.preventDefault();
        if (!questionForm.question_text.trim()) {
            Toast().fire({
                icon: "error",
                title: "Teks pertanyaan wajib diisi"
            });
            return;
        }

        // Validate that at least one choice is marked as correct
        const hasCorrectAnswer = questionForm.choices.some(choice => choice.is_correct && choice.choice_text.trim());
        if (!hasCorrectAnswer) {
            Toast().fire({
                icon: "error",
                title: "Tandai setidaknya satu pilihan sebagai jawaban benar"
            });
            return;
        }

        // Validate that all choices have text
        const validChoices = questionForm.choices.filter(choice => choice.choice_text.trim());
        if (validChoices.length < 2) {
            Toast().fire({
                icon: "error",
                title: "Berikan setidaknya 2 pilihan jawaban"
            });
            return;
        }

        try {
            setIsSubmitting(true);
            const questionData = {
                question_text: questionForm.question_text,
                variant_id: questionForm.variant_id || null,
                quiz_id: currentQuiz.quiz_id
            };

            let savedQuestion;
            if (editingQuestion) {
                const response = await apiInstance.put(`quiz/question/detail/${editingQuestion.question_id}/`, questionData);
                savedQuestion = response.data;
            } else {
                const response = await apiInstance.post("quiz/question/list-create/", questionData);
                savedQuestion = response.data;
            }

            // Save choices
            await saveQuestionChoices(savedQuestion.question_id, validChoices);

            // Increment counter for continuous add
            if (!editingQuestion && isContinuousAdd) {
                setQuestionsAdded(prev => prev + 1);
            }

            // Refresh questions list
            await fetchQuestions(currentQuiz.quiz_id);
            await fetchQuizzes();

            Toast().fire({
                icon: "success",
                title: editingQuestion ? "Pertanyaan diperbarui dengan sukses" : "Pertanyaan ditambahkan dengan sukses"
            });

            // If editing, close edit form. If adding and continuous mode, reset form but keep add form open
            if (editingQuestion) {
                setEditingQuestion(null);
                resetQuestionForm();
                setQuestionsAdded(0);
            } else if (isContinuousAdd) {
                // Reset form for next question but keep add form open
                resetQuestionForm();
                setTimeout(() => {
                    const textarea = document.getElementById("new-question-textarea");
                    if (textarea) textarea.focus();
                }, 100);
            } else {
                // Close add form if not in continuous mode
                setIsAddingQuestion(false);
                resetQuestionForm();
                setQuestionsAdded(0);
            }
        } catch (error) {
            Toast().fire({
                icon: "error",
                title: "Gagal menyimpan pertanyaan"
            });
            console.error(error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const saveQuestionChoices = async (questionId, choices) => {
        try {
            // If editing, delete existing choices first (✨ PHASE 4.77 FIX: Use existing backend DELETE endpoint)
            if (editingQuestion && editingQuestion.choices && editingQuestion.choices.length > 0) {
                console.log(`[Quiz Choice] Deleting ${editingQuestion.choices.length} old choice(s)...`);
                for (const oldChoice of editingQuestion.choices) {
                    try {
                        await apiInstance.delete(`quiz/choice/detail/${oldChoice.choice_id}/`);
                    } catch (error) {
                        console.error(`Failed to delete choice ${oldChoice.choice_id}:`, error);
                        // Continue deleting other choices even if one fails
                    }
                }
                console.log(`[Quiz Choice] [OK] Old choice(s) deleted successfully`);
            }

            // Create new choices
            console.log(`[Quiz Choice] Creating ${choices.length} new choice(s)...`);
            for (const [index, choice] of choices.entries()) {
                await apiInstance.post("quiz/choice/list-create/", {
                    question_id: questionId,
                    choice_text: choice.choice_text,
                    is_correct: choice.is_correct,
                    point_weight: parseFloat(String(choice.point_weight || 0).replace(',', '.')) || 0,
                    order: index + 1
                });
            }
            console.log(`[Quiz Choice] [OK] New choice(s) created successfully`);
        } catch (error) {
            throw error;
        }
    };

    const handleDeleteQuestion = async (questionId) => {
        const confirm = await DeleteConfirmation({
            title: "Hapus Pertanyaan",
            text: "Apakah Anda yakin ingin menghapus pertanyaan ini? Tindakan ini tidak dapat dibatalkan."
        });
        if (!confirm.isConfirmed) return;

        try {
            await apiInstance.delete(`quiz/question/detail/${questionId}/`);
            Toast().fire({
                icon: "success",
                title: "Pertanyaan berhasil dihapus"
            });
            if (editingQuestion?.question_id === questionId) {
                setEditingQuestion(null);
                resetQuestionForm();
            }
            fetchQuestions(currentQuiz.quiz_id);
            fetchQuizzes();
        } catch (error) {
            Toast().fire({
                icon: "error",
                title: "Gagal menghapus pertanyaan"
            });
            console.error(error);
        }
    };

    /**
     * Persist updated question orders to backend
     */
    const saveQuestionsOrder = async (updatedQuestions) => {
        setIsReordering(true);
        try {
            const ordersPayload = updatedQuestions.map((q, idx) => ({
                question_id: q.question_id,
                order: idx + 1,
            }));
            await apiInstance.post("quiz/question/reorder/", { orders: ordersPayload });
            Toast().fire({
                icon: "success",
                title: "Urutan pertanyaan berhasil disimpan",
                timer: 1500,
            });
        } catch (error) {
            console.error("Failed to reorder questions:", error);
            Toast().fire({
                icon: "error",
                title: "Gagal menyimpan urutan pertanyaan",
            });
            // Re-fetch to restore database order on error
            if (currentQuiz?.quiz_id) {
                fetchQuestions(currentQuiz.quiz_id);
            }
        } finally {
            setIsReordering(false);
        }
    };

    /**
     * Move question up 1 step
     */
    const moveQuestionUp = (index) => {
        if (index <= 0 || isReordering) return;
        const newQuestions = arrayMove(questions, index, index - 1);
        setQuestions(newQuestions);
        saveQuestionsOrder(newQuestions);
    };

    /**
     * Move question down 1 step
     */
    const moveQuestionDown = (index) => {
        if (index >= questions.length - 1 || isReordering) return;
        const newQuestions = arrayMove(questions, index, index + 1);
        setQuestions(newQuestions);
        saveQuestionsOrder(newQuestions);
    };

    /**
     * Handle drag and drop reordering end
     */
    const handleDragEnd = (event) => {
        const { active, over } = event;
        if (!over || active.id === over.id) return;

        const oldIndex = questions.findIndex((q) => q.question_id === active.id);
        const newIndex = questions.findIndex((q) => q.question_id === over.id);

        if (oldIndex !== -1 && newIndex !== -1) {
            const newQuestions = arrayMove(questions, oldIndex, newIndex);
            setQuestions(newQuestions);
            saveQuestionsOrder(newQuestions);
        }
    };

    // Form Helpers
    const resetQuizForm = () => {
        setQuizForm({
            title: "",
            description: "",
            quiz_type: "quiz",
            scoring_mode: "standard",
            passing_score: 70.0,
            duration_minutes: 15,
            blueprint_rules: [],
            question_display_count: 0,
            default_choice_count: 4,
            presentation_mode: "ordered",
            is_active: true
        });
        setEditingQuiz(null);
    };

    const resetQuestionForm = () => {
        const choiceCount = currentQuiz?.default_choice_count ? parseInt(currentQuiz.default_choice_count) : 4;
        const targetCount = Math.min(8, Math.max(2, choiceCount));
        const initialChoices = Array.from({ length: targetCount }, (_, i) => ({
            choice_text: "",
            is_correct: i === 0,
            point_weight: 0
        }));
        setQuestionForm({
            question_text: "",
            variant_id: "",
            choices: initialChoices
        });
        setEditingQuestion(null);
    };

    const handleEditQuiz = (quiz) => {
        setQuizForm({
            title: quiz.title,
            description: quiz.description || "",
            quiz_type: quiz.quiz_type || "quiz",
            scoring_mode: quiz.scoring_mode || "standard",
            passing_score: quiz.passing_score !== undefined ? parseFloat(quiz.passing_score) : 70.0,
            duration_minutes: quiz.duration_minutes !== undefined ? parseInt(quiz.duration_minutes) : 15,
            blueprint_rules: Array.isArray(quiz.blueprint_rules)
                ? quiz.blueprint_rules.map(r => ({
                    ...r,
                    source_quiz_id: r.source_quiz_id || r.quiz_id || ""
                }))
                : [],
            question_display_count: quiz.question_display_count !== undefined ? parseInt(quiz.question_display_count) || 0 : 0,
            default_choice_count: quiz.default_choice_count !== undefined ? parseInt(quiz.default_choice_count) || 4 : 4,
            presentation_mode: quiz.presentation_mode || "ordered",
            is_active: quiz.is_active
        });
        setEditingQuiz(quiz);
        setShowQuizModal(true);
    };

    const handleEditQuestion = (question) => {
        setIsAddingQuestion(false);
        const existingChoices = question.choices && Array.isArray(question.choices) ? question.choices : [];
        let formChoices = [];
        if (existingChoices.length >= 2) {
            formChoices = existingChoices.map(c => ({
                choice_text: c.choice_text || "",
                is_correct: !!c.is_correct,
                point_weight: c.point_weight !== undefined ? parseFloat(c.point_weight) : 0
            }));
        } else if (existingChoices.length === 1) {
            formChoices = [
                {
                    choice_text: existingChoices[0].choice_text || "",
                    is_correct: !!existingChoices[0].is_correct,
                    point_weight: existingChoices[0].point_weight !== undefined ? parseFloat(existingChoices[0].point_weight) : 0
                },
                { choice_text: "", is_correct: false, point_weight: 0 },
                { choice_text: "", is_correct: false, point_weight: 0 },
                { choice_text: "", is_correct: false, point_weight: 0 }
            ];
        } else {
            formChoices = [
                { choice_text: "", is_correct: true, point_weight: 0 },
                { choice_text: "", is_correct: false, point_weight: 0 },
                { choice_text: "", is_correct: false, point_weight: 0 },
                { choice_text: "", is_correct: false, point_weight: 0 }
            ];
        }

        setQuestionForm({
            question_text: question.question_text || "",
            variant_id: question.variant_id || question.variant?.variant_id || question.variant || "",
            choices: formChoices
        });
        setEditingQuestion(question);
        setIsContinuousAdd(false);
        setTimeout(() => {
            const formElem = document.getElementById(`edit-question-${question.question_id}`);
            if (formElem) {
                formElem.scrollIntoView({ behavior: "smooth", block: "center" });
                const textarea = formElem.querySelector("textarea");
                if (textarea) textarea.focus();
            }
        }, 100);
    };

    const handleChoiceChange = (index, field, value) => {
        const newChoices = [...questionForm.choices];
        if (field === "is_correct") {
            // Only one correct answer allowed
            newChoices.forEach((choice, i) => {
                choice.is_correct = i === index;
            });
        } else {
            newChoices[index] = { ...newChoices[index], [field]: value };
        }
        setQuestionForm({ ...questionForm, choices: newChoices });
    };

    const handleAddChoice = () => {
        if (questionForm.choices.length >= 8) {
            Toast().fire({
                icon: "warning",
                title: "Maksimal 8 pilihan jawaban per pertanyaan"
            });
            return;
        }
        setQuestionForm(prev => ({
            ...prev,
            choices: [
                ...prev.choices,
                { choice_text: "", is_correct: false, point_weight: 0 }
            ]
        }));
    };

    const handleRemoveChoice = (indexToRemove) => {
        if (questionForm.choices.length <= 2) {
            Toast().fire({
                icon: "warning",
                title: "Minimal harus ada 2 pilihan jawaban"
            });
            return;
        }
        setQuestionForm(prev => {
            const wasCorrect = prev.choices[indexToRemove]?.is_correct;
            const newChoices = prev.choices.filter((_, idx) => idx !== indexToRemove);
            // If the deleted choice was the correct one, make the first remaining one correct
            if (wasCorrect && newChoices.length > 0 && !newChoices.some(c => c.is_correct)) {
                newChoices[0].is_correct = true;
            }
            return {
                ...prev,
                choices: newChoices
            };
        });
    };

    const handleSetChoiceCount = (targetCount) => {
        setQuestionForm(prev => {
            let current = [...prev.choices];
            if (current.length === targetCount) return prev;
            if (current.length < targetCount) {
                while (current.length < targetCount) {
                    current.push({ choice_text: "", is_correct: false, point_weight: 0 });
                }
            } else {
                current = current.slice(0, targetCount);
                if (!current.some(c => c.is_correct) && current.length > 0) {
                    current[0].is_correct = true;
                }
            }
            return {
                ...prev,
                choices: current
            };
        });
    };

    const selectQuiz = (quiz) => {
        setCurrentQuiz(quiz);
        setActiveTab("questions");
        setIsAddingQuestion(false);
        setEditingQuestion(null);
        resetQuestionForm();
        fetchQuestions(quiz.quiz_id);
    };

    const handleOpenAddQuestion = () => {
        setEditingQuestion(null);
        resetQuestionForm();
        setIsAddingQuestion(true);
        setIsContinuousAdd(false);
        setQuestionsAdded(0);
        setTimeout(() => {
            const formElem = document.getElementById("new-question-inline-form");
            if (formElem) {
                formElem.scrollIntoView({ behavior: "smooth", block: "center" });
                const textarea = formElem.querySelector("textarea");
                if (textarea) textarea.focus();
            }
        }, 100);
    };

    const handleCancelQuestionForm = () => {
        setIsAddingQuestion(false);
        setEditingQuestion(null);
        resetQuestionForm();
        setIsContinuousAdd(false);
        setQuestionsAdded(0);
    };

    // ==========================================
    // Import & Export Quiz / Questions Handlers
    // ==========================================
    const resetImportState = () => {
        setImportFile(null);
        setParsedQuestions([]);
        setImportProgress({ current: 0, total: 0, percent: 0 });
        setImportError("");
        setImportNewQuizTitle("");
        setImportNewQuizType("quiz");
        setIsDragOver(false);
    };

    const handleOpenImportModal = (preselectedQuizId = "") => {
        resetImportState();
        if (preselectedQuizId) {
            setImportTargetQuizId(preselectedQuizId);
        } else if (currentQuiz) {
            setImportTargetQuizId(currentQuiz.quiz_id);
        } else if (quizzes.length > 0) {
            setImportTargetQuizId(quizzes[0].quiz_id);
        } else {
            setImportTargetQuizId("new");
        }
        setShowImportModal(true);
    };

    const resolveModuleVariantId = (moduleValue) => {
        if (!moduleValue || !course?.curriculum || course.curriculum.length === 0) return { variant_id: null, variant_title: "" };
        const strVal = String(moduleValue).trim();
        if (!strVal) return { variant_id: null, variant_title: "" };

        // 1. Cek jika angka langsung (e.g. "1", "2")
        const num = parseInt(strVal, 10);
        if (!isNaN(num) && num >= 1 && num <= course.curriculum.length) {
            const mod = course.curriculum[num - 1];
            return { variant_id: mod.variant_id || mod.id, variant_title: mod.title };
        }

        // 2. Cek jika "Modul 1", "Modul 2"
        const match = strVal.match(/modul\s*(\d+)/i);
        if (match) {
            const modIdx = parseInt(match[1], 10) - 1;
            if (modIdx >= 0 && modIdx < course.curriculum.length) {
                const mod = course.curriculum[modIdx];
                return { variant_id: mod.variant_id || mod.id, variant_title: mod.title };
            }
        }

        // 3. Cek pencocokan judul modul atau ID
        const foundByTitle = course.curriculum.find(m =>
            (m.title && m.title.toLowerCase().includes(strVal.toLowerCase())) ||
            String(m.variant_id) === strVal ||
            String(m.id) === strVal
        );
        if (foundByTitle) {
            return { variant_id: foundByTitle.variant_id || foundByTitle.id, variant_title: foundByTitle.title };
        }

        return { variant_id: null, variant_title: "" };
    };

    const handleExportTemplate = () => {
        const csvContent =
            `No,Pertanyaan,Modul Asal,Pilihan A,Pilihan B,Pilihan C,Pilihan D,Pilihan E,Kunci Jawaban,Bobot Poin
1,"Apa tugas dan wewenang utama dari Dewan Perwakilan Daerah (DPD) RI menurut UUD 1945?",1,"Mengajukan RUU terkait otonomi daerah dan hubungan pusat dengan daerah","Menetapkan Anggaran Pendapatan dan Belanja Negara (APBN) secara mandiri","Mengangkat dan memberhentikan para menteri kabinet pemerintahan","Memeriksa pertanggungjawaban pengelolaan keuangan negara","Mengadili perkara perselisihan sengketa hasil pemilihan umum","A",10
2,"Berapa jumlah anggota DPD RI dari setiap provinsi berdasarkan ketentuan konstitusi?",2,"2 orang","3 orang","4 orang","5 orang","","C",10
3,"Sidang paripurna DPD RI diselenggarakan sekurang-kurangnya sekali dalam kurun waktu satu tahun.",1,"Benar","Salah","","","","A",5
4,"Manakah yang BUKAN merupakan wewenang DPD RI terkait fungsi pengawasan?",2,"Pengawasan pelaksanaan undang-undang mengenai otonomi daerah","Pengawasan pembentukan dan pemekaran daerah","Pengawasan pelaksanaan anggaran pendapatan dan belanja negara","Pengawasan pelaksanaan pengelolaan sumber daya alam","Mengubah dan menetapkan Undang-Undang Dasar secara mandiri","E",10
5,"Di kota manakah kantor pusat Dewan Perwakilan Daerah (DPD) RI beroperasi?","","Jakarta","Surabaya","Medan","Makassar","","A",10`;

        const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "Template_Import_Kuis_LMSetjenDPDRI.csv";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        Toast().fire({
            icon: "success",
            title: "Template kuis berhasil diunduh (Format CSV/Excel)"
        });
    };

    const handleExportQuizQuestions = async (targetQuiz) => {
        if (!targetQuiz) return;
        try {
            let questionsToExport = [];
            if (currentQuiz?.quiz_id === targetQuiz.quiz_id && questions.length > 0) {
                questionsToExport = questions;
            } else {
                const res = await apiInstance.get(`quiz/question/list-create/?quiz_id=${targetQuiz.quiz_id}`);
                questionsToExport = Array.isArray(res.data) ? res.data : (res.data?.results || []);
            }

            if (questionsToExport.length === 0) {
                Toast().fire({
                    icon: "warning",
                    title: "Kuis ini belum memiliki soal untuk diexport"
                });
                return;
            }

            // Hitung jumlah pilihan terbanyak di antara soal (minimal 5: A-E)
            let maxChoiceCount = 5;
            questionsToExport.forEach(q => {
                if (q.choices && q.choices.length > maxChoiceCount) {
                    maxChoiceCount = Math.min(8, q.choices.length);
                }
            });

            // Susun header kolom dinamis
            const headers = ["No", "Pertanyaan", "Modul Asal"];
            for (let i = 0; i < maxChoiceCount; i++) {
                headers.push(`Pilihan ${String.fromCharCode(65 + i)}`);
            }
            headers.push("Kunci Jawaban");
            headers.push("Bobot Poin");

            const rows = [headers];

            questionsToExport.forEach((q, idx) => {
                const choices = q.choices || [];
                
                // Cari nomor urut modul jika variant_id cocok dengan kurikulum
                let moduleLabel = "";
                if (q.variant_id && course?.curriculum) {
                    const modIdx = course.curriculum.findIndex(m => String(m.variant_id) === String(q.variant_id) || String(m.id) === String(q.variant_id));
                    if (modIdx !== -1) {
                        moduleLabel = `${modIdx + 1}`; // Nomor modul, misal: 1
                    } else if (q.variant_title) {
                        moduleLabel = q.variant_title;
                    }
                } else if (q.variant_title) {
                    moduleLabel = q.variant_title;
                }

                let keyLetter = "A";
                let pointWeight = 0;
                const correctIndex = choices.findIndex(c => c.is_correct);
                if (correctIndex !== -1) {
                    keyLetter = String.fromCharCode(65 + correctIndex);
                    pointWeight = choices[correctIndex]?.point_weight || 0;
                }

                const rowData = [
                    idx + 1,
                    `"${(q.question_text || "").replace(/"/g, '""')}"`,
                    moduleLabel ? `"${moduleLabel}"` : '""'
                ];

                for (let i = 0; i < maxChoiceCount; i++) {
                    const text = choices[i]?.choice_text || "";
                    rowData.push(text ? `"${text.replace(/"/g, '""')}"` : '""');
                }

                rowData.push(`"${keyLetter}"`);
                rowData.push(pointWeight || (targetQuiz?.scoring_mode === "weighted" ? 0 : 10));

                rows.push(rowData);
            });

            const csvContent = rows.map(r => r.join(",")).join("\r\n");
            const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            const cleanTitle = (targetQuiz.title || "Kuis").replace(/[^a-zA-Z0-9_-]/g, "_");
            link.href = url;
            link.download = `Export_Soal_${cleanTitle}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);

            Toast().fire({
                icon: "success",
                title: `Berhasil mengexport ${questionsToExport.length} soal kuis!`
            });
        } catch (err) {
            console.error("Export error:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal mengexport soal kuis"
            });
        }
    };

    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        processSelectedFile(file);
    };

    const handleDragEnter = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(true);
    };

    const handleDragOver = (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
        if (!isDragOver) {
            setIsDragOver(true);
        }
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.currentTarget && !e.currentTarget.contains(e.relatedTarget)) {
            setIsDragOver(false);
        }
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);

        const droppedFiles = e.dataTransfer?.files;
        if (droppedFiles && droppedFiles.length > 0) {
            processSelectedFile(droppedFiles[0]);
        } else if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
            const item = e.dataTransfer.items[0];
            if (item.kind === "file") {
                const file = item.getAsFile();
                if (file) {
                    processSelectedFile(file);
                }
            }
        }
    };

    const processSelectedFile = (file) => {
        if (!file) return;
        setImportFile(file);
        setImportError("");
        setParsedQuestions([]);

        if (file.size > 5 * 1024 * 1024) {
            setImportError("Ukuran file melebihi batas maksimal 5MB.");
            return;
        }

        const fileName = (file.name || "").toLowerCase();
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const content = event.target.result;
                if (fileName.endsWith(".json")) {
                    parseJSONContent(content);
                } else {
                    parseCSVContent(content);
                }
            } catch (err) {
                console.error("Error reading file:", err);
                setImportError("Gagal membaca file: " + err.message);
            }
        };
        reader.onerror = () => {
            setImportError("Gagal membaca file dari sistem lokal Anda.");
        };
        reader.readAsText(file, "UTF-8");
    };

    const parseCSVContent = (content) => {
        const rows = parseCSV(content);
        if (!rows || rows.length < 2) {
            setImportError("File CSV kosong atau tidak memiliki baris data soal.");
            return;
        }

        const headers = rows[0].map(h => (h || "").toLowerCase().trim());
        let questionIdx = -1;
        let moduleIdx = -1;
        let keyIdx = -1;
        let pointIdx = -1;

        const choiceLetters = ["A", "B", "C", "D", "E", "F", "G", "H"];
        const choiceIndices = {};
        choiceLetters.forEach(letter => {
            choiceIndices[letter] = -1;
        });

        headers.forEach((h, idx) => {
            if (h.includes("pertanyaan") || h.includes("soal") || h.includes("question") || h.includes("tanya")) {
                questionIdx = idx;
            } else if (h.includes("modul") || h.includes("module") || h.includes("variant") || h.includes("bab") || h.includes("materi")) {
                moduleIdx = idx;
            } else if (h.includes("kunci") || h.includes("jawaban benar") || h.includes("key") || h.includes("correct") || h.includes("answer")) {
                keyIdx = idx;
            } else if (h.includes("poin") || h.includes("bobot") || h.includes("point") || h.includes("score") || h.includes("nilai")) {
                pointIdx = idx;
            } else {
                choiceLetters.forEach(letter => {
                    const lLower = letter.toLowerCase();
                    if (
                        h === `pilihan ${lLower}` ||
                        h === `opsi ${lLower}` ||
                        h === `option ${lLower}` ||
                        h === `choice ${lLower}` ||
                        h === lLower ||
                        h === `pilihan_${lLower}` ||
                        h === `opsi_${lLower}`
                    ) {
                        choiceIndices[letter] = idx;
                    }
                });
            }
        });

        // Fallback column indexing jika header tidak spesifik
        if (questionIdx === -1) {
            if (rows[0].length >= 9) {
                questionIdx = 1; moduleIdx = 2;
                choiceIndices["A"] = 3; choiceIndices["B"] = 4; choiceIndices["C"] = 5; choiceIndices["D"] = 6; choiceIndices["E"] = 7;
                keyIdx = 8; pointIdx = 9;
            } else if (rows[0].length >= 8) {
                questionIdx = 1; choiceIndices["A"] = 2; choiceIndices["B"] = 3; choiceIndices["C"] = 4; choiceIndices["D"] = 5; choiceIndices["E"] = 6; keyIdx = 7;
            } else if (rows[0].length === 7) {
                questionIdx = 1; choiceIndices["A"] = 2; choiceIndices["B"] = 3; choiceIndices["C"] = 4; choiceIndices["D"] = 5; keyIdx = 6;
            } else if (rows[0].length >= 6) {
                questionIdx = 0; choiceIndices["A"] = 1; choiceIndices["B"] = 2; choiceIndices["C"] = 3; choiceIndices["D"] = 4; keyIdx = 5;
            } else {
                setImportError("Format kolom CSV tidak dikenali. Pastikan terdapat kolom Pertanyaan, Pilihan (minimal A-B), dan Kunci Jawaban.");
                return;
            }
        }

        if (keyIdx === -1 && rows[0].length > 0) {
            keyIdx = rows[0].length - 1;
        }

        const dataRows = rows.slice(1);
        const parsed = [];

        dataRows.forEach((row, rowIdx) => {
            if (!row || row.length === 0 || row.every(cell => !cell.trim())) return;

            const qText = (row[questionIdx] || "").trim();
            const rawKey = (row[keyIdx] || "").trim().toUpperCase();

            // Deteksi kunci jawaban
            let keyLetter = "";
            for (const letter of choiceLetters) {
                if (rawKey === letter || rawKey.startsWith(letter) || rawKey.endsWith(letter)) {
                    keyLetter = letter;
                    break;
                }
            }
            if (!keyLetter && /^[1-8]$/.test(rawKey)) {
                keyLetter = String.fromCharCode(64 + parseInt(rawKey, 10));
            }

            // Deteksi Modul Asal
            let moduleInfo = { variant_id: null, variant_title: "" };
            if (moduleIdx !== -1 && row[moduleIdx]) {
                moduleInfo = resolveModuleVariantId(row[moduleIdx]);
            }

            // Kumpulkan pilihan jawaban yang terisi
            const collectedChoices = [];
            choiceLetters.forEach((letter, lIdx) => {
                const cIdx = choiceIndices[letter];
                let text = "";
                if (cIdx !== -1 && row[cIdx] !== undefined) {
                    text = (row[cIdx] || "").trim();
                } else if (moduleIdx === -1 && questionIdx !== -1 && (questionIdx + 1 + lIdx) < row.length && (questionIdx + 1 + lIdx) !== keyIdx) {
                    // Fallback berurutan setelah pertanyaan
                    text = (row[questionIdx + 1 + lIdx] || "").trim();
                }

                if (text) {
                    collectedChoices.push({
                        letter,
                        choice_text: text,
                        is_correct: letter === keyLetter
                    });
                }
            });

            // Deteksi bobot poin
            let pointVal = 0;
            if (pointIdx !== -1 && row[pointIdx]) {
                pointVal = parseFloat(row[pointIdx]) || 0;
            }

            const validChoices = collectedChoices.map(c => ({
                ...c,
                point_weight: c.is_correct ? (pointVal || 0) : 0
            }));

            let isValid = true;
            let errorMsg = "";

            if (!qText) {
                isValid = false;
                errorMsg = "Teks pertanyaan kosong";
            } else if (validChoices.length < 2) {
                isValid = false;
                errorMsg = `Pilihan jawaban kurang dari 2 (terdeteksi ${validChoices.length})`;
            } else if (!validChoices.some(c => c.is_correct)) {
                isValid = false;
                errorMsg = `Kunci jawaban '${rawKey || "-"}' tidak cocok dengan pilihan jawaban yang ada`;
            }

            parsed.push({
                rowNumber: rowIdx + 1,
                question_text: qText,
                variant_id: moduleInfo.variant_id,
                variant_title: moduleInfo.variant_title,
                choices: validChoices,
                rawKey: keyLetter || rawKey || "-",
                point_weight: pointVal,
                isValid,
                errorMsg
            });
        });

        if (parsed.length === 0) {
            setImportError("Tidak ada baris pertanyaan yang valid di dalam file CSV.");
        } else {
            setParsedQuestions(parsed);
        }
    };

    const parseJSONContent = (content) => {
        let data;
        try {
            data = JSON.parse(content);
        } catch {
            setImportError("File JSON tidak valid atau struktur sintaks salah.");
            return;
        }

        const items = Array.isArray(data) ? data : (data.questions || []);
        if (!items || items.length === 0) {
            setImportError("Tidak ada daftar soal di dalam file JSON.");
            return;
        }

        const choiceLetters = ["A", "B", "C", "D", "E", "F", "G", "H"];

        const parsed = items.map((item, idx) => {
            const qText = (item.question_text || item.pertanyaan || item.question || "").trim();
            const rawModule = item.variant_id || item.variant || item.modul || item.module || item.bab || "";
            const moduleInfo = resolveModuleVariantId(rawModule);
            const rawPoint = parseFloat(item.point_weight || item.point || item.poin || item.bobot) || 0;

            let choices = [];

            if (Array.isArray(item.choices)) {
                choices = item.choices.map((c, cIdx) => ({
                    choice_text: (c.choice_text || c.text || "").trim(),
                    letter: String.fromCharCode(65 + cIdx),
                    is_correct: Boolean(c.is_correct),
                    point_weight: c.point_weight !== undefined ? parseFloat(c.point_weight) : (c.is_correct ? rawPoint : 0)
                }));
            } else {
                const rawKey = (item.kunci || item.correct_answer || item.answer || item.key || "").trim().toUpperCase();
                choiceLetters.forEach((letter) => {
                    const text = (item[`pilihan_${letter.toLowerCase()}`] || item[`opsi_${letter.toLowerCase()}`] || item[`choice_${letter.toLowerCase()}`] || item[letter] || item[letter.toLowerCase()] || "").trim();
                    if (text) {
                        const isCorr = rawKey.includes(letter) || rawKey === letter;
                        choices.push({
                            choice_text: text,
                            letter,
                            is_correct: isCorr,
                            point_weight: isCorr ? rawPoint : 0
                        });
                    }
                });
            }

            const validChoices = choices.filter(c => c.choice_text);
            let isValid = true;
            let errorMsg = "";

            if (!qText) {
                isValid = false;
                errorMsg = "Teks pertanyaan kosong";
            } else if (validChoices.length < 2) {
                isValid = false;
                errorMsg = `Pilihan jawaban kurang dari 2 (terdeteksi ${validChoices.length})`;
            } else if (!validChoices.some(c => c.is_correct)) {
                isValid = false;
                errorMsg = "Belum ada pilihan yang ditandai sebagai kunci jawaban";
            }

            return {
                rowNumber: idx + 1,
                question_text: qText,
                variant_id: moduleInfo.variant_id,
                variant_title: moduleInfo.variant_title,
                choices: validChoices,
                rawKey: validChoices.find(c => c.is_correct)?.letter || "-",
                point_weight: rawPoint,
                isValid,
                errorMsg
            };
        });

        setParsedQuestions(parsed);
    };

    const handleExecuteImport = async () => {
        const validQuestions = parsedQuestions.filter(q => q.isValid);
        if (validQuestions.length === 0) {
            Toast().fire({
                icon: "error",
                title: "Tidak ada soal valid untuk diimpor"
            });
            return;
        }

        try {
            setIsImporting(true);
            setImportProgress({ current: 0, total: validQuestions.length, percent: 0 });

            let targetQuizId = importTargetQuizId;

            // If target is "new", create quiz first
            if (targetQuizId === "new") {
                const quizTitle = importNewQuizTitle.trim() || `Kuis Hasil Import (${new Date().toLocaleDateString("id-ID")})`;
                const newQuizData = {
                    title: quizTitle,
                    description: `Kuis diimpor dari file ${importFile?.name || "eksternal"}`,
                    quiz_type: importNewQuizType,
                    presentation_mode: "ordered",
                    is_active: true,
                    course_id: course_id
                };
                const quizRes = await apiInstance.post("quiz/list-create/", newQuizData);
                targetQuizId = quizRes.data.quiz_id;
            }

            // Create each valid question & choices
            for (let i = 0; i < validQuestions.length; i++) {
                const q = validQuestions[i];

                // 1. Create question with variant_id (Modul Asal) if available
                const qRes = await apiInstance.post("quiz/question/list-create/", {
                    question_text: q.question_text,
                    variant_id: q.variant_id || null,
                    quiz_id: targetQuizId
                });
                const createdQuestion = qRes.data;

                // 2. Create choices with point_weight
                for (let cIdx = 0; cIdx < q.choices.length; cIdx++) {
                    const choice = q.choices[cIdx];
                    await apiInstance.post("quiz/choice/list-create/", {
                        question_id: createdQuestion.question_id,
                        choice_text: choice.choice_text,
                        is_correct: choice.is_correct,
                        point_weight: choice.point_weight !== undefined ? parseFloat(choice.point_weight) : 0,
                        order: cIdx + 1
                    });
                }

                // Update progress
                const current = i + 1;
                const percent = Math.round((current / validQuestions.length) * 100);
                setImportProgress({ current, total: validQuestions.length, percent });
            }

            Toast().fire({
                icon: "success",
                title: `Berhasil mengimpor ${validQuestions.length} soal kuis!`
            });

            // Refresh data
            await fetchQuizzes();
            await fetchCourseData();
            if (targetQuizId) {
                await fetchQuestions(targetQuizId);
                const updatedQuiz = quizzes.find(q => q.quiz_id === targetQuizId);
                if (updatedQuiz) setCurrentQuiz(updatedQuiz);
            }

            setShowImportModal(false);
            resetImportState();
        } catch (err) {
            console.error("Import execution failed:", err);
            Toast().fire({
                icon: "error",
                title: "Terjadi kesalahan saat mengimpor soal: " + (err.response?.data?.message || err.message)
            });
        } finally {
            setIsImporting(false);
        }
    };

    // Show full-page loading spinner on initial load
    if (loading && !course) {
        return (
            <>
                <BaseHeader />
                <section className="course-quiz-container course-quiz-page course-quiz-loading-section">
                    <div className="container course-quiz-loading-container">
                        <Header />
                        <div className="row">
                            <Sidebar />
                            <div className={`col-lg-9 col-md-8 col-12 ${isCollapsed ? "sidebar-collapsed-adapted" : ""} course-quiz-content-column`}>
                                <div className="text-center">
                                    <div className="spinner-border text-primary" role="status" style={{ width: "3rem", height: "3rem" }}>
                                        <span className="visually-hidden">Loading...</span>
                                    </div>
                                    <p className="mt-3 text-muted course-quiz-loading-text">Loading Quiz...</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
                <Footer />
            </>
        );
    }

    return (
        <>
            <BaseHeader />

            <section className="course-quiz-container course-quiz-page">
                <div className="container">
                    <Header />
                    <div className="row">
                        <Sidebar />
                        <div className={`col-lg-9 col-md-8 col-12 ${isCollapsed ? "sidebar-collapsed-adapted" : ""}`}>
                            {/* Workflow Stepper */}
                            <WorkflowStepper
                                currentStep={3}
                                courseId={param?.course_id}
                                courseData={course}
                            />

                            {/* Sleek Compact Quiz Header Card */}
                            <div className="quiz-header-card mb-3">
                                <div className="d-flex flex-column flex-md-row md-align-items-center justify-content-between gap-3">
                                    <div>
                                        <div className="d-flex align-items-center flex-wrap gap-2 mb-1">
                                            <span className="badge bg-teal-subtle text-teal border border-teal-subtle fw-semibold px-2 py-0" style={{ fontSize: "11px" }}>
                                                <i className="fas fa-question-circle me-1"></i> Manajemen Kuis
                                            </span>
                                            <span className="badge bg-light text-muted border px-2 py-0" style={{ fontSize: "11px" }}>
                                                ID: #{param?.course_id}
                                            </span>
                                            <span className={`badge px-2 py-0 ${course?.status === "Published" ? "bg-success text-white" : "bg-secondary text-white"}`} style={{ fontSize: "11px" }}>
                                                {course?.status === "Published" ? "Terbit" : "Draf"}
                                            </span>
                                        </div>
                                        <h4 className="quiz-header-title mb-1 text-dark fw-bold">
                                            {course?.title || "Manajemen Kuis Kursus"}
                                        </h4>
                                        <p className="quiz-header-desc text-muted mb-0 small">
                                            Kelola evaluasi materi, kuis kompetensi, dan instrumen asesmen pembelajaran.
                                        </p>
                                    </div>
                                    <div className="d-flex flex-column align-items-md-end gap-2 flex-shrink-0">
                                        {/* Baris Atas: Tombol Navigasi Kursus */}
                                        <div className="d-flex align-items-center gap-2 flex-wrap justify-content-md-end">
                                            <Link
                                                to={`/instructor/edit-course/${param?.course_id}/`}
                                                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2"
                                                title="Kembali ke Pengaturan Dasar Kursus"
                                            >
                                                <i className="fas fa-arrow-left"></i>
                                                <span>Detail Kursus</span>
                                            </Link>
                                            <Link
                                                to={`/instructor/edit-course/${param?.course_id}/curriculum/`}
                                                className="btn btn-outline-teal btn-sm d-inline-flex align-items-center gap-2"
                                                title="Kelola Kurikulum Kursus"
                                            >
                                                <i className="fas fa-list"></i>
                                                <span>Kurikulum</span>
                                            </Link>
                                            <Link
                                                to={`/instructor/edit-course/${param?.course_id}/gamification/`}
                                                className="btn btn-outline-teal btn-sm d-inline-flex align-items-center gap-2"
                                                title="Kelola Gamifikasi Kursus"
                                            >
                                                <i className="fas fa-gamepad"></i>
                                                <span>Gamifikasi</span>
                                            </Link>
                                            <Link
                                                to={`/instructor/preview-course/${param?.course_id}/`}
                                                target="_blank"
                                                className="btn btn-outline-teal btn-sm d-inline-flex align-items-center gap-2"
                                                title="Pratinjau Kursus"
                                            >
                                                <i className="fas fa-eye"></i>
                                                <span>Pratinjau</span>
                                            </Link>
                                        </div>

                                        {/* Baris Bawah: Action Buttons Kuis (Stick di Kanan) */}
                                        <div className="d-flex align-items-center gap-2 flex-wrap justify-content-md-end">
                                            <button
                                                type="button"
                                                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                                                onClick={handleExportTemplate}
                                                title="Unduh format template CSV untuk pengisian kuis & soal"
                                            >
                                                <i className="fas fa-download"></i>
                                                <span>Template CSV</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-outline-teal btn-sm d-inline-flex align-items-center gap-1"
                                                onClick={() => handleOpenImportModal()}
                                                title="Import Soal Kuis dari File CSV atau JSON"
                                            >
                                                <i className="fas fa-file-import"></i>
                                                <span>Import Kuis</span>
                                            </button>
                                            {activeTab === "overview" ? (
                                                <button
                                                    type="button"
                                                    className="btn btn-update-course btn-sm d-inline-flex align-items-center gap-2"
                                                    onClick={() => setShowQuizModal(true)}
                                                >
                                                    <i className="fas fa-plus"></i>
                                                    <span>Tambah Kuis Baru</span>
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    className="btn btn-update-course btn-sm d-inline-flex align-items-center gap-2"
                                                    onClick={handleOpenAddQuestion}
                                                >
                                                    <i className="fas fa-plus"></i>
                                                    <span>Tambah Soal</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Integrated KPI Strip */}
                                <div className="quiz-kpi-strip">
                                    <div className="quiz-kpi-pill">
                                        <div className="quiz-kpi-icon kpi-quizzes">
                                            <i className="fas fa-clipboard-list"></i>
                                        </div>
                                        <div>
                                            <div className="quiz-kpi-val">{quizzes.length}</div>
                                            <div className="quiz-kpi-lbl">Total Kuis</div>
                                        </div>
                                    </div>
                                    <div className="quiz-kpi-pill">
                                        <div className="quiz-kpi-icon kpi-questions">
                                            <i className="fas fa-question"></i>
                                        </div>
                                        <div>
                                            <div className="quiz-kpi-val">
                                                {quizzes.reduce((total, quiz) => total + (quiz.total_questions || 0), 0)}
                                            </div>
                                            <div className="quiz-kpi-lbl">Total Soal</div>
                                        </div>
                                    </div>
                                    <div className="quiz-kpi-pill">
                                        <div className="quiz-kpi-icon kpi-active">
                                            <i className="fas fa-check-circle"></i>
                                        </div>
                                        <div>
                                            <div className="quiz-kpi-val">
                                                {quizzes.filter(quiz => quiz.is_active).length}
                                            </div>
                                            <div className="quiz-kpi-lbl">Kuis Aktif</div>
                                        </div>
                                    </div>
                                    <div className="quiz-kpi-pill">
                                        <div className="quiz-kpi-icon kpi-inactive">
                                            <i className="fas fa-pause-circle"></i>
                                        </div>
                                        <div>
                                            <div className="quiz-kpi-val">
                                                {quizzes.filter(quiz => !quiz.is_active).length}
                                            </div>
                                            <div className="quiz-kpi-lbl">Tidak Aktif</div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Unified Navigation & Filter Toolbar */}
                            <div className="quiz-toolbar-card mb-3">
                                <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
                                    {/* Navigation Tabs */}
                                    <div className="quiz-segmented-tabs">
                                        <button
                                            type="button"
                                            className={`segmented-tab-btn ${activeTab === "overview" ? "active" : ""}`}
                                            onClick={() => setActiveTab("overview")}
                                        >
                                            <i className="fas fa-th-large me-2"></i>
                                            Ringkasan Kuis ({quizzes.length})
                                        </button>
                                        <button
                                            type="button"
                                            className={`segmented-tab-btn ${activeTab === "questions" ? "active" : ""}`}
                                            onClick={() => setActiveTab("questions")}
                                            disabled={!currentQuiz}
                                            title={!currentQuiz ? "Pilih salah satu kuis terlebih dahulu untuk mengelola soal" : currentQuiz.title}
                                        >
                                            <i className="fas fa-list-ol me-2"></i>
                                            {currentQuiz ? `Soal: ${currentQuiz.title}` : "Kelola Pertanyaan"}
                                        </button>
                                    </div>

                                    {/* Toolbar Controls Right */}
                                    {activeTab === "overview" ? (
                                        <div className="d-flex align-items-center gap-2 flex-wrap">
                                            <span className="text-muted small fw-medium d-none d-sm-inline">
                                                <i className="fas fa-filter me-1"></i>Filter:
                                            </span>
                                            <div className="quiz-type-filter-group">
                                                <button
                                                    type="button"
                                                    className={`quiz-filter-pill ${quizTypeFilter === "all" ? "active" : ""}`}
                                                    onClick={() => setQuizTypeFilter("all")}
                                                >
                                                    Semua ({quizzes.length})
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`quiz-filter-pill ${quizTypeFilter === "quiz" ? "active" : ""}`}
                                                    onClick={() => setQuizTypeFilter("quiz")}
                                                >
                                                    <i className="fas fa-clipboard-check me-1"></i>
                                                    Kuis ({quizzes.filter(q => (q.quiz_type || "quiz") === "quiz").length})
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`quiz-filter-pill ${quizTypeFilter === "pre_post_test" ? "active" : ""}`}
                                                    onClick={() => setQuizTypeFilter("pre_post_test")}
                                                >
                                                    <i className="fas fa-graduation-cap me-1"></i>
                                                    Pre/Post-test ({quizzes.filter(q => q.quiz_type === "pre_post_test").length})
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="d-flex align-items-center gap-2 flex-wrap">
                                            <button
                                                type="button"
                                                className="btn btn-light btn-sm border text-secondary d-inline-flex align-items-center gap-1"
                                                onClick={() => setActiveTab("overview")}
                                            >
                                                <i className="fas fa-arrow-left"></i>
                                                <span>Kembali ke Daftar Kuis</span>
                                            </button>
                                            {questions.length > 0 && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                                                    onClick={() => handleExportQuizQuestions(currentQuiz)}
                                                    title="Export seluruh soal kuis ini ke file CSV"
                                                >
                                                    <i className="fas fa-file-export text-teal"></i>
                                                    <span>Export Soal</span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                className="btn btn-outline-teal btn-sm d-inline-flex align-items-center gap-1"
                                                onClick={() => handleOpenImportModal(currentQuiz?.quiz_id)}
                                                title="Import soal langsung ke kuis ini"
                                            >
                                                <i className="fas fa-file-import"></i>
                                                <span>Import Soal</span>
                                            </button>
                                            <span className="badge bg-light text-dark border px-2 py-1 fw-semibold small">
                                                <i className="fas fa-question-circle text-teal me-1"></i>
                                                {questions.length} Soal
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Content Based on Active Tab */}
                            {activeTab === "overview" && (
                                <div className="quiz-overview-wrapper">
                                    {/* Quizzes List */}
                                    <div className="quizzes-grid">
                                        {quizzes.length === 0 ? (
                                            <div className="quiz-empty-card text-center py-5">
                                                <div className="empty-state">
                                                    <i className="fas fa-question-circle empty-icon"></i>
                                                    <h4>Belum Ada Kuis</h4>
                                                    <p className="text-muted">Buat kuis pertama Anda atau import langsung dari file soal</p>
                                                    <div className="d-flex justify-content-center gap-2 flex-wrap mt-3">
                                                        <button
                                                            className="btn btn-update-course"
                                                            onClick={() => setShowQuizModal(true)}
                                                        >
                                                            <i className="fas fa-plus me-2"></i>
                                                            Buat Kuis Baru
                                                        </button>
                                                        <button
                                                            className="btn btn-outline-teal btn-sm"
                                                            onClick={() => handleOpenImportModal()}
                                                        >
                                                            <i className="fas fa-file-import me-1"></i>
                                                            Import Kuis
                                                        </button>
                                                        <button
                                                            className="btn btn-outline-secondary btn-sm"
                                                            onClick={handleExportTemplate}
                                                        >
                                                            <i className="fas fa-download me-1"></i>
                                                            Unduh Template CSV
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : quizzes.filter(quiz => quizTypeFilter === "all" || (quiz.quiz_type || "quiz") === quizTypeFilter).length === 0 ? (
                                            <div className="quiz-empty-card text-center py-5">
                                                <div className="empty-state">
                                                    <i className="fas fa-filter empty-icon"></i>
                                                    <h4>Tidak Ada Kuis</h4>
                                                    <p className="text-muted">Tidak ditemukan kuis untuk kategori filter ini</p>
                                                    <button
                                                        className="btn btn-outline-secondary btn-sm mt-2"
                                                        onClick={() => setQuizTypeFilter("all")}
                                                    >
                                                        Tampilkan Semua Kuis
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            quizzes
                                                .filter(quiz => quizTypeFilter === "all" || (quiz.quiz_type || "quiz") === quizTypeFilter)
                                                .map((quiz) => (
                                                    <div key={quiz.quiz_id} className="quiz-card">
                                                        <div className="quiz-card-header">
                                                            <div className="quiz-status">
                                                                <span className={`status-badge ${quiz.is_active ? "active" : "inactive"}`}>
                                                                    <i className={`fas ${quiz.is_active ? "fa-check-circle" : "fa-pause-circle"}`}></i>
                                                                    {quiz.is_active ? "Aktif" : "Tidak Aktif"}
                                                                </span>
                                                            </div>
                                                            <div className="quiz-actions mb-0 pb-0">
                                                                <button
                                                                    className="btn-icon"
                                                                    onClick={() => handleEditQuiz(quiz)}
                                                                    title="Edit Kuis"
                                                                >
                                                                    <i className="fas fa-edit"></i>
                                                                </button>
                                                                <button
                                                                    className="btn-icon btn-danger"
                                                                    onClick={() => handleDeleteQuiz(quiz.quiz_id)}
                                                                    title="Hapus Kuis"
                                                                >
                                                                    <i className="fas fa-trash"></i>
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <div className="quiz-card-body mb-0">
                                                            <div className="quiz-badges-row mb-2 d-flex align-items-center gap-1 flex-wrap">
                                                                <span className={`badge-quiz-type ${quiz.quiz_type === "pre_post_test" ? "type-prepost" : "type-quiz"}`}>
                                                                    <i className={`fas ${quiz.quiz_type === "pre_post_test" ? "fa-graduation-cap" : "fa-clipboard-check"} me-1`}></i>
                                                                    {quiz.quiz_type === "pre_post_test" ? "Pre & Post-test" : "Kuis"}
                                                                </span>
                                                                <span className={`badge-quiz-mode ${quiz.scoring_mode === "weighted" ? "mode-weighted" : "mode-ordered"}`} title="Mode penilaian kuis">
                                                                    <i className={`fas ${quiz.scoring_mode === "weighted" ? "fa-balance-scale" : "fa-check-double"} me-1`}></i>
                                                                    {quiz.scoring_mode === "weighted" ? "Bobot Poin" : "Standar"}
                                                                </span>
                                                                <span className="badge-quiz-score" title="Nilai minimum kelulusan">
                                                                    <i className="fas fa-award me-1"></i>Min Skor {quiz.passing_score !== undefined ? formatScoreValue(quiz.passing_score) : 70}
                                                                </span>
                                                                <span className="badge-quiz-timer" title="Batas durasi waktu">
                                                                    <i className="fas fa-stopwatch me-1"></i>{quiz.duration_minutes ? `${quiz.duration_minutes} mnt` : "Tanpa Batas"}
                                                                </span>
                                                                <span
                                                                    className={`badge-quiz-mode ${quiz.presentation_mode === "random" ? "mode-random" : "mode-ordered"}`}
                                                                    title={quiz.presentation_mode === "random" ? "Pertanyaan disajikan secara acak untuk setiap peserta" : "Pertanyaan disajikan sesuai urutan"}
                                                                >
                                                                    <i className={`fas ${quiz.presentation_mode === "random" ? "fa-random" : "fa-sort-numeric-down"} me-1`}></i>
                                                                    {quiz.presentation_mode === "random" ? "Acak" : "Sesuai Urutan"}
                                                                </span>
                                                                {quiz.quiz_type === "pre_post_test" && quiz.blueprint_rules && quiz.blueprint_rules.length > 0 && (
                                                                    <span className="badge-quiz-blueprint" title="Kombinasi soal acak dari bank kuis modul">
                                                                        <i className="fas fa-random me-1"></i>Blueprint ({quiz.blueprint_rules.length} Bank Kuis)
                                                                    </span>
                                                                )}
                                                                {quiz.quiz_type === "quiz" && quiz.question_display_count > 0 && (
                                                                    <span className="badge-quiz-blueprint bg-teal-subtle text-teal border" title={`Diacak ${quiz.question_display_count} butir soal untuk setiap peserta`}>
                                                                        <i className="fas fa-dice me-1"></i>Acak {quiz.question_display_count} Soal
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <h4 className="quiz-title" title={quiz.title}>{quiz.title}</h4>
                                                            {quiz.description && (
                                                                <p className="quiz-description text-secondary" title={quiz.description}>{quiz.description}</p>
                                                            )}
                                                            <div className="quiz-stats d-flex flex-row align-items-center flex-wrap">
                                                                <div className="quiz-stat-pill stat-item d-inline-flex flex-row align-items-center">
                                                                    <i className="fas fa-question me-1" style={{ color: "#0f766e" }}></i>
                                                                    {quiz.question_display_count > 0 ? (
                                                                        <span className="quiz-stat-text fw-bold text-teal" title="Sistem Bank Soal Acak">{quiz.question_display_count} Tampil / {quiz.total_questions || 0} Bank</span>
                                                                    ) : (
                                                                        <span className="quiz-stat-text">{quiz.total_questions || 0} Pertanyaan</span>
                                                                    )}
                                                                </div>
                                                                <div className="quiz-stat-pill stat-item d-inline-flex flex-row align-items-center">
                                                                    <i className="fas fa-calendar text-success me-1"></i>
                                                                    <span className="quiz-stat-text">{new Date(quiz.date).toLocaleDateString()}</span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <div className="quiz-card-footer d-flex align-items-center gap-1">
                                                            <button
                                                                className="btn btn-primary btn-sm flex-grow-1 d-inline-flex align-items-center justify-content-center gap-1"
                                                                onClick={() => selectQuiz(quiz)}
                                                            >
                                                                <i className="fas fa-cog"></i>
                                                                <span>Kelola Pertanyaan</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn-icon"
                                                                onClick={() => handleExportQuizQuestions(quiz)}
                                                                title="Export Soal Kuis (CSV)"
                                                            >
                                                                <i className="fas fa-file-export text-teal"></i>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn-icon"
                                                                onClick={() => handleOpenImportModal(quiz.quiz_id)}
                                                                title="Import Soal ke Kuis Ini"
                                                            >
                                                                <i className="fas fa-file-import"></i>
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))
                                        )}
                                    </div>
                                </div>
                            )}

                            {activeTab === "questions" && currentQuiz && (
                                <div className="quiz-questions-section">
                                    {/* Questions Header */}
                                    <div className="quiz-questions-header mb-3">
                                        <div className="d-flex flex-column flex-md-row md-align-items-center justify-content-between gap-3">
                                            <div className="quiz-info">
                                                <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                                                    <h4 className="quiz-title mb-0 fw-bold text-dark">{currentQuiz.title}</h4>
                                                    <span className={`badge-quiz-type ${currentQuiz.quiz_type === "pre_post_test" ? "type-prepost" : "type-quiz"}`}>
                                                        <i className={`fas ${currentQuiz.quiz_type === "pre_post_test" ? "fa-graduation-cap" : "fa-clipboard-check"} me-1`}></i>
                                                        {currentQuiz.quiz_type === "pre_post_test" ? "Pre & Post-test" : "Kuis"}
                                                    </span>
                                                    <span className={`badge-quiz-mode ${currentQuiz.scoring_mode === "weighted" ? "mode-weighted" : "mode-ordered"}`} title="Mode penilaian kuis">
                                                        <i className={`fas ${currentQuiz.scoring_mode === "weighted" ? "fa-balance-scale" : "fa-check-double"} me-1`}></i>
                                                        {currentQuiz.scoring_mode === "weighted" ? "Bobot Poin" : "Standar"}
                                                    </span>
                                                    <span className="badge-quiz-score" title="Nilai minimum kelulusan">
                                                        <i className="fas fa-award me-1"></i>Min Skor {currentQuiz.passing_score !== undefined ? formatScoreValue(currentQuiz.passing_score) : 70}
                                                    </span>
                                                    <span className="badge-quiz-timer" title="Batas durasi waktu">
                                                        <i className="fas fa-stopwatch me-1"></i>{currentQuiz.duration_minutes ? `${currentQuiz.duration_minutes} mnt` : "Tanpa Batas"}
                                                    </span>
                                                    <span
                                                        className={`badge-quiz-mode ${currentQuiz.presentation_mode === "random" ? "mode-random" : "mode-ordered"}`}
                                                        title={currentQuiz.presentation_mode === "random" ? "Pertanyaan disajikan secara acak untuk setiap peserta" : "Pertanyaan disajikan sesuai urutan"}
                                                    >
                                                        <i className={`fas ${currentQuiz.presentation_mode === "random" ? "fa-random" : "fa-sort-numeric-down"} me-1`}></i>
                                                        {currentQuiz.presentation_mode === "random" ? "Acak" : "Sesuai Urutan"}
                                                    </span>
                                                    {currentQuiz.quiz_type === "pre_post_test" && currentQuiz.blueprint_rules && currentQuiz.blueprint_rules.length > 0 && (
                                                        <span className="badge-quiz-blueprint" title="Kombinasi soal acak dari bank kuis modul">
                                                            <i className="fas fa-random me-1"></i>Blueprint ({currentQuiz.blueprint_rules.length} Bank Kuis)
                                                        </span>
                                                    )}
                                                    {currentQuiz.quiz_type === "quiz" && currentQuiz.question_display_count > 0 && (
                                                        <span className="badge-quiz-blueprint bg-teal-subtle text-teal border" title="Sistem Bank Soal Acak">
                                                            <i className="fas fa-dice me-1"></i>Acak {currentQuiz.question_display_count} dari {questions.length} Soal Bank
                                                        </span>
                                                    )}
                                                    <span className={`status-badge ${currentQuiz.is_active ? "active" : "inactive"}`}>
                                                        <i className={`fas ${currentQuiz.is_active ? "fa-check-circle" : "fa-pause-circle"} me-1`}></i>
                                                        {currentQuiz.is_active ? "Aktif" : "Tidak Aktif"}
                                                    </span>
                                                </div>
                                                <p className="quiz-description text-muted small mb-0">{currentQuiz.description || "Kelola pertanyaan kuis untuk kursus ini"}</p>
                                            </div>
                                            <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                                {currentQuiz.quiz_type === "quiz" && currentQuiz.question_display_count > 0 ? (
                                                    <span className="badge bg-teal-subtle text-teal border border-teal-subtle px-2 py-1 fw-semibold small" title="Peserta mengerjakan sejumlah soal acak ini">
                                                        <i className="fas fa-random me-1"></i>
                                                        Tampil {currentQuiz.question_display_count} / Total {questions.length} Bank Soal
                                                    </span>
                                                ) : (
                                                    <span className="badge bg-teal-subtle text-teal border border-teal-subtle px-2 py-1 fw-semibold small">
                                                        <i className="fas fa-list-ol me-1"></i>
                                                        Total {questions.length} Pertanyaan
                                                    </span>
                                                )}
                                                {!isAddingQuestion && !editingQuestion && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-update-course btn-sm d-inline-flex align-items-center gap-2"
                                                        onClick={handleOpenAddQuestion}
                                                    >
                                                        <i className="fas fa-plus"></i>
                                                        <span>Tambah Pertanyaan</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Questions List */}
                                    <div className="questions-list">
                                        {questions.length === 0 && !isAddingQuestion ? (
                                            <div className="quiz-empty-card text-center py-5">
                                                <div className="empty-state">
                                                    <i className="fas fa-question empty-icon"></i>
                                                    <h4>Belum Ada Pertanyaan</h4>
                                                    <p className="text-muted">Tambahkan pertanyaan secara manual atau import dari file CSV/JSON</p>
                                                    <div className="d-flex justify-content-center gap-2 flex-wrap mt-3">
                                                        <button
                                                            className="btn btn-update-course"
                                                            onClick={handleOpenAddQuestion}
                                                        >
                                                            <i className="fas fa-plus me-2"></i>
                                                            Tambah Pertanyaan
                                                        </button>
                                                        <button
                                                            className="btn btn-outline-teal btn-sm"
                                                            onClick={() => handleOpenImportModal(currentQuiz?.quiz_id)}
                                                        >
                                                            <i className="fas fa-file-import me-1"></i>
                                                            Import Soal
                                                        </button>
                                                        <button
                                                            className="btn btn-outline-secondary btn-sm"
                                                            onClick={handleExportTemplate}
                                                        >
                                                            <i className="fas fa-download me-1"></i>
                                                            Unduh Template CSV
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <DndContext
                                                    sensors={sensors}
                                                    collisionDetection={closestCenter}
                                                    onDragEnd={handleDragEnd}
                                                >
                                                    <SortableContext
                                                        items={questions.map((q) => q.question_id)}
                                                        strategy={verticalListSortingStrategy}
                                                    >
                                                        {questions.map((question, index) => (
                                                            <SortableQuestionCard
                                                                key={question.question_id}
                                                                question={question}
                                                                index={index}
                                                                totalQuestions={questions.length}
                                                                isThisEditing={editingQuestion?.question_id === question.question_id}
                                                                isReordering={isReordering}
                                                                moveQuestionUp={moveQuestionUp}
                                                                moveQuestionDown={moveQuestionDown}
                                                                handleEditQuestion={handleEditQuestion}
                                                                handleDeleteQuestion={handleDeleteQuestion}
                                                                handleCancelQuestionForm={handleCancelQuestionForm}
                                                                handleCreateQuestion={handleCreateQuestion}
                                                                questionForm={questionForm}
                                                                setQuestionForm={setQuestionForm}
                                                                handleChoiceChange={handleChoiceChange}
                                                                handleAddChoice={handleAddChoice}
                                                                handleRemoveChoice={handleRemoveChoice}
                                                                handleSetChoiceCount={handleSetChoiceCount}
                                                                isSubmitting={isSubmitting}
                                                                currentQuiz={currentQuiz}
                                                                course={course}
                                                            />
                                                        ))}
                                                    </SortableContext>
                                                </DndContext>

                                                {/* Inline Add Question Form */}
                                                {isAddingQuestion && (
                                                    <div id="new-question-inline-form" className="question-card question-form-card adding mb-0">
                                                        <div className="question-form-header">
                                                            <div className="d-flex align-items-center gap-3">
                                                                <div className="question-number">
                                                                    <span>Q{questions.length + 1}</span>
                                                                </div>
                                                                <div>
                                                                    <h5 className="mb-0 fw-bold text-dark">
                                                                        Tambah Pertanyaan #{questions.length + 1}
                                                                    </h5>
                                                                    {questionsAdded > 0 ? (
                                                                        <small className="text-success fw-medium">
                                                                            <i className="fas fa-check-circle me-1"></i>
                                                                            {questionsAdded} pertanyaan berhasil ditambahkan dalam sesi ini
                                                                        </small>
                                                                    ) : (
                                                                        <small className="text-muted">
                                                                            Tuliskan teks pertanyaan, modul asal, dan tentukan jawaban
                                                                        </small>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                className="btn-icon"
                                                                onClick={handleCancelQuestionForm}
                                                                title="Batalkan Tambah"
                                                            >
                                                                <i className="fas fa-times"></i>
                                                            </button>
                                                        </div>

                                                        <form onSubmit={handleCreateQuestion}>
                                                            <div className="question-form-body">
                                                                <div className="row g-2 mb-3">
                                                                    <div className="col-12 col-md-7">
                                                                        <label className="form-label">Teks Pertanyaan *</label>
                                                                        <textarea
                                                                            id="new-question-textarea"
                                                                            className="form-control"
                                                                            rows="3"
                                                                            value={questionForm.question_text}
                                                                            onChange={(e) => setQuestionForm({ ...questionForm, question_text: e.target.value })}
                                                                            placeholder="Masukkan pertanyaan kuis Anda di sini..."
                                                                            required
                                                                        />
                                                                    </div>
                                                                    <div className="col-12 col-md-5">
                                                                        <label className="form-label">
                                                                            <i className="fas fa-layer-group me-1 text-teal"></i>Modul Materi Asal (Opsional)
                                                                        </label>
                                                                        <select
                                                                            className="form-select form-select-sm"
                                                                            value={questionForm.variant_id || ""}
                                                                            onChange={(e) => setQuestionForm({ ...questionForm, variant_id: e.target.value })}
                                                                        >
                                                                            <option value="">-- Tanpa Modul Spesifik --</option>
                                                                            {course?.curriculum?.map((mod, mIdx) => (
                                                                                <option key={mod.variant_id || mod.id || mIdx} value={mod.variant_id || mod.id}>
                                                                                    Modul {mIdx + 1}: {mod.title}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                        <small className="text-muted d-block mt-1" style={{ fontSize: "0.74rem" }}>
                                                                            Digunakan oleh Pre/Post-Test untuk mengundi soal per modul materi.
                                                                        </small>
                                                                    </div>
                                                                </div>

                                                                <div className="form-group mb-0">
                                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                                        <div className="d-flex align-items-center gap-2">
                                                                            <label className="form-label mb-0 fw-semibold">Pilihan Jawaban *</label>
                                                                            <span className="badge bg-light text-muted border px-2 py-1" style={{ fontSize: "0.72rem" }}>
                                                                                {questionForm.choices.length} Pilihan (A - {String.fromCharCode(64 + questionForm.choices.length)})
                                                                            </span>
                                                                        </div>
                                                                        <div className="d-flex align-items-center gap-1">
                                                                            <span className="text-muted small me-1" style={{ fontSize: "0.74rem" }}>Preset:</span>
                                                                            <button
                                                                                type="button"
                                                                                className={`btn btn-xs ${questionForm.choices.length === 2 ? 'btn-teal text-white' : 'btn-outline-secondary'}`}
                                                                                style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem" }}
                                                                                onClick={() => handleSetChoiceCount(2)}
                                                                                title="Ubah menjadi 2 Pilihan (A - B / Benar-Salah)"
                                                                            >
                                                                                2 Opsi (A-B)
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className={`btn btn-xs ${questionForm.choices.length === 4 ? 'btn-teal text-white' : 'btn-outline-secondary'}`}
                                                                                style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem" }}
                                                                                onClick={() => handleSetChoiceCount(4)}
                                                                                title="Ubah menjadi 4 Pilihan (A - D)"
                                                                            >
                                                                                4 Opsi (A-D)
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className={`btn btn-xs ${questionForm.choices.length === 5 ? 'btn-teal text-white' : 'btn-outline-secondary'}`}
                                                                                style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem" }}
                                                                                onClick={() => handleSetChoiceCount(5)}
                                                                                title="Ubah menjadi 5 Pilihan (A - E)"
                                                                            >
                                                                                5 Opsi (A-E)
                                                                            </button>
                                                                        </div>
                                                                    </div>

                                                                    <div className="choices-form-list">
                                                                        {questionForm.choices.map((choice, cIndex) => (
                                                                            <div
                                                                                key={cIndex}
                                                                                className={`choice-input-group ${choice.is_correct ? "is-selected-correct" : ""}`}
                                                                                onClick={(e) => {
                                                                                    if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
                                                                                        handleChoiceChange(cIndex, "is_correct", true);
                                                                                    }
                                                                                }}
                                                                            >
                                                                                <div className="choice-selector">
                                                                                    <input
                                                                                        type="radio"
                                                                                        id={`new-choice-${cIndex}`}
                                                                                        name="correct_answer_new"
                                                                                        checked={choice.is_correct}
                                                                                        onChange={(e) => handleChoiceChange(cIndex, "is_correct", e.target.checked)}
                                                                                    />
                                                                                    <label
                                                                                        htmlFor={`new-choice-${cIndex}`}
                                                                                        className="choice-letter"
                                                                                    >
                                                                                        {String.fromCharCode(65 + cIndex)}.
                                                                                    </label>
                                                                                </div>
                                                                                <input
                                                                                    type="text"
                                                                                    className="form-control choice-input"
                                                                                    value={choice.choice_text}
                                                                                    onChange={(e) => handleChoiceChange(cIndex, "choice_text", e.target.value)}
                                                                                    placeholder={`Pilihan ${String.fromCharCode(65 + cIndex)}`}
                                                                                    onClick={(e) => e.stopPropagation()}
                                                                                />
                                                                                {currentQuiz?.scoring_mode === "weighted" && (
                                                                                    <div className="d-flex align-items-center gap-1 ms-2" onClick={(e) => e.stopPropagation()}>
                                                                                        <span className="text-muted fw-semibold" style={{ fontSize: "0.72rem", whiteSpace: "nowrap" }}>Poin:</span>
                                                                                        <input
                                                                                            type="number"
                                                                                            step="0.01"
                                                                                            min="0"
                                                                                            className="form-control form-control-sm text-center"
                                                                                            style={{ width: "72px", fontWeight: "700" }}
                                                                                            value={choice.point_weight !== undefined ? choice.point_weight : 0}
                                                                                            onChange={(e) => handleChoiceChange(cIndex, "point_weight", e.target.value)}
                                                                                            placeholder="0"
                                                                                            title="Bobot poin jika peserta memilih jawaban ini"
                                                                                        />
                                                                                    </div>
                                                                                )}
                                                                                {choice.is_correct && (
                                                                                    <span className="badge bg-success-subtle text-success ms-2 px-2 py-1 correct-pill">
                                                                                        <i className="fas fa-check me-1"></i>Kunci Jawaban
                                                                                    </span>
                                                                                )}
                                                                                {questionForm.choices.length > 2 && (
                                                                                    <button
                                                                                        type="button"
                                                                                        className="btn btn-remove-choice ms-1"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            handleRemoveChoice(cIndex);
                                                                                        }}
                                                                                        title={`Hapus Pilihan ${String.fromCharCode(65 + cIndex)}`}
                                                                                    >
                                                                                        <i className="fas fa-trash-alt"></i>
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                        ))}
                                                                    </div>

                                                                    {/* Tombol Tambah Pilihan Jawaban */}
                                                                    <div className="d-flex flex-wrap justify-content-between align-items-center mt-2 pt-1 gap-2">
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-sm btn-outline-teal d-inline-flex align-items-center gap-1 px-3 py-1"
                                                                            onClick={handleAddChoice}
                                                                            disabled={questionForm.choices.length >= 8}
                                                                            style={{ fontSize: "0.8rem", borderRadius: "6px" }}
                                                                        >
                                                                            <i className="fas fa-plus"></i>
                                                                            <span>Tambah Pilihan Jawaban ({String.fromCharCode(65 + questionForm.choices.length)})</span>
                                                                        </button>
                                                                        <span className="text-muted" style={{ fontSize: "0.74rem" }}>
                                                                            <i className="fas fa-info-circle me-1"></i>
                                                                            Tandai radio bulat pada pilihan yang merupakan kunci jawaban (Maks. 8 pilihan)
                                                                        </span>
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            <div className="question-form-footer">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-secondary"
                                                                    onClick={handleCancelQuestionForm}
                                                                    disabled={isSubmitting}
                                                                >
                                                                    Batalkan
                                                                </button>
                                                                <div className="d-flex gap-2">
                                                                    <button
                                                                        type="submit"
                                                                        className="btn btn-success"
                                                                        disabled={isSubmitting}
                                                                        onClick={() => setIsContinuousAdd(true)}
                                                                    >
                                                                        {isSubmitting && isContinuousAdd && <span className="spinner-border spinner-border-sm me-2"></span>}
                                                                        <i className="fas fa-plus me-2"></i>
                                                                        Simpan & Tambah Lagi
                                                                    </button>
                                                                    <button
                                                                        type="submit"
                                                                        className="btn btn-update-course"
                                                                        disabled={isSubmitting}
                                                                        onClick={() => setIsContinuousAdd(false)}
                                                                    >
                                                                        {isSubmitting && !isContinuousAdd && <span className="spinner-border spinner-border-sm me-2"></span>}
                                                                        <i className="fas fa-check me-2"></i>
                                                                        Simpan Pertanyaan
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </form>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>

                                    {/* Action Bar at Bottom of Questions */}
                                    {!isAddingQuestion && !editingQuestion && questions.length > 0 && (
                                        <div className="d-flex justify-content-end align-items-center mt-4 pt-2">
                                            <button
                                                className="btn btn-update-course"
                                                onClick={handleOpenAddQuestion}
                                            >
                                                <i className="fas fa-plus me-2"></i>
                                                Tambah Pertanyaan
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Quiz Modal */}
                            {showQuizModal && typeof document !== "undefined" && createPortal(
                                <div className="quiz-modal-overlay">
                                    <div className={`quiz-modal ${quizForm.quiz_type === "pre_post_test" ? "quiz-modal-large" : ""}`}>
                                        <div className="quiz-modal-header">
                                            <div className="d-flex align-items-center gap-2">
                                                <div className="quiz-modal-icon-badge">
                                                    <i className={`fas ${quizForm.quiz_type === "pre_post_test" ? "fa-graduation-cap" : "fa-clipboard-check"}`}></i>
                                                </div>
                                                <div>
                                                    <div className="quiz-modal-title">
                                                        {editingQuiz ? `Edit Kuis: ${quizForm.title || "Kuis"}` : "Buat Kuis Baru"}
                                                    </div>
                                                    <span className="quiz-modal-subtitle">
                                                        Platform E-Learning Setjen DPD RI &bull; Pengaturan Parameter Kuis
                                                    </span>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                className="quiz-modal-close-btn"
                                                onClick={() => {
                                                    setShowQuizModal(false);
                                                    resetQuizForm();
                                                }}
                                                title="Tutup Modal"
                                            >
                                                <i className="fas fa-times"></i>
                                            </button>
                                        </div>
                                        <form onSubmit={handleCreateQuiz}>
                                            <div className="quiz-modal-body">
                                                {/* Baris 1: Judul Kuis & Tipe Kuis */}
                                                <div className="row g-2 mb-2">
                                                    <div className="col-12 col-md-7">
                                                        <label className="quiz-compact-label">
                                                            <i className="fas fa-heading text-teal me-1"></i>Judul Kuis *
                                                        </label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            value={quizForm.title}
                                                            onChange={(e) => setQuizForm({ ...quizForm, title: e.target.value })}
                                                            placeholder="Contoh: Kuis Pemahaman Modul 1"
                                                            required
                                                        />
                                                    </div>
                                                    <div className="col-12 col-md-5">
                                                        <label className="quiz-compact-label">
                                                            <i className="fas fa-tag text-teal me-1"></i>Tipe Kuis *
                                                        </label>
                                                        <div className="quiz-segmented-control">
                                                            <button
                                                                type="button"
                                                                className={`quiz-segment-btn ${quizForm.quiz_type === "quiz" ? "active" : ""}`}
                                                                onClick={() => setQuizForm({ ...quizForm, quiz_type: "quiz" })}
                                                            >
                                                                <i className="fas fa-clipboard-check me-1"></i>Kuis Modul
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className={`quiz-segment-btn ${quizForm.quiz_type === "pre_post_test" ? "active" : ""}`}
                                                                onClick={() => setQuizForm({ ...quizForm, quiz_type: "pre_post_test" })}
                                                            >
                                                                <i className="fas fa-graduation-cap me-1"></i>Pre/Post-test
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Baris 2: Petunjuk & Deskripsi Kuis (Cerdas & Layar Luas) */}
                                                <div className="mb-2">
                                                    <QuizDescriptionEditor
                                                        value={quizForm.description}
                                                        onChange={(val) => setQuizForm({ ...quizForm, description: val })}
                                                        quizTitle={quizForm.title || "Kuis"}
                                                    />
                                                </div>

                                                {/* Baris 3: Mode Penilaian & Penyajian Pertanyaan */}
                                                <div className="row g-2 mb-2">
                                                    <div className="col-12 col-md-6">
                                                        <label className="quiz-compact-label">
                                                            <i className="fas fa-sliders-h text-teal me-1"></i>Mode Penilaian *
                                                        </label>
                                                        <div className="quiz-segmented-control">
                                                            <button
                                                                type="button"
                                                                className={`quiz-segment-btn ${quizForm.scoring_mode === "standard" ? "active" : ""}`}
                                                                onClick={() => setQuizForm({ ...quizForm, scoring_mode: "standard" })}
                                                                title="1 jawaban benar per soal, skor proporsional terhadap total pertanyaan"
                                                            >
                                                                <i className="fas fa-check-double me-1"></i>Standar (Benar)
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className={`quiz-segment-btn ${quizForm.scoring_mode === "weighted" ? "active" : ""}`}
                                                                onClick={() => setQuizForm({ ...quizForm, scoring_mode: "weighted" })}
                                                                title="Tiap pilihan memiliki bobot poin tersendiri"
                                                            >
                                                                <i className="fas fa-balance-scale me-1"></i>Bobot Poin
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="col-12 col-md-6">
                                                        <label className="quiz-compact-label">
                                                            <i className="fas fa-sort-numeric-down text-teal me-1"></i>Penyajian Soal *
                                                        </label>
                                                        <div className="quiz-segmented-control">
                                                            <button
                                                                type="button"
                                                                className={`quiz-segment-btn ${quizForm.presentation_mode === "ordered" ? "active" : ""}`}
                                                                onClick={() => setQuizForm({ ...quizForm, presentation_mode: "ordered" })}
                                                                title="Soal disajikan berurutan nomor 1, 2, 3..."
                                                            >
                                                                <i className="fas fa-sort-numeric-down me-1"></i>Sesuai Urutan
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className={`quiz-segment-btn ${quizForm.presentation_mode === "random" ? "active" : ""}`}
                                                                onClick={() => setQuizForm({ ...quizForm, presentation_mode: "random" })}
                                                                title="Urutan soal diacak untuk setiap peserta"
                                                            >
                                                                <i className="fas fa-random me-1"></i>Acak Urutan
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Baris 4: Parameter Kelulusan, Durasi, Pilihan Default, & Status Aktif */}
                                                <div className="row g-2 mb-2 align-items-end">
                                                    <div className="col-6 col-md-3">
                                                        <label className="quiz-compact-label">
                                                            <i className="fas fa-award text-amber-500 me-1"></i>Skor Min. Lulus *
                                                        </label>
                                                        <div className="input-group input-group-sm">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                max="100"
                                                                className="form-control form-control-sm text-center fw-bold"
                                                                value={quizForm.passing_score !== undefined ? quizForm.passing_score : 70}
                                                                onChange={(e) => setQuizForm({ ...quizForm, passing_score: e.target.value })}
                                                                placeholder="Contoh: 70.01"
                                                                required
                                                            />
                                                            <span className="input-group-text bg-light text-muted fw-semibold" style={{ fontSize: "0.75rem" }}>Skor</span>
                                                        </div>
                                                        <small className="text-muted d-block mt-0.5" style={{ fontSize: "0.68rem", lineHeight: "1.1" }}>
                                                            Contoh: 70.01 (tanpa tanda %)
                                                        </small>
                                                    </div>
                                                    <div className="col-6 col-md-3">
                                                        <label className="quiz-compact-label">
                                                            <i className="fas fa-stopwatch text-teal me-1"></i>Durasi Waktu *
                                                        </label>
                                                        <div className="input-group input-group-sm">
                                                            <input
                                                                type="number"
                                                                step="1"
                                                                min="0"
                                                                className="form-control form-control-sm text-center fw-bold"
                                                                value={quizForm.duration_minutes !== undefined ? quizForm.duration_minutes : 15}
                                                                onChange={(e) => setQuizForm({ ...quizForm, duration_minutes: parseInt(e.target.value) || 0 })}
                                                                placeholder="15"
                                                                required
                                                            />
                                                            <span className="input-group-text bg-light text-muted fw-semibold" style={{ fontSize: "0.75rem" }}>Menit</span>
                                                        </div>
                                                        <small className="text-muted d-block mt-0.5" style={{ fontSize: "0.68rem", lineHeight: "1.1" }}>
                                                            0 = Tanpa batas waktu
                                                        </small>
                                                    </div>
                                                    <div className="col-6 col-md-3">
                                                        <label className="quiz-compact-label">
                                                            <i className="fas fa-list-ol text-teal me-1"></i>Pilihan Default *
                                                        </label>
                                                        <select
                                                            className="form-select form-select-sm fw-bold"
                                                            value={quizForm.default_choice_count || 4}
                                                            onChange={(e) => setQuizForm({ ...quizForm, default_choice_count: parseInt(e.target.value) || 4 })}
                                                            title="Jumlah pilihan jawaban default saat membuat pertanyaan baru"
                                                        >
                                                            <option value={2}>2 Opsi (A - B)</option>
                                                            <option value={3}>3 Opsi (A - C)</option>
                                                            <option value={4}>4 Opsi (A - D)</option>
                                                            <option value={5}>5 Opsi (A - E)</option>
                                                            <option value={6}>6 Opsi (A - F)</option>
                                                            <option value={7}>7 Opsi (A - G)</option>
                                                            <option value={8}>8 Opsi (A - H)</option>
                                                        </select>
                                                        <small className="text-muted d-block mt-0.5" style={{ fontSize: "0.68rem", lineHeight: "1.1" }}>
                                                            Opsi default form soal
                                                        </small>
                                                    </div>
                                                    <div className="col-6 col-md-3">
                                                        <div
                                                            className={`quiz-status-toggle-card ${quizForm.is_active ? "is-active" : "is-inactive"}`}
                                                            onClick={() => setQuizForm({ ...quizForm, is_active: !quizForm.is_active })}
                                                            role="button"
                                                            title="Klik untuk mengubah status aktif kuis"
                                                        >
                                                            <div className="d-flex align-items-center gap-2">
                                                                <div className={`status-dot ${quizForm.is_active ? "bg-success" : "bg-secondary"}`}></div>
                                                                <div className="flex-grow-1">
                                                                    <div className="fw-bold" style={{ fontSize: "0.78rem", lineHeight: 1.2 }}>
                                                                        {quizForm.is_active ? "Kuis Aktif" : "Kuis Nonaktif"}
                                                                    </div>
                                                                    <small className="text-muted" style={{ fontSize: "0.68rem" }}>
                                                                        {quizForm.is_active ? "Terlihat peserta" : "Disembunyikan"}
                                                                    </small>
                                                                </div>
                                                                <i className={`fas ${quizForm.is_active ? "fa-toggle-on text-success" : "fa-toggle-off text-muted"} fs-5`}></i>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Baris 5: Fitur Kondisional (Bank Soal Kuis Modul) */}
                                                {quizForm.quiz_type === "quiz" && (
                                                    <div className="bank-soal-compact-box p-2 mb-2 border rounded">
                                                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-1">
                                                            <div className="d-flex align-items-center gap-1">
                                                                <span className="badge bg-teal text-white px-2 py-0.5" style={{ fontSize: "0.7rem" }}>
                                                                    <i className="fas fa-database me-1"></i>Bank Soal
                                                                </span>
                                                                <strong className="text-dark" style={{ fontSize: "0.8rem" }}>Mekanisme Acak Soal Modul</strong>
                                                            </div>
                                                            {editingQuiz && (
                                                                <span className="badge bg-light text-dark border px-2 py-0.5" style={{ fontSize: "0.72rem" }}>
                                                                    Total Bank: <strong>{editingQuiz.total_questions || questions.length || 0} Soal</strong>
                                                                </span>
                                                            )}
                                                        </div>

                                                        <div className="row g-2 align-items-center">
                                                            <div className="col-12 col-md-6">
                                                                <div className="d-flex align-items-center gap-2">
                                                                    <span className="text-muted" style={{ fontSize: "0.75rem", whiteSpace: "nowrap" }}>
                                                                        Tampilkan Acak:
                                                                    </span>
                                                                    <div className="input-group input-group-sm" style={{ width: "130px" }}>
                                                                        <input
                                                                            type="number"
                                                                            min="0"
                                                                            className="form-control form-control-sm text-center fw-bold"
                                                                            value={quizForm.question_display_count || 0}
                                                                            onChange={(e) => {
                                                                                const val = parseInt(e.target.value) || 0;
                                                                                setQuizForm({ ...quizForm, question_display_count: Math.max(0, val) });
                                                                            }}
                                                                            placeholder="0"
                                                                        />
                                                                        <span className="input-group-text" style={{ fontSize: "0.72rem" }}>Soal</span>
                                                                    </div>
                                                                </div>
                                                                <small className="text-muted d-block mt-0.5" style={{ fontSize: "0.68rem" }}>
                                                                    * Masukkan <strong>0</strong> jika ingin menampilkan seluruh bank soal.
                                                                </small>
                                                            </div>
                                                            <div className="col-12 col-md-6">
                                                                <div className={`p-1.5 px-2 rounded border ${parseInt(quizForm.question_display_count || 0) > 0 ? "bg-teal-subtle text-teal border-teal-subtle" : "bg-white text-muted"}`} style={{ fontSize: "0.74rem" }}>
                                                                    {parseInt(quizForm.question_display_count || 0) > 0 ? (
                                                                        <span>
                                                                            <i className="fas fa-dice text-teal me-1"></i>
                                                                            Peserta disajikan <strong>{quizForm.question_display_count} butir soal acak</strong> per attempt.
                                                                            {editingQuiz && (editingQuiz.total_questions || questions.length || 0) > 0 && parseInt(quizForm.question_display_count || 0) > (editingQuiz.total_questions || questions.length || 0) && (
                                                                                <span className="text-danger fw-bold ms-1">
                                                                                    (Melebihi total {editingQuiz.total_questions || questions.length || 0} soal!)
                                                                                </span>
                                                                            )}
                                                                        </span>
                                                                    ) : (
                                                                        <span>
                                                                            <i className="fas fa-layer-group me-1"></i>
                                                                            <strong>Mode Penuh:</strong> Seluruh soal di kuis ini akan disajikan tanpa acakan sampel.
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Baris 5: Fitur Kondisional (Blueprint Pre/Post-Test) */}
                                                {quizForm.quiz_type === "pre_post_test" && (
                                                    <div className="blueprint-compact-box p-2 mb-2 border rounded">
                                                        <div className="d-flex justify-content-between align-items-center mb-1 flex-wrap gap-2">
                                                            <div className="d-flex align-items-center gap-1">
                                                                <span className="badge bg-primary text-white px-2 py-0.5" style={{ fontSize: "0.7rem" }}>
                                                                    <i className="fas fa-random me-1"></i>Blueprint Pre/Post-Test
                                                                </span>
                                                                <strong className="text-dark" style={{ fontSize: "0.8rem" }}>Kombinasi Soal dari Bank Kuis Modul</strong>
                                                            </div>
                                                            <div className="d-flex gap-1">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-xs btn-outline-teal px-2 py-0.5"
                                                                    style={{ fontSize: "0.72rem" }}
                                                                    onClick={autoGenerateBlueprint}
                                                                    title="Generate otomatis sebaran nomor dari seluruh bank kuis modul yang ada"
                                                                >
                                                                    <i className="fas fa-magic me-1"></i>Auto Blueprint
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-xs btn-primary px-2 py-0.5"
                                                                    style={{ fontSize: "0.72rem" }}
                                                                    onClick={addBlueprintRule}
                                                                >
                                                                    <i className="fas fa-plus me-1"></i>Tambah Slot
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <small className="text-muted d-block mb-1.5" style={{ fontSize: "0.71rem", lineHeight: "1.25" }}>
                                                            Tentukan nomor urut soal dan pilih <strong>Bank Soal Kuis Asal</strong>. Misalnya Soal 1-2 diacak dari Kuis Modul 1, Soal 3-4 diacak dari Kuis Modul 2, dst.
                                                        </small>

                                                        {(!quizForm.blueprint_rules || quizForm.blueprint_rules.length === 0) ? (
                                                            <div className="text-center py-2 px-3 border border-dashed rounded bg-white">
                                                                <p className="text-muted mb-1" style={{ fontSize: "0.76rem" }}>
                                                                    Belum ada aturan bank kuis. Klik <strong>Auto Blueprint</strong> untuk memetakan nomor soal secara otomatis dari bank kuis modul yang tersedia.
                                                                </p>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-xs btn-outline-primary py-0.5 px-2"
                                                                    style={{ fontSize: "0.72rem" }}
                                                                    onClick={autoGenerateBlueprint}
                                                                >
                                                                    <i className="fas fa-magic me-1"></i>Generate Otomatis dari Bank Kuis
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <div className="blueprint-rules-compact-list d-flex flex-column gap-1 mt-1">
                                                                {quizForm.blueprint_rules.map((rule, rIdx) => (
                                                                    <div key={rule.rule_id || rIdx} className="blueprint-rule-compact-row p-1.5 px-2 border rounded bg-white d-flex align-items-center gap-2 flex-wrap flex-sm-nowrap">
                                                                        <span className="badge bg-secondary-subtle text-dark px-1.5 py-0.5" style={{ fontSize: "0.7rem", minWidth: "48px" }}>
                                                                            Slot #{rIdx + 1}
                                                                        </span>
                                                                        <div className="d-flex align-items-center gap-1">
                                                                            <span className="text-muted" style={{ fontSize: "0.72rem", whiteSpace: "nowrap" }}>No.</span>
                                                                            <input
                                                                                type="number"
                                                                                min="1"
                                                                                className="form-control form-control-sm text-center py-0 px-1"
                                                                                style={{ width: "48px", height: "26px", fontSize: "0.78rem" }}
                                                                                value={rule.start_num || 1}
                                                                                onChange={(e) => updateBlueprintRule(rIdx, "start_num", e.target.value)}
                                                                            />
                                                                            <span className="text-muted">-</span>
                                                                            <input
                                                                                type="number"
                                                                                min="1"
                                                                                className="form-control form-control-sm text-center py-0 px-1"
                                                                                style={{ width: "48px", height: "26px", fontSize: "0.78rem" }}
                                                                                value={rule.end_num || 2}
                                                                                onChange={(e) => updateBlueprintRule(rIdx, "end_num", e.target.value)}
                                                                            />
                                                                        </div>
                                                                        <div className="flex-grow-1">
                                                                            <select
                                                                                className="form-select form-select-sm py-0 px-2"
                                                                                style={{ height: "26px", fontSize: "0.76rem" }}
                                                                                value={rule.source_quiz_id || rule.quiz_id || ""}
                                                                                onChange={(e) => updateBlueprintRule(rIdx, "source_quiz_id", e.target.value)}
                                                                            >
                                                                                <option value="">-- Pilih Bank Kuis Asal --</option>
                                                                                {candidateSourceQuizzes.map((qItem, qIdx) => (
                                                                                    <option key={qItem.quiz_id || qItem.id || qIdx} value={qItem.quiz_id || qItem.id}>
                                                                                        {qItem.title} ({qItem.total_questions || qItem.questions_count || qItem.questions?.length || 0} Soal di Bank)
                                                                                    </option>
                                                                                ))}
                                                                            </select>
                                                                        </div>
                                                                        <span className="badge bg-teal-subtle text-teal border px-1.5 py-0.5 text-nowrap" style={{ fontSize: "0.7rem" }}>
                                                                            <i className="fas fa-dice me-1"></i>{rule.question_count || (Math.max(1, (rule.end_num || 1) - (rule.start_num || 1) + 1))} Acak
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-xs btn-outline-danger p-0 d-flex align-items-center justify-content-center"
                                                                            style={{ width: "24px", height: "24px", minWidth: "24px" }}
                                                                            onClick={() => removeBlueprintRule(rIdx)}
                                                                            title="Hapus Aturan Ini"
                                                                        >
                                                                            <i className="fas fa-times" style={{ fontSize: "0.7rem" }}></i>
                                                                        </button>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Modal Footer */}
                                            <div className="quiz-modal-footer d-flex justify-content-between align-items-center">
                                                <span className="text-muted d-none d-sm-inline" style={{ fontSize: "0.74rem" }}>
                                                    <i className="fas fa-shield-alt text-teal me-1"></i>LMSetjen DPD RI &bull; Sistem Evaluasi
                                                </span>
                                                <div className="d-flex align-items-center gap-2 ms-auto">
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-outline-secondary px-3"
                                                        onClick={() => {
                                                            setShowQuizModal(false);
                                                            resetQuizForm();
                                                        }}
                                                    >
                                                        Batalkan
                                                    </button>
                                                    <button
                                                        type="submit"
                                                        className="btn btn-sm btn-update-course px-3 d-inline-flex align-items-center gap-1"
                                                        disabled={isSubmitting}
                                                    >
                                                        {isSubmitting && <span className="spinner-border spinner-border-sm me-1"></span>}
                                                        <i className="fas fa-save me-1"></i>
                                                        {editingQuiz ? "Perbarui Kuis" : "Simpan Kuis"}
                                                    </button>
                                                </div>
                                            </div>
                                        </form>
                                    </div>
                                </div>,
                                document.body
                            )}

                            {/* Import Modal */}
                            {showImportModal && typeof document !== "undefined" && createPortal(
                                <div className="quiz-modal-overlay">
                                    <div className="quiz-modal quiz-modal-large">
                                        <div className="modal-header">
                                            <div className="d-flex align-items-center gap-2">
                                                <div className="quiz-modal-icon-badge">
                                                    <i className="fas fa-file-import"></i>
                                                </div>
                                                <div>
                                                    <h4 className="quiz-modal-title mb-0">Import Soal Kuis</h4>
                                                    <span className="quiz-modal-subtitle">Unggah file CSV atau JSON untuk menambahkan soal sekaligus</span>
                                                </div>
                                            </div>
                                            <button
                                                className="btn-close"
                                                onClick={() => {
                                                    if (!isImporting) {
                                                        setShowImportModal(false);
                                                        resetImportState();
                                                    }
                                                }}
                                                disabled={isImporting}
                                            >
                                                <i className="fas fa-times"></i>
                                            </button>
                                        </div>

                                        <div className="modal-body">
                                            {/* Quick Guide & Download Template Banner */}
                                            <div className="quiz-import-guide-banner mb-3 p-3 rounded border">
                                                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
                                                    <div className="d-flex align-items-center gap-2 flex-grow-1">
                                                        <i className="fas fa-lightbulb text-warning fs-5 flex-shrink-0"></i>
                                                        <div>
                                                            <div className="fw-semibold text-dark" style={{ fontSize: "0.82rem" }}>
                                                                Mendukung Pilihan Dinamis (2 - 8 Opsi) &amp; Bank Soal Modul
                                                            </div>
                                                            <div className="text-muted" style={{ fontSize: "0.74rem" }}>
                                                                Format file: <strong>CSV (.csv)</strong> atau <strong>JSON (.json)</strong>. Anda dapat mengunduh template contoh di samping.
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="d-flex align-items-center gap-2 ms-auto">
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                                                            style={{ fontSize: "0.76rem" }}
                                                            onClick={() => setShowImportFormatGuide(!showImportFormatGuide)}
                                                            title="Lihat petunjuk dan format kolom CSV"
                                                        >
                                                            <i className={`fas ${showImportFormatGuide ? "fa-chevron-up" : "fa-info-circle"} me-1`}></i>
                                                            <span>{showImportFormatGuide ? "Tutup Panduan" : "Panduan Kolom"}</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-outline-teal d-inline-flex align-items-center gap-1 text-nowrap"
                                                            style={{ fontSize: "0.76rem" }}
                                                            onClick={handleExportTemplate}
                                                            title="Download file contoh CSV lengkap yang siap diisi"
                                                        >
                                                            <i className="fas fa-download"></i>
                                                            <span>Unduh Template CSV</span>
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Collapsible Format Guide Table */}
                                                {showImportFormatGuide && (
                                                    <div className="mt-3 pt-2 border-top">
                                                        <h6 className="fw-bold text-dark mb-2" style={{ fontSize: "0.78rem" }}>
                                                            <i className="fas fa-table text-teal me-1"></i>Format Kolom Template CSV / Excel:
                                                        </h6>
                                                        <div className="table-responsive">
                                                            <table className="table table-sm table-bordered mb-2 bg-white" style={{ fontSize: "0.72rem" }}>
                                                                <thead className="table-light">
                                                                    <tr>
                                                                        <th>Nama Kolom</th>
                                                                        <th>Sifat</th>
                                                                        <th>Keterangan &amp; Contoh Pengisian</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody>
                                                                    <tr>
                                                                        <td><strong>No</strong></td>
                                                                        <td><span className="badge bg-secondary-subtle text-dark">Opsional</span></td>
                                                                        <td>Nomor urut pertanyaan (contoh: <code>1</code>, <code>2</code>, <code>3</code>).</td>
                                                                    </tr>
                                                                    <tr>
                                                                        <td><strong>Pertanyaan</strong></td>
                                                                        <td><span className="badge bg-danger-subtle text-danger">Wajib</span></td>
                                                                        <td>Teks butir soal pertanyaan kuis.</td>
                                                                    </tr>
                                                                    <tr>
                                                                        <td><strong>Modul Asal</strong></td>
                                                                        <td><span className="badge bg-teal-subtle text-teal">Fitur Baru</span></td>
                                                                        <td>Nomor modul kurikulum (contoh: ketik <code>1</code> untuk Modul 1, <code>2</code> untuk Modul 2). Digunakan Bank Soal Modul &amp; Pre/Post-Test.</td>
                                                                    </tr>
                                                                    <tr>
                                                                        <td><strong>Pilihan A, B, C, D, E</strong></td>
                                                                        <td><span className="badge bg-danger-subtle text-danger">Min. 2</span></td>
                                                                        <td>Teks pilihan jawaban. Cukup isi pilihan yang dibutuhkan (misal: isi A &amp; B saja untuk Benar/Salah, A-D untuk 4 opsi, A-E untuk 5 opsi). Mendukung hingga Pilihan H.</td>
                                                                    </tr>
                                                                    <tr>
                                                                        <td><strong>Kunci Jawaban</strong></td>
                                                                        <td><span className="badge bg-danger-subtle text-danger">Wajib</span></td>
                                                                        <td>Huruf kunci jawaban yang benar (contoh: <code>A</code>, <code>B</code>, <code>C</code>, dst.).</td>
                                                                    </tr>
                                                                    <tr>
                                                                        <td><strong>Bobot Poin</strong></td>
                                                                        <td><span className="badge bg-secondary-subtle text-dark">Opsional</span></td>
                                                                        <td>Poin untuk kunci jawaban (contoh: <code>10</code> atau <code>5</code>). Jika dikosongkan, default bernilai 10.</td>
                                                                    </tr>
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                        <small className="text-muted d-block" style={{ fontSize: "0.7rem" }}>
                                                            * <em>Tips:</em> Simpan file dalam format <strong>CSV (Comma Delimited / UTF-8)</strong> melalui Microsoft Excel atau Google Sheets.
                                                        </small>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Target Quiz Selection */}
                                            <div className="quiz-import-target-card mb-3 p-3 rounded">
                                                <label className="form-label quiz-compact-label fw-bold mb-1">
                                                    <i className="fas fa-bullseye text-teal me-1"></i> Target Kuis Tujuan:
                                                </label>
                                                <div className="row g-2 align-items-center">
                                                    <div className="col-12 col-md-5">
                                                        <select
                                                            className="form-select form-select-sm quiz-compact-select"
                                                            value={importTargetQuizId}
                                                            onChange={(e) => setImportTargetQuizId(e.target.value)}
                                                            disabled={isImporting}
                                                        >
                                                            <option value="new">+ Buat Kuis Baru dari File</option>
                                                            {quizzes.length > 0 && (
                                                                <optgroup label="Pilih Kuis yang Sudah Ada">
                                                                    {quizzes.map((q) => (
                                                                        <option key={q.quiz_id} value={q.quiz_id}>
                                                                            {q.title} ({q.total_questions || 0} Soal)
                                                                        </option>
                                                                    ))}
                                                                </optgroup>
                                                            )}
                                                        </select>
                                                    </div>
                                                    {importTargetQuizId === "new" && (
                                                        <>
                                                            <div className="col-12 col-md-4">
                                                                <input
                                                                    type="text"
                                                                    className="form-control form-control-sm quiz-compact-input-standalone"
                                                                    placeholder="Judul Kuis Baru..."
                                                                    value={importNewQuizTitle}
                                                                    onChange={(e) => setImportNewQuizTitle(e.target.value)}
                                                                    disabled={isImporting}
                                                                />
                                                            </div>
                                                            <div className="col-12 col-md-3">
                                                                <select
                                                                    className="form-select form-select-sm quiz-compact-select"
                                                                    value={importNewQuizType}
                                                                    onChange={(e) => setImportNewQuizType(e.target.value)}
                                                                    disabled={isImporting}
                                                                >
                                                                    <option value="quiz">Tipe: Kuis Biasa</option>
                                                                    <option value="pre_post_test">Tipe: Pre & Post Test</option>
                                                                </select>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            </div>

                                            {/* File Dropzone */}
                                            <input
                                                type="file"
                                                ref={fileInputRef}
                                                className="d-none"
                                                accept=".csv,.json,text/csv,application/json"
                                                onChange={handleFileChange}
                                            />

                                            {!importFile ? (
                                                <div
                                                    className={`quiz-file-dropzone mb-3 text-center p-4 rounded ${isDragOver ? "drag-over" : ""}`}
                                                    onClick={() => fileInputRef.current?.click()}
                                                    onDragEnter={handleDragEnter}
                                                    onDragOver={handleDragOver}
                                                    onDragLeave={handleDragLeave}
                                                    onDrop={handleDrop}
                                                >
                                                    <div className="dropzone-icon mb-2">
                                                        <i className={`fas ${isDragOver ? "fa-file-download text-teal" : "fa-cloud-upload-alt text-teal"} fs-1`}></i>
                                                    </div>
                                                    <h6 className="mb-1 text-dark fw-bold">
                                                        {isDragOver ? "Lepaskan File di Sini" : "Klik atau Seret File ke Sini"}
                                                    </h6>
                                                    <p className="text-muted small mb-0">
                                                        Mendukung file <strong>.CSV</strong> (Excel/Google Sheets) dan <strong>.JSON</strong> (maks 5MB)
                                                    </p>
                                                </div>
                                            ) : (
                                                <div className="quiz-file-preview-card mb-3 p-3 rounded d-flex align-items-center justify-content-between">
                                                    <div className="d-flex align-items-center gap-3">
                                                        <div className="file-preview-icon">
                                                            <i className={`fas ${importFile.name.endsWith(".json") ? "fa-file-code text-warning" : "fa-file-csv text-success"} fs-2`}></i>
                                                        </div>
                                                        <div>
                                                            <div className="fw-bold text-dark file-preview-name">{importFile.name}</div>
                                                            <div className="text-muted small file-preview-size">
                                                                {(importFile.size / 1024).toFixed(1)} KB &bull; {parsedQuestions.length} pertanyaan terdeteksi
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {!isImporting && (
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-danger btn-sm btn-file-remove"
                                                            onClick={() => {
                                                                resetImportState();
                                                                if (fileInputRef.current) fileInputRef.current.value = "";
                                                            }}
                                                            title="Ganti File"
                                                        >
                                                            <i className="fas fa-trash me-1"></i> Ganti File
                                                        </button>
                                                    )}
                                                </div>
                                            )}

                                            {/* Error Alert */}
                                            {importError && (
                                                <div className="alert alert-danger py-2 px-3 small d-flex align-items-center gap-2 mb-3">
                                                    <i className="fas fa-exclamation-triangle"></i>
                                                    <span>{importError}</span>
                                                </div>
                                            )}

                                            {/* Questions Preview Section */}
                                            {parsedQuestions.length > 0 && (
                                                <div className="quiz-import-preview-section mb-3">
                                                    <div className="d-flex align-items-center justify-content-between mb-2">
                                                        <span className="small fw-bold text-dark">
                                                            <i className="fas fa-eye me-1 text-teal"></i> Pratinjau Soal ({parsedQuestions.filter(q => q.isValid).length} Siap Diimpor
                                                            {parsedQuestions.some(q => !q.isValid) && (
                                                                <span className="text-danger ms-1">
                                                                    &bull; {parsedQuestions.filter(q => !q.isValid).length} bermasalah
                                                                </span>
                                                            )}
                                                            ):
                                                        </span>
                                                    </div>

                                                    <div className="quiz-import-preview-list">
                                                        {parsedQuestions.map((q, idx) => (
                                                            <div
                                                                key={idx}
                                                                className={`quiz-import-preview-item ${q.isValid ? "valid" : "invalid"}`}
                                                            >
                                                                <div className="d-flex align-items-start gap-2">
                                                                    <span className={`import-q-num ${q.isValid ? "badge-valid" : "badge-invalid"}`}>
                                                                        #{q.rowNumber}
                                                                    </span>
                                                                    <div className="flex-grow-1">
                                                                        <div className="d-flex flex-wrap align-items-center gap-1 mb-1">
                                                                            {q.variant_title && (
                                                                                <span className="badge bg-teal-subtle text-teal border px-1.5 py-0.5" style={{ fontSize: "0.68rem" }}>
                                                                                    <i className="fas fa-layer-group me-1"></i>Modul: {q.variant_title}
                                                                                </span>
                                                                            )}
                                                                            {q.isValid && (
                                                                                <>
                                                                                    <span className="badge bg-light text-muted border px-1.5 py-0.5" style={{ fontSize: "0.68rem" }}>
                                                                                        {q.choices.length} Pilihan (A - {String.fromCharCode(64 + q.choices.length)})
                                                                                    </span>
                                                                                    <span className="badge bg-success-subtle text-success border border-success-subtle px-1.5 py-0.5" style={{ fontSize: "0.68rem" }}>
                                                                                        <i className="fas fa-check me-1"></i>Kunci: {q.rawKey}
                                                                                    </span>
                                                                                    {q.point_weight > 0 && (
                                                                                        <span className="badge bg-primary-subtle text-primary border border-primary-subtle px-1.5 py-0.5" style={{ fontSize: "0.68rem" }}>
                                                                                            {formatScoreValue(q.point_weight)} Poin
                                                                                        </span>
                                                                                    )}
                                                                                </>
                                                                            )}
                                                                        </div>
                                                                        <p className="mb-1 fw-semibold import-q-text">{q.question_text || <em>(Teks Pertanyaan Kosong)</em>}</p>
                                                                        {q.isValid ? (
                                                                            <div className="import-choices-preview d-flex flex-wrap gap-1 mt-1">
                                                                                {q.choices.map((c, cIdx) => (
                                                                                    <span
                                                                                        key={cIdx}
                                                                                        className={`import-choice-pill ${c.is_correct ? "correct" : ""}`}
                                                                                    >
                                                                                        <strong>{c.letter || String.fromCharCode(65 + cIdx)}.</strong> {c.choice_text}
                                                                                        {c.is_correct && <i className="fas fa-check-circle ms-1 text-success"></i>}
                                                                                    </span>
                                                                                ))}
                                                                            </div>
                                                                        ) : (
                                                                            <span className="text-danger small">
                                                                                <i className="fas fa-exclamation-circle me-1"></i> {q.errorMsg}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Progress Bar (during import) */}
                                            {isImporting && (
                                                <div className="quiz-import-progress-card p-3 rounded mb-2">
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <span className="small fw-bold text-teal">
                                                            <i className="fas fa-spinner fa-spin me-1"></i> Sedang mengimpor soal...
                                                        </span>
                                                        <span className="small text-muted">
                                                            {importProgress.current} / {importProgress.total} ({importProgress.percent}%)
                                                        </span>
                                                    </div>
                                                    <div className="progress" style={{ height: "8px" }}>
                                                        <div
                                                            className="progress-bar bg-teal progress-bar-striped progress-bar-animated"
                                                            role="progressbar"
                                                            style={{ width: `${importProgress.percent}%` }}
                                                        ></div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        <div className="modal-footer">
                                            <button
                                                type="button"
                                                className="btn btn-secondary"
                                                onClick={() => {
                                                    setShowImportModal(false);
                                                    resetImportState();
                                                }}
                                                disabled={isImporting}
                                            >
                                                Tutup
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-update-course d-inline-flex align-items-center gap-1"
                                                onClick={handleExecuteImport}
                                                disabled={isImporting || parsedQuestions.filter(q => q.isValid).length === 0}
                                            >
                                                {isImporting ? (
                                                    <>
                                                        <span className="spinner-border spinner-border-sm me-1"></span>
                                                        Mengimpor ({importProgress.percent}%)...
                                                    </>
                                                ) : (
                                                    <>
                                                        <i className="fas fa-file-import"></i>
                                                        <span>Impor {parsedQuestions.filter(q => q.isValid).length > 0 ? `(${parsedQuestions.filter(q => q.isValid).length} Soal)` : ""}</span>
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </div>,
                                document.body
                            )}
                        </div>
                    </div>
                </div>
            </section>

            <Footer />
        </>

    );
}

export default React.memo(CourseQuiz);
