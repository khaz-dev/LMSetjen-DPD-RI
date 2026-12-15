import React from "react";

/**
 * Tombol navigasi Sebelumnya & Selanjutnya antar item kurikulum.
 * - Tombol Sebelumnya disembunyikan pada materi/item paling awal.
 * - Tombol Selanjutnya disembunyikan jika materi saat ini belum diselesaikan.
 * - Tombol Selanjutnya disabled pada materi terakhir atau jika materi berikutnya masih terkunci.
 */
const LessonNavigationButtons = ({
  curriculumNav,
  isCurrentCompleted = false,
  compact = true,
  dark = false,
  renderMiddle = null,
}) => {
  if (!curriculumNav) {
    return renderMiddle ? <>{renderMiddle}</> : null;
  }

  const {
    hasPrev,
    prevItem,
    onPrev,
    hasNext,
    nextItem,
    isNextLocked,
    nextLockReason,
    onNext,
  } = curriculumNav;

  const showPrev = Boolean(hasPrev && prevItem);
  const showNext = Boolean(isCurrentCompleted && hasNext && nextItem);
  const nextDisabled = Boolean(isNextLocked);

  const btnPaddingClass = compact ? "py-1 px-2" : "py-2 px-3";
  const prevBtnClass = dark
    ? `btn btn-sm btn-outline-light ${btnPaddingClass} fw-semibold d-inline-flex align-items-center gap-1`
    : `btn btn-sm btn-outline-secondary ${btnPaddingClass} fw-semibold d-inline-flex align-items-center gap-1`;

  const nextBtnClass = nextDisabled
    ? dark
      ? `btn btn-sm btn-outline-light ${btnPaddingClass} fw-semibold d-inline-flex align-items-center gap-1 opacity-50`
      : `btn btn-sm btn-outline-secondary ${btnPaddingClass} fw-semibold d-inline-flex align-items-center gap-1`
    : `btn btn-sm btn-teal ${btnPaddingClass} fw-semibold d-inline-flex align-items-center gap-1`;

  const prevTitle = prevItem?.title
    ? `Sebelumnya: ${prevItem.title}`
    : "Materi Sebelumnya";

  const nextTitle = !hasNext || !nextItem
    ? "Ini adalah materi terakhir pada kurikulum"
    : isNextLocked
      ? (nextLockReason || "Materi selanjutnya masih terkunci")
      : `Selanjutnya: ${nextItem.title}`;

  if (!showPrev && !renderMiddle && !showNext) {
    return null;
  }

  return (
    <div className="d-flex align-items-center gap-2 flex-wrap" translate="no">
      {showPrev && (
        <button
          key="nav-prev-btn"
          type="button"
          className={prevBtnClass}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (onPrev) onPrev();
          }}
          title={prevTitle}
          style={{ fontSize: compact ? "11.5px" : "12.5px" }}
        >
          <i className="fas fa-chevron-left" style={{ fontSize: "10px" }}></i>
          <span>Sebelumnya</span>
        </button>
      )}

      {renderMiddle ? (
        <span key="nav-middle-slot" className="d-inline-flex align-items-center">
          {renderMiddle}
        </span>
      ) : null}

      {showNext && (
        <button
          key="nav-next-btn"
          type="button"
          className={nextBtnClass}
          disabled={nextDisabled}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!nextDisabled && onNext) onNext();
          }}
          title={nextTitle}
          style={{ fontSize: compact ? "11.5px" : "12.5px" }}
        >
          <span>Selanjutnya</span>
          {isNextLocked && hasNext ? (
            <i key="next-lock-icon" className="fas fa-lock" style={{ fontSize: "10px" }}></i>
          ) : (
            <i key="next-arrow-icon" className="fas fa-chevron-right" style={{ fontSize: "10px" }}></i>
          )}
        </button>
      )}
    </div>
  );
};

export default LessonNavigationButtons;
