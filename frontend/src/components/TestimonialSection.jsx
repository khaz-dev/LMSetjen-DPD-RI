import React, { useState, useEffect, useRef, useCallback, memo } from "react";
import apiInstance from "../utils/axios";
import Toast from "../views/plugin/Toast";
import BaseFooter from "../views/partials/BaseFooter";
import { useAvatarPreview } from "./Common/AvatarPreviewContext";
import "./TestimonialSection.css";

/**
 * Testimonial Section Component
 * Fetches and displays up to 6 testimonials in a single horizontal row
 * with left/right navigation buttons and horizontal scroll:
 * 1. Pinned testimonials by Admin take priority (max 6)
 * 2. Remaining empty slots are filled by system ranking (golongan IV/e -> II/a, newest date),
 *    ensuring at least 1 testimonial per role (student & instructor) when available.
 */
function QuoteText({ text }) {
  const quoteRef = useRef(null);
  const [isLongQuote, setIsLongQuote] = useState(false);

  useEffect(() => {
    const el = quoteRef.current;
    if (!el) return;

    const measure = () => {
      const style = window.getComputedStyle(el);
      const fontSize = parseFloat(style.fontSize) || 14;
      const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.5;
      const lineCount = Math.round(el.getBoundingClientRect().height / lineHeight);
      setIsLongQuote(lineCount > 2);
    };

    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [text]);

  return (
    <p
      ref={quoteRef}
      className={`preview-quote-text fst-italic mb-0 ${isLongQuote ? "is-long-quote" : ""}`}
      style={{ color: "#475569", fontSize: "0.85rem", lineHeight: "1.5" }}
    >
      {text}
    </p>
  );
}

function TestimonialSection() {
  const { getAvatarPreviewProps } = useAvatarPreview();
  const [testimonials, setTestimonials] = useState([]);
  const [loading, setLoading] = useState(true);
  const trackRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    window.addEventListener("resize", updateScrollButtons);
    return () => window.removeEventListener("resize", updateScrollButtons);
  }, [testimonials, updateScrollButtons]);

  const scrollTrack = (direction) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(300, Math.floor(el.clientWidth * 0.8));
    el.scrollBy({
      left: direction === "left" ? -step : step,
      behavior: "smooth",
    });
  };

  useEffect(() => {
    fetchTestimonials();
  }, []);

  const fetchTestimonials = async () => {
    try {
      setLoading(true);
      const res = await apiInstance.get("statistics/testimonials/");
      setTestimonials((res.data?.results || []).slice(0, 6));
    } catch (error) {
      console.error("Error fetching testimonials:", error);
      Toast().fire({
        icon: "error",
        title: "Gagal memuat testimoni",
        timer: 2000,
      });
      setTestimonials([]);
    } finally {
      setLoading(false);
    }
  };

  // Get avatar initial from full name
  const getAvatarInitial = (fullName) => {
    if (!fullName) return "?";
    return fullName.split(" ")[0].charAt(0).toUpperCase();
  };

  // Get random gradient color
  const getGradientColor = (index) => {
    const gradients = [
      "linear-gradient(135deg, #0d9488 0%, #0f766e 100%)",
      "linear-gradient(135deg, #28a745 0%, #20c997 100%)",
      "linear-gradient(135deg, #dc3545 0%, #e83e8c 100%)",
    ];
    return gradients[index % gradients.length];
  };

  // Render loading skeleton
  if (loading) {
    return (
      <section className="testimonials-section snap-section">
        <div className="testimonials-background-pattern" aria-hidden="true"></div>
        <div className="container position-relative testimonials-container">
          <div className="text-center mb-5">
            <div 
              className="badge mb-3"
              style={{
                background: "linear-gradient(135deg, #0d9488 0%, #0f766e 100%)",
                color: "white",
                padding: "0.35rem 0.85rem",
                borderRadius: "50px",
                fontSize: "0.82rem",
                fontWeight: "600"
              }}
            >
              <i className="fas fa-quote-left me-2"></i>
              Testimoni
            </div>
            
            <h2 className="display-6 fw-bold mb-1" style={{ color: "#2c3e50", fontSize: "clamp(1.5rem, 2.5vw, 2rem)" }}>
              Apa Kata <span className="about-title-accent">Mereka?</span>
            </h2>
            
            <p className="text-muted mb-0" style={{ fontSize: "0.9rem" }}>
              Pengalaman nyata dari para peserta yang telah merasakan manfaat LMSetjen DPD RI
            </p>
          </div>

          <div className="row g-3 testimonials-row">
            {[1, 2, 3].map((i) => (
              <div key={i} className="col-lg-4">
                <div 
                  className="card border-0 h-100"
                  style={{
                    borderRadius: "20px",
                    background: "white",
                    boxShadow: "0 6px 20px rgba(0, 0, 0, 0.1)",
                    border: "1px solid #e9ecef"
                  }}
                >
                  <div className="card-body testimonial-card-body text-center p-3 d-flex flex-column justify-content-center">
                    <div 
                      className="mx-auto mb-3"
                      style={{
                        width: "70px",
                        height: "70px",
                        borderRadius: "50%",
                        background: "#e9ecef",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "#6c757d",
                        fontSize: "24px"
                      }}
                    >
                      <i className="fas fa-spinner fa-spin"></i>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ✨ PHASE 4.9: Footer moved INSIDE snap-section for smooth scrolling without snap-back */}
        <div className="w-100 footer-wrapper" style={{ width: "100%", alignSelf: "stretch", padding: 0, margin: 0 }}>
          <BaseFooter />
        </div>
      </section>
    );
  }

  // Render testimonials
  return (
    <section className="testimonials-section snap-section">
      <div className="testimonials-background-pattern" aria-hidden="true"></div>
      <div className="container position-relative testimonials-container">
        <div className="text-center mb-3">
          <div 
            className="badge mb-2"
            style={{
              background: "linear-gradient(135deg, #0d9488 0%, #0f766e 100%)",
              color: "white",
              padding: "0.5rem 1rem",
              borderRadius: "50px",
              fontSize: "0.9rem"
            }}
          >
            <i className="fas fa-quote-left me-2"></i>
            Testimoni
          </div>
          
          <h2 className="display-6 fw-bold mb-1" style={{ color: "#2c3e50", fontSize: "clamp(1.5rem, 2.5vw, 2rem)" }}>
            Apa Kata <span className="about-title-accent">Mereka?</span>
          </h2>
          
          <p className="text-muted mb-0" style={{ fontSize: "0.9rem" }}>
            Pengalaman nyata dari para peserta yang telah merasakan manfaat LMSetjen DPD RI
          </p>
        </div>

        <div className="testimonials-carousel-wrapper">
          {(canScrollLeft || canScrollRight) && (
            <>
              <button
                type="button"
                className="testimonial-nav-btn prev"
                onClick={() => scrollTrack("left")}
                disabled={!canScrollLeft}
                aria-label="Testimoni sebelumnya"
                title="Sebelumnya"
              >
                <i className="fas fa-chevron-left"></i>
              </button>
              <button
                type="button"
                className="testimonial-nav-btn next"
                onClick={() => scrollTrack("right")}
                disabled={!canScrollRight}
                aria-label="Testimoni berikutnya"
                title="Berikutnya"
              >
                <i className="fas fa-chevron-right"></i>
              </button>
            </>
          )}

          <div
            ref={trackRef}
            onScroll={updateScrollButtons}
            className={`testimonials-track ${testimonials.length <= 3 ? "is-centered" : ""}`}
          >
            {testimonials.map((testimonial) => (
              <div
                key={testimonial.id}
                className="testimonial-slide-item"
              >
              <div 
                className="card border-0 h-100"
                style={{
                  borderRadius: "20px",
                  background: "white",
                  boxShadow: "0 6px 20px rgba(0, 0, 0, 0.1)",
                  border: "1px solid #e9ecef"
                }}
              >
                <div className="card-body testimonial-card-body text-center p-3 d-flex flex-column justify-content-center">
                  {/* Avatar with gradient ring */}
                  <div 
                    className="preview-avatar-wrap mx-auto mb-2"
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      padding: "2.5px",
                      background: "linear-gradient(135deg, #0d9488 0%, #0f766e 100%)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxShadow: "0 4px 14px rgba(13, 148, 136, 0.22)"
                    }}
                  >
                    {testimonial.image ? (
                      <img 
                        src={testimonial.image} 
                        alt={testimonial.full_name}
                        loading="lazy"
                        decoding="async"
                        width="44"
                        height="44"
                        style={{
                          width: "100%",
                          height: "100%",
                          borderRadius: "50%",
                          objectFit: "cover",
                          background: "#f1f5f9"
                        }}
                        onError={(e) => {
                          e.target.style.display = "none";
                        }}
                        {...getAvatarPreviewProps({
                          imageUrl: testimonial.image,
                          name: testimonial.full_name,
                          role: testimonial.role === "instructor" ? "Instruktur" : "Peserta",
                          userType: testimonial.user_type,
                          organization: testimonial.unor_nama || testimonial.organization_unit_name,
                          position: testimonial.position || testimonial.jabatan_name || testimonial.position_name,
                          instansi: testimonial.instansi_asal,
                        })}
                      />
                    ) : (
                      <div 
                        style={{
                          width: "100%",
                          height: "100%",
                          borderRadius: "50%",
                          background: "linear-gradient(135deg, #0d9488 0%, #0f766e 100%)",
                          color: "#ffffff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: "700",
                          fontSize: "1.1rem"
                        }}
                      >
                        {getAvatarInitial(testimonial.full_name)}
                      </div>
                    )}
                  </div>
                  
                  {/* Quote with opening & closing marks */}
                  <div className="preview-quote-box mb-2" style={{ position: "relative", padding: "0 0.8rem", minHeight: "52px" }}>
                    <span style={{ fontFamily: "Georgia, serif", fontSize: "1.6rem", lineHeight: "1", color: "rgba(13, 148, 136, 0.35)", fontWeight: "bold", userSelect: "none" }}>“</span>
                    <QuoteText text={testimonial.review} />
                    <span style={{ fontFamily: "Georgia, serif", fontSize: "1.6rem", lineHeight: "1", color: "rgba(13, 148, 136, 0.35)", fontWeight: "bold", userSelect: "none" }}>”</span>
                  </div>
                  
                  {/* Rating Stars with score */}
                  <div className="preview-rating-row mb-2 d-flex align-items-center justify-content-center">
                    {[...Array(5)].map((_, i) => (
                      <i 
                        key={i}
                        className={`fas fa-star ${i < testimonial.rating ? "text-warning" : "text-secondary"}`}
                        style={{ fontSize: "0.92rem", margin: "0 1.5px", color: i < testimonial.rating ? "#f59e0b" : "#e2e8f0" }}
                      ></i>
                    ))}
                    <span className="preview-rating-number ms-2 fw-bold text-warning" style={{ fontSize: "0.95rem" }}>
                      {testimonial.rating}.0
                    </span>
                  </div>
                  
                  {/* Role Badge - ✨ PHASE 4.11 */}
                  <div className="mb-2">
                    <span 
                      className="badge"
                      style={{
                        background: testimonial.role === "instructor" 
                          ? "linear-gradient(135deg, #ff6b6b 0%, #ee5a6f 100%)"
                          : "linear-gradient(135deg, #0d9488 0%, #0f766e 100%)",
                        color: "white",
                        padding: "0.35rem 0.75rem",
                        fontSize: "0.8rem",
                        borderRadius: "20px",
                        marginRight: "0.5rem"
                      }}
                    >
                      <i className={`fas ${testimonial.role === "instructor" ? "fa-chalkboard-user" : "fa-graduation-cap"} me-1`}></i>
                      {testimonial.role === "instructor" ? "Sebagai Instruktur" : "Sebagai Peserta"}
                    </span>
                    
                    {/* ✨ PHASE 4.12.2: Public User Indicator - if NIP is missing, user is from public */}
                    {testimonial.is_public_user && (
                      <span 
                        className="badge"
                        style={{
                          background: "linear-gradient(135deg, #17a2b8 0%, #20c997 100%)",
                          color: "white",
                          padding: "0.35rem 0.75rem",
                          fontSize: "0.8rem",
                          borderRadius: "20px"
                        }}
                        title="Pengguna dari luar Setjen DPD RI (tidak terdaftar di data Pegawai AWS)"
                      >
                        <i className="fas fa-globe me-1"></i>
                        Pengguna Publik
                      </span>
                    )}
                  </div>
                  
                  {/* User Info */}
                  <h3 className="fw-bold mb-1" style={{ color: "#343a40", fontSize: "1rem" }}>
                    {testimonial.full_name}
                  </h3>
                  <small className="text-muted" style={{ fontSize: "0.85rem" }}>
                    {testimonial.position && testimonial.golongan
                      ? `${testimonial.position} (${testimonial.golongan})`
                      : testimonial.position || testimonial.golongan || "Karyawan Setjen DPD RI"}
                  </small>
                  
                  {/* ✨ PHASE 4.12.1: Display Unit Organisasi and Posisi if available */}
                  {/* ✨ PHASE 4.12.2: Also display NIP for government employees */}
                  {(testimonial.unit_organisasi || testimonial.position || (!testimonial.is_public_user && testimonial.nip)) && (
                    <div style={{ marginTop: "0.5rem", fontSize: "0.8rem", color: "#6c757d", lineHeight: "1.4" }}>
                      {testimonial.unit_organisasi && (
                        <div>
                          <i className="fas fa-building me-1" style={{ color: "#0d9488" }}></i>
                          <span>{testimonial.unit_organisasi}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ✨ PHASE 4.9: Footer moved INSIDE snap-section for smooth scrolling without snap-back */}
      <div className="w-100 footer-wrapper" style={{ width: "100%", alignSelf: "stretch", padding: 0, margin: 0 }}>
        <BaseFooter />
      </div>
    </section>
  );
}

export default memo(TestimonialSection);
