import React, { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import apiInstance from "../../utils/axios";
import UserData from "../../views/plugin/UserData";
import Toast from "../../views/plugin/Toast";
import Swal from "sweetalert2";

import LoadingSpinner from "../../views/instructor/Partials/LoadingSpinner";

import ModernCertificateDocument from "../CourseDetail/ModernCertificateDocument";
import "../../views/instructor/CourseCertificateDesign.css";

const VARIABLE_DICTIONARY = [
    { tag: "{{NAMA_SISWA}}", desc: "Nama lengkap peserta pelatihan (beserta gelar)" },
    { tag: "{{NIP_PEGAWAI}}", desc: "Nomor Induk Pegawai peserta (Format: NIP. 19850315...)" },
    { tag: "{{JABATAN_PEGAWAI}}", desc: "Jabatan fungsional / struktural peserta pelatihan" },
    { tag: "{{UNIT_KERJA}}", desc: "Satuan kerja / Biro / Pusat penempatan peserta" },
    { tag: "{{JUDUL_KURSUS}}", desc: "Judul lengkap program pelatihan / kursus" },
    { tag: "{{NOMOR_SERTIFIKAT}}", desc: "Nomor registrasi resmi sertifikat (KP.04/LMS/...)" },
    { tag: "{{TANGGAL_LULUS}}", desc: "Tanggal kelulusan (Format: 07 November 2026)" },
    { tag: "{{TOTAL_JP}}", desc: "Total Jam Pelatihan (Contoh: 16)" },
    { tag: "{{KATEGORI_KURSUS}}", desc: "Kategori diklat (Contoh: Teknis / Fungsional)" },
    { tag: "{{NAMA_INSTRUKTUR}}", desc: "Nama lengkap Anda sebagai instruktur pengampu" },
    { tag: "{{KODE_QR}}", desc: "URL / Token verifikasi digital keabsahan sertifikat" }
];

const FONT_PRESETS = [
    { label: "Cinzel & Montserrat (Resmi & Elegan)", title: "'Cinzel', serif", body: "'Montserrat', sans-serif" },
    { label: "Playfair Display & Inter (Klasik Modern)", title: "'Playfair Display', serif", body: "'Inter', sans-serif" },
    { label: "Merriweather & Open Sans (Akademik)", title: "'Merriweather', serif", body: "'Open Sans', sans-serif" },
    { label: "Montserrat & Roboto (Formal Birokrasi)", title: "'Montserrat', sans-serif", body: "'Roboto', sans-serif" }
];

const COLOR_PRESETS = [
    { label: "Emerald DPD RI & Emas", primary: "#0d5c3a", accent: "#c59b27" },
    { label: "Royal Navy & Gold", primary: "#0f172a", accent: "#d97706" },
    { label: "Deep Maroon & Emas", primary: "#581c87", accent: "#d97706" },
    { label: "Classic Black & Bronze", primary: "#18181b", accent: "#b45309" }
];

function CourseCertificateStudio({ courseId, courseData = null, isAdmin = false, isEmbedded = false, onSaveSuccess = null }) {
    const { course_id: routeCourseId } = useParams();
    const course_id = courseId || routeCourseId;
    const navigate = useNavigate();
    const userData = UserData();

    const [course, setCourse] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [activeSection, setActiveSection] = useState("theme");
    const [previewScale, setPreviewScale] = useState(0.42);
    const [previewRoleMode, setPreviewRoleMode] = useState("asn"); // 'asn' | 'public'

    // Form data state
    const [useSystemDefault, setUseSystemDefault] = useState(true);
    const [systemDefaultData, setSystemDefaultData] = useState(null);
    const [formData, setFormData] = useState({
        template_name: "",
        primary_color: "#0d5c3a",
        accent_color: "#c59b27",
        title_font: "'Cinzel', serif",
        body_font: "'Montserrat', sans-serif",
        agency_sup: "SEKRETARIAT JENDERAL",
        agency_main: "DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA",
        agency_sub: "BIRO ORGANISASI KEANGGOTAAN DAN KEPEGAWAIAN",
        certificate_title: "SERTIFIKAT KELULUSAN",
        certificate_subtitle: "Certificate of Completion",
        statement_text: "Telah berhasil dan berintegritas menyelesaikan seluruh materi pembelajaran mandiri, penugasan studi kasus, serta memenuhi standar evaluasi kelulusan pada program:",
        signatory_title: "Kepala Biro Organisasi Keanggotaan dan Kepegawaian",
        signatory_sub_title: "Sekretariat Jenderal DPD RI",
        signatory_name: "Dr. Fitriani, A.P., M.Si.",
        signatory_nip: "19741017 199311 2 001",
        instructor_title: "Instruktur Pengampu Kursus",
        show_instructor_signature: false,
        show_gold_seal: true,
        show_watermark: true,
        show_logo_left: true,
        show_bpsdm_logo: true,
        show_qr_code: true,
        show_predicate: true,
        show_stamp: true,
        page_count: 1,
        second_page_title: "DAFTAR MATERI PELATIHAN",
        second_page_subtitle: "Course Curriculum & Training Hours",
        curriculum_table_data: [],
        custom_background_url: null,
        instructor_signature_url: null,
        signatory_signature_url: null,
        stamp_image_url: null,
        logo_left_url: null,
        logo_right_url: null,
        pptx_template_url: null
    });

    const [previewActivePage, setPreviewActivePage] = useState(1);
    const [courseCurriculumModules, setCourseCurriculumModules] = useState([]);

    const [selectedBg, setSelectedBg] = useState(null);
    const [bgPreview, setBgPreview] = useState(null);
    const [removeBg, setRemoveBg] = useState(false);

    const [selectedSig, setSelectedSig] = useState(null);
    const [sigPreview, setSigPreview] = useState(null);
    const [removeSig, setRemoveSig] = useState(false);

    const [selectedSignatorySig, setSelectedSignatorySig] = useState(null);
    const [signatorySigPreview, setSignatorySigPreview] = useState(null);
    const [removeSignatorySig, setRemoveSignatorySig] = useState(false);

    const [selectedStamp, setSelectedStamp] = useState(null);
    const [stampPreview, setStampPreview] = useState(null);
    const [removeStamp, setRemoveStamp] = useState(false);

    const [selectedLogoLeft, setSelectedLogoLeft] = useState(null);
    const [logoLeftPreview, setLogoLeftPreview] = useState(null);
    const [removeLogoLeft, setRemoveLogoLeft] = useState(false);

    const [selectedLogoRight, setSelectedLogoRight] = useState(null);
    const [logoRightPreview, setLogoRightPreview] = useState(null);
    const [removeLogoRight, setRemoveLogoRight] = useState(false);

    const [selectedPptx, setSelectedPptx] = useState(null);
    const [downloadingPptx, setDownloadingPptx] = useState(false);
    const [isDraggingBg, setIsDraggingBg] = useState(false);
    const [isDraggingSig, setIsDraggingSig] = useState(false);
    const [isDraggingSignatorySig, setIsDraggingSignatorySig] = useState(false);
    const [isDraggingStamp, setIsDraggingStamp] = useState(false);
    const [isDraggingLogoLeft, setIsDraggingLogoLeft] = useState(false);
    const [isDraggingLogoRight, setIsDraggingLogoRight] = useState(false);

    const bgInputRef = useRef(null);
    const sigInputRef = useRef(null);
    const signatorySigInputRef = useRef(null);
    const stampInputRef = useRef(null);
    const logoLeftInputRef = useRef(null);
    const logoRightInputRef = useRef(null);
    const pptxInputRef = useRef(null);
    const previewCardRef = useRef(null);
    const previewStageRef = useRef(null);

    const [isFullscreen, setIsFullscreen] = useState(false);

    // Calculate smart fit scale based on current preview stage dimensions
    const handleFitScale = useCallback(() => {
        if (previewStageRef.current) {
            const availableWidth = previewStageRef.current.clientWidth - 48; // padding
            const availableHeight = previewStageRef.current.clientHeight - 48;
            const scaleX = availableWidth / 1414;
            const scaleY = availableHeight / 1000;
            let bestScale = Math.min(scaleX, scaleY);
            bestScale = Math.max(0.25, Math.min(1.25, +bestScale.toFixed(2)));
            setPreviewScale(bestScale);
        } else {
            setPreviewScale(0.42);
        }
    }, []);

    // Fullscreen toggle handler
    const toggleFullscreen = () => {
        if (!previewCardRef.current) return;

        if (!document.fullscreenElement) {
            previewCardRef.current.requestFullscreen().then(() => {
                setIsFullscreen(true);
                setTimeout(() => handleFitScale(), 150);
            }).catch(err => {
                console.error("Fullscreen error:", err);
            });
        } else {
            document.exitFullscreen().then(() => {
                setIsFullscreen(false);
                setTimeout(() => handleFitScale(), 150);
            }).catch(err => {
                console.error("Exit fullscreen error:", err);
            });
        }
    };

    // Keep fullscreen state synced when user presses ESC or exits
    useEffect(() => {
        const handleFullscreenChange = () => {
            const active = !!document.fullscreenElement;
            setIsFullscreen(active);
            setTimeout(() => handleFitScale(), 150);
        };
        document.addEventListener("fullscreenchange", handleFullscreenChange);
        return () => {
            document.removeEventListener("fullscreenchange", handleFullscreenChange);
        };
    }, [handleFitScale]);

    // Fetch course and certificate template configuration
    const fetchTemplateData = useCallback(async () => {
        setLoading(true);
        try {
            const res = await apiInstance.get(`teacher/course/${course_id}/certificate-template/`);
            if (res.data) {
                setCourse(res.data.course);
                setUseSystemDefault(Boolean(res.data.use_system_default));
                setSystemDefaultData(res.data.system_default);
                if (res.data.course_curriculum_modules) {
                    setCourseCurriculumModules(res.data.course_curriculum_modules);
                }

                const activeTpl = res.data.template || res.data.system_default;
                if (activeTpl) {
                    const initialTable = (Array.isArray(activeTpl.curriculum_table_data) && activeTpl.curriculum_table_data.length > 0)
                        ? activeTpl.curriculum_table_data
                        : (res.data.course_curriculum_modules && res.data.course_curriculum_modules.length > 0
                            ? res.data.course_curriculum_modules
                            : [
                                { no: 1, title: `Pengenalan dan Dasar Kompetensi: ${res.data.course?.title || 'Kursus'}`, jp: 4 },
                                { no: 2, title: "Penerapan Tata Kelola dan Akuntabilitas Kinerja", jp: 4 },
                                { no: 3, title: "Studi Kasus, Evaluasi & Analisis Kebijakan Kedinasan", jp: 4 },
                                { no: 4, title: "Praktik Implementasi dan Penguatan Integritas", jp: 4 },
                            ]);

                    setFormData(prev => ({
                        ...prev,
                        ...activeTpl,
                        template_name: activeTpl.template_name || `Template Kursus - ${res.data.course?.title || ''}`,
                        page_count: activeTpl.page_count || 1,
                        second_page_title: activeTpl.second_page_title || "DAFTAR MATERI PELATIHAN",
                        second_page_subtitle: activeTpl.second_page_subtitle || "Course Curriculum & Training Hours",
                        curriculum_table_data: initialTable
                    }));
                }
            }
        } catch (error) {
            console.error("Error fetching course certificate template:", error);
            Toast().fire({
                icon: "error",
                title: "Gagal memuat template sertifikat kursus."
            });
        } finally {
            setLoading(false);
        }
    }, [course_id]);

    useEffect(() => {
        fetchTemplateData();
    }, [fetchTemplateData]);

    const handleInputChange = (e) => {
        const { name, value, type, checked } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: type === "checkbox" ? checked : value
        }));
    };

    // Table Row Manipulation Handlers for Page 2
    const handleAddCurriculumRow = () => {
        setFormData(prev => {
            const currentRows = prev.curriculum_table_data || [];
            return {
                ...prev,
                curriculum_table_data: [
                    ...currentRows,
                    { no: currentRows.length + 1, title: "", jp: 2 }
                ]
            };
        });
    };

    const handleRemoveCurriculumRow = (idx) => {
        setFormData(prev => {
            const currentRows = prev.curriculum_table_data || [];
            const filtered = currentRows.filter((_, i) => i !== idx).map((item, i) => ({
                ...item,
                no: i + 1
            }));
            return {
                ...prev,
                curriculum_table_data: filtered
            };
        });
    };

    const handleCurriculumRowChange = (idx, field, val) => {
        setFormData(prev => {
            const currentRows = [...(prev.curriculum_table_data || [])];
            if (currentRows[idx]) {
                currentRows[idx] = {
                    ...currentRows[idx],
                    [field]: field === 'jp' ? (val === '' ? '' : Math.max(0, parseInt(val, 10) || 0)) : val
                };
            }
            return {
                ...prev,
                curriculum_table_data: currentRows
            };
        });
    };

    const handleImportFromCourseCurriculum = () => {
        if (courseCurriculumModules && courseCurriculumModules.length > 0) {
            setFormData(prev => ({
                ...prev,
                curriculum_table_data: courseCurriculumModules.map((m, idx) => ({
                    no: idx + 1,
                    title: m.title,
                    jp: m.jp || 2
                }))
            }));
            Toast().fire({
                icon: "success",
                title: "Silabus kurikulum berhasil dimuat ke tabel!"
            });
        } else {
            Toast().fire({
                icon: "info",
                title: "Tidak ditemukan silabus otomatis. Silakan tambah baris manual."
            });
        }
    };

    const handleColorPreset = (preset) => {
        setFormData(prev => ({
            ...prev,
            primary_color: preset.primary,
            accent_color: preset.accent
        }));
    };

    const handleFontPreset = (preset) => {
        setFormData(prev => ({
            ...prev,
            title_font: preset.title,
            body_font: preset.body
        }));
    };

    const handleCopyTag = (tag) => {
        navigator.clipboard.writeText(tag);
        Toast().fire({
            icon: "success",
            title: `Tag ${tag} disalin!`
        });
    };

    // File Handlers
    const handleBgFileSelect = (file) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            Toast().fire({ icon: "warning", title: "Pilih file gambar (JPG/PNG/WebP)" });
            return;
        }
        setSelectedBg(file);
        setRemoveBg(false);
        const reader = new FileReader();
        reader.onload = (e) => setBgPreview(e.target.result);
        reader.readAsDataURL(file);
    };

    const handleResetBg = (e) => {
        e?.stopPropagation();
        setSelectedBg(null);
        setBgPreview(null);
        setRemoveBg(true);
        if (bgInputRef.current) bgInputRef.current.value = "";
    };

    const handleSigFileSelect = (file) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            Toast().fire({ icon: "warning", title: "Pilih file gambar tanda tangan (PNG transparan disarankan)" });
            return;
        }
        setSelectedSig(file);
        setRemoveSig(false);
        const reader = new FileReader();
        reader.onload = (e) => setSigPreview(e.target.result);
        reader.readAsDataURL(file);
    };

    const handleResetSig = (e) => {
        e?.stopPropagation();
        setSelectedSig(null);
        setSigPreview(null);
        setRemoveSig(true);
        if (sigInputRef.current) sigInputRef.current.value = "";
    };

    const handleSignatorySigFileSelect = (file) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            Toast().fire({ icon: "warning", title: "Pilih file gambar tanda tangan pejabat (PNG transparan disarankan)" });
            return;
        }
        setSelectedSignatorySig(file);
        setRemoveSignatorySig(false);
        const reader = new FileReader();
        reader.onload = (e) => setSignatorySigPreview(e.target.result);
        reader.readAsDataURL(file);
    };

    const handleResetSignatorySig = (e) => {
        e?.stopPropagation();
        setSelectedSignatorySig(null);
        setSignatorySigPreview(null);
        setRemoveSignatorySig(true);
        if (signatorySigInputRef.current) signatorySigInputRef.current.value = "";
    };

    const handleStampFileSelect = (file) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            Toast().fire({ icon: "warning", title: "Pilih file gambar stempel instansi (PNG transparan disarankan)" });
            return;
        }
        setSelectedStamp(file);
        setRemoveStamp(false);
        const reader = new FileReader();
        reader.onload = (e) => setStampPreview(e.target.result);
        reader.readAsDataURL(file);
    };

    const handleResetStamp = (e) => {
        e?.stopPropagation();
        setSelectedStamp(null);
        setStampPreview(null);
        setRemoveStamp(true);
        if (stampInputRef.current) stampInputRef.current.value = "";
    };

    const handleLogoLeftFileSelect = (file) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            Toast().fire({ icon: "warning", title: "Pilih file gambar logo (PNG/SVG/JPG)" });
            return;
        }
        setSelectedLogoLeft(file);
        setRemoveLogoLeft(false);
        const reader = new FileReader();
        reader.onload = (e) => setLogoLeftPreview(e.target.result);
        reader.readAsDataURL(file);
    };

    const handleResetLogoLeft = (e) => {
        e?.stopPropagation();
        setSelectedLogoLeft(null);
        setLogoLeftPreview(null);
        setRemoveLogoLeft(true);
        if (logoLeftInputRef.current) logoLeftInputRef.current.value = "";
    };

    const handleLogoRightFileSelect = (file) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            Toast().fire({ icon: "warning", title: "Pilih file gambar logo (PNG/SVG/JPG)" });
            return;
        }
        setSelectedLogoRight(file);
        setRemoveLogoRight(false);
        const reader = new FileReader();
        reader.onload = (e) => setLogoRightPreview(e.target.result);
        reader.readAsDataURL(file);
    };

    const handleResetLogoRight = (e) => {
        e?.stopPropagation();
        setSelectedLogoRight(null);
        setLogoRightPreview(null);
        setRemoveLogoRight(true);
        if (logoRightInputRef.current) logoRightInputRef.current.value = "";
    };

    const handlePptxFileSelect = (file) => {
        if (!file) return;
        if (!file.name.endsWith(".pptx")) {
            Toast().fire({ icon: "warning", title: "Hanya format file PowerPoint (.pptx) yang didukung" });
            return;
        }
        setSelectedPptx(file);
    };

    // Copy from System Default
    const handleCopySystemDefault = () => {
        if (!systemDefaultData) return;
        Swal.fire({
            title: "Salin Pengaturan Default?",
            text: "Pengaturan form akan diselaraskan dengan standar default resmi sistem LMSetjen DPD RI.",
            icon: "question",
            showCancelButton: true,
            confirmButtonText: "Ya, Salin",
            cancelButtonText: "Batal",
            confirmButtonColor: "#0d5c3a"
        }).then((result) => {
            if (result.isConfirmed) {
                setFormData(prev => ({
                    ...prev,
                    ...systemDefaultData,
                    template_name: `Template Kursus - ${course?.title || ''}`,
                    instructor_title: prev.instructor_title || "Instruktur Pengampu Kursus",
                    show_instructor_signature: prev.show_instructor_signature
                }));
                Toast().fire({
                    icon: "success",
                    title: "Pengaturan default sistem berhasil disalin ke form."
                });
            }
        });
    };

    // Save Form
    const handleSaveTemplate = async () => {
        setSaving(true);
        try {
            const payload = new FormData();
            payload.append("use_system_default", useSystemDefault ? "true" : "false");
            payload.append("is_admin_direct", isAdmin ? "true" : "false");

            if (!useSystemDefault) {
                const ignoredKeys = [
                    'use_system_default', // ✨ Prevent overriding the boolean switch with stale formData value
                    'curriculum_table_data', // Serialized explicitly as JSON string below
                    'custom_background_url', 'instructor_signature_url', 'pptx_template_url',
                    'logo_left_url', 'logo_right_url', 'signatory_signature_url', 'stamp_image_url',
                    'custom_background', 'instructor_signature_image', 'pptx_template',
                    'logo_left', 'logo_right', 'signatory_signature_image', 'stamp_image'
                ];

                Object.keys(formData).forEach(key => {
                    if (formData[key] !== null && formData[key] !== undefined && !ignoredKeys.includes(key)) {
                        payload.append(key, formData[key]);
                    }
                });

                // Append curriculum_table_data as serialized JSON string
                payload.append('curriculum_table_data', JSON.stringify(formData.curriculum_table_data || []));

                if (selectedBg) {
                    payload.append("custom_background", selectedBg);
                } else if (removeBg) {
                    payload.append("remove_custom_background", "true");
                }

                if (selectedSig) {
                    payload.append("instructor_signature_image", selectedSig);
                } else if (removeSig) {
                    payload.append("remove_instructor_signature", "true");
                }

                if (selectedSignatorySig) {
                    payload.append("signatory_signature_image", selectedSignatorySig);
                } else if (removeSignatorySig) {
                    payload.append("remove_signatory_signature", "true");
                }

                if (selectedStamp) {
                    payload.append("stamp_image", selectedStamp);
                } else if (removeStamp) {
                    payload.append("remove_stamp_image", "true");
                }

                if (selectedLogoLeft) {
                    payload.append("logo_left", selectedLogoLeft);
                } else if (removeLogoLeft) {
                    payload.append("remove_logo_left", "true");
                }

                if (selectedLogoRight) {
                    payload.append("logo_right", selectedLogoRight);
                } else if (removeLogoRight) {
                    payload.append("remove_logo_right", "true");
                }

                if (selectedPptx) {
                    payload.append("pptx_template", selectedPptx);
                }
            }

            const res = await apiInstance.post(`teacher/course/${course_id}/certificate-template/`, payload, {
                headers: { "Content-Type": "multipart/form-data" }
            });

            if (res.data) {
                setUseSystemDefault(Boolean(res.data.use_system_default));
                if (res.data.template) {
                    setFormData(prev => ({
                        ...prev,
                        ...res.data.template,
                        curriculum_table_data: res.data.template.curriculum_table_data || prev.curriculum_table_data
                    }));
                }
                // Reset file selections and removal flags
                setSelectedBg(null);
                setBgPreview(null);
                setRemoveBg(false);
                setSelectedSig(null);
                setSigPreview(null);
                setRemoveSig(false);
                setSelectedSignatorySig(null);
                setSignatorySigPreview(null);
                setRemoveSignatorySig(false);
                setSelectedStamp(null);
                setStampPreview(null);
                setRemoveStamp(false);
                setSelectedLogoLeft(null);
                setLogoLeftPreview(null);
                setRemoveLogoLeft(false);
                setSelectedLogoRight(null);
                setLogoRightPreview(null);
                setRemoveLogoRight(false);
                setSelectedPptx(null);

                Toast().fire({
                    icon: "success",
                    title: "Berhasil Menyimpan!",
                    text: res.data.message || "Konfigurasi template sertifikat kursus berhasil diperbarui."
                });
                if (onSaveSuccess && typeof onSaveSuccess === 'function') {
                    onSaveSuccess(res.data);
                }
            }
        } catch (error) {
            console.error("Save error:", error);
            Toast().fire({
                icon: "error",
                title: "Gagal menyimpan konfigurasi sertifikat kursus."
            });
        } finally {
            setSaving(false);
        }
    };

    // Reset to System Default
    const handleResetToDefault = async () => {
        Swal.fire({
            title: "Reset ke Default Sistem?",
            text: "Kursus ini akan kembali menggunakan sertifikat default resmi LMSetjen DPD RI.",
            icon: "warning",
            showCancelButton: true,
            confirmButtonText: "Ya, Reset ke Default",
            cancelButtonText: "Batal",
            confirmButtonColor: "#d97706"
        }).then(async (result) => {
            if (result.isConfirmed) {
                try {
                    const res = await apiInstance.post(`teacher/course/${course_id}/certificate-template/reset/`, {
                        is_admin_direct: isAdmin
                    });
                    setUseSystemDefault(true);
                    if (systemDefaultData) {
                        setFormData(prev => ({
                            ...prev,
                            ...systemDefaultData
                        }));
                    }
                    Toast().fire({
                        icon: "success",
                        title: "Template sertifikat di-reset ke Default Sistem LMSetjen DPD RI."
                    });
                } catch (error) {
                    Toast().fire({
                        icon: "error",
                        title: "Gagal me-reset template sertifikat."
                    });
                }
            }
        });
    };

    // Download PPTX
    const handleDownloadPptx = async () => {
        setDownloadingPptx(true);
        try {
            const res = await apiInstance.get(`teacher/course/${course_id}/certificate-template/download-pptx/`, {
                responseType: "blob"
            });
            const blob = new Blob([res.data], {
                type: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `Master_Template_Sertifikat_${course?.course_id || "Kursus"}.pptx`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

            Toast().fire({
                icon: "success",
                title: "Master PPTX Berhasil Diunduh!"
            });
        } catch (error) {
            console.error("Download error:", error);
            Toast().fire({
                icon: "error",
                title: "Gagal mengunduh template PPTX kursus."
            });
        } finally {
            setDownloadingPptx(false);
        }
    };

    const effectiveCourseForPreview = {
        ...(course || {}),
        ...(courseData || {}),
        total_jam_pelatihan: courseData?.total_jam_pelatihan ?? course?.total_jam_pelatihan
    };
    const resolvedPreviewJP = Number(effectiveCourseForPreview?.total_jam_pelatihan) || 16;
    const resolvedCategoryTitle = typeof effectiveCourseForPreview?.category === "string"
        ? effectiveCourseForPreview.category
        : (effectiveCourseForPreview?.category?.title || (typeof course?.category === "string" ? course.category : null) || "Teknis & Fungsional");

    // Dynamic Dummy Certificate for Live Preview
    const dummyCertificate = {
        id: 999,
        certificate_id: "202736",
        formatted_certificate_id: "KP.04/LMS/202736/DPDRI/XI/2026",
        validation_token: "dpdri2026demo",
        student_name: previewRoleMode === "asn" ? "Khairil Azmi Ashari, S.Kom" : "Rudi Hartono, S.T.",
        student_nip: previewRoleMode === "asn" ? "199701182025061001" : "",
        student_position: previewRoleMode === "asn" ? "Penata Kelola Sistem dan Teknologi Informasi" : "",
        student_organization_unit: previewRoleMode === "asn" ? "Subbagian Administrasi Keanggotaan" : "",
        course_title: effectiveCourseForPreview?.title || "Program Diklat Pengembangan Kompetensi Aparatur",
        course_category: resolvedCategoryTitle,
        instructor_name: effectiveCourseForPreview?.teacher_name || userData?.full_name || "Instruktur Pengampu Kursus",
        total_jam_pelatihan: resolvedPreviewJP,
        total_jp: resolvedPreviewJP,
        date: "07 November 2026"
    };

    // Effective live config for preview
    const previewConfig = useSystemDefault && systemDefaultData
        ? systemDefaultData
        : {
            ...formData,
            custom_background_url: removeBg ? null : (bgPreview || formData.custom_background_url),
            instructor_signature_url: removeSig ? null : (sigPreview || formData.instructor_signature_url),
            signatory_signature_url: removeSignatorySig ? null : (signatorySigPreview || formData.signatory_signature_url),
            stamp_image_url: removeStamp ? null : (stampPreview || formData.stamp_image_url),
            logo_left_url: removeLogoLeft ? null : (logoLeftPreview || formData.logo_left_url),
            logo_right_url: removeLogoRight ? null : (logoRightPreview || formData.logo_right_url)
        };

    if (loading) {
        return (
            <div className="p-4 text-center my-3 bg-white rounded border shadow-xs">
                <LoadingSpinner message="Memuat konfigurasi template sertifikat kursus..." />
            </div>
        );
    }

    return (
        <div className={`cert-studio-embedded-container ${isAdmin ? 'cert-studio-admin-mode' : ''} ${isEmbedded ? 'p-0' : ''}`}>

                            {/* COMPACT & INTEGRATED COMMAND BAR */}
                            <div className="cert-command-bar mb-3">
                                <div className="d-flex align-items-center justify-content-between gap-2.5 mb-2.5 flex-nowrap" style={{ width: "100%", maxWidth: "100%", minWidth: 0 }}>
                                    <div className="d-flex flex-column min-w-0" style={{ minWidth: 0, flex: "1 1 0%" }}>
                                        <div className="d-flex align-items-center gap-1.5 mb-1 flex-nowrap overflow-hidden">
                                            <span className="badge bg-teal-subtle text-teal fw-semibold px-2 py-0.5 fs-8 text-nowrap flex-shrink-0">
                                                <i className="fas fa-certificate me-1"></i> Sertifikat Kursus
                                            </span>
                                            <span className="badge bg-light text-muted border px-2 py-0.5 fs-8 text-nowrap flex-shrink-0">
                                                ID: #{course_id}
                                            </span>
                                            {course?.category && (
                                                <span className="badge bg-secondary-subtle text-secondary px-2 py-0.5 fs-8 text-truncate" style={{ maxWidth: "150px" }}>
                                                    {typeof course.category === 'object' ? course.category.title : course.category}
                                                </span>
                                            )}
                                        </div>
                                        <h3 className="cert-command-title mb-0 text-truncate" title={course?.title}>
                                            {course?.title || "Pengaturan Sertifikat Kelulusan"}
                                        </h3>
                                    </div>

                                    {/* Action Links & Save Button - Stick to Right Side */}
                                    <div className="d-flex align-items-center gap-1 flex-nowrap flex-shrink-0 ms-auto">
                                        {!isAdmin ? (
                                            <>
                                                <Link
                                                    to={`/instructor/edit-course/${course_id}/`}
                                                    className="btn btn-outline-secondary btn-sm px-2 py-1 d-inline-flex align-items-center gap-1 text-nowrap"
                                                    title="Informasi Dasar"
                                                >
                                                    <i className="fas fa-arrow-left"></i>
                                                    <span>Detail</span>
                                                </Link>
                                                <Link
                                                    to={`/instructor/edit-course/${course_id}/curriculum/`}
                                                    className="btn btn-outline-teal btn-sm px-2 py-1 d-inline-flex align-items-center gap-1 text-nowrap"
                                                    title="Kelola Kurikulum"
                                                >
                                                    <i className="fas fa-list"></i>
                                                    <span>Kurikulum</span>
                                                </Link>
                                                <Link
                                                    to={`/instructor/edit-course/${course_id}/quiz/`}
                                                    className="btn btn-outline-teal btn-sm px-2 py-1 d-inline-flex align-items-center gap-1 text-nowrap"
                                                    title="Kelola Kuis"
                                                >
                                                    <i className="fas fa-question-circle"></i>
                                                    <span>Kuis</span>
                                                </Link>
                                                <Link
                                                    to={`/instructor/edit-course/${course_id}/gamification/`}
                                                    className="btn btn-outline-teal btn-sm px-2 py-1 d-inline-flex align-items-center gap-1 text-nowrap"
                                                    title="Kelola Gamifikasi"
                                                >
                                                    <i className="fas fa-gamepad"></i>
                                                    <span>Gamifikasi</span>
                                                </Link>
                                            </>
                                        ) : (
                                            <span className="badge bg-primary-subtle text-primary border px-2 py-1 fs-8 fw-semibold text-nowrap me-1">
                                                <i className="fas fa-shield-alt me-1"></i> Editor Sertifikat Publik Admin
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            className="btn btn-teal-primary btn-sm px-2.5 py-1 d-inline-flex align-items-center gap-1 shadow-sm text-nowrap ms-0.5"
                                            onClick={handleSaveTemplate}
                                            disabled={saving}
                                        >
                                            {saving ? (
                                                <>
                                                    <span className="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                                                    <span>Menyimpan...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <i className="fas fa-save me-1"></i>
                                                    <span>Simpan</span>
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>

                                {/* Integrated Mode Switcher & Status Line */}
                                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 border-top">
                                    <div className="d-flex align-items-center gap-2 flex-wrap">
                                        <span className="fw-bold small text-muted">Mode Template:</span>
                                        <div className="cert-segmented-control">
                                            <button
                                                type="button"
                                                className={`cert-segment-btn ${useSystemDefault ? "active" : ""}`}
                                                onClick={() => {
                                                    setUseSystemDefault(true);
                                                    setFormData(prev => ({ ...prev, use_system_default: true }));
                                                }}
                                            >
                                                <i className="fas fa-building-columns"></i>
                                                <span>Standar Default Resmi</span>
                                                <span className="segment-badge">Biro OKK</span>
                                            </button>
                                            <button
                                                type="button"
                                                className={`cert-segment-btn ${!useSystemDefault ? "active" : ""}`}
                                                onClick={() => {
                                                    setUseSystemDefault(false);
                                                    setFormData(prev => ({ ...prev, use_system_default: false }));
                                                }}
                                            >
                                                <i className="fas fa-paint-brush"></i>
                                                <span>Kustomisasi Khusus Kursus</span>
                                                <span className="segment-badge">Kustom</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Informative Micro Status */}
                                    <div className="d-flex align-items-center gap-2 fs-8 text-muted">
                                        {useSystemDefault ? (
                                            <span className="text-success fw-medium">
                                                <i className="fas fa-shield-halved me-1"></i> Otomatis menggunakan naskah dinas baku Setjen DPD RI
                                            </span>
                                        ) : (
                                            <span className="text-teal fw-medium">
                                                <i className="fas fa-wand-magic-sparkles me-1"></i> Desain kustom aktif — bebas kustomisasi palet &amp; tanda tangan
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* LIVE PREVIEW & SETTINGS SPLIT VIEW */}
                            <div className="row g-3">
                                {/* LEFT: Live Interactive Preview Easel */}
                                <div className="col-xl-7 col-lg-12">
                                    <div
                                        ref={previewCardRef}
                                        className={`cert-preview-card ${isFullscreen ? "is-fullscreen" : "sticky-top"}`}
                                        style={isFullscreen ? {} : { top: "75px", zIndex: 10 }}
                                    >
                                        <div className="cert-preview-card-header">
                                            <div className="d-flex align-items-center gap-2">
                                                <i className="fas fa-eye text-teal"></i>
                                                <h6 className="fw-bold mb-0 text-dark">Pratinjau Sertifikat</h6>
                                                <span className={`badge ${useSystemDefault ? "bg-success" : "bg-teal"} text-white fs-8 ms-1`}>
                                                    {useSystemDefault ? "Default Resmi" : "Desain Kustom"}
                                                </span>
                                            </div>

                                            {/* Toolbar Preview Controls */}
                                            <div className="d-flex align-items-center gap-2 flex-wrap">
                                                {/* Role Profile Switcher */}
                                                <div className="btn-group btn-group-sm">
                                                    <button
                                                        type="button"
                                                        className={`btn btn-sm ${previewRoleMode === "asn" ? "btn-teal-primary" : "btn-outline-secondary"}`}
                                                        onClick={() => setPreviewRoleMode("asn")}
                                                        title="Pratinjau profil ASN (NIP, Jabatan & Unit Kerja)"
                                                    >
                                                        <i className="fas fa-id-badge me-1"></i> ASN
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={`btn btn-sm ${previewRoleMode === "public" ? "btn-teal-primary" : "btn-outline-secondary"}`}
                                                        onClick={() => setPreviewRoleMode("public")}
                                                        title="Pratinjau profil Non-NIP / Umum"
                                                    >
                                                        <i className="fas fa-user me-1"></i> Umum
                                                    </button>
                                                </div>

                                                {/* Page Switcher for 2-page certificate */}
                                                {formData.page_count === 2 && !useSystemDefault && (
                                                    <div className="btn-group btn-group-sm ms-1">
                                                        <button
                                                            type="button"
                                                            className={`btn btn-sm ${previewActivePage === 1 ? "btn-teal-primary fw-semibold" : "btn-outline-secondary"}`}
                                                            onClick={() => setPreviewActivePage(1)}
                                                            title="Pratinjau Halaman 1 (Sertifikat Depan)"
                                                        >
                                                            <i className="fas fa-file me-1"></i> Hal 1
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={`btn btn-sm ${previewActivePage === 2 ? "btn-teal-primary fw-semibold" : "btn-outline-secondary"}`}
                                                            onClick={() => setPreviewActivePage(2)}
                                                            title="Pratinjau Halaman 2 (Transkrip Materi & JP)"
                                                        >
                                                            <i className="fas fa-list-ol me-1"></i> Hal 2
                                                        </button>
                                                    </div>
                                                )}

                                                {/* Zoom Controls */}
                                                <div className="d-flex align-items-center gap-1">
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary btn-sm px-2 py-0.5"
                                                        onClick={() => setPreviewScale(prev => Math.max(0.25, +(prev - 0.05).toFixed(2)))}
                                                        title="Perkecil (-5%)"
                                                    >
                                                        <i className="fas fa-minus small"></i>
                                                    </button>
                                                    <input
                                                        type="range"
                                                        min="0.25"
                                                        max="1.25"
                                                        step="0.02"
                                                        value={previewScale}
                                                        onChange={(e) => setPreviewScale(parseFloat(e.target.value))}
                                                        style={{ width: 65, cursor: "pointer" }}
                                                        title="Atur Skala Pratinjau (25% - 125%)"
                                                    />
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary btn-sm px-2 py-0.5"
                                                        onClick={() => setPreviewScale(prev => Math.min(1.25, +(prev + 0.05).toFixed(2)))}
                                                        title="Perbesar (+5%)"
                                                    >
                                                        <i className="fas fa-plus small"></i>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary btn-sm px-2 py-0.5"
                                                        onClick={handleFitScale}
                                                        title="Paskan Ukuran ke Bidang Tampilan (Fit)"
                                                    >
                                                        Fit
                                                    </button>
                                                    <span className="badge bg-light text-dark border font-monospace ms-0.5 fs-8">
                                                        {Math.round(previewScale * 100)}%
                                                    </span>
                                                </div>

                                                {/* Fullscreen Toggle Button */}
                                                <button
                                                    type="button"
                                                    className={`btn btn-sm px-2.5 py-0.5 ${isFullscreen ? "btn-teal-primary text-white" : "btn-outline-secondary"}`}
                                                    onClick={toggleFullscreen}
                                                    title={isFullscreen ? "Keluar Layar Penuh (Esc)" : "Pratinjau Layar Penuh (Fullscreen)"}
                                                >
                                                    <i className={`fas ${isFullscreen ? "fa-compress" : "fa-expand"} me-1`}></i>
                                                    <span className="d-none d-sm-inline">{isFullscreen ? "Keluar" : "Layar Penuh"}</span>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Preview Easel Stage with Exact Pixel Viewport and Outer Scroll Holder */}
                                        <div className="cert-preview-stage" ref={previewStageRef}>
                                            <div className="cert-preview-canvas-holder">
                                                <div
                                                    className="cert-preview-viewport"
                                                    style={{
                                                        width: `${Math.round(1414 * previewScale)}px`,
                                                        height: `${Math.round(1000 * previewScale)}px`
                                                    }}
                                                >
                                                    <div
                                                        className="cert-preview-wrapper"
                                                        style={{
                                                            transform: `scale(${previewScale})`,
                                                            transformOrigin: "0 0"
                                                        }}
                                                    >
                                                        <ModernCertificateDocument
                                                            certificate={dummyCertificate}
                                                            course={effectiveCourseForPreview}
                                                            templateConfig={previewConfig}
                                                            activePage={useSystemDefault ? 1 : previewActivePage}
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Footer Info & Quick Actions */}
                                        <div className="cert-preview-footer">
                                            <div className="d-flex align-items-center gap-1.5">
                                                <i className="fas fa-check-circle text-teal"></i>
                                                <span>A4 Landscape (29.7 × 21.0 cm) • Sinkronisasi otomatis secara *real-time*.</span>
                                            </div>
                                            <button
                                                type="button"
                                                className="btn btn-link text-teal text-decoration-none p-0 fs-8 fw-semibold"
                                                onClick={handleDownloadPptx}
                                                disabled={downloadingPptx}
                                            >
                                                <i className="fas fa-file-powerpoint text-danger me-1"></i>
                                                {downloadingPptx ? "Menyiapkan PPTX..." : "Unduh Master PPTX Kursus"}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* RIGHT: Customization Editor / Default Overview Panels */}
                                <div className="col-xl-5 col-lg-12">
                                    {useSystemDefault ? (
                                        /* COMPACT OFFICIAL SYSTEM DEFAULT PROFILE */
                                        <div className="cert-editor-card">
                                            <div className="card-body p-3.5">
                                                <div className="cert-default-profile-box">
                                                    <div className="d-flex align-items-center justify-content-between mb-2">
                                                        <span className="badge bg-success text-white px-2 py-0.5 fs-8">
                                                            <i className="fas fa-shield-alt me-1"></i> Format Baku Lembaga
                                                        </span>
                                                        <span className="badge bg-white text-muted border fs-8">
                                                            ISO 216 A4 Landscape
                                                        </span>
                                                    </div>
                                                    <h5 className="fw-bold text-dark mb-1">
                                                        Sertifikat Resmi Sekretariat Jenderal DPD RI
                                                    </h5>
                                                    <p className="text-muted small mb-0">
                                                        Kursus ini telah dikonfigurasi untuk langsung menerbitkan sertifikat kelulusan sah berstandar resmi lembaga tanpa perlu pengaturan manual.
                                                    </p>

                                                    {/* Official Specifications in a neat 2x2 grid */}
                                                    <div className="cert-spec-grid">
                                                        <div className="cert-spec-item">
                                                            <div className="cert-spec-icon">
                                                                <i className="fas fa-user-tie"></i>
                                                            </div>
                                                            <div>
                                                                <span className="cert-spec-label">Pengesahan</span>
                                                                <span className="cert-spec-val">Kepala Biro OKK</span>
                                                            </div>
                                                        </div>
                                                        <div className="cert-spec-item">
                                                            <div className="cert-spec-icon">
                                                                <i className="fas fa-stamp"></i>
                                                            </div>
                                                            <div>
                                                                <span className="cert-spec-label">Keabsahan</span>
                                                                <span className="cert-spec-val">Stempel Basah Setjen</span>
                                                            </div>
                                                        </div>
                                                        <div className="cert-spec-item">
                                                            <div className="cert-spec-icon">
                                                                <i className="fas fa-medal"></i>
                                                            </div>
                                                            <div>
                                                                <span className="cert-spec-label">Atribut Resmi</span>
                                                                <span className="cert-spec-val">Segel Emas &amp; Watermark</span>
                                                            </div>
                                                        </div>
                                                        <div className="cert-spec-item">
                                                            <div className="cert-spec-icon">
                                                                <i className="fas fa-qrcode"></i>
                                                            </div>
                                                            <div>
                                                                <span className="cert-spec-label">Verifikasi</span>
                                                                <span className="cert-spec-val">QR Code &amp; Token Digital</span>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Switch to Custom CTA */}
                                                    <div className="d-flex align-items-center justify-content-between pt-2 border-top flex-wrap gap-2">
                                                        <span className="text-muted small">Ingin mengubah warna, teks atau menyematkan tanda tangan Anda?</span>
                                                        <button
                                                            type="button"
                                                            className="btn btn-teal-primary btn-sm px-3 text-nowrap"
                                                            onClick={() => {
                                                                setUseSystemDefault(false);
                                                                setFormData(prev => ({ ...prev, use_system_default: false }));
                                                            }}
                                                        >
                                                            <i className="fas fa-paint-brush me-1"></i> Aktifkan Kustom
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Master PPTX Quick Download Card */}
                                                <div className="p-3 bg-light rounded-3 border mt-3 d-flex align-items-center justify-content-between gap-2">
                                                    <div className="d-flex align-items-center gap-2.5">
                                                        <div className="p-2 bg-white rounded border d-flex align-items-center justify-content-center" style={{ width: 40, height: 40 }}>
                                                            <i className="fas fa-file-powerpoint text-danger fs-5"></i>
                                                        </div>
                                                        <div>
                                                            <div className="fw-semibold small text-dark">Master Template PowerPoint (.pptx)</div>
                                                            <div className="text-muted fs-8">Template baku siap pakai untuk kursus ini.</div>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-teal btn-sm text-nowrap"
                                                        onClick={handleDownloadPptx}
                                                        disabled={downloadingPptx}
                                                    >
                                                        <i className="fas fa-download me-1"></i> {downloadingPptx ? "Mengunduh..." : "Unduh PPTX"}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        /* CUSTOMIZATION EDITOR TABS */
                                        <div className="cert-editor-card">
                                            {/* Sub Tab Navigation Pills */}
                                            <div className="cert-nav-pills">
                                                <button
                                                    type="button"
                                                    className={`cert-nav-pill-btn ${activeSection === "theme" ? "active" : ""}`}
                                                    onClick={() => setActiveSection("theme")}
                                                >
                                                    <i className="fas fa-palette"></i>
                                                    <span>Tema &amp; Warna</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`cert-nav-pill-btn ${activeSection === "statement" ? "active" : ""}`}
                                                    onClick={() => setActiveSection("statement")}
                                                >
                                                    <i className="fas fa-font"></i>
                                                    <span>Narasi &amp; Teks</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`cert-nav-pill-btn ${activeSection === "signature" ? "active" : ""}`}
                                                    onClick={() => setActiveSection("signature")}
                                                >
                                                    <i className="fas fa-pen-nib"></i>
                                                    <span>Tanda Tangan</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`cert-nav-pill-btn ${activeSection === "page2" ? "active" : ""}`}
                                                    onClick={() => {
                                                        setActiveSection("page2");
                                                        if (formData.page_count === 2) {
                                                            setPreviewActivePage(2);
                                                        }
                                                    }}
                                                >
                                                    <i className="fas fa-list-ol"></i>
                                                    <span>Halaman 2 (Materi &amp; JP)</span>
                                                    {formData.page_count === 2 && (
                                                        <span className="badge bg-teal text-white ms-1" style={{ fontSize: '9px', padding: '2px 5px', borderRadius: '4px' }}>2 Hal</span>
                                                    )}
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`cert-nav-pill-btn ${activeSection === "assets" ? "active" : ""}`}
                                                    onClick={() => setActiveSection("assets")}
                                                >
                                                    <i className="fas fa-image"></i>
                                                    <span>Latar &amp; File</span>
                                                </button>
                                            </div>

                                            <div className="card-body p-3">
                                                {/* SECTION 1: THEME & VISUAL */}
                                                {activeSection === "theme" && (
                                                    <div className="cert-section-pane">
                                                        {/* Format Halaman Sertifikat (1 vs 2 Halaman) */}
                                                        <div className="mb-3 p-2.5 bg-light rounded-3 border">
                                                            <div className="d-flex align-items-center justify-content-between mb-2">
                                                                <label className="form-label fw-bold small text-dark mb-0">
                                                                    <i className="fas fa-file-invoice text-teal me-1"></i> Format Jumlah Halaman
                                                                </label>
                                                                <span className={`badge ${formData.page_count === 2 ? 'bg-teal text-white' : 'bg-secondary-subtle text-secondary'} fs-8`}>
                                                                    {formData.page_count === 2 ? '2 Halaman (Depan + Transkrip)' : '1 Halaman (Muka Tunggal)'}
                                                                </span>
                                                            </div>
                                                            <div className="btn-group w-100 btn-group-sm">
                                                                <button
                                                                    type="button"
                                                                    className={`btn ${formData.page_count !== 2 ? 'btn-teal-primary' : 'btn-outline-secondary'}`}
                                                                    onClick={() => {
                                                                        setFormData(prev => ({ ...prev, page_count: 1 }));
                                                                        setPreviewActivePage(1);
                                                                    }}
                                                                >
                                                                    <i className="fas fa-file me-1"></i> 1 Halaman (Standar)
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className={`btn ${formData.page_count === 2 ? 'btn-teal-primary' : 'btn-outline-secondary'}`}
                                                                    onClick={() => {
                                                                        setFormData(prev => ({ ...prev, page_count: 2 }));
                                                                        setPreviewActivePage(2);
                                                                    }}
                                                                >
                                                                    <i className="fas fa-copy me-1"></i> 2 Halaman (+ Transkrip Materi)
                                                                </button>
                                                            </div>
                                                            {formData.page_count === 2 && (
                                                                <div className="mt-2 text-muted fs-8 d-flex align-items-center justify-content-between">
                                                                    <span>Halaman 2 memuat daftar materi pembelajaran &amp; rincian JP.</span>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-link text-teal text-decoration-none p-0 fs-8 fw-semibold"
                                                                        onClick={() => {
                                                                            setActiveSection("page2");
                                                                            setPreviewActivePage(2);
                                                                        }}
                                                                    >
                                                                        Kelola Tabel &rarr;
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="mb-3">
                                                            <label className="form-label fw-bold small text-dark mb-1.5">
                                                                Preset Palet Warna Resmi
                                                            </label>
                                                            <div className="row g-1.5">
                                                                {COLOR_PRESETS.map((preset, idx) => (
                                                                    <div key={idx} className="col-6">
                                                                        <button
                                                                            type="button"
                                                                            className={`btn btn-outline-secondary w-100 text-start p-2 d-flex align-items-center justify-content-between cert-preset-btn ${formData.primary_color === preset.primary && formData.accent_color === preset.accent ? "active-preset" : ""}`}
                                                                            onClick={() => handleColorPreset(preset)}
                                                                        >
                                                                            <span className="small fw-semibold text-truncate fs-8">{preset.label}</span>
                                                                            <div className="d-flex gap-1 flex-shrink-0 ms-1">
                                                                                <span className="color-swatch-chip" style={{ backgroundColor: preset.primary }} />
                                                                                <span className="color-swatch-chip" style={{ backgroundColor: preset.accent }} />
                                                                            </div>
                                                                        </button>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>

                                                        <div className="row g-2 mb-3">
                                                            <div className="col-6">
                                                                <label className="form-label fs-8 fw-semibold text-muted mb-1">Warna Utama (Primary)</label>
                                                                <div className="input-group input-group-sm">
                                                                    <input
                                                                        type="color"
                                                                        className="form-control form-control-color"
                                                                        name="primary_color"
                                                                        value={formData.primary_color || "#0d5c3a"}
                                                                        onChange={handleInputChange}
                                                                        style={{ width: "42px", height: "31px", padding: "2px" }}
                                                                    />
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm text-uppercase font-monospace"
                                                                        name="primary_color"
                                                                        value={formData.primary_color || "#0d5c3a"}
                                                                        onChange={handleInputChange}
                                                                    />
                                                                </div>
                                                            </div>
                                                            <div className="col-6">
                                                                <label className="form-label fs-8 fw-semibold text-muted mb-1">Warna Aksen (Gold/Highlight)</label>
                                                                <div className="input-group input-group-sm">
                                                                    <input
                                                                        type="color"
                                                                        className="form-control form-control-color"
                                                                        name="accent_color"
                                                                        value={formData.accent_color || "#c59b27"}
                                                                        onChange={handleInputChange}
                                                                        style={{ width: "42px", height: "31px", padding: "2px" }}
                                                                    />
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm text-uppercase font-monospace"
                                                                        name="accent_color"
                                                                        value={formData.accent_color || "#c59b27"}
                                                                        onChange={handleInputChange}
                                                                    />
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="mb-3">
                                                            <label className="form-label fw-bold small text-dark mb-1.5">
                                                                Kombinasi Tipografi
                                                            </label>
                                                            <div className="d-flex flex-column gap-1.5">
                                                                {FONT_PRESETS.map((f, idx) => (
                                                                    <button
                                                                        key={idx}
                                                                        type="button"
                                                                        className={`btn btn-outline-secondary text-start p-2 cert-preset-btn ${formData.title_font === f.title ? "active-preset" : ""}`}
                                                                        onClick={() => handleFontPreset(f)}
                                                                    >
                                                                        <div className="fw-semibold fs-8">{f.label}</div>
                                                                        <div className="text-muted fs-8">{f.title} &amp; {f.body}</div>
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>

                                                        <div>
                                                            <label className="form-label fw-bold small text-dark mb-1.5">
                                                                Elemen Visual Tambahan
                                                            </label>
                                                            <div className="d-flex flex-column gap-2 bg-light p-2.5 rounded-3 border">
                                                                <div className="form-check form-switch mb-0">
                                                                    <input
                                                                        className="form-check-input"
                                                                        type="checkbox"
                                                                        id="show_gold_seal"
                                                                        name="show_gold_seal"
                                                                        checked={formData.show_gold_seal}
                                                                        onChange={handleInputChange}
                                                                    />
                                                                    <label className="form-check-label fs-8" htmlFor="show_gold_seal">
                                                                        Tampilkan Segel Medali Emas (*Gold Seal*)
                                                                    </label>
                                                                </div>
                                                                <div className="form-check form-switch mb-0">
                                                                    <input
                                                                        className="form-check-input"
                                                                        type="checkbox"
                                                                        id="show_watermark"
                                                                        name="show_watermark"
                                                                        checked={formData.show_watermark}
                                                                        onChange={handleInputChange}
                                                                    />
                                                                    <label className="form-check-label fs-8" htmlFor="show_watermark">
                                                                        Tampilkan Watermark Garuda / Lambang di Latar
                                                                    </label>
                                                                </div>
                                                                <div className="form-check form-switch mb-0">
                                                                    <input
                                                                        className="form-check-input"
                                                                        type="checkbox"
                                                                        id="show_logo_left"
                                                                        name="show_logo_left"
                                                                        checked={formData.show_logo_left !== false}
                                                                        onChange={handleInputChange}
                                                                    />
                                                                    <label className="form-check-label fs-8" htmlFor="show_logo_left">
                                                                        Tampilkan Logo Kiri Atas (Setjen DPD RI / Lembaga)
                                                                    </label>
                                                                </div>
                                                                <div className="form-check form-switch mb-0">
                                                                    <input
                                                                        className="form-check-input"
                                                                        type="checkbox"
                                                                        id="show_bpsdm_logo"
                                                                        name="show_bpsdm_logo"
                                                                        checked={formData.show_bpsdm_logo !== false}
                                                                        onChange={handleInputChange}
                                                                    />
                                                                    <label className="form-check-label fs-8" htmlFor="show_bpsdm_logo">
                                                                        Tampilkan Logo Kanan Atas (LMSetjen DPD RI / Mitra)
                                                                    </label>
                                                                </div>
                                                                <div className="form-check form-switch mb-0">
                                                                    <input
                                                                        className="form-check-input"
                                                                        type="checkbox"
                                                                        id="show_predicate"
                                                                        name="show_predicate"
                                                                        checked={formData.show_predicate !== false}
                                                                        onChange={handleInputChange}
                                                                    />
                                                                    <label className="form-check-label fs-8" htmlFor="show_predicate">
                                                                        Tampilkan Predikat Kelulusan (*Sangat Memuaskan, Memuaskan, Cukup Memuaskan*)
                                                                    </label>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Kustomisasi Logo Kop Sertifikat */}
                                                        <div className="mt-3">
                                                            <label className="form-label fw-bold small text-dark mb-1.5">
                                                                <i className="fas fa-images text-teal me-1"></i> Kustomisasi Logo Kop Sertifikat (Kiri &amp; Kanan Atas)
                                                            </label>
                                                            <div className="row g-2">
                                                                {/* Logo Kiri Atas */}
                                                                <div className="col-12 col-sm-6">
                                                                    <div className="p-2.5 bg-light rounded-3 border h-100 d-flex flex-column justify-content-between">
                                                                        <div>
                                                                            <span className="fw-semibold fs-8 text-dark d-block mb-1">Logo Kiri Atas</span>
                                                                            <p className="text-muted fs-8 mb-2">Default: Logo Setjen DPD RI</p>
                                                                            <div
                                                                                className={`cert-dropzone p-2 text-center ${isDraggingLogoLeft ? "dragging" : ""}`}
                                                                                onDragOver={(e) => { e.preventDefault(); setIsDraggingLogoLeft(true); }}
                                                                                onDragLeave={() => setIsDraggingLogoLeft(false)}
                                                                                onDrop={(e) => {
                                                                                    e.preventDefault();
                                                                                    setIsDraggingLogoLeft(false);
                                                                                    if (e.dataTransfer.files?.[0]) handleLogoLeftFileSelect(e.dataTransfer.files[0]);
                                                                                }}
                                                                                onClick={() => logoLeftInputRef.current?.click()}
                                                                                style={{ cursor: "pointer", minHeight: "85px" }}
                                                                            >
                                                                                <input
                                                                                    type="file"
                                                                                    ref={logoLeftInputRef}
                                                                                    className="d-none"
                                                                                    accept="image/*"
                                                                                    onChange={(e) => handleLogoLeftFileSelect(e.target.files?.[0])}
                                                                                />
                                                                                {logoLeftPreview || (!removeLogoLeft && formData.logo_left_url) ? (
                                                                                    <div className="d-flex flex-column align-items-center">
                                                                                        <img
                                                                                            src={logoLeftPreview || formData.logo_left_url}
                                                                                            alt="Logo Kiri Atas"
                                                                                            style={{ maxHeight: "50px", maxWidth: "100%", objectFit: "contain" }}
                                                                                            className="mb-1"
                                                                                        />
                                                                                        <span className="text-teal fs-8 fw-semibold">Klik ganti logo</span>
                                                                                    </div>
                                                                                ) : (
                                                                                    <div>
                                                                                        <i className="fas fa-cloud-arrow-up text-muted fs-5 mb-1"></i>
                                                                                        <p className="mb-0 fs-8 text-muted">Upload logo kustom</p>
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                        {(logoLeftPreview || (!removeLogoLeft && formData.logo_left_url)) && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-link text-danger text-decoration-none p-0 fs-8 mt-1.5 align-self-start"
                                                                                onClick={handleResetLogoLeft}
                                                                            >
                                                                                <i className="fas fa-trash-alt me-1"></i> Reset ke Default
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>

                                                                {/* Logo Kanan Atas */}
                                                                <div className="col-12 col-sm-6">
                                                                    <div className="p-2.5 bg-light rounded-3 border h-100 d-flex flex-column justify-content-between">
                                                                        <div>
                                                                            <span className="fw-semibold fs-8 text-dark d-block mb-1">Logo Kanan Atas</span>
                                                                            <p className="text-muted fs-8 mb-2">Default: Logo LMSetjen DPD RI</p>
                                                                            <div
                                                                                className={`cert-dropzone p-2 text-center ${isDraggingLogoRight ? "dragging" : ""}`}
                                                                                onDragOver={(e) => { e.preventDefault(); setIsDraggingLogoRight(true); }}
                                                                                onDragLeave={() => setIsDraggingLogoRight(false)}
                                                                                onDrop={(e) => {
                                                                                    e.preventDefault();
                                                                                    setIsDraggingLogoRight(false);
                                                                                    if (e.dataTransfer.files?.[0]) handleLogoRightFileSelect(e.dataTransfer.files[0]);
                                                                                }}
                                                                                onClick={() => logoRightInputRef.current?.click()}
                                                                                style={{ cursor: "pointer", minHeight: "85px" }}
                                                                            >
                                                                                <input
                                                                                    type="file"
                                                                                    ref={logoRightInputRef}
                                                                                    className="d-none"
                                                                                    accept="image/*"
                                                                                    onChange={(e) => handleLogoRightFileSelect(e.target.files?.[0])}
                                                                                />
                                                                                {logoRightPreview || (!removeLogoRight && formData.logo_right_url) ? (
                                                                                    <div className="d-flex flex-column align-items-center">
                                                                                        <img
                                                                                            src={logoRightPreview || formData.logo_right_url}
                                                                                            alt="Logo Kanan Atas"
                                                                                            style={{ maxHeight: "50px", maxWidth: "100%", objectFit: "contain" }}
                                                                                            className="mb-1"
                                                                                        />
                                                                                        <span className="text-teal fs-8 fw-semibold">Klik ganti logo</span>
                                                                                    </div>
                                                                                ) : (
                                                                                    <div>
                                                                                        <i className="fas fa-cloud-arrow-up text-muted fs-5 mb-1"></i>
                                                                                        <p className="mb-0 fs-8 text-muted">Upload logo kustom</p>
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                        {(logoRightPreview || (!removeLogoRight && formData.logo_right_url)) && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-link text-danger text-decoration-none p-0 fs-8 mt-1.5 align-self-start"
                                                                                onClick={handleResetLogoRight}
                                                                            >
                                                                                <i className="fas fa-trash-alt me-1"></i> Reset ke Default
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* SECTION 2: STATEMENT & TEXT */}
                                                {activeSection === "statement" && (
                                                    <div className="cert-section-pane">
                                                        <div className="row g-2 mb-2.5">
                                                            <div className="col-6">
                                                                <label className="form-label fs-8 fw-bold text-dark mb-1">Judul Sertifikat</label>
                                                                <input
                                                                    type="text"
                                                                    className="form-control form-control-sm"
                                                                    name="certificate_title"
                                                                    value={formData.certificate_title || ""}
                                                                    onChange={handleInputChange}
                                                                    placeholder="Contoh: SERTIFIKAT KELULUSAN"
                                                                />
                                                            </div>
                                                            <div className="col-6">
                                                                <label className="form-label fs-8 fw-bold text-dark mb-1">Subjudul Bahasa Inggris</label>
                                                                <input
                                                                    type="text"
                                                                    className="form-control form-control-sm"
                                                                    name="certificate_subtitle"
                                                                    value={formData.certificate_subtitle || ""}
                                                                    onChange={handleInputChange}
                                                                    placeholder="Contoh: Certificate of Completion"
                                                                />
                                                            </div>
                                                        </div>

                                                        <div className="mb-2.5">
                                                            <label className="form-label fs-8 fw-bold text-dark mb-1">
                                                                Pernyataan Kelulusan (*Statement Text*)
                                                            </label>
                                                            <textarea
                                                                className="form-control form-control-sm"
                                                                rows={3}
                                                                name="statement_text"
                                                                value={formData.statement_text || ""}
                                                                onChange={handleInputChange}
                                                                placeholder="Tuliskan pernyataan kelulusan yang mencerminkan standar capaian kursus..."
                                                            />
                                                            <div className="form-text fs-8 text-muted mt-1">
                                                                Teks diletakkan di antara nama peserta dan judul kursus.
                                                            </div>
                                                        </div>

                                                        <div>
                                                            <label className="form-label fw-bold fs-8 text-dark mb-1">
                                                                Variabel Otomatis (Klik untuk Salin)
                                                            </label>
                                                            <div className="cert-var-cloud">
                                                                {VARIABLE_DICTIONARY.map((v, i) => (
                                                                    <button
                                                                        key={i}
                                                                        type="button"
                                                                        className="cert-var-chip"
                                                                        onClick={() => handleCopyTag(v.tag)}
                                                                        title={v.desc}
                                                                    >
                                                                        <span>{v.tag}</span>
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* SECTION 3: SIGNATURE & ENDORSEMENT */}
                                                {activeSection === "signature" && (
                                                    <div className="cert-section-pane">
                                                        {/* Pejabat Pengesah Kedinasan */}
                                                        <div className="p-3 bg-light rounded-3 border mb-3">
                                                            <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
                                                                <div className="d-flex align-items-center gap-1.5">
                                                                    <i className="fas fa-user-tie text-teal"></i>
                                                                    <span className="fw-bold fs-8 text-dark">Pejabat Pengesah Kedinasan</span>
                                                                </div>
                                                                <span className="badge bg-teal-subtle text-teal fs-8">Pengesah Resmi</span>
                                                            </div>

                                                            <div className="row g-2 mb-2">
                                                                <div className="col-12 col-sm-6">
                                                                    <label className="form-label fs-8 fw-semibold text-muted mb-1">Nama Pejabat</label>
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm"
                                                                        name="signatory_name"
                                                                        value={formData.signatory_name || ""}
                                                                        onChange={handleInputChange}
                                                                        placeholder="Contoh: Dr. Fitriani, A.P., M.Si."
                                                                    />
                                                                </div>
                                                                <div className="col-12 col-sm-6">
                                                                    <label className="form-label fs-8 fw-semibold text-muted mb-1">NIP Pejabat</label>
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm"
                                                                        name="signatory_nip"
                                                                        value={formData.signatory_nip || ""}
                                                                        onChange={handleInputChange}
                                                                        placeholder="Contoh: 19741017 199311 2 001"
                                                                    />
                                                                </div>
                                                                <div className="col-12 col-sm-6">
                                                                    <label className="form-label fs-8 fw-semibold text-muted mb-1">Jabatan Pejabat</label>
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm"
                                                                        name="signatory_title"
                                                                        value={formData.signatory_title || ""}
                                                                        onChange={handleInputChange}
                                                                        placeholder="Contoh: Kepala Biro Organisasi Keanggotaan dan Kepegawaian"
                                                                    />
                                                                </div>
                                                                <div className="col-12 col-sm-6">
                                                                    <label className="form-label fs-8 fw-semibold text-muted mb-1">Unit / Instansi</label>
                                                                    <input
                                                                        type="text"
                                                                        className="form-control form-control-sm"
                                                                        name="signatory_sub_title"
                                                                        value={formData.signatory_sub_title || ""}
                                                                        onChange={handleInputChange}
                                                                        placeholder="Contoh: Sekretariat Jenderal DPD RI"
                                                                    />
                                                                </div>
                                                            </div>

                                                            {/* Tanda Tangan Pejabat Pengesah */}
                                                            <div className="mb-2.5">
                                                                <label className="form-label fs-8 fw-semibold text-dark mb-1">
                                                                    Tanda Tangan Pejabat (PNG Transparan)
                                                                </label>
                                                                <div
                                                                    className={`cert-dropzone p-2.5 ${isDraggingSignatorySig ? "dragging" : ""}`}
                                                                    onDragOver={(e) => { e.preventDefault(); setIsDraggingSignatorySig(true); }}
                                                                    onDragLeave={() => setIsDraggingSignatorySig(false)}
                                                                    onDrop={(e) => {
                                                                        e.preventDefault();
                                                                        setIsDraggingSignatorySig(false);
                                                                        if (e.dataTransfer.files?.[0]) handleSignatorySigFileSelect(e.dataTransfer.files[0]);
                                                                    }}
                                                                    onClick={() => signatorySigInputRef.current?.click()}
                                                                    style={{ cursor: "pointer" }}
                                                                >
                                                                    <input
                                                                        type="file"
                                                                        ref={signatorySigInputRef}
                                                                        className="d-none"
                                                                        accept="image/*"
                                                                        onChange={(e) => handleSignatorySigFileSelect(e.target.files?.[0])}
                                                                    />
                                                                    {signatorySigPreview || (!removeSignatorySig && formData.signatory_signature_url) ? (
                                                                        <div className="d-flex flex-column align-items-center">
                                                                            <img
                                                                                src={signatorySigPreview || formData.signatory_signature_url}
                                                                                alt="Tanda Tangan Pejabat"
                                                                                style={{ maxHeight: "55px", objectFit: "contain" }}
                                                                                className="mb-1"
                                                                            />
                                                                            <span className="text-teal fs-8 fw-semibold">Klik untuk mengganti gambar</span>
                                                                        </div>
                                                                    ) : (
                                                                        <div>
                                                                            <i className="fas fa-file-signature text-muted fs-4 mb-1"></i>
                                                                            <p className="mb-0 fs-8 text-muted">
                                                                                Default: TTD Resmi Biro OKK. <strong>Klik untuk unggah khusus</strong>
                                                                            </p>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                {(signatorySigPreview || (!removeSignatorySig && formData.signatory_signature_url)) && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-link text-danger text-decoration-none p-0 fs-8 mt-1"
                                                                        onClick={handleResetSignatorySig}
                                                                    >
                                                                        <i className="fas fa-trash-alt me-1"></i> Reset ke TTD Default
                                                                    </button>
                                                                )}
                                                            </div>

                                                            {/* Stempel Instansi */}
                                                            <div className="pt-2 border-top">
                                                                <div className="d-flex align-items-center justify-content-between mb-2">
                                                                    <div className="form-check form-switch mb-0">
                                                                        <input
                                                                            className="form-check-input"
                                                                            type="checkbox"
                                                                            id="show_stamp"
                                                                            name="show_stamp"
                                                                            checked={formData.show_stamp !== false}
                                                                            onChange={handleInputChange}
                                                                        />
                                                                        <label className="form-check-label fw-bold fs-8 text-dark" htmlFor="show_stamp">
                                                                            Aktifkan Stempel Instansi
                                                                        </label>
                                                                    </div>
                                                                    <span className={`badge ${formData.show_stamp !== false ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-secondary'} fs-8`}>
                                                                        {formData.show_stamp !== false ? "Stempel Aktif" : "Stempel Nonaktif"}
                                                                    </span>
                                                                </div>

                                                                {formData.show_stamp !== false && (
                                                                    <div className="p-2 bg-white rounded border">
                                                                        <label className="form-label fs-8 fw-semibold text-muted mb-1">
                                                                            Kustomisasi Gambar Stempel (Opsional, PNG Transparan)
                                                                        </label>
                                                                        <div
                                                                            className={`cert-dropzone p-2 text-center ${isDraggingStamp ? "dragging" : ""}`}
                                                                            onDragOver={(e) => { e.preventDefault(); setIsDraggingStamp(true); }}
                                                                            onDragLeave={() => setIsDraggingStamp(false)}
                                                                            onDrop={(e) => {
                                                                                e.preventDefault();
                                                                                setIsDraggingStamp(false);
                                                                                if (e.dataTransfer.files?.[0]) handleStampFileSelect(e.dataTransfer.files[0]);
                                                                            }}
                                                                            onClick={() => stampInputRef.current?.click()}
                                                                            style={{ cursor: "pointer", minHeight: "70px" }}
                                                                        >
                                                                            <input
                                                                                type="file"
                                                                                ref={stampInputRef}
                                                                                className="d-none"
                                                                                accept="image/*"
                                                                                onChange={(e) => handleStampFileSelect(e.target.files?.[0])}
                                                                            />
                                                                            {stampPreview || (!removeStamp && formData.stamp_image_url) ? (
                                                                                <div className="d-flex flex-column align-items-center">
                                                                                    <img
                                                                                        src={stampPreview || formData.stamp_image_url}
                                                                                        alt="Stempel Instansi"
                                                                                        style={{ maxHeight: "50px", objectFit: "contain" }}
                                                                                        className="mb-1"
                                                                                    />
                                                                                    <span className="text-teal fs-8 fw-semibold">Klik ganti stempel</span>
                                                                                </div>
                                                                            ) : (
                                                                                <div>
                                                                                    <i className="fas fa-stamp text-muted fs-4 mb-1"></i>
                                                                                    <p className="mb-0 fs-8 text-muted">
                                                                                        Default: Stempel Basah Sekretariat Jenderal DPD RI. Klik untuk unggah kustom.
                                                                                    </p>
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                        {(stampPreview || (!removeStamp && formData.stamp_image_url)) && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-link text-danger text-decoration-none p-0 fs-8 mt-1"
                                                                                onClick={handleResetStamp}
                                                                            >
                                                                                <i className="fas fa-trash-alt me-1"></i> Reset ke Stempel Default
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* Instructor Signature Customization */}
                                                        <div>
                                                            <div className="form-check form-switch mb-2.5">
                                                                <input
                                                                    className="form-check-input"
                                                                    type="checkbox"
                                                                    id="show_instructor_signature"
                                                                    name="show_instructor_signature"
                                                                    checked={formData.show_instructor_signature}
                                                                    onChange={handleInputChange}
                                                                />
                                                                <label className="form-check-label fw-bold fs-8 text-dark" htmlFor="show_instructor_signature">
                                                                    Sematkan Tanda Tangan Saya Sebagai Instruktur
                                                                </label>
                                                            </div>

                                                            {formData.show_instructor_signature && (
                                                                <div className="p-2.5 bg-teal-subtle rounded-3 border border-teal-subtle">
                                                                    <div className="mb-2">
                                                                        <label className="form-label fs-8 fw-bold text-dark mb-1">
                                                                            Gelar / Peran Instruktur di Sertifikat
                                                                        </label>
                                                                        <input
                                                                            type="text"
                                                                            className="form-control form-control-sm"
                                                                            name="instructor_title"
                                                                            value={formData.instructor_title || ""}
                                                                            onChange={handleInputChange}
                                                                            placeholder="Contoh: Instruktur Pengampu / Fasilitator Ahli"
                                                                        />
                                                                    </div>

                                                                    <div>
                                                                        <label className="form-label fs-8 fw-bold text-dark mb-1">
                                                                            Unggah Tanda Tangan Digital (PNG Transparan)
                                                                        </label>
                                                                        <div
                                                                            className={`cert-dropzone p-2.5 ${isDraggingSig ? "dragging" : ""}`}
                                                                            onDragOver={(e) => { e.preventDefault(); setIsDraggingSig(true); }}
                                                                            onDragLeave={() => setIsDraggingSig(false)}
                                                                            onDrop={(e) => {
                                                                                e.preventDefault();
                                                                                setIsDraggingSig(false);
                                                                                if (e.dataTransfer.files?.[0]) handleSigFileSelect(e.dataTransfer.files[0]);
                                                                            }}
                                                                            onClick={() => sigInputRef.current?.click()}
                                                                        >
                                                                            <input
                                                                                type="file"
                                                                                ref={sigInputRef}
                                                                                className="d-none"
                                                                                accept="image/*"
                                                                                onChange={(e) => handleSigFileSelect(e.target.files?.[0])}
                                                                            />
                                                                            {sigPreview || formData.instructor_signature_url ? (
                                                                                <div className="d-flex flex-column align-items-center">
                                                                                    <img
                                                                                        src={sigPreview || formData.instructor_signature_url}
                                                                                        alt="Tanda Tangan Instruktur"
                                                                                        style={{ maxHeight: "55px", objectFit: "contain" }}
                                                                                        className="mb-1"
                                                                                    />
                                                                                    <span className="text-teal fs-8 fw-semibold">Klik untuk mengganti gambar</span>
                                                                                </div>
                                                                            ) : (
                                                                                <div>
                                                                                    <i className="fas fa-file-signature text-muted fs-4 mb-1"></i>
                                                                                    <p className="mb-0 fs-8 text-muted">
                                                                                        Tarik &amp; lepas gambar tanda tangan transparan di sini, atau <strong>klik untuk telusuri</strong>
                                                                                    </p>
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* SECTION: PAGE 2 (CURRICULUM & TRAINING HOURS) */}
                                                {activeSection === "page2" && (
                                                    <div className="cert-section-pane">
                                                        {/* Switcher 1 vs 2 Halaman */}
                                                        <div className="p-2.5 bg-light rounded-3 border mb-3">
                                                            <div className="d-flex align-items-center justify-content-between mb-2">
                                                                <label className="form-label fw-bold small text-dark mb-0">
                                                                    <i className="fas fa-file-invoice text-teal me-1"></i> Mode Halaman Sertifikat
                                                                </label>
                                                                <span className={`badge ${formData.page_count === 2 ? 'bg-teal text-white' : 'bg-secondary-subtle text-secondary'} fs-8`}>
                                                                    {formData.page_count === 2 ? '2 Halaman Aktif' : '1 Halaman (Muka Tunggal)'}
                                                                </span>
                                                            </div>
                                                            <div className="btn-group w-100 btn-group-sm">
                                                                <button
                                                                    type="button"
                                                                    className={`btn ${formData.page_count !== 2 ? 'btn-teal-primary' : 'btn-outline-secondary'}`}
                                                                    onClick={() => {
                                                                        setFormData(prev => ({ ...prev, page_count: 1 }));
                                                                        setPreviewActivePage(1);
                                                                    }}
                                                                >
                                                                    <i className="fas fa-file me-1"></i> 1 Halaman Saja
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className={`btn ${formData.page_count === 2 ? 'btn-teal-primary' : 'btn-outline-secondary'}`}
                                                                    onClick={() => {
                                                                        setFormData(prev => ({ ...prev, page_count: 2 }));
                                                                        setPreviewActivePage(2);
                                                                    }}
                                                                >
                                                                    <i className="fas fa-copy me-1"></i> 2 Halaman (Sertifikat + Transkrip Materi)
                                                                </button>
                                                            </div>
                                                        </div>

                                                        {formData.page_count === 2 ? (
                                                            <>
                                                                {/* Judul & Subjudul Halaman 2 */}
                                                                <div className="row g-2 mb-3">
                                                                    <div className="col-12 col-sm-6">
                                                                        <label className="form-label fs-8 fw-bold text-dark mb-1">Judul Halaman 2</label>
                                                                        <input
                                                                            type="text"
                                                                            className="form-control form-control-sm"
                                                                            name="second_page_title"
                                                                            value={formData.second_page_title || ""}
                                                                            onChange={handleInputChange}
                                                                            placeholder="Contoh: DAFTAR MATERI PELATIHAN"
                                                                        />
                                                                    </div>
                                                                    <div className="col-12 col-sm-6">
                                                                        <label className="form-label fs-8 fw-bold text-dark mb-1">Subjudul Bahasa Inggris</label>
                                                                        <input
                                                                            type="text"
                                                                            className="form-control form-control-sm"
                                                                            name="second_page_subtitle"
                                                                            value={formData.second_page_subtitle || ""}
                                                                            onChange={handleInputChange}
                                                                            placeholder="Contoh: Course Curriculum & Training Hours"
                                                                        />
                                                                    </div>
                                                                </div>

                                                                {/* Tabel Materi & JP Editor */}
                                                                <div className="mb-3">
                                                                    <div className="d-flex align-items-center justify-content-between mb-2 flex-wrap gap-1">
                                                                        <label className="form-label fw-bold small text-dark mb-0">
                                                                            <i className="fas fa-table-list text-teal me-1"></i> Rincian Materi &amp; Jam Pelatihan (JP)
                                                                        </label>
                                                                        <div className="d-flex align-items-center gap-1">
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-teal btn-sm py-0.5 px-2 fs-8"
                                                                                onClick={handleImportFromCourseCurriculum}
                                                                                title="Otomatis isi materi dari modul kursus"
                                                                            >
                                                                                <i className="fas fa-cloud-arrow-down me-1"></i> Tarik dari Silabus
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-teal-primary btn-sm py-0.5 px-2 fs-8"
                                                                                onClick={handleAddCurriculumRow}
                                                                            >
                                                                                <i className="fas fa-plus me-1"></i> Tambah Baris
                                                                            </button>
                                                                        </div>
                                                                    </div>

                                                                    <div className="table-responsive border rounded-3 bg-white p-1" style={{ maxHeight: '280px', overflowY: 'auto' }}>
                                                                        <table className="table table-sm table-hover align-middle mb-0" style={{ fontSize: '12px' }}>
                                                                            <thead className="table-light">
                                                                                <tr>
                                                                                    <th style={{ width: '45px', textAlign: 'center' }}>No</th>
                                                                                    <th>Materi Pembelajaran</th>
                                                                                    <th style={{ width: '90px', textAlign: 'center' }}>JP</th>
                                                                                    <th style={{ width: '40px', textAlign: 'center' }}>Aksi</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {(formData.curriculum_table_data || []).map((row, idx) => (
                                                                                    <tr key={idx}>
                                                                                        <td style={{ textAlign: 'center', fontWeight: 'bold' }}>
                                                                                            {row.no || idx + 1}
                                                                                        </td>
                                                                                        <td>
                                                                                            <input
                                                                                                type="text"
                                                                                                className="form-control form-control-sm py-0.5 px-1.5 fs-8"
                                                                                                value={row.title || ""}
                                                                                                onChange={(e) => handleCurriculumRowChange(idx, "title", e.target.value)}
                                                                                                placeholder="Nama materi pokok / silabus"
                                                                                            />
                                                                                        </td>
                                                                                        <td>
                                                                                            <div className="input-group input-group-sm">
                                                                                                <input
                                                                                                    type="number"
                                                                                                    min="0"
                                                                                                    className="form-control form-control-sm py-0.5 px-1 text-center font-monospace fs-8"
                                                                                                    value={row.jp !== undefined ? row.jp : 2}
                                                                                                    onChange={(e) => handleCurriculumRowChange(idx, "jp", e.target.value)}
                                                                                                />
                                                                                                <span className="input-group-text py-0.5 px-1 fs-8">JP</span>
                                                                                            </div>
                                                                                        </td>
                                                                                        <td style={{ textAlign: 'center' }}>
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-link text-danger p-0 fs-8"
                                                                                                onClick={() => handleRemoveCurriculumRow(idx)}
                                                                                                title="Hapus baris ini"
                                                                                            >
                                                                                                <i className="fas fa-trash-alt"></i>
                                                                                            </button>
                                                                                        </td>
                                                                                    </tr>
                                                                                ))}
                                                                                {(!formData.curriculum_table_data || formData.curriculum_table_data.length === 0) && (
                                                                                    <tr>
                                                                                        <td colSpan={4} className="text-center text-muted py-3 fs-8">
                                                                                            Belum ada baris materi. Klik <strong>Tambah Baris</strong> atau <strong>Tarik dari Silabus</strong>.
                                                                                        </td>
                                                                                    </tr>
                                                                                )}
                                                                            </tbody>
                                                                            <tfoot className="table-light">
                                                                                <tr>
                                                                                    <td colSpan={2} className="text-end fw-bold py-1.5 fs-8 text-dark">
                                                                                        Total Beban Belajar:
                                                                                    </td>
                                                                                    <td className="text-center fw-bold py-1.5 text-teal font-monospace fs-8">
                                                                                        {(formData.curriculum_table_data || []).reduce((acc, r) => acc + (Number(r.jp) || 0), 0)} JP
                                                                                    </td>
                                                                                    <td></td>
                                                                                </tr>
                                                                            </tfoot>
                                                                        </table>
                                                                    </div>
                                                                </div>

                                                                {/* Info Pengesahan Halaman 2 */}
                                                                <div className="p-2.5 bg-light rounded-3 border d-flex align-items-start gap-2">
                                                                    <i className="fas fa-circle-info text-teal mt-0.5"></i>
                                                                    <div className="fs-8 text-muted">
                                                                        Bagian pengesahan (Kota, Tanggal, Pejabat Pengesah, Tanda Tangan, dan Stempel) di bagian bawah Halaman 2 disinkronkan secara otomatis dengan pengaturan di <strong>Tab Tanda Tangan</strong>.
                                                                    </div>
                                                                </div>
                                                            </>
                                                        ) : (
                                                            <div className="text-center py-4 bg-light rounded-3 border">
                                                                <i className="fas fa-file-invoice text-muted fs-2 mb-2"></i>
                                                                <h6 className="fw-bold text-dark mb-1">Mode 1 Halaman Sedang Aktif</h6>
                                                                <p className="text-muted fs-8 mb-3" style={{ maxWidth: '320px', margin: '0 auto' }}>
                                                                    Sertifikat kursus saat ini diterbitkan dalam format standar 1 muka.
                                                                </p>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-teal-primary btn-sm px-3"
                                                                    onClick={() => {
                                                                        setFormData(prev => ({ ...prev, page_count: 2 }));
                                                                        setPreviewActivePage(2);
                                                                    }}
                                                                >
                                                                    <i className="fas fa-plus me-1"></i> Aktifkan Halaman 2 (Transkrip Materi)
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {/* SECTION 4: BACKGROUND & PPTX ASSETS */}
                                                {activeSection === "assets" && (
                                                    <div className="cert-section-pane">
                                                        <div className="mb-3">
                                                            <label className="form-label fw-bold fs-8 text-dark mb-1">
                                                                Latar Belakang Khusus Kursus (Opsional)
                                                            </label>
                                                            <p className="text-muted fs-8 mb-1.5">
                                                                Rasio A4 Landscape (1414 × 1000 px, format WebP/PNG/JPG).
                                                            </p>

                                                            <div
                                                                className={`cert-dropzone p-2.5 ${isDraggingBg ? "dragging" : ""}`}
                                                                onDragOver={(e) => { e.preventDefault(); setIsDraggingBg(true); }}
                                                                onDragLeave={() => setIsDraggingBg(false)}
                                                                onDrop={(e) => {
                                                                    e.preventDefault();
                                                                    setIsDraggingBg(false);
                                                                    if (e.dataTransfer.files?.[0]) handleBgFileSelect(e.dataTransfer.files[0]);
                                                                }}
                                                                onClick={() => bgInputRef.current?.click()}
                                                            >
                                                                <input
                                                                    type="file"
                                                                    ref={bgInputRef}
                                                                    className="d-none"
                                                                    accept="image/*"
                                                                    onChange={(e) => handleBgFileSelect(e.target.files?.[0])}
                                                                />
                                                                {bgPreview || formData.custom_background_url ? (
                                                                    <div className="d-flex flex-column align-items-center">
                                                                        <img
                                                                            src={bgPreview || formData.custom_background_url}
                                                                            alt="Background Preview"
                                                                            style={{ maxHeight: "75px", objectFit: "cover" }}
                                                                            className="rounded mb-1 shadow-sm"
                                                                        />
                                                                        <span className="text-teal fs-8 fw-semibold">Klik untuk mengganti background</span>
                                                                    </div>
                                                                ) : (
                                                                    <div>
                                                                        <i className="fas fa-cloud-arrow-up text-muted fs-4 mb-1"></i>
                                                                        <p className="mb-0 fs-8 text-muted">
                                                                            Tarik &amp; lepas file gambar di sini, atau <strong>klik untuk telusuri</strong>
                                                                        </p>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <div>
                                                            <label className="form-label fw-bold fs-8 text-dark mb-1">
                                                                Master Template PowerPoint (.pptx)
                                                            </label>
                                                            <div className="d-flex gap-2">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-teal btn-sm flex-grow-1"
                                                                    onClick={handleDownloadPptx}
                                                                    disabled={downloadingPptx}
                                                                >
                                                                    <i className="fas fa-download me-1.5"></i>
                                                                    {downloadingPptx ? "Mengunduh..." : "Unduh Master PPTX"}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-secondary btn-sm"
                                                                    onClick={() => pptxInputRef.current?.click()}
                                                                >
                                                                    <i className="fas fa-upload me-1.5"></i>
                                                                    Unggah
                                                                </button>
                                                                <input
                                                                    type="file"
                                                                    ref={pptxInputRef}
                                                                    className="d-none"
                                                                    accept=".pptx"
                                                                    onChange={(e) => handlePptxFileSelect(e.target.files?.[0])}
                                                                />
                                                            </div>
                                                            {selectedPptx && (
                                                                <div className="text-success fs-8 mt-1.5">
                                                                    <i className="fas fa-check-circle me-1"></i> {selectedPptx.name} siap disimpan.
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Action Sticky Footer */}
                                            <div className="cert-editor-footer">
                                                <button
                                                    type="button"
                                                    className="btn btn-link text-muted text-decoration-none p-0 fs-8"
                                                    onClick={handleCopySystemDefault}
                                                    title="Salin isi konfigurasi default sistem ke form ini"
                                                >
                                                    <i className="fas fa-copy me-1"></i> Salin Default
                                                </button>

                                                <div className="d-flex align-items-center gap-2">
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-danger btn-sm"
                                                        onClick={handleResetToDefault}
                                                    >
                                                        <i className="fas fa-undo me-1"></i> Reset ke Default
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-teal-primary btn-sm px-3 shadow-sm"
                                                        onClick={handleSaveTemplate}
                                                        disabled={saving}
                                                    >
                                                        {saving ? (
                                                            <>
                                                                <span className="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                                                                <span>Menyimpan...</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <i className="fas fa-save me-1"></i>
                                                                <span>Simpan Desain</span>
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
        </div>
    );
}

export default CourseCertificateStudio;
