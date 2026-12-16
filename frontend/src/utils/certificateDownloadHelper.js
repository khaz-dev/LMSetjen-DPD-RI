import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import Swal from 'sweetalert2';
import Toast from '../views/plugin/Toast';
import apiInstance from './axios';

/**
 * Compute IEEE 802.3 CRC-32 checksum for ZIP entries.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc ^= bytes[i];
        for (let j = 0; j < 8; j++) {
            crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
};

/**
 * Build an uncompressed (STORE) .zip Blob from an array of { name, data: Uint8Array }.
 * PNG images are already compressed, so STORE is fast and produces optimal size.
 * @param {Array<{name: string, data: Uint8Array}>} files
 * @returns {Blob}
 */
export const createZipBlob = (files) => {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
        const nameBytes = encoder.encode(file.name);
        const data = file.data;
        const checksum = crc32(data);
        const size = data.length;

        // Local file header (30 bytes + filename)
        const localHeader = new ArrayBuffer(30);
        const lv = new DataView(localHeader);
        lv.setUint32(0, 0x04034b50, true); // Local file header signature
        lv.setUint16(4, 20, true);         // Version needed to extract (2.0)
        lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
        lv.setUint16(8, 0, true);          // Compression method: 0 (STORE)
        lv.setUint16(10, 0, true);         // Last mod file time
        lv.setUint16(12, 0x5421, true);    // Last mod file date
        lv.setUint32(14, checksum, true);  // CRC-32
        lv.setUint32(18, size, true);      // Compressed size
        lv.setUint32(22, size, true);      // Uncompressed size
        lv.setUint16(26, nameBytes.length, true); // File name length
        lv.setUint16(28, 0, true);         // Extra field length

        localParts.push(new Uint8Array(localHeader), nameBytes, data);

        // Central directory file header (46 bytes + filename)
        const centralHeader = new ArrayBuffer(46);
        const cv = new DataView(centralHeader);
        cv.setUint32(0, 0x02014b50, true); // Central file header signature
        cv.setUint16(4, 20, true);         // Version made by
        cv.setUint16(6, 20, true);         // Version needed
        cv.setUint16(8, 0x0800, true);     // UTF-8 filename flag
        cv.setUint16(10, 0, true);         // Compression method: 0 (STORE)
        cv.setUint16(12, 0, true);         // Last mod time
        cv.setUint16(14, 0x5421, true);    // Last mod date
        cv.setUint32(16, checksum, true);  // CRC-32
        cv.setUint32(20, size, true);      // Compressed size
        cv.setUint32(24, size, true);      // Uncompressed size
        cv.setUint16(28, nameBytes.length, true); // File name length
        cv.setUint16(30, 0, true);         // Extra field length
        cv.setUint16(32, 0, true);         // File comment length
        cv.setUint16(34, 0, true);         // Disk number start
        cv.setUint16(36, 0, true);         // Internal file attributes
        cv.setUint32(38, 0, true);         // External file attributes
        cv.setUint32(42, offset, true);    // Relative offset of local header

        centralParts.push(new Uint8Array(centralHeader), nameBytes);
        offset += 30 + nameBytes.length + size;
    }

    const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
    const endRecord = new ArrayBuffer(22);
    const ev = new DataView(endRecord);
    ev.setUint32(0, 0x06054b50, true);     // End of central dir signature
    ev.setUint16(4, 0, true);              // Number of this disk
    ev.setUint16(6, 0, true);              // Disk where central dir starts
    ev.setUint16(8, files.length, true);   // Entries on this disk
    ev.setUint16(10, files.length, true);  // Total entries
    ev.setUint32(12, centralSize, true);   // Size of central directory
    ev.setUint32(16, offset, true);        // Offset of start of central directory
    ev.setUint16(20, 0, true);             // Comment length

    return new Blob([...localParts, ...centralParts, new Uint8Array(endRecord)], {
        type: 'application/zip'
    });
};

/**
 * Convert a data URI, blob URL, or HTTP URL into a Uint8Array.
 * @param {string} src
 * @returns {Promise<Uint8Array>}
 */
