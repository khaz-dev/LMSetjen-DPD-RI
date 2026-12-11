import React, { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import useAxios from "../../utils/useAxios";
import Toast from "../plugin/Toast";
import Swal from "sweetalert2";
import { getMediaUrl } from "../../utils/constants";

const ModulePlayerPage = () => {
  const { moduleId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const courseIdParam = searchParams.get("course_id") || "";
  const variantItemIdParam = searchParams.get("variant_item_id") || "";
  const [module, setModule] = useState(null);
  const [progress, setProgress] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lessonStatus, setLessonStatus] = useState("incomplete");
  const [score, setScore] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [contentHeight, setContentHeight] = useState(null);
  const [resetCount, setResetCount] = useState(0);
  const [resetLimitReached, setResetLimitReached] = useState(false);
  const MAX_RESETS_PER_DAY = 3;
  const containerRef = useRef(null);
  const iframeRef = useRef(null);
  const initialStatusRef = useRef(null);
  const cmiRef = useRef({});
  const commitTimeoutRef = useRef(null);
  const syncTrackingRef = useRef(null);
  const h5pAnsweredRef = useRef(false);
  const h5pCompletedOnceRef = useRef(false);
  const h5pNeedsInteractionNotifiedRef = useRef(false);
  const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;

  // ✨ Helper untuk mengukur tinggi konten iframe anak secara langsung (jika same-origin)
  const measureInnerIframe = useCallback(() => {
    try {
      if (iframeRef.current && iframeRef.current.contentWindow) {
        const doc = iframeRef.current.contentWindow.document;
        if (doc) {
          const h5pContainer = doc.getElementById("h5p-container");
          const h5pIframe = h5pContainer ? (h5pContainer.querySelector(".h5p-iframe") || h5pContainer.querySelector("iframe")) : null;
          let h = 0;
          if (h5pIframe && h5pIframe.offsetHeight > 50) {
            h = h5pIframe.offsetHeight;
          } else if (h5pContainer && h5pContainer.offsetHeight > 50) {
            h = h5pContainer.offsetHeight;
          } else if (doc.body && module?.module_type === 'h5p') {
            h = doc.body.scrollHeight;
          }
          if (h > 100) {
            setContentHeight(h);
            if (isEmbedded && typeof window !== "undefined" && window.parent && window.parent !== window) {
              window.parent.postMessage({ type: "SCORM_RESIZE", height: h }, "*");
            }
          }
        }
      }
    } catch (e) {
      // Cross-origin: Mengandalkan event postMessage H5P_RESIZE
    }
  }, [isEmbedded, module]);

  // ✨ Helper untuk mengukur tinggi presisi modul SCORM Articulate Storyline tanpa celah
  const measureActualScormHeight = useCallback(() => {
    try {
      if (iframeRef.current && iframeRef.current.contentDocument) {
        const doc = iframeRef.current.contentDocument;
        const playerEl = doc.querySelector(".cs-base") ||
          doc.getElementById("preso") ||
          doc.getElementById("app") ||
          doc.body;
        if (playerEl) {
          const rect = playerEl.getBoundingClientRect();
          if (rect.height > 150) {
            const h = Math.round(rect.height);
            if (isEmbedded && typeof window !== "undefined" && window.parent && window.parent !== window) {
              window.parent.postMessage({ type: "SCORM_EXACT_HEIGHT", height: h }, "*");
            }
          }
        }
      }
    } catch (e) {}
  }, [isEmbedded]);

  // ✨ Memaksa player Articulate Storyline menggunakan native Scaled mode (100% width & height seperti saat Fullscreen)
  const enforceStorylineScaledMode = useCallback(() => {
    try {
      if (iframeRef.current && iframeRef.current.contentWindow) {
        const win = iframeRef.current.contentWindow;
        if (win.globals) {
          win.globals.scale = "Scaled";
        }
        if (win.DS?.frameWindow) {
          // Paksa mode Scaled milik Storyline
          win.DS.frameWindow.forcePlayerScaled();

          // Kunci agar tidak dikembalikan ke LockedFit oleh event internal Storyline
          win.DS.frameWindow.setScaleMode = function() {
            this.isLockedFit = false;
            this.isLocked = false;
            this.isScaled = true;
            this.playerScaleIsForced = true;
            try {
              win.DS.pubSub?.trigger("frame:reflow");
              win.DS.pubSub?.trigger("frame:scale");
            } catch (e) {}
          };

          try {
            win.DS.pubSub?.trigger("frame:reflow");
            win.DS.pubSub?.trigger("frame:scale");
          } catch (e) {}
        }
        win.dispatchEvent(new Event("resize"));
      }
    } catch (e) {}
  }, []);

  // ✨ Fullscreen Sync: Sinkronkan status fullscreen baik dari window parent (embedded) maupun browser native
  useEffect(() => {
    const handleMessage = (event) => {
      if (event.data?.type === "SCORM_FULLSCREEN_CHANGE") {
        setIsFullscreen(Boolean(event.data.isFullscreen));
        setTimeout(enforceStorylineScaledMode, 60);
      } else if (event.data?.type === "SCORM_VIEWPORT_RESIZE") {
        try {
          enforceStorylineScaledMode();
          if (iframeRef.current?.contentWindow) {
            iframeRef.current.contentWindow.dispatchEvent(new Event("resize"));
            setTimeout(measureActualScormHeight, 100);
          }
        } catch (e) {}
      } else if (event.data?.type === "H5P_RESIZE" && event.data.height) {
        const h = Math.ceil(Number(event.data.height));
        if (h > 50) {
          setContentHeight(h);
          if (isEmbedded && typeof window !== "undefined" && window.parent && window.parent !== window) {
            window.parent.postMessage({ type: "SCORM_RESIZE", height: h }, "*");
          }
        }
      } else if (event.data?.type === "H5P_STATE_SAVE" && event.data.suspend_data) {
        if (cmiRef.current) {
          cmiRef.current["cmi.suspend_data"] = event.data.suspend_data;
          try {
            localStorage.setItem(`h5p_state_${moduleId}`, event.data.suspend_data);
          } catch (e) {}
          syncTrackingDebounced(cmiRef.current);
        }

        // Live broadcast status & percentage progres ke window parent (CourseDetail & ScormPlayer)
        if (typeof window !== "undefined" && window.parent && window.parent !== window) {
          const liveStatus = (cmiRef.current?.["cmi.core.lesson_status"] || lessonStatus || "incomplete").toLowerCase();
          const isLiveDone = liveStatus === "completed" || liveStatus === "passed";
          window.parent.postMessage({
            type: "SCORM_MODULE_STATUS",
            status: liveStatus,
            score: cmiRef.current ? cmiRef.current["cmi.core.score.raw"] : score,
            percentage: isLiveDone ? 100 : event.data.percentage,
            moduleId: moduleId,
            courseId: courseIdParam,
            variantItemId: variantItemIdParam
          }, "*");
        }
      } else if (event.data?.type === "H5P_COMPLETED") {
        const nextStatus = (event.data.status || "completed").toLowerCase();
        if (nextStatus === "completed" || nextStatus === "passed") {
          h5pCompletedOnceRef.current = true;
          if (cmiRef.current) {
            cmiRef.current["cmi.core.lesson_status"] = nextStatus;
            if (event.data.score !== null && event.data.score !== undefined) {
              cmiRef.current["cmi.core.score.raw"] = String(event.data.score);
              setScore(Number(event.data.score) || 0);
            }
            setLessonStatus(nextStatus);
            if (commitTimeoutRef.current) clearTimeout(commitTimeoutRef.current);
            syncTrackingRef.current?.(cmiRef.current);
          }
        }
      } else if (event.data?.type === "H5P_NEEDS_INTERACTION") {
        if (!h5pNeedsInteractionNotifiedRef.current) {
          h5pNeedsInteractionNotifiedRef.current = true;
          const targetEl = (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
            ? document.fullscreenElement
            : (containerRef.current || document.body || "body");
          Toast().fire({
            target: targetEl,
            icon: "info",
            title: "Selesaikan Pertanyaan Interaktif",
            text: "Jawab pertanyaan/kuis di dalam video interaktif untuk menandai materi ini selesai.",
            timer: 5000
          });
        }
      }
    };
    window.addEventListener("message", handleMessage);

    const handleNativeFsChange = () => {
      if (!isEmbedded) {
        setIsFullscreen(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
        setTimeout(enforceStorylineScaledMode, 60);
      }
    };
    document.addEventListener("fullscreenchange", handleNativeFsChange);
    document.addEventListener("webkitfullscreenchange", handleNativeFsChange);

    // Minta status fullscreen awal dari parent jika tertanam (embedded)
    if (isEmbedded && typeof window !== "undefined" && window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "SCORM_QUERY_FULLSCREEN" }, "*");
    }

    return () => {
      window.removeEventListener("message", handleMessage);
      document.removeEventListener("fullscreenchange", handleNativeFsChange);
      document.removeEventListener("webkitfullscreenchange", handleNativeFsChange);
    };
  }, [isEmbedded]);

  // Fit-to-screen untuk modul H5P saat fullscreen (berlaku juga untuk modul lama yang sudah terekstrak)
  const syncH5pFullscreenFit = useCallback((isFs) => {
    if (module?.module_type !== "h5p") return;
    try {
      const iframe = iframeRef.current;
      if (!iframe) return;
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      const win = iframe.contentWindow;
      if (!doc || !win) return;

      const styleId = "h5p-fullscreen-fit-style";
      if (!doc.getElementById(styleId) && doc.head) {
        const styleEl = doc.createElement("style");
        styleEl.id = styleId;
        styleEl.innerHTML = `
          html.is-fullscreen, body.is-fullscreen {
            width: 100% !important;
            height: 100% !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: center !important;
            align-items: center !important;
            background-color: #ffffff !important;
            overflow: hidden !important;
          }
          body.is-fullscreen #h5p-container {
            flex: 0 0 auto !important;
            margin: 0 !important;
            width: 100% !important;
            transform-origin: center center !important;
            transition: transform 0.12s ease-out;
          }
        `;
        doc.head.appendChild(styleEl);
      }

      const applyFit = () => {
        try {
          const container = doc.getElementById("h5p-container");
          if (!container) return;
          const activeFs = doc.body.classList.contains("is-fullscreen") || doc.documentElement.classList.contains("is-fullscreen");
          if (!activeFs) {
            container.style.transform = "";
            container.style.transformOrigin = "";
            return;
          }
          const availW = doc.documentElement.clientWidth || win.innerWidth;
          const availH = doc.documentElement.clientHeight || win.innerHeight;
          const h5pIframe = container.querySelector(".h5p-iframe") || container.querySelector("iframe");
          const wrapper = container.querySelector(".h5p-iframe-wrapper");
          const naturalW = container.offsetWidth || availW;
          const naturalH = Math.max(
            container.offsetHeight || 0,
            wrapper ? wrapper.offsetHeight : 0,
            h5pIframe ? h5pIframe.offsetHeight : 0
          );
          if (availW > 0 && availH > 0 && naturalW > 0 && naturalH > 0) {
            const scale = Math.min(availW / naturalW, availH / naturalH, 1);
            container.style.transformOrigin = "center center";
            container.style.transform = scale < 0.999 ? `scale(${scale.toFixed(4)})` : "none";
          }
        } catch (err) {}
      };

      const containerEl = doc.getElementById("h5p-container");
      if (containerEl && !containerEl.__h5pFitObserverAttached) {
        containerEl.__h5pFitObserverAttached = true;
        if (typeof ResizeObserver !== "undefined") {
          const ro = new ResizeObserver(() => applyFit());
          ro.observe(containerEl);
        }
        win.addEventListener("resize", applyFit);
      }

      applyFit();
      setTimeout(applyFit, 80);
      setTimeout(applyFit, 250);
      setTimeout(applyFit, 550);
    } catch (e) {
      // Cross-origin fallback
    }
  }, [module?.module_type]);

  // Sinkronisasi status fullscreen ke iframe konten modul (H5P/SCORM)
  useEffect(() => {
    try {
      if (iframeRef.current) {
        const doc = iframeRef.current.contentDocument || iframeRef.current.contentWindow?.document;
        if (doc) {
          if (isFullscreen) {
            doc.documentElement.classList.add("is-fullscreen");
            doc.body.classList.add("is-fullscreen");
          } else {
            doc.documentElement.classList.remove("is-fullscreen");
            doc.body.classList.remove("is-fullscreen");
          }
        }
        syncH5pFullscreenFit(isFullscreen);
        if (iframeRef.current.contentWindow) {
          iframeRef.current.contentWindow.postMessage({
            type: "SCORM_FULLSCREEN_CHANGE",
            isFullscreen: isFullscreen
          }, "*");
        }
      }
    } catch (e) {
      // Cross-origin fallback
    }
  }, [isFullscreen, syncH5pFullscreenFit]);

  // Fetch module detail & current progress from backend
  const fetchModuleData = useCallback(async () => {
    try {
      setLoading(true);
      const queryStr = window.location.search || "";
      const res = await useAxios.get(`modules/${moduleId}/detail/${queryStr}`);
      if (res?.data?.module) {
        setModule(res.data.module);
        setProgress(res.data.progress);
        const status = res.data.progress?.lesson_status || "incomplete";
        setLessonStatus(status);
        setScore(res.data.progress?.score_raw || 0);

        // Pastikan suspend_data langsung disimpan ke cmiRef dan localStorage jika ada data tersimpan
        if (res.data.progress?.suspend_data) {
          if (cmiRef.current) {
            cmiRef.current["cmi.suspend_data"] = res.data.progress.suspend_data;
          }
          try {
            localStorage.setItem(`h5p_state_${moduleId}`, res.data.progress.suspend_data);
          } catch (e) {}
        }

        if (initialStatusRef.current === null) {
          initialStatusRef.current = String(status).toLowerCase();
        }
        // Baca info reset harian dari backend
        if (res.data.reset_info) {
          setResetCount(res.data.reset_info.reset_count || 0);
          setResetLimitReached(res.data.reset_info.reset_limit_reached || false);
        }
      }
    } catch (err) {
      console.error("[ModulePlayerPage] Error fetching module:", err);
      Toast().fire({
        icon: "error",
        title: "Gagal Memuat Modul",
        text: err.response?.data?.error || "Modul tidak ditemukan atau sesi telah berakhir."
      });
    } finally {
      setLoading(false);
    }
  }, [moduleId]);

  // Remove global 60px navbar padding & reset min-height on #root inside embedded player window
  useEffect(() => {
    document.body.classList.add("module-player-active");
    document.body.style.setProperty("padding", "0px", "important");
    document.body.style.setProperty("margin", "0px", "important");
    document.body.style.setProperty("overflow", "hidden", "important");
    if (isEmbedded) {
      const isScorm = module?.module_type !== "h5p";
      document.documentElement.style.setProperty("height", "100%", "important");
      document.documentElement.style.setProperty("min-height", "100%", "important");
      document.documentElement.style.setProperty("margin", "0px", "important");
      document.documentElement.style.setProperty("padding", "0px", "important");
      document.documentElement.style.setProperty("overflow", "hidden", "important");
      document.body.style.setProperty("min-height", isScorm ? "100%" : "0px", "important");
      document.body.style.setProperty("height", isScorm ? "100%" : "auto", "important");
      document.body.style.setProperty("background", "transparent", "important");
      const rootEl = document.getElementById("root");
      if (rootEl) {
        rootEl.style.setProperty("min-height", isScorm ? "100%" : "0px", "important");
        rootEl.style.setProperty("height", isScorm ? "100%" : "auto", "important");
        rootEl.style.setProperty("padding", "0px", "important");
        rootEl.style.setProperty("margin", "0px", "important");
        rootEl.style.setProperty("overflow", "hidden", "important");
        rootEl.style.setProperty("background", "transparent", "important");
      }
    }

    return () => {
      document.body.classList.remove("module-player-active");
      document.body.style.removeProperty("padding");
      document.body.style.removeProperty("margin");
      document.body.style.removeProperty("overflow");
      if (isEmbedded) {
        document.documentElement.style.removeProperty("height");
        document.documentElement.style.removeProperty("min-height");
        document.documentElement.style.removeProperty("margin");
        document.documentElement.style.removeProperty("padding");
        document.documentElement.style.removeProperty("overflow");
        document.body.style.removeProperty("min-height");
        document.body.style.removeProperty("height");
        document.body.style.removeProperty("background");
        const rootEl = document.getElementById("root");
        if (rootEl) {
          rootEl.style.removeProperty("min-height");
          rootEl.style.removeProperty("height");
          rootEl.style.removeProperty("padding");
          rootEl.style.removeProperty("margin");
          rootEl.style.removeProperty("overflow");
          rootEl.style.removeProperty("background");
        }
      }
    };
  }, [isEmbedded, module]);

  useEffect(() => {
    h5pAnsweredRef.current = false;
    h5pCompletedOnceRef.current = false;
    h5pNeedsInteractionNotifiedRef.current = false;
  }, [moduleId]);

  useEffect(() => {
    fetchModuleData();
  }, [fetchModuleData]);

  // Sync SCORM tracking data to backend
  const syncTracking = useCallback(async (cmiData, isBeacon = false) => {
    if (!moduleId) return;
    setSyncing(true);

    const payload = {
      lesson_status: cmiData["cmi.core.lesson_status"],
      score_raw: cmiData["cmi.core.score.raw"],
      lesson_location: cmiData["cmi.core.lesson_location"],
      session_time: cmiData["cmi.core.session_time"],
      suspend_data: cmiData["cmi.suspend_data"],
      course_id: courseIdParam || undefined,
      variant_item_id: variantItemIdParam || undefined,
    };

    try {
      const res = await useAxios.post(`modules/${moduleId}/tracking/`, payload);
      if (res?.data?.lesson_status) {
        const updatedStatus = res.data.lesson_status.toLowerCase();
        setLessonStatus(updatedStatus);
        if (cmiData["cmi.core.score.raw"] !== undefined) {
          setScore(Number(cmiData["cmi.core.score.raw"]) || 0);
        }

        const wasAlreadyCompleted =
          initialStatusRef.current === "passed" ||
          initialStatusRef.current === "completed" ||
          res?.data?.is_newly_completed === false;

        // Notify parent iframe container (e.g. CourseDetail / ScormPlayer)
        if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
          window.parent.postMessage({
            type: 'SCORM_MODULE_STATUS',
            status: updatedStatus,
            score: cmiData["cmi.core.score.raw"],
            moduleId: moduleId,
            courseId: courseIdParam,
            variantItemId: variantItemIdParam,
            wasAlreadyCompleted: wasAlreadyCompleted
          }, '*');
        }

        // Only show celebratory toast if newly completed during this session
        if ((updatedStatus === "passed" || updatedStatus === "completed") && !wasAlreadyCompleted) {
          initialStatusRef.current = updatedStatus;
          const targetEl = (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
            ? document.fullscreenElement
            : (containerRef.current || document.body || 'body');
          Toast().fire({
            target: targetEl,
            icon: "success",
            title: "Selamat!",
            text: `Modul telah selesai dengan status: ${updatedStatus.toUpperCase()}`,
            timer: 3500
          });
        }
      }
    } catch (err) {
      console.error("[ModulePlayerPage] Tracking sync error:", err);
    } finally {
      setSyncing(false);
    }
  }, [moduleId, courseIdParam, variantItemIdParam]);

  syncTrackingRef.current = syncTracking;

  // Debounced sync tracking untuk update berkala suspend_data tanpa membebani server
  const syncTrackingDebounced = useCallback((cmiData, delayMs = 1500) => {
    if (commitTimeoutRef.current) {
      clearTimeout(commitTimeoutRef.current);
    }
    commitTimeoutRef.current = setTimeout(() => {
      syncTracking(cmiData);
    }, delayMs);
  }, [syncTracking]);

  // ✨ Bridge pelacakan penyelesaian H5P (berlaku juga untuk modul H5P lama yang sudah terekstrak)
  const attachH5pCompletionBridge = useCallback(() => {
    if (module?.module_type !== "h5p") return;
    try {
      const iframe = iframeRef.current;
      if (!iframe) return;
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      const win = iframe.contentWindow;
      if (!doc || !win) return;

      const h5pContainer = doc.getElementById("h5p-container");
      const innerIframe = h5pContainer ? (h5pContainer.querySelector(".h5p-iframe") || h5pContainer.querySelector("iframe")) : null;
      const innerWin = innerIframe?.contentWindow || null;
      const innerDoc = innerIframe?.contentDocument || innerWin?.document || null;

      const completeFromBridge = (rawScore) => {
        if (h5pCompletedOnceRef.current) return;
        const curStatus = cmiRef.current?.["cmi.core.lesson_status"]?.toLowerCase();
        if (curStatus === "completed" || curStatus === "passed") {
          h5pCompletedOnceRef.current = true;
          return;
        }
        h5pCompletedOnceRef.current = true;
        if (cmiRef.current) {
          cmiRef.current["cmi.core.lesson_status"] = "completed";
          if (rawScore !== null && rawScore !== undefined) {
            cmiRef.current["cmi.core.score.raw"] = String(rawScore);
            setScore(Number(rawScore) || 0);
          }
          setLessonStatus("completed");
          if (commitTimeoutRef.current) clearTimeout(commitTimeoutRef.current);
          syncTrackingRef.current?.(cmiRef.current);
        }
      };

      const readScoreInfo = () => {
        let maxScore = 0;
        let curScore = 0;
        const instances = [
          ...(innerWin?.H5P?.instances || []),
          ...(win?.H5P?.instances || [])
        ];
        for (const inst of instances) {
          if (inst && typeof inst.getMaxScore === "function") {
            const ms = Number(inst.getMaxScore()) || 0;
            if (ms > maxScore) maxScore = ms;
          }
          if (inst && typeof inst.getScore === "function") {
            const sc = Number(inst.getScore()) || 0;
            if (sc > curScore) curScore = sc;
          }
        }
        return { maxScore, score: curScore };
      };

      const attachXapi = (h5pObj) => {
        if (!h5pObj?.externalDispatcher || h5pObj.__lmsXapiBridgeAttached) return;
        h5pObj.__lmsXapiBridgeAttached = true;
        h5pObj.externalDispatcher.on("xAPI", (ev) => {
          try {
            const verb = typeof ev?.getVerb === "function" ? ev.getVerb() : "";
            if (verb === "answered") {
              h5pAnsweredRef.current = true;
            }
            if (verb === "completed" || verb === "passed") {
              const sc = typeof ev?.getScore === "function" ? ev.getScore() : undefined;
              const ms = typeof ev?.getMaxScore === "function" ? ev.getMaxScore() : undefined;
              const rs = (sc !== undefined && ms) ? Math.round((sc / ms) * 100) : null;
              completeFromBridge(rs);
            }
          } catch (e) {}
        });
      };

      attachXapi(win.H5P);
      attachXapi(innerWin?.H5P);

      const videos = innerDoc ? innerDoc.querySelectorAll("video") : [];
      videos.forEach((v) => {
        if (!v.__lmsCompletionBridgeAttached) {
          v.__lmsCompletionBridgeAttached = true;
          v.addEventListener("ended", () => {
            const info = readScoreInfo();
            if (info.maxScore === 0) {
              completeFromBridge(null);
            } else if (h5pAnsweredRef.current || info.score > 0) {
              completeFromBridge(Math.round((info.score / info.maxScore) * 100));
            } else if (!h5pNeedsInteractionNotifiedRef.current) {
              h5pNeedsInteractionNotifiedRef.current = true;
              const targetEl = (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
                ? document.fullscreenElement
                : (containerRef.current || document.body || "body");
              Toast().fire({
                target: targetEl,
                icon: "info",
                title: "Selesaikan Pertanyaan Interaktif",
                text: "Jawab pertanyaan/kuis di dalam video interaktif untuk menandai materi ini selesai.",
                timer: 5000
              });
            }
          });
        }
      });
    } catch (e) {
      // Cross-origin fallback
    }
  }, [module?.module_type]);

  // Setup SCORM 1.2 & SCORM 2004 window.API and window.API_1484_11
  useEffect(() => {
    const cmi = {
      // SCORM 1.2
      "cmi.core.student_id": "asn_student",
      "cmi.core.student_name": "Siswa ASN",
      "cmi.core.lesson_status": lessonStatus,
      "cmi.core.score.raw": String(score || 0),
      "cmi.core.score.min": "0",
      "cmi.core.score.max": "100",
      "cmi.core.lesson_location": progress?.lesson_location || "",
      "cmi.core.session_time": "00:00:00",
      "cmi.suspend_data": progress?.suspend_data || (typeof localStorage !== "undefined" ? localStorage.getItem(`h5p_state_${moduleId}`) : "") || "",
      "cmi.core.entry": progress?.lesson_location ? "resume" : "ab-initio",
      "cmi.core.exit": "",
      "cmi.core.total_time": "00:00:00",
      "cmi.core.lesson_mode": "normal",
      "cmi.core.credit": "credit",

      // SCORM 2004
      "cmi.learner_id": "asn_student",
      "cmi.learner_name": "Siswa ASN",
      "cmi.completion_status": lessonStatus === 'completed' || lessonStatus === 'passed' ? 'completed' : 'incomplete',
      "cmi.success_status": lessonStatus === 'passed' ? 'passed' : lessonStatus === 'failed' ? 'failed' : 'unknown',
      "cmi.score.raw": String(score || 0),
      "cmi.score.scaled": String((score || 0) / 100),
      "cmi.score.min": "0",
      "cmi.score.max": "100",
      "cmi.location": progress?.lesson_location || "",
      "cmi.session_time": "PT0H0M0S",
      "cmi.entry": progress?.lesson_location ? "resume" : "ab-initio",
      "cmi.exit": "",
      "cmi.total_time": "PT0H0M0S",
      "cmi.mode": "normal",
      "cmi.credit": "credit"
    };

    cmiRef.current = cmi;

    const broadcastStatus = (status, scr) => {
      if (typeof window !== "undefined" && window.parent && window.parent !== window) {
        const norm = String(status || "").toLowerCase();
        window.parent.postMessage({
          type: "SCORM_MODULE_STATUS",
          status: status,
          score: scr,
          percentage: (norm === "completed" || norm === "passed") ? 100 : undefined,
          moduleId: moduleId,
          courseId: courseIdParam,
          variantItemId: variantItemIdParam
        }, "*");
      }
    };

    window.API = {
      LMSInitialize: (param) => {
        return "true";
      },
      LMSGetValue: (element) => {
        return cmi[element] !== undefined ? cmi[element] : "";
      },
      LMSSetValue: (element, value) => {
        cmi[element] = String(value);

        if (element === "cmi.core.lesson_status") {
          const newStatus = String(value).toLowerCase();
          setLessonStatus(newStatus);
          broadcastStatus(newStatus, cmi["cmi.core.score.raw"]);
        }
        if (element === "cmi.core.score.raw") {
          const newScore = Number(value) || 0;
          setScore(newScore);
          broadcastStatus(cmi["cmi.core.lesson_status"]?.toLowerCase(), newScore);
        }
        if (element === "cmi.suspend_data") {
          try {
            localStorage.setItem(`h5p_state_${moduleId}`, String(value));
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
        syncTrackingDebounced(cmi);
        return "true";
      },
      LMSFinish: (param) => {
        if (commitTimeoutRef.current) clearTimeout(commitTimeoutRef.current);
        syncTracking(cmi);
        return "true";
      },
      LMSGetLastError: () => "0",
      LMSGetErrorString: () => "No error",
      LMSGetDiagnostic: () => "No error"
    };

    window.API_1484_11 = {
      Initialize: (param) => {
        return "true";
      },
      GetValue: (element) => {
        return cmi[element] !== undefined ? cmi[element] : "";
      },
      SetValue: (element, value) => {
        cmi[element] = String(value);

        if (element === "cmi.completion_status" || element === "cmi.success_status") {
          const newStatus = String(value).toLowerCase();
          setLessonStatus(newStatus);
          broadcastStatus(newStatus, cmi["cmi.score.raw"]);
        }
        if (element === "cmi.score.raw") {
          const newScore = Number(value) || 0;
          setScore(newScore);
          broadcastStatus(lessonStatus, newScore);
        } else if (element === "cmi.score.scaled") {
          const newScore = Math.round((Number(value) || 0) * 100);
          setScore(newScore);
          broadcastStatus(lessonStatus, newScore);
        }
        return "true";
      },
      Commit: (param) => {
        syncTracking(cmi);
        return "true";
      },
      Terminate: (param) => {
        syncTracking(cmi);
        return "true";
      },
      GetLastError: () => "0",
      GetErrorString: () => "No error",
      GetDiagnostic: () => "No error"
    };

    const handleBeforeUnload = () => {
      syncTracking(cmi, true);
    };

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      delete window.API;
      delete window.API_1484_11;
    };
  }, [lessonStatus, score, progress, syncTracking]);

  const toggleFullscreen = () => {
    if (isEmbedded) {
      if (typeof window !== "undefined" && window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "SCORM_TOGGLE_FULLSCREEN" }, "*");
      }
      return;
    }
    if (!containerRef.current) return;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (containerRef.current.requestFullscreen) {
        containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
      } else if (containerRef.current.webkitRequestFullscreen) {
        containerRef.current.webkitRequestFullscreen();
        setIsFullscreen(true);
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
        setIsFullscreen(false);
      }
    }
  };

  const handleRefresh = () => {
    if (iframeRef.current && module?.player_url) {
      iframeRef.current.src = getMediaUrl(module.player_url);
    }
  };

  // Reset module tracking to start over from the beginning
  const handleResetModule = async () => {
    // Cek batas reset di sisi client sebelum lanjut
    if (resetLimitReached) {
      const targetElement = (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
        ? document.fullscreenElement
        : (containerRef.current || document.body || 'body');
      await Swal.fire({
        target: targetElement,
        title: "Batas Reset Tercapai",
        text: `Anda telah mencapai batas maksimum 3 kali reset per hari untuk materi ini. Coba lagi besok.`,
        icon: "warning",
        confirmButtonColor: "#0f766e",
        confirmButtonText: "Mengerti"
      });
      return;
    }

    // When in fullscreen mode, target must be inside the fullscreen element (containerRef.current)
    // so that SweetAlert2 renders within the browser's top-layer fullscreen container.
    const targetElement = (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
      ? document.fullscreenElement
      : (containerRef.current || document.body || 'body');

    const result = await Swal.fire({
      target: targetElement,
      title: "Mulai Ulang Materi?",
      text: `Progress dan status materi SCORM ini akan direset dari awal sehingga Anda dapat mempelajarinya kembali. (Reset ke-${resetCount + 1} dari ${MAX_RESETS_PER_DAY} hari ini)`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#0f766e",
      cancelButtonColor: "#64748b",
      confirmButtonText: "Ya, Mulai Ulang",
      cancelButtonText: "Batal",
      reverseButtons: true
    });

    if (!result.isConfirmed) return;

    try {
      setSyncing(true);
      let resetResponse = null;

      try {
        const res = await useAxios.post(`modules/${moduleId}/reset/`, {
          course_id: courseIdParam,
          variant_item_id: variantItemIdParam
        });
        resetResponse = res.data;
      } catch (e) {
        // Tangani 429 Too Many Requests (batas reset harian)
        if (e.response?.status === 429) {
          const errData = e.response.data;
          setResetCount(errData?.reset_count || MAX_RESETS_PER_DAY);
          setResetLimitReached(true);
          await Swal.fire({
            target: targetElement,
            title: "Batas Reset Tercapai",
            text: errData?.error || "Anda telah mencapai batas maksimum 3 kali reset per hari untuk materi ini.",
            icon: "warning",
            confirmButtonColor: "#0f766e",
            confirmButtonText: "Mengerti"
          });
          return;
        }
        // Fallback ke tracking endpoint jika endpoint reset belum ada respon lain
        await useAxios.post(`modules/${moduleId}/tracking/`, {
          lesson_status: "incomplete",
          score_raw: 0,
          lesson_location: "",
          session_time: "00:00:00",
          suspend_data: "",
          course_id: courseIdParam || undefined,
          variant_item_id: variantItemIdParam || undefined
        });
      }

      // Update info reset count dari response backend
      if (resetResponse?.reset_count !== undefined) {
        setResetCount(resetResponse.reset_count);
        setResetLimitReached(resetResponse.resets_remaining <= 0);
      }

      // Update state lokal — JANGAN reset score agar badge di sidebar tidak berubah ke 0
      setLessonStatus("incomplete");
      // Sengaja TIDAK setScore(0) agar badge skor di sidebar tetap menampilkan skor terakhir
      initialStatusRef.current = "incomplete";
      h5pAnsweredRef.current = false;
      h5pCompletedOnceRef.current = false;
      h5pNeedsInteractionNotifiedRef.current = false;
      setProgress(prev => ({
        ...(prev || {}),
        lesson_status: "incomplete",
        lesson_location: "",
        session_time: "00:00:00",
        suspend_data: ""
        // score_raw TIDAK diubah — tetap mempertahankan nilai terakhir
      }));

      // Clear localStorage cache & memory suspend_data untuk modul ini
      try {
        localStorage.removeItem(`h5p_state_${moduleId}`);
      } catch (e) {}
      if (cmiRef.current) {
        cmiRef.current["cmi.suspend_data"] = "";
      }
      try {
        iframeRef.current?.contentWindow?.postMessage({
          type: "SCORM_MODULE_RESET",
          moduleId: moduleId
        }, "*");
      } catch (e) {}

      // Beritahu parent iframe dengan tipe KHUSUS SCORM_MODULE_RESET
      // agar parent TIDAK memperbarui badge skor (hanya refresh data course)
      if (typeof window !== "undefined" && window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "SCORM_MODULE_RESET",
          moduleId: moduleId,
          courseId: courseIdParam,
          variantItemId: variantItemIdParam,
          action: "reset"
        }, "*");
      }

      // Muat ulang iframe konten SCORM dari awal dengan parameter penangkal cache
      if (iframeRef.current && module?.player_url) {
        const baseUrl = getMediaUrl(module.player_url);
        const sep = baseUrl.includes("?") ? "&" : "?";
        iframeRef.current.src = `${baseUrl}${sep}_reset=${Date.now()}`;
      }

      const resetsLeft = resetResponse?.resets_remaining ?? (MAX_RESETS_PER_DAY - (resetResponse?.reset_count || resetCount + 1));
      Toast().fire({
        target: targetElement,
        icon: "success",
        title: "Modul Direset",
        text: resetsLeft > 0
          ? `Materi SCORM telah dimulai kembali dari awal. Sisa reset hari ini: ${resetsLeft} kali.`
          : "Materi SCORM telah dimulai kembali dari awal. Anda telah mencapai batas reset harian.",
        timer: 4000
      });
    } catch (err) {
      console.error("[ModulePlayerPage] Error resetting module:", err);
      Toast().fire({
        target: targetElement,
        icon: "error",
        title: "Gagal Mereset Modul",
        text: "Terjadi kesalahan saat memulai ulang materi."
      });
    } finally {
      setSyncing(false);
    }
  };

  const getStatusBadgeClass = () => {
    switch (lessonStatus) {
      case "passed":
      case "completed":
        return "bg-success text-white";
      case "failed":
        return "bg-danger text-white";
      case "incomplete":
        return "bg-warning text-dark";
      default:
        return "bg-secondary text-white";
    }
  };

  const rawUrl = module?.player_url ? getMediaUrl(module.player_url) : "";

  return (
    <div
      ref={containerRef}
      className={`module-player-page-container position-relative d-flex flex-column ${
        isFullscreen ? "vh-100" : (isEmbedded && module?.module_type === 'h5p' ? "h-auto" : "h-100")
      } bg-white text-dark overflow-hidden`}
      style={{
        width: "100%",
        height: isFullscreen ? "100vh" : (isEmbedded ? (module?.module_type === 'h5p' && contentHeight ? `${contentHeight}px` : "100%") : "100vh"),
        minHeight: isFullscreen ? "100vh" : (isEmbedded ? (module?.module_type === 'h5p' && contentHeight ? `${contentHeight}px` : "100%") : "100vh")
      }}
    >
      {/* Top Navbar: Hanya ditampilkan saat dibuka di halaman mandiri (standalone), disembunyikan saat tersemat dalam CourseDetail */}
      {!isEmbedded && (
        <header
          className="d-flex align-items-center justify-content-between px-3 py-2 border-bottom border-secondary"
          style={{ backgroundColor: "#ffffff", borderColor: "#e2e8f0", minHeight: "52px", zIndex: 100 }}
        >
          <div className="d-flex align-items-center gap-2 overflow-hidden">
            <button
              type="button"
              className="btn btn-sm btn-light border text-slate-700 d-flex align-items-center gap-1 py-1 px-2.5 me-1"
              style={{ backgroundColor: "#ffffff", borderColor: "#cbd5e1", color: "#334155" }}
              onClick={() => {
                if (window.history.length > 1) {
                  navigate(-1);
                } else {
                  navigate("/student/courses/");
                }
              }}
              title="Kembali"
            >
              <i className="fas fa-arrow-left"></i>
              <span className="d-none d-sm-inline">Kembali</span>
            </button>

            <span
              className="badge px-2 py-1 text-uppercase text-white"
              style={{ backgroundColor: "#0f766e", fontSize: "11px", letterSpacing: "0.5px" }}
            >
              <i className="fas fa-cubes me-1"></i>
              {module?.module_type === "h5p" ? "H5P Interactive" : "SCORM 1.2"}
            </span>

            <h6 className="mb-0 text-truncate fw-semibold" style={{ maxWidth: "450px", color: "#1e293b" }}>
              {module?.judul || "Memuat Modul E-Learning..."}
            </h6>

            <span className={`badge ms-2 text-capitalize ${getStatusBadgeClass()}`}>
              {lessonStatus}
            </span>

            {score > 0 && (
              <span
                className="badge ms-1 d-flex align-items-center gap-1 border"
                style={{ backgroundColor: "#eff6ff", color: "#1d4ed8", borderColor: "#bfdbfe" }}
              >
                <i className="fas fa-star text-warning"></i>
                <span>Nilai: {score}</span>
              </span>
            )}
          </div>

          <div className="d-flex align-items-center gap-2">
            {syncing && (
              <span className="small d-flex align-items-center gap-1.5 me-2" style={{ color: "#0f766e" }}>
                <span className="spinner-border spinner-border-sm" role="status"></span>
                Menyimpan...
              </span>
            )}

            {/* Tombol Reset Modul */}
            <button
              type="button"
              className={`btn btn-sm ${resetLimitReached
                ? "btn-secondary"
                : lessonStatus === "failed"
                  ? "btn-danger text-white shadow-sm"
                  : "btn-light border"
                } py-1 px-2.5 d-flex align-items-center gap-1`}
              style={
                resetLimitReached
                  ? { backgroundColor: "#94a3b8", borderColor: "#64748b", color: "#ffffff", cursor: "not-allowed", opacity: 0.65 }
                  : lessonStatus === "failed"
                    ? { backgroundColor: "#dc2626", borderColor: "#b91c1c", fontWeight: 600 }
                    : { backgroundColor: "#ffffff", borderColor: "#cbd5e1", color: "#334155" }
              }
              onClick={handleResetModule}
              disabled={resetLimitReached || syncing}
              title={
                resetLimitReached
                  ? `Batas reset harian tercapai (${MAX_RESETS_PER_DAY}/${MAX_RESETS_PER_DAY}). Coba lagi besok.`
                  : `Reset & Mulai Kembali Materi SCORM dari Awal (${resetCount}/${MAX_RESETS_PER_DAY} reset hari ini)`
              }
            >
              <i className="fas fa-undo"></i>
              <span>Reset</span>
              {!resetLimitReached && (
                <span
                  className="badge rounded-pill ms-1"
                  style={{
                    backgroundColor: resetCount >= 2 ? "#fef2f2" : "#f0fdf4",
                    color: resetCount >= 2 ? "#dc2626" : "#15803d",
                    border: `1px solid ${resetCount >= 2 ? "#fecaca" : "#bbf7d0"}`,
                    fontSize: "10px",
                    fontWeight: 600,
                    padding: "2px 6px"
                  }}
                >
                  {MAX_RESETS_PER_DAY - resetCount}x
                </span>
              )}
            </button>

            <button
              type="button"
              className="btn btn-sm btn-light border py-1 px-2.5"
              style={{ backgroundColor: "#ffffff", borderColor: "#cbd5e1", color: "#334155" }}
              onClick={handleRefresh}
              title="Muat Ulang Modul"
            >
              <i className="fas fa-redo me-1"></i>
              <span className="d-none d-md-inline">Muat Ulang</span>
            </button>

            <button
              type="button"
              className="btn btn-sm btn-light border py-1 px-2.5"
              style={{ backgroundColor: "#ffffff", borderColor: "#cbd5e1", color: "#334155" }}
              onClick={toggleFullscreen}
              title={isFullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}
            >
              <i className={isFullscreen ? "fas fa-compress me-1" : "fas fa-expand me-1"}></i>
              <span className="d-none d-md-inline">{isFullscreen ? "Keluar Fullscreen" : "Fullscreen"}</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Player Iframe Area */}
      <main
        className="position-relative bg-white"
        style={{
          width: "100%",
          flexGrow: 1,
          flex: isFullscreen ? "1 1 0%" : undefined,
          height: isFullscreen ? (isEmbedded ? "100%" : "calc(100vh - 52px)") : (isEmbedded ? (module?.module_type === 'h5p' && contentHeight ? `${contentHeight}px` : "100%") : "calc(100vh - 52px)"),
          minHeight: isFullscreen ? 0 : (isEmbedded ? (module?.module_type === 'h5p' && contentHeight ? `${contentHeight}px` : "100%") : "calc(100vh - 52px)"),
          display: "block",
          overflow: "hidden",
          margin: 0,
          padding: 0,
          lineHeight: 0
        }}
      >
        {loading ? (
          <div className="d-flex flex-column align-items-center justify-content-center h-100 bg-light text-dark" style={{ minHeight: "250px" }}>
            <div className="spinner-border text-teal mb-3" style={{ color: "#0f766e" }} role="status"></div>
            <h5 className="fw-semibold mb-1">Memuat Modul E-Learning...</h5>
            <p className="text-muted small">Menginisialisasi SCORM 1.2 Run-Time Environment</p>
          </div>
        ) : rawUrl ? (
          <iframe
            ref={iframeRef}
            src={rawUrl}
            title={module?.judul || "E-Learning Player"}
            className="w-100 border-0"
            style={{
              display: "block",
              width: "100%",
              height: isFullscreen ? "100%" : (isEmbedded ? (module?.module_type === 'h5p' && contentHeight ? `${contentHeight}px` : "100%") : "100%"),
              minHeight: isFullscreen ? "100%" : (isEmbedded ? (module?.module_type === 'h5p' && contentHeight ? `${contentHeight}px` : "100%") : "100%"),
              overflow: "hidden",
              border: 0,
              margin: 0,
              padding: 0,
              verticalAlign: "bottom"
            }}
            scrolling="no"
            allow="fullscreen; autoplay; unload"
            onLoad={() => {
              measureInnerIframe();
              try {
                if (iframeRef.current) {
                  const doc = iframeRef.current.contentDocument || iframeRef.current.contentWindow?.document;
                  if (doc) {
                    if (isFullscreen) {
                      doc.documentElement.classList.add("is-fullscreen");
                      doc.body.classList.add("is-fullscreen");
                    } else {
                      doc.documentElement.classList.remove("is-fullscreen");
                      doc.body.classList.remove("is-fullscreen");
                    }

                    // Injeksi stylesheet responsif agar viewport Storyline bersih tanpa margin/scrollbar
                    if (module?.module_type !== "h5p") {
                      const styleId = "scorm-fullwidth-scaler-style";
                      let styleEl = doc.getElementById(styleId);
                      if (!styleEl) {
                        styleEl = doc.createElement("style");
                        styleEl.id = styleId;
                        styleEl.innerHTML = `
                          html, body {
                            width: 100% !important;
                            height: 100% !important;
                            margin: 0 !important;
                            padding: 0 !important;
                            overflow: hidden !important;
                            background: #ffffff !important;
                          }
                          #app, #preso {
                            width: 100% !important;
                            height: 100% !important;
                            margin: 0 !important;
                            padding: 0 !important;
                            overflow: hidden !important;
                          }
                        `;
                        doc.head.appendChild(styleEl);
                      }
                    } else {
                      syncH5pFullscreenFit(Boolean(isFullscreen));
                      attachH5pCompletionBridge();
                      setTimeout(attachH5pCompletionBridge, 400);
                      setTimeout(attachH5pCompletionBridge, 1200);
                      setTimeout(attachH5pCompletionBridge, 2500);
                    }
                  }
                  iframeRef.current.contentWindow?.postMessage({
                    type: "SCORM_FULLSCREEN_CHANGE",
                    isFullscreen: Boolean(isFullscreen)
                  }, "*");

                  // ✨ Terapkan mode Scaled asli Storyline agar .cs-base selalu mengisi 100% lebar & tinggi
                  enforceStorylineScaledMode();
                  setTimeout(enforceStorylineScaledMode, 80);
                  setTimeout(enforceStorylineScaledMode, 250);
                  setTimeout(enforceStorylineScaledMode, 500);
                  setTimeout(enforceStorylineScaledMode, 1000);

                  // Picu resize event & pengukuran aktual agar engine scaler SCORM segera pas mengisi 100% lebar & tinggi
                  setTimeout(() => {
                    try {
                      iframeRef.current?.contentWindow?.dispatchEvent(new Event("resize"));
                      measureActualScormHeight();
                    } catch (e) {}
                  }, 120);
                  setTimeout(measureActualScormHeight, 350);
                  setTimeout(measureActualScormHeight, 800);
                }
              } catch (e) {
                // ignore
              }
            }}
          />
        ) : (
          <div className="d-flex flex-column align-items-center justify-content-center h-100 p-4 text-center text-dark">
            <i className="fas fa-exclamation-triangle fa-3x text-warning mb-3"></i>
            <h5 className="fw-bold">Paket Modul Tidak Tersedia</h5>
            <p className="text-muted small mb-3">
              Paket modul belum berhasil diekstrak atau file entry tidak ditemukan di server.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate(-1)}
            >
              Kembali ke Halaman Sebelumnya
            </button>
          </div>
        )}
      </main>
    </div>
  );
};

export default ModulePlayerPage;
