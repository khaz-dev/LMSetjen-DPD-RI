import { describe, expect, it } from "vitest";
import {
    buildMaterialFilename,
    getMaterialExtension,
    isDownloadableMaterial,
} from "../utils/materialDownloadHelper";

describe("materialDownloadHelper", () => {
    it("allows uploaded video, audio, pdf, presentation, document, and image files", () => {
        const eligibleFiles = [
            { title: "Video Pengantar", file: "/media/curriculum/intro.mp4", file_type: "video" },
            { title: "Podcast Materi", file: "/media/curriculum/audio.mp3", file_type: "audio" },
            { title: "Modul PDF", file: "https://example.com/media/modul.pdf", file_type: "pdf" },
            { title: "Paparan Slide", file: "/media/curriculum/slide.pptx", file_type: "presentation" },
            { title: "Dokumen Word", file: "/media/curriculum/panduan.docx", file_type: "document" },
            { title: "Catatan Teks", file: "/media/curriculum/catatan.txt", file_type: "file" },
            { title: "Infografis", file: "/media/curriculum/diagram.png", file_type: "image" },
        ];

        for (const item of eligibleFiles) {
            expect(isDownloadableMaterial(item)).toBe(true);
        }
    });

    it("excludes SCORM/H5P modules, quizzes, assignments, and external links", () => {
        const excludedItems = [
            { title: "SCORM Paket", file: "/media/scorm/paket.zip", file_type: "scorm" },
            { title: "H5P Interaktif", file: "/media/h5p/quiz.h5p", file_type: "h5p" },
            { title: "Modul Terkait", file: "/media/curriculum/modul.zip", learning_module: 12 },
            { title: "Video YouTube", file: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
            { title: "Google Drive", file: "https://drive.google.com/file/d/123/view" },
            { title: "Google Slides", file: "https://docs.google.com/presentation/d/123/edit" },
            { title: "Referensi Web", file: "https://dpd.go.id/berita/artikel" },
            { title: "Kuis Bab 1", file: "", file_type: "quiz" },
            { title: "Tugas Isian", file: "", file_type: "open_assignment" },
        ];

        for (const item of excludedItems) {
            expect(isDownloadableMaterial(item)).toBe(false);
        }
    });

    it("builds sanitized filenames with extension", () => {
        expect(getMaterialExtension("https://host/media/test.PDF?token=123")).toBe("pdf");
        expect(
            buildMaterialFilename(
                { title: "Materi: Bab 1 / Pengantar?" },
                "https://host/media/file.pptx?v=1"
            )
        ).toBe("Materi Bab 1 Pengantar.pptx");
    });
});