const imageSrcToUint8Array = async (src) => {
    if (src.startsWith('data:')) {
        const base64 = src.split(',')[1] || '';
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }
    const res = await fetch(src);
    if (!res.ok) {
        throw new Error(`Failed to fetch image: ${res.status}`);
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
};

/**
 * Capture 1 or 2 certificate DOM elements into PNG data URLs via html2canvas.
 * @param {HTMLElement|null} page1El
 * @param {HTMLElement|null} page2El
 * @param {boolean} isMultiPage
 * @returns {Promise<Array<string>>}
 */
export const captureCertificatePages = async (page1El, page2El = null, isMultiPage = false) => {
    const captureOpts = {
        scale: 1,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff'
    };
    const urls = [];
    if (page1El) {
        const canvas1 = await html2canvas(page1El, captureOpts);
        urls.push(canvas1.toDataURL('image/png'));
    }
    if (isMultiPage && page2El) {
        const canvas2 = await html2canvas(page2El, captureOpts);
        urls.push(canvas2.toDataURL('image/png'));
    }
    return urls;
};

/**
 * Download certificate as a standard A4 Landscape PDF (297mm x 210mm)
 * @param {string} imageSrc - URL, blob URL, or data URI of the certificate image
 * @param {string} fileName - Destination file name (.pdf)
 */
export const downloadCertificateAsPDF = async (imageSrc, fileName = 'Sertifikat.pdf') => {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';

        img.onload = () => {
            try {
                // A4 in landscape orientation: width 297mm, height 210mm
                const pdf = new jsPDF({
                    orientation: 'landscape',
                    unit: 'mm',
                    format: 'a4',
                    compress: true
                });

                // Add image to fill the entire A4 Landscape page precisely
                pdf.addImage(img, 'PNG', 0, 0, 297, 210, undefined, 'FAST');
                const cleanFileName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
                pdf.save(cleanFileName);
                resolve(true);
            } catch (err) {
                console.error('[CertificateDownloadHelper] Error creating PDF:', err);
                reject(err);
            }
        };

        img.onerror = (err) => {
            console.error('[CertificateDownloadHelper] Failed to load image for PDF generation:', err);
            reject(err);
        };

        // Cache-buster if external URL to avoid tainted canvas on CORS
        if (imageSrc.startsWith('http') && !imageSrc.includes('?')) {
            img.src = `${imageSrc}?v=${Date.now()}`;
        } else {
            img.src = imageSrc;
        }
    });
};

/**
 * Download multi-page certificate as a standard A4 Landscape PDF (297mm x 210mm)
 * @param {Array<string>} imageSrcs - Array of URLs, blob URLs, or data URIs
 * @param {string} fileName - Destination file name (.pdf)
 */
export const downloadMultiPageCertificateAsPDF = async (imageSrcs, fileName = 'Sertifikat.pdf') => {
    if (!Array.isArray(imageSrcs) || imageSrcs.length === 0) return;
    if (imageSrcs.length === 1) {
        return downloadCertificateAsPDF(imageSrcs[0], fileName);
    }

    try {
        const pdf = new jsPDF({
            orientation: 'landscape',
            unit: 'mm',
            format: 'a4',
            compress: true
        });

        const loadImage = (src) => new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = reject;
            if (src.startsWith('http') && !src.includes('?')) {
                img.src = `${src}?v=${Date.now()}`;
            } else {
                img.src = src;
            }
        });

        for (let i = 0; i < imageSrcs.length; i++) {
            const img = await loadImage(imageSrcs[i]);
            if (i > 0) {
                pdf.addPage('a4', 'landscape');
            }
            pdf.addImage(img, 'PNG', 0, 0, 297, 210, undefined, 'FAST');
        }

        const cleanFileName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
        pdf.save(cleanFileName);
        return true;
    } catch (err) {
        console.error('[CertificateDownloadHelper] Error creating multi-page PDF:', err);
        throw err;
    }
};

/**
 * Trigger a browser download for a Blob or URL with the exact given fileName.
 * @param {Blob|string} blobOrUrl
 * @param {string} fileName
 */
