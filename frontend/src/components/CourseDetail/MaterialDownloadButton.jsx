import React, { useState } from "react";
import OverlayTrigger from "react-bootstrap/OverlayTrigger";
import Tooltip from "react-bootstrap/Tooltip";
import Toast from "../../views/plugin/Toast";
import {
    buildMaterialFilename,
    downloadMaterialFile,
    getMaterialDownloadUrl,
    isDownloadableMaterial,
} from "../../utils/materialDownloadHelper";

/**
 * Download button for uploaded learning materials inside lesson viewers/players.
 * Visible only for eligible uploaded files and enabled only after lesson completion.
 */
const MaterialDownloadButton = ({ variantItem, isCompleted, compact = true, className = "" }) => {
    const [isDownloading, setIsDownloading] = useState(false);

    if (!isDownloadableMaterial(variantItem)) {
        return null;
    }

    const fileUrl = getMaterialDownloadUrl(variantItem);
    if (!fileUrl) {
        return null;
    }

    const handleDownload = async (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (!isCompleted || isDownloading) {
            return;
        }

        setIsDownloading(true);
        try {
            const filename = buildMaterialFilename(variantItem, fileUrl);
            await downloadMaterialFile(fileUrl, filename);
        } catch (err) {
            console.error("[MaterialDownloadButton] Download failed:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal Mengunduh",
                text: "Berkas materi tidak dapat diunduh saat ini.",
            });
        } finally {
            setIsDownloading(false);
        }
    };

    const tooltipText = isCompleted
        ? "Unduh berkas materi ini"
        : "Selesaikan materi ini terlebih dahulu untuk mengunduh berkas";

    const sizeClass = compact ? "btn-sm py-1 px-2" : "px-3 py-2";
    const styleProps = compact ? { fontSize: "11.5px", borderRadius: "6px" } : {};

    return (
        <OverlayTrigger
            placement="top"
            overlay={<Tooltip id={`download-tooltip-${variantItem?.variant_item_id || "item"}`}>{tooltipText}</Tooltip>}
        >
            <span className="d-inline-block">
                <button
                    type="button"
                    className={`btn ${sizeClass} ${isCompleted ? "btn-outline-teal" : "btn-outline-secondary opacity-75"} fw-semibold d-inline-flex align-items-center gap-1 ${className}`}
                    style={{
                        ...styleProps,
                        cursor: isCompleted ? (isDownloading ? "wait" : "pointer") : "not-allowed",
                    }}
                    onClick={handleDownload}
                    disabled={!isCompleted || isDownloading}
                    aria-label={tooltipText}
                >
                    {isDownloading ? (
                        <span key="dl-downloading" className="d-inline-flex align-items-center gap-1">
                            <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                            <span>Mengunduh...</span>
                        </span>
                    ) : !isCompleted ? (
                        <span key="dl-locked" className="d-inline-flex align-items-center gap-1">
                            <i className="fas fa-lock" style={{ fontSize: "10px" }}></i>
                            <span>Unduh</span>
                        </span>
                    ) : (
                        <span key="dl-ready" className="d-inline-flex align-items-center gap-1">
                            <i className="fas fa-download" style={{ fontSize: "10.5px" }}></i>
                            <span>Unduh</span>
                        </span>
                    )}
                </button>
            </span>
        </OverlayTrigger>
    );
};

export default MaterialDownloadButton;
