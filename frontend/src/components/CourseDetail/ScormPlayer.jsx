import React, { useState, useEffect, useRef, useCallback } from "react";
import { Tooltip, OverlayTrigger } from "react-bootstrap";
import useAxios from "../../utils/useAxios";
import Toast from "../../views/plugin/Toast";
import LessonNavigationButtons from "./LessonNavigationButtons";

const ScormPlayer = ({
  variantItem,
  variantContext,
  onClose,
  handleMarkLessonAsCompleted,
  courseId,
  course,
  onScoreUpdate,
  fetchCourseDetail,
  curriculumNav
}) => {
  const [loading, setLoading] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [contentHeight, setContentHeight] = useState(null);
  const [lessonStatus, setLessonStatus] = useState(variantItem?.is_completed ? "completed" : "incomplete");
  const [score, setScore] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [containerWidth, setContainerWidth] = useState(900);
  const [exactScormHeight, setExactScormHeight] = useState(null);
  const containerRef = useRef(null);
  const iframeRef = useRef(null);

  const moduleId = variantItem?.learning_module_info?.id ||
    variantItem?.learning_module?.id ||
    variantItem?.learning_module ||
    course?.course?.learning_module?.id ||
    course?.learning_module?.id;

  const targetCourseId = courseId || course?.course?.id || course?.id;
  const targetVariantItemId = variantItem?.variant_item_id || variantItem?.id;

  const initialLessonCompletedRef = useRef(false);
  const hasTriggeredAutoNextRef = useRef(false);

  // ✨ Pantau lebar kontainer viewport agar SCORM 1.2 (Articulate Storyline 16:9) selalu mengisi 100% lebar
  useEffect(() => {
    if (!containerRef.current) return;
    const updateWidth = () => {
      if (containerRef.current) {
        const w = containerRef.current.clientWidth || 900;
        setContainerWidth(w);
      }
    };
    updateWidth();

    let resizeObserver;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect?.width) {
            setContainerWidth(Math.round(entry.contentRect.width));
          }
        }
      });
      resizeObserver.observe(containerRef.current);
    }
    window.addEventListener("resize", updateWidth);

    return () => {
      window.removeEventListener("resize", updateWidth);
      if (resizeObserver) resizeObserver.disconnect();
    };
  }, []);

  // ✨ Sinkronkan status fullscreen dengan browser API & teruskan ke iframe child
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      setFullscreen(isFs);
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage({
          type: "SCORM_FULLSCREEN_CHANGE",
          isFullscreen: isFs
        }, "*");
      }
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
    };
  }, []);

  const playerSrc = moduleId
    ? `/modules/${moduleId}/player/?course_id=${targetCourseId || ''}&variant_item_id=${targetVariantItemId || ''}`
    : (variantItem?.learning_module_info?.player_url || variantItem?.file);

  // Check if current lesson is already completed
  const isLessonAlreadyCompleted = useCallback(() => {
    if (variantItem?.is_completed) return true;
    const scormStatus = variantItem?.learning_module_info?.lesson_status?.toLowerCase();
    if (scormStatus === "passed" || scormStatus === "completed") return true;
    if (!course || !course.completed_lesson) return false;
    const targetVId = String(variantItem?.variant_item_id || variantItem?.id || "");
    const targetId = String(variantItem?.id || "");
    return course.completed_lesson.some(cl => {
      const clVId = String(cl.variant_item?.variant_item_id || cl.variant_item?.id || "");
      const clId = String(cl.variant_item?.id || "");
      return (targetVId && (clVId === targetVId || clId === targetVId)) ||
        (targetId && (clId === targetId || clVId === targetId));
    });
  }, [variantItem, course]);

  // Track initial completion status so Auto-Next is triggered only when newly completed in this session
  useEffect(() => {
    initialLessonCompletedRef.current = isLessonAlreadyCompleted();
    hasTriggeredAutoNextRef.current = false;
  }, [targetVariantItemId, isLessonAlreadyCompleted]);

  // Callback to sync SCORM status to backend
  const handleTrackingSync = useCallback(async (cmiPayload) => {
    if (!moduleId) return;
    setSyncing(true);

    try {
      const response = await useAxios.post(`api/v1/modules/${moduleId}/tracking/`, {
        ...cmiPayload,
        course_id: courseId || course?.course?.id,
        variant_item_id: variantItem?.variant_item_id || variantItem?.id,
      });

      if (response?.data?.lesson_status) {
        const status = response.data.lesson_status.toLowerCase();
        setLessonStatus(status);

        const wasDone = isLessonAlreadyCompleted();
        if (status === "completed" || status === "passed") {
          if (variantItem) variantItem.is_completed = true;

          const isNewlyDone = !initialLessonCompletedRef.current || !wasDone || response.data?.is_newly_completed;
          if (isNewlyDone && !hasTriggeredAutoNextRef.current) {
            hasTriggeredAutoNextRef.current = true;
            if (handleMarkLessonAsCompleted) {
              handleMarkLessonAsCompleted(targetVariantItemId, true, targetCourseId);
            }
            if (fetchCourseDetail) {
              fetchCourseDetail(true);
            }
            Toast().fire({
              target: (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement)) ? document.fullscreenElement : (containerRef.current || document.body || 'body'),
              icon: "success",
              title: "Modul Berhasil Diselesaikan!",
              text: "Progress belajar dan sertifikat Anda telah diperbarui secara otomatis.",
              timer: 3500
            });
            // ✨ Picu dialog Auto-Next melanjutkan materi pembelajaran selanjutnya
            window.dispatchEvent(new CustomEvent('lessonCompletedSuccess', {
              detail: {
                variantItemId: targetVariantItemId,
                courseId: targetCourseId,
                isAutoComplete: true
              }
            }));
          }
        }
      }
    } catch (err) {
      console.error("[ScormPlayer] Tracking error:", err);
    } finally {
      setSyncing(false);
    }
  }, [moduleId, courseId, course, variantItem, handleMarkLessonAsCompleted, isLessonAlreadyCompleted]);

  // Setup window.API for SCORM 1.2 and window.API_1484_11 for SCORM 2004 on window object
  useEffect(() => {
    const cmiStore = {
      // SCORM 1.2
      "cmi.core.student_id": "current_asn",
      "cmi.core.student_name": "Siswa ASN",
      "cmi.core.lesson_status": lessonStatus,
      "cmi.core.score.raw": "0",
      "cmi.core.score.min": "0",
      "cmi.core.score.max": "100",
      "cmi.core.lesson_location": "",
      "cmi.core.session_time": "00:00:00",
      "cmi.suspend_data": variantItem?.learning_module_info?.suspend_data || (typeof localStorage !== 'undefined' && moduleId ? localStorage.getItem(`h5p_state_${moduleId}`) : '') || '',
      "cmi.core.entry": "ab-initio",
      "cmi.core.exit": "",
      "cmi.core.total_time": "00:00:00",
      "cmi.core.lesson_mode": "normal",
      "cmi.core.credit": "credit",

      // SCORM 2004
      "cmi.learner_id": "current_asn",
      "cmi.learner_name": "Siswa ASN",
      "cmi.completion_status": lessonStatus === 'completed' || lessonStatus === 'passed' ? 'completed' : 'incomplete',
      "cmi.success_status": lessonStatus === 'passed' ? 'passed' : lessonStatus === 'failed' ? 'failed' : 'unknown',
      "cmi.score.raw": "0",
      "cmi.score.scaled": "0",
      "cmi.score.min": "0",
      "cmi.score.max": "100",
      "cmi.location": "",
      "cmi.session_time": "PT0H0M0S",
      "cmi.entry": "ab-initio",
      "cmi.exit": "",
      "cmi.total_time": "PT0H0M0S",
      "cmi.mode": "normal",
      "cmi.credit": "credit"
    };

    window.API = {
      LMSInitialize: (param) => {
        console.log("[Parent ScormPlayer 1.2] LMSInitialize:", param);
        return "true";
      },
      LMSGetValue: (element) => {
        return cmiStore[element] !== undefined ? cmiStore[element] : "";
      },
      LMSSetValue: (element, value) => {
        console.log(`[Parent ScormPlayer 1.2] LMSSetValue(${element}, ${value})`);
        cmiStore[element] = String(value);

        if (element === "cmi.core.lesson_status") {
          setLessonStatus(String(value).toLowerCase());
        }
        if (element === "cmi.core.score.raw") {
          setScore(Number(value) || 0);
        }
        if (element === "cmi.suspend_data") {
          try {
            if (moduleId) localStorage.setItem(`h5p_state_${moduleId}`, String(value));
          } catch (e) {}
        }
        if (element === "cmi.core.lesson_location" || element === "cmi.suspend_data") {
          try {
            const win = iframeRef.current?.contentWindow;
            let detectedPercentage = 0;
            if (win?.GetPlayer) {
              const player = win.GetPlayer();
              const p = player?.GetVar?.("projectProgress") || player?.GetVar?.("menuProgress");
              if (p && Number(p) > 0) detectedPercentage = Math.round(Number(p));
            }
            if (detectedPercentage > 1 && moduleId) {
              localStorage.setItem(`scorm_progress_${moduleId}`, JSON.stringify({
                percentage: detectedPercentage,
                updatedAt: Date.now()
              }));
            }
          } catch (e) {}
        }
        return "true";
      },
      LMSCommit: (param) => {
        console.log("[Parent ScormPlayer 1.2] LMSCommit triggered");
        handleTrackingSync({
          lesson_status: cmiStore["cmi.core.lesson_status"],
          score_raw: cmiStore["cmi.core.score.raw"],
          lesson_location: cmiStore["cmi.core.lesson_location"],
          session_time: cmiStore["cmi.core.session_time"],
          suspend_data: cmiStore["cmi.suspend_data"],
        });
        return "true";
      },
      LMSFinish: (param) => {
        console.log("[Parent ScormPlayer 1.2] LMSFinish triggered");
        handleTrackingSync({
          lesson_status: cmiStore["cmi.core.lesson_status"],
          score_raw: cmiStore["cmi.core.score.raw"],
          lesson_location: cmiStore["cmi.core.lesson_location"],
          session_time: cmiStore["cmi.core.session_time"],
          suspend_data: cmiStore["cmi.suspend_data"],
        });
        return "true";
      },
      LMSGetLastError: () => "0",
      LMSGetErrorString: () => "No error",
      LMSGetDiagnostic: () => "No error",
    };

    window.API_1484_11 = {
      Initialize: (param) => {
        console.log("[Parent ScormPlayer 2004] Initialize:", param);
        return "true";
      },
      GetValue: (element) => {
        return cmiStore[element] !== undefined ? cmiStore[element] : "";
      },
      SetValue: (element, value) => {
        console.log(`[Parent ScormPlayer 2004] SetValue(${element}, ${value})`);
        cmiStore[element] = String(value);

        if (element === "cmi.completion_status" || element === "cmi.success_status") {
          setLessonStatus(String(value).toLowerCase());
        }
        if (element === "cmi.score.raw") {
          setScore(Number(value) || 0);
        } else if (element === "cmi.score.scaled") {
          setScore(Math.round((Number(value) || 0) * 100));
        }
        return "true";
      },
      Commit: (param) => {
        console.log("[Parent ScormPlayer 2004] Commit triggered");
        handleTrackingSync({
          lesson_status: cmiStore["cmi.completion_status"] || cmiStore["cmi.core.lesson_status"],
          score_raw: cmiStore["cmi.score.raw"] || cmiStore["cmi.core.score.raw"],
          lesson_location: cmiStore["cmi.location"] || cmiStore["cmi.core.lesson_location"],
          session_time: cmiStore["cmi.session_time"] || cmiStore["cmi.core.session_time"],
          suspend_data: cmiStore["cmi.suspend_data"],
        });
        return "true";
      },
      Terminate: (param) => {
        console.log("[Parent ScormPlayer 2004] Terminate triggered");
        handleTrackingSync({
          lesson_status: cmiStore["cmi.completion_status"] || cmiStore["cmi.core.lesson_status"],
          score_raw: cmiStore["cmi.score.raw"] || cmiStore["cmi.core.score.raw"],
          lesson_location: cmiStore["cmi.location"] || cmiStore["cmi.core.lesson_location"],
          session_time: cmiStore["cmi.session_time"] || cmiStore["cmi.core.session_time"],
          suspend_data: cmiStore["cmi.suspend_data"],
        });
        return "true";
      },
      GetLastError: () => "0",
      GetErrorString: () => "No error",
      GetDiagnostic: () => "No error",
    };

    return () => {
      // Clean up APIs
      delete window.API;
      delete window.API_1484_11;
    };
  }, [lessonStatus, handleTrackingSync]);

  const toggleFullscreen = useCallback(() => {
    const isCurrentlyFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (!isCurrentlyFs) {
      const target = containerRef.current || document.documentElement;
      if (target.requestFullscreen) {
        target.requestFullscreen().then(() => {
          setFullscreen(true);
          iframeRef.current?.contentWindow?.postMessage({
            type: "SCORM_FULLSCREEN_CHANGE",
            isFullscreen: true
          }, "*");
        }).catch(err => {
          console.warn("[ScormPlayer] Enter fullscreen error:", err);
        });
      } else if (target.webkitRequestFullscreen) {
        target.webkitRequestFullscreen();
        setFullscreen(true);
        iframeRef.current?.contentWindow?.postMessage({
          type: "SCORM_FULLSCREEN_CHANGE",
          isFullscreen: true
        }, "*");
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => {
          setFullscreen(false);
          iframeRef.current?.contentWindow?.postMessage({
            type: "SCORM_FULLSCREEN_CHANGE",
            isFullscreen: false
          }, "*");
        }).catch(err => {
          console.warn("[ScormPlayer] Exit fullscreen error:", err);
        });
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
        setFullscreen(false);
        iframeRef.current?.contentWindow?.postMessage({
          type: "SCORM_FULLSCREEN_CHANGE",
          isFullscreen: false
        }, "*");
      }
    }
  }, []);

  const handleRefresh = () => {
    if (iframeRef.current) {
      setLoading(true);
      iframeRef.current.src = playerSrc;
    }
  };

  // Listen for SCORM status updates posted from inner ModulePlayerPage iframe
  useEffect(() => {
    const handleMessage = (event) => {
      if (event.data?.type === 'SCORM_MODULE_STATUS') {
        const status = event.data.status?.toLowerCase();
        const scoreVal = event.data?.score;
        const percentageVal = event.data?.percentage;
        if (status) setLessonStatus(status);
        if (scoreVal !== undefined && scoreVal !== null) {
          setScore(Number(scoreVal) || 0);
        }

        // Live update the parent CourseDetail curriculum & active variantItem
        // Hanya update skor jika bukan aksi reset (untuk mencegah skor di sidebar jadi 0)
        if (onScoreUpdate && event.data?.action !== 'reset') {
          onScoreUpdate(targetVariantItemId, scoreVal, status, percentageVal);
        }

        if (status === 'completed' || status === 'passed') {
          const wasDone = isLessonAlreadyCompleted();
          if (variantItem) variantItem.is_completed = true;

          const isNewlyDone = !initialLessonCompletedRef.current || !wasDone || event.data?.wasAlreadyCompleted === false;
          if (isNewlyDone && !hasTriggeredAutoNextRef.current) {
            hasTriggeredAutoNextRef.current = true;
            if (handleMarkLessonAsCompleted) {
              handleMarkLessonAsCompleted(targetVariantItemId, true, targetCourseId);
            }
            if (fetchCourseDetail) {
              fetchCourseDetail(true);
            }
            // ✨ Picu dialog Auto-Next melanjutkan materi pembelajaran selanjutnya
            window.dispatchEvent(new CustomEvent('lessonCompletedSuccess', {
              detail: {
                variantItemId: targetVariantItemId,
                courseId: targetCourseId,
                isAutoComplete: true
              }
            }));
          } else if (fetchCourseDetail) {
            fetchCourseDetail(true);
          }
        }
      } else if (event.data?.type === 'SCORM_MODULE_RESET') {
        try {
          if (moduleId) {
            localStorage.removeItem(`h5p_state_${moduleId}`);
          }
        } catch (e) {}
        // Reset modul — JANGAN update skor di sidebar, hanya refresh data course di background
        // agar is_completed / completed_lesson tetap sinkron dengan backend tanpa mengubah badge skor
        initialLessonCompletedRef.current = false;
        hasTriggeredAutoNextRef.current = false;
        setLessonStatus('incomplete');
        if (fetchCourseDetail) {
          fetchCourseDetail(true);
        }
      } else if (event.data?.type === 'SCORM_RESIZE' && event.data.height) {
        const h = Math.ceil(Number(event.data.height));
        // Hanya terima resize dinamis jika tinggi di atas 200px (mencegah terkunci pada default 150px iframe)
        if (h > 200) {
          setContentHeight(h);
        }
      } else if (event.data?.type === 'SCORM_EXACT_HEIGHT' && event.data.height) {
        const h = Math.ceil(Number(event.data.height));
        if (h > 150) {
          setExactScormHeight(h);
        }
      } else if (event.data?.type === 'SCORM_TOGGLE_FULLSCREEN') {
        toggleFullscreen();
      } else if (event.data?.type === 'SCORM_QUERY_FULLSCREEN') {
        const isFs = Boolean(fullscreen || document.fullscreenElement || document.webkitFullscreenElement);
        iframeRef.current?.contentWindow?.postMessage({
          type: "SCORM_FULLSCREEN_CHANGE",
          isFullscreen: isFs
        }, "*");
      } else if (event.data?.type === 'SCORM_CLOSE_PLAYER' && onClose) {
        onClose();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [variantItem, course, targetVariantItemId, targetCourseId, handleMarkLessonAsCompleted, isLessonAlreadyCompleted, onClose, onScoreUpdate, fetchCourseDetail, toggleFullscreen]);

  // Reset contentHeight when variant item changes
  useEffect(() => {
    setContentHeight(null);
    setExactScormHeight(null);
  }, [targetVariantItemId]);

  const isH5p = variantItem?.file_type === 'h5p' ||
    variantItem?.learning_module_info?.module_type === 'h5p' ||
    (variantItem?.file && variantItem?.file.toLowerCase().endsWith('.h5p'));

  // Modul SCORM standar Articulate Storyline (rasio display player lengkap 1020:658 / rasio ~1.55:1 proporsional penuh):
  // Hitung tinggi proporsional presisi sesuai rasio display player Storyline agar konten tampil maksimal & proporsional
  const calculatedScormHeight = Math.round(containerWidth * (658 / 1020));

  // Teruskan dimensi kontainer ke child iframe setiap kali kontainer mengalami perubahan ukuran
  useEffect(() => {
    if (!isH5p && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage({
        type: "SCORM_VIEWPORT_RESIZE",
        width: containerWidth,
        height: calculatedScormHeight
      }, "*");
    }
  }, [containerWidth, calculatedScormHeight, isH5p]);

  const moduleTypeBadge = isH5p
    ? { icon: 'fas fa-puzzle-piece', label: 'Modul H5P Interaktif', color: '#0f766e' }
    : { icon: 'fas fa-cubes', label: 'E-Learning SCORM 1.2', color: '#0d9488' };

  const isCompleted = isLessonAlreadyCompleted() || lessonStatus === 'completed' || lessonStatus === 'passed';

  return (
    <div
      ref={containerRef}
      className={`video-player-inline scorm-player-wrapper rounded-3 overflow-hidden shadow-sm mb-2 border ${fullscreen ? "is-fullscreen p-0" : ""}`}
      style={{
        width: "100%",
        height: fullscreen ? "100vh" : "auto",
        minHeight: fullscreen ? "100vh" : "auto",
        display: "flex",
        flexDirection: "column",
        position: fullscreen ? "fixed" : "relative",
        top: 0,
        left: 0,
        zIndex: fullscreen ? 99999 : 1,
        backgroundColor: "#ffffff",
        borderColor: "#e2e8f0",
        padding: 0,
        margin: 0,
        marginBottom: fullscreen ? "0px" : "0rem"
      }}
    >
      {/* Header Eksekutif Setjen DPD RI */}
      <div className="video-player-header">
        <div className="video-player-header-left">
          <div
            className="video-player-icon-box"
            style={{
              background: `${moduleTypeBadge.color}15`,
              borderColor: `${moduleTypeBadge.color}40`,
              color: moduleTypeBadge.color
            }}
            title={moduleTypeBadge.label}
          >
            <i className={moduleTypeBadge.icon}></i>
          </div>
          <div className="video-player-title-box">
            <div className="video-title-row">
              {variantContext?.variantTitle && (
                <span className="video-header-section-chip" title={`Bagian: ${variantContext.variantTitle}`}>
                  <i className="fas fa-layer-group me-1"></i>
                  {variantContext.variantTitle}
                </span>
              )}
              <span className="badge px-2 py-0" style={{ background: moduleTypeBadge.color, fontSize: '10px' }}>
                {moduleTypeBadge.label}
              </span>
              <OverlayTrigger
                placement="bottom"
                overlay={
                  <Tooltip id={`scorm-lesson-tip-${variantItem?.variant_item_id || 'active'}`} className="video-player-title-tooltip">
                    {variantItem?.title || variantItem?.learning_module_info?.judul || 'Modul Pembelajaran'}
                  </Tooltip>
                }
              >
                <span className="video-player-lesson-title text-truncate" title={variantItem?.title}>
                  {variantItem?.title || variantItem?.learning_module_info?.judul || 'Modul Pembelajaran'}
                </span>
              </OverlayTrigger>
            </div>
          </div>
        </div>

        <div className="video-player-header-right d-flex align-items-center gap-2">
          {score > 0 && (
            <span
              className="badge d-flex align-items-center gap-1 border"
              style={{ backgroundColor: "#eff6ff", color: "#1d4ed8", borderColor: "#bfdbfe", fontSize: "11px" }}
              title="Nilai Evaluasi Modul"
            >
              <i className="fas fa-star text-warning"></i>
              <span>Nilai: {score}</span>
            </span>
          )}

          {isCompleted ? (
            <span className="badge bg-success text-white px-2 py-1" style={{ fontSize: '11px' }}>
              <i className="fas fa-check-circle me-1"></i>Selesai
            </span>
          ) : (
            <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2 py-1" style={{ fontSize: '11px' }}>
              <i className="fas fa-clock me-1"></i>Sedang Dipelajari
            </span>
          )}

          <button
            type="button"
            className="btn btn-sm btn-link text-muted p-1"
            onClick={handleRefresh}
            title="Muat ulang modul"
          >
            <i className="fas fa-redo"></i>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-link text-muted p-1"
            onClick={toggleFullscreen}
            title={fullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}
          >
            <i className={`fas fa-${fullscreen ? 'compress' : 'expand'}`}></i>
          </button>

          {onClose && (
            <button
              type="button"
              className="btn btn-sm btn-link text-muted p-1"
              onClick={onClose}
              title="Tutup pemutar"
            >
              <i className="fas fa-times"></i>
            </button>
          )}
        </div>
      </div>

      {/* iFrame Viewport Container (Wrapping Content Height) */}
      <div
        className="iframe-viewport position-relative w-100 bg-white"
        style={{
          flex: fullscreen ? 1 : '0 0 auto',
          width: '100%',
          aspectRatio: (!fullscreen && !isH5p) ? '1020 / 658' : undefined,
          height: fullscreen
            ? 'calc(100vh - 96px)'
            : (isH5p
                ? (contentHeight ? `${contentHeight}px` : 'auto')
                : `${calculatedScormHeight}px`),
          minHeight: fullscreen
            ? 'calc(100vh - 96px)'
            : (isH5p
                ? (contentHeight ? `${contentHeight}px` : '500px')
                : `${calculatedScormHeight}px`),
          display: 'block',
          padding: 0,
          margin: 0,
          overflow: 'hidden',
          lineHeight: 0,
          transition: 'height 0.15s ease'
        }}
      >
        {loading && (
          <div
            className="position-absolute top-0 start-0 w-100 h-100 d-flex flex-column align-items-center justify-content-center bg-white"
            style={{ zIndex: 5 }}
          >
            <div className="spinner-border text-teal mb-3" style={{ color: "#0f766e" }} role="status"></div>
            <h6 className="fw-semibold text-dark mb-1">Memuat Modul E-Learning...</h6>
            <p className="text-muted small">Menginisialisasi SCORM 1.2 Run-Time Environment</p>
          </div>
        )}

        {playerSrc ? (
          <iframe
            ref={iframeRef}
            src={playerSrc}
            title={variantItem?.title || "E-Learning Player"}
            className="w-100 h-100 border-0"
            style={{
              display: "block",
              width: "100%",
              height: "100%",
              border: 0,
              margin: 0,
              padding: 0,
              verticalAlign: "bottom"
            }}
            allow="fullscreen; autoplay; unload"
            onLoad={() => {
              setLoading(false);
              const isFs = Boolean(fullscreen || document.fullscreenElement || document.webkitFullscreenElement);
              iframeRef.current?.contentWindow?.postMessage({
                type: "SCORM_FULLSCREEN_CHANGE",
                isFullscreen: isFs
              }, "*");
              if (!isH5p) {
                iframeRef.current?.contentWindow?.postMessage({
                  type: "SCORM_VIEWPORT_RESIZE",
                  width: containerWidth,
                  height: calculatedScormHeight
                }, "*");
              }
            }}
          />
        ) : (
          <div className="w-100 h-100 d-flex flex-column align-items-center justify-content-center p-4 text-center">
            <i className="fas fa-exclamation-circle fa-3x text-warning mb-3"></i>
            <h6 className="fw-bold">Paket Modul Tidak Ditemukan</h6>
            <p className="text-muted small">
              File paket modul belum diekstrak atau tautan entry file tidak tersedia.
            </p>
          </div>
        )}
      </div>

      {/* Bottom Bar Panduan & Aksi */}
      <div
        className="px-3 py-2 border-top d-flex align-items-center justify-content-between flex-wrap gap-2"
        style={{ background: '#ffffff', borderColor: '#e2e8f0', fontSize: '11px', flexShrink: 0, zIndex: 10 }}
      >
        <div className="text-muted d-flex align-items-center gap-1">
          <i className="fas fa-info-circle text-teal"></i>
          <span>
            {isCompleted ? (
              <>Selamat! Anda telah menyelesaikan materi interaktif ini dengan status <strong>{lessonStatus.toUpperCase()}</strong>{score > 0 ? ` (Nilai: ${score})` : ''}.</>
            ) : (
              <>Pelajari materi modul interaktif ini hingga tuntas. Status progres pembelajaran Anda akan tersinkronisasi secara otomatis.</>
            )}
          </span>
        </div>

        <div className="d-flex align-items-center gap-2 flex-wrap ms-auto">
          {syncing && (
            <span className="small d-flex align-items-center gap-1 text-teal">
              <span className="spinner-border spinner-border-sm" role="status"></span>
              Menyimpan progres...
            </span>
          )}

          <LessonNavigationButtons
            curriculumNav={curriculumNav}
            isCurrentCompleted={Boolean(isCompleted || curriculumNav?.isCurrentCompleted)}
            compact={true}
          />
        </div>
      </div>
    </div>
  );
};

export default ScormPlayer;