const triggerFileDownload = (blobOrUrl, fileName) => {
    if (typeof blobOrUrl === 'string') {
        const link = document.createElement('a');
        link.href = blobOrUrl;
        link.setAttribute('download', fileName);
        document.body.appendChild(link);
        link.click();
        if (link.parentNode) {
            link.parentNode.removeChild(link);
        }
    } else if (blobOrUrl instanceof Blob) {
        const blobUrl = window.URL.createObjectURL(blobOrUrl);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.setAttribute('download', fileName);
        document.body.appendChild(link);
        link.click();
        if (link.parentNode) {
            link.parentNode.removeChild(link);
        }
        window.URL.revokeObjectURL(blobUrl);
    }
};

/**
 * Download certificate as PNG image
 * @param {Blob|string} blobOrUrl - Image blob or URL
 * @param {string} fileName - Destination file name (.png)
 */
export const downloadCertificateAsPNG = (blobOrUrl, fileName = 'Sertifikat.png') => {
    const cleanFileName = fileName.toLowerCase().endsWith('.png') ? fileName : `${fileName}.png`;
    triggerFileDownload(blobOrUrl, cleanFileName);
};

/**
 * Interactive prompt modal giving user choice to download as PDF (A4 Landscape) or PNG (Ultra-HD)
 * Supports single-page and multi-page (2 pages: Certificate + Curriculum Transcript)
 * @param {Object} options
 * @param {string} options.imageUrl - Direct URL or Data URL to certificate image
 * @param {Array<string>} options.imageUrls - Array of image URLs / Data URLs for multi-page certificates
 * @param {number} options.pageCount - Number of pages (1 or 2)
 * @param {string} options.courseId - Course ID
 * @param {string} options.userId - User ID
 * @param {string} options.certificateId - Certificate ID
 * @param {string} options.courseTitle - Course title for nice filename
 * @param {HTMLElement} options.targetElement - Target element for fullscreen support
 */
