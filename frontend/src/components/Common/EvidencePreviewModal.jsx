import React from 'react';
import { createPortal } from 'react-dom';
import PdfRenderer from './PdfRenderer';

function isPdfUrl(url) {
    if (!url) return false;
    const clean = String(url).split('?')[0].toLowerCase();
    return clean.endsWith('.pdf');
}

function isImageUrl(url) {
    if (!url) return false;
    const clean = String(url).split('?')[0].toLowerCase();
    return ['.jpg', '.jpeg', '.png', '.webp'].some((ext) => clean.endsWith(ext));
}

export default function EvidencePreviewModal({
    item,
    onClose,
    onDelete,
    onVerify,
    busy = false,
}) {
    if (!item) return null;
    const fileUrl = item.evidence_file || item.evidence_url;
    const pdf = isPdfUrl(fileUrl);
    const img = isImageUrl(fileUrl);

    return createPortal(
        <div
            className="modal d-block"
            tabIndex="-1"
            role="dialog"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.58)', zIndex: 2050 }}
            onClick={onClose}
        >
            <div
                className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="modal-content border-0 shadow">
                    <div className="modal-header bg-light py-2 px-3">
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            <h6 className="modal-title fw-bold mb-0">
                                <i className="fas fa-file-alt text-primary me-2"></i>
                                Pratinjau Bukti / RPL Pembelajaran
                            </h6>
                            {item.evidence_verified ? (
                                <span className="badge bg-success">
                                    <i className="fas fa-check-circle me-1"></i>Sah ({item.realized_jp} JP)
                                </span>
                            ) : (
                                <span className="badge bg-warning text-dark">
                                    <i className="fas fa-hourglass-half me-1"></i>Menunggu Verifikasi KK/CLO
                                </span>
                            )}
                        </div>
                        <button type="button" className="btn-close" aria-label="Close" onClick={onClose}></button>
                    </div>

                    <div className="modal-body small">
                        <div className="p-2 px-3 rounded border bg-light mb-3">
                            <div className="fw-semibold text-dark">{item.competency_description}</div>
                            {item.learning_objective && (
                                <div className="text-muted mt-1">
                                    <strong>Tujuan:</strong> {item.learning_objective}
                                </div>
                            )}
                            <div className="d-flex flex-wrap gap-2 mt-2">
                                <span className="badge bg-primary-subtle text-primary">{item.method}</span>
                                <span className="badge bg-light text-dark border">{item.pathway_display}</span>
                                <span className="badge bg-success-subtle text-success">Target: {item.target_jp} JP</span>
                                {item.planned_timeframe && (
                                    <span className="badge bg-light text-secondary border">{item.planned_timeframe}</span>
                                )}
                            </div>
                            {item.learning_source && (
                                <div className="text-muted mt-1">
                                    <strong>Sumber / Penyelenggara:</strong> {item.learning_source}
                                </div>
                            )}
                            {item.evidence_notes && (
                                <div className="mt-2 pt-2 border-top text-dark">
                                    <strong>Catatan / Nomor Sertifikat Pegawai:</strong> {item.evidence_notes}
                                </div>
                            )}
                        </div>

                        {fileUrl ? (
                            pdf ? (
                                <PdfRenderer
                                    fileUrl={fileUrl}
                                    height="460px"
                                    title={item.competency_description || 'Dokumen Bukti / RPL PDF'}
                                />
                            ) : img ? (
                                <div className="text-center bg-light rounded border p-2">
                                    <img
                                        src={fileUrl}
                                        alt="Pratinjau Bukti Pembelajaran"
                                        className="img-fluid rounded"
                                        style={{ maxHeight: '460px', objectFit: 'contain' }}
                                    />
                                </div>
                            ) : (
                                <div className="alert alert-info mb-0">
                                    <i className="fas fa-external-link-alt me-2"></i>
                                    Pratinjau langsung tidak tersedia untuk tautan eksternal ini.{' '}
                                    <a href={fileUrl} target="_blank" rel="noreferrer" className="fw-semibold">
                                        Buka Tautan Bukti
                                    </a>
                                </div>
                            )
                        ) : (
                            <div className="alert alert-secondary mb-0">File bukti tidak ditemukan.</div>
                        )}
                    </div>

                    <div className="modal-footer bg-light py-2 px-3 d-flex flex-wrap justify-content-between gap-2">
                        <div className="d-flex flex-wrap gap-2">
                            {fileUrl && (
                                <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-outline-primary btn-sm"
                                >
                                    <i className="fas fa-external-link-alt me-1"></i>Buka di Tab Baru
                                </a>
                            )}
                            {onDelete && !item.evidence_verified && (
                                <button
                                    type="button"
                                    className="btn btn-outline-danger btn-sm"
                                    disabled={busy}
                                    onClick={() => onDelete(item)}
                                >
                                    <i className="fas fa-trash-alt me-1"></i>Hapus Bukti
                                </button>
                            )}
                        </div>
                        <div className="d-flex flex-wrap gap-2">
                            {onVerify && !item.evidence_verified && (
                                <>
                                    <button
                                        type="button"
                                        className="btn btn-success btn-sm"
                                        disabled={busy}
                                        onClick={() => onVerify(item, true)}
                                    >
                                        <i className="fas fa-check me-1"></i>Sahkan Bukti &amp; JP
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-danger btn-sm"
                                        disabled={busy}
                                        onClick={() => onVerify(item, false)}
                                    >
                                        <i className="fas fa-times me-1"></i>Tolak Bukti
                                    </button>
                                </>
                            )}
                            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                                Tutup
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}