export const promptCertificateDownload = async ({
    imageUrl = null,
    page2Url = null,
    imageUrls = null,
    pageCount = 1,
    courseId = null,
    userId = null,
    certificateId = '',
    courseTitle = 'Kursus',
    targetElement = null
}) => {
    const resolvedImageUrls = Array.isArray(imageUrls) && imageUrls.length > 0
        ? imageUrls.filter(Boolean)
        : [imageUrl, page2Url].filter(Boolean);
    const isMultiPage = resolvedImageUrls.length > 1 || pageCount > 1;
    const safeTitle = (courseTitle || 'Kursus')
        .replace(/[^\w\s-]/gi, '')
        .trim()
        .replace(/\s+/g, '_');
    const safeCertId = String(certificateId || courseId || 'DPDRI')
        .replace(/[^\w.-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'DPDRI';
    const baseName = `Sertifikat_${safeTitle}_${safeCertId}`;

    const portalTarget = targetElement || document.fullscreenElement || document.body;

    const result = await Swal.fire({
        title: isMultiPage ? 'Unduh Sertifikat Kelulusan (2 Halaman)' : 'Unduh Sertifikat Kelulusan',
        html: `
            <div class="cert-download-choice-box" style="text-align: left; padding: 4px 0;">
                <p class="text-muted mb-3" style="font-size: 0.88rem; line-height: 1.5;">
                    ${isMultiPage 
                        ? 'Sertifikat ini terdiri dari <strong>2 Halaman</strong> (Sertifikat Utama & Transkrip Materi Pelatihan). Silakan pilih format berkas yang ingin disimpan:' 
                        : 'Silakan pilih format berkas sertifikat yang ingin Anda simpan ke perangkat:'}
                </p>
                <div class="d-flex flex-column gap-2.5">
                    <button type="button" id="cert-opt-pdf" class="btn btn-outline-teal d-flex align-items-center justify-content-between p-3 rounded-3 text-start w-100" style="border: 2px solid #0f766e; background: #f0fdfa; transition: all 0.2s ease;">
                        <div class="d-flex align-items-center gap-3">
                            <div style="width: 44px; height: 44px; border-radius: 10px; background: #fee2e2; color: #dc2626; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                                <i class="fas fa-file-pdf fs-4"></i>
                            </div>
                            <div>
                                <div class="fw-bold text-dark" style="font-size: 0.95rem;">
                                    Dokumen PDF ${isMultiPage ? '(2 Halaman A4 Landscape)' : '(A4 Landscape)'}
                                </div>
                                <div class="text-muted small" style="font-size: 0.78rem;">
                                    ${isMultiPage 
                                        ? 'Standar cetak resmi lengkap: Halaman 1 Sertifikat & Halaman 2 Transkrip JP' 
                                        : 'Standar ukuran cetak resmi & verifikasi (297 &times; 210 mm)'}
                                </div>
                            </div>
                        </div>
                        <i class="fas fa-download text-teal ms-2 fs-5"></i>
                    </button>

                    <button type="button" id="cert-opt-png" class="btn btn-outline-secondary d-flex align-items-center justify-content-between p-3 rounded-3 text-start w-100" style="border: 1px solid #cbd5e1; background: #ffffff; transition: all 0.2s ease;">
                        <div class="d-flex align-items-center gap-3">
                            <div style="width: 44px; height: 44px; border-radius: 10px; background: #e0f2fe; color: #0284c7; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                                <i class="fas fa-file-image fs-4"></i>
                            </div>
                            <div>
                                <div class="fw-bold text-dark" style="font-size: 0.95rem;">
                                    Gambar PNG (Ultra-HD) ${isMultiPage ? '— Berkas .ZIP (2 Halaman)' : ''}
                                </div>
                                <div class="text-muted small" style="font-size: 0.78rem;">
                                    ${isMultiPage 
                                        ? 'Paket .ZIP berisi 2 gambar PNG resolusi tinggi: Hal 1 & Hal 2 (1414 &times; 1000 px)' 
                                        : 'Format gambar beresolusi tinggi (asli 1414 &times; 1000 px)'}
                                </div>
                            </div>
                        </div>
                        <i class="fas fa-download text-secondary ms-2 fs-5"></i>
                    </button>
                </div>
            </div>
        `,
        showConfirmButton: false,
        showCancelButton: true,
        cancelButtonText: 'Batal',
        cancelButtonColor: '#64748b',
        target: portalTarget,
        customClass: {
            popup: 'cert-download-choice-popup rounded-4 shadow-lg border-0',
            cancelButton: 'btn btn-secondary px-4 py-2 mt-2'
        },
        didOpen: (popup) => {
            const btnPdf = popup.querySelector('#cert-opt-pdf');
            const btnPng = popup.querySelector('#cert-opt-png');

            if (btnPdf) {
                btnPdf.onclick = () => Swal.close({ isConfirmed: true, value: 'pdf' });
                btnPdf.onmouseenter = () => { btnPdf.style.transform = 'translateY(-2px)'; btnPdf.style.boxShadow = '0 4px 12px rgba(15, 118, 110, 0.2)'; };
                btnPdf.onmouseleave = () => { btnPdf.style.transform = 'none'; btnPdf.style.boxShadow = 'none'; };
            }
            if (btnPng) {
                btnPng.onclick = () => Swal.close({ isConfirmed: true, value: 'png' });
                btnPng.onmouseenter = () => { btnPng.style.transform = 'translateY(-2px)'; btnPng.style.boxShadow = '0 4px 12px rgba(2, 132, 199, 0.2)'; };
                btnPng.onmouseleave = () => { btnPng.style.transform = 'none'; btnPng.style.boxShadow = 'none'; };
            }
        }
    });

    if (!result.isConfirmed || !result.value) {
        return;
    }

    const selectedFormat = result.value; // 'pdf' | 'png'

    Toast().fire({
        icon: 'info',
        title: selectedFormat === 'pdf' ? 'Menyiapkan PDF...' : (isMultiPage ? 'Menyiapkan ZIP PNG...' : 'Menyiapkan PNG...'),
        text: selectedFormat === 'pdf' 
            ? (isMultiPage ? 'Membuat dokumen PDF 2 Halaman A4 Landscape...' : 'Membuat dokumen PDF A4 Landscape...') 
            : (isMultiPage ? 'Mengemas 2 halaman PNG ke dalam berkas .ZIP...' : 'Mengunduh berkas gambar...')
    });

    try {
        // Multi-page handling
        if (resolvedImageUrls.length > 1) {
            if (selectedFormat === 'pdf') {
                await downloadMultiPageCertificateAsPDF(resolvedImageUrls, `${baseName}.pdf`);
            } else {
                // Bundle all PNG pages into a single .zip archive
                const zipEntries = [];
                for (let i = 0; i < resolvedImageUrls.length; i++) {
                    const pageSuffix = i === 0 ? '_Hal1_Sertifikat' : (i === 1 ? '_Hal2_Transkrip' : `_Hal${i + 1}`);
                    const data = await imageSrcToUint8Array(resolvedImageUrls[i]);
                    zipEntries.push({
                        name: `${baseName}${pageSuffix}.png`,
                        data
                    });
                }
                const zipBlob = createZipBlob(zipEntries);
                triggerFileDownload(zipBlob, `${baseName}_PNG.zip`);
            }

            Toast().fire({
                icon: 'success',
                title: 'Unduhan Berhasil!',
                text: selectedFormat === 'pdf'
                    ? `Sertifikat PDF (${resolvedImageUrls.length} Halaman) berhasil disimpan.`
                    : `Sertifikat PNG (${resolvedImageUrls.length} Halaman) berhasil disimpan dalam berkas .ZIP.`
            });
            return;
        }

        // Single-page handling
        let validImageSrc = resolvedImageUrls[0] || imageUrl;

        // If direct image URL not provided, fetch from backend API
        if (!validImageSrc && courseId && userId) {
            const endpoint = `student/certificate-download/${courseId}/${userId}/?format=${selectedFormat}`;
            const response = await apiInstance.get(endpoint, { responseType: 'blob' });
            
            const ext = selectedFormat === 'pdf' ? 'pdf' : 'png';
            triggerFileDownload(response.data, `${baseName}.${ext}`);

            Toast().fire({
                icon: 'success',
                title: 'Unduhan Berhasil!',
                text: `Sertifikat ${selectedFormat.toUpperCase()} berhasil disimpan.`
            });
            return;
        }

        if (selectedFormat === 'pdf') {
            await downloadCertificateAsPDF(validImageSrc, `${baseName}.pdf`);
        } else {
            if (validImageSrc.startsWith('data:')) {
                downloadCertificateAsPNG(validImageSrc, `${baseName}.png`);
            } else {
                const res = await fetch(validImageSrc);
                const blob = await res.blob();
                downloadCertificateAsPNG(blob, `${baseName}.png`);
            }
        }

        Toast().fire({
            icon: 'success',
            title: 'Unduhan Berhasil!',
            text: `Sertifikat ${selectedFormat.toUpperCase()} berhasil disimpan.`
        });
    } catch (err) {
        console.error('[CertificateDownloadHelper] Download failed:', err);
        // Fallback: try direct backend download
        if (courseId && userId) {
            try {
                const endpoint = `student/certificate-download/${courseId}/${userId}/?format=${selectedFormat}`;
                const response = await apiInstance.get(endpoint, { responseType: 'blob' });
                const ext = selectedFormat === 'pdf' ? 'pdf' : 'png';
                triggerFileDownload(response.data, `${baseName}.${ext}`);
                Toast().fire({
                    icon: 'success',
                    title: 'Unduhan Berhasil!',
                    text: `Sertifikat ${selectedFormat.toUpperCase()} berhasil disimpan.`
                });
                return;
            } catch (fallbackErr) {
                console.error('[CertificateDownloadHelper] Fallback download failed:', fallbackErr);
            }
        }

        Toast().fire({
            icon: 'error',
            title: 'Gagal Mengunduh',
            text: 'Terjadi kesalahan saat memproses unduhan sertifikat.'
        });
    }
};

