import { getMediaUrl } from './constants';

const EXTERNAL_DOMAINS = [
    'youtube.com',
    'youtu.be',
    'drive.google.com',
    'docs.google.com/presentation',
];

const UPLOADED_FILE_EXTENSIONS = new Set([
    'mp4', 'webm', 'ogv', 'mov', 'avi', 'mkv',
    'mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac',
    'pdf',
    'ppt', 'pptx', 'odp',
    'doc', 'docx', 'odt', 'rtf', 'txt',
    'jpg', 'jpeg', 'png', 'gif', 'webp',
]);

/**
 * Extract lowercase file extension from a URL or path.
 */
export const getMaterialExtension = (rawFile = '') => {
    if (!rawFile || typeof rawFile !== 'string') return '';
    const cleanPath = rawFile.split('?')[0].split('#')[0];
    const lastSegment = cleanPath.split('/').pop() || '';
    if (!lastSegment.includes('.')) return '';
    return lastSegment.toLowerCase().split('.').pop();
};

/**
 * Determine whether a variantItem is an uploaded file eligible for download.
 * Excludes SCORM/H5P interactive modules (.zip, .h5p) and external links (YouTube, Google Drive, web URLs).
 */
export const isDownloadableMaterial = (variantItem) => {
    if (!variantItem) return false;

    const itemFileType = (variantItem.file_type || '').toLowerCase();
    if (['scorm', 'h5p', 'quiz', 'open_assignment'].includes(itemFileType) || variantItem.learning_module) {
        return false;
    }

    const rawFile = variantItem.file || variantItem.uploadedFile || '';
    if (!rawFile || typeof rawFile !== 'string') return false;

    const lowerRaw = rawFile.toLowerCase();
    if (EXTERNAL_DOMAINS.some((domain) => lowerRaw.includes(domain))) {
        return false;
    }

    const ext = getMaterialExtension(rawFile);
    if (ext === 'zip' || ext === 'h5p') {
        return false;
    }

    if (UPLOADED_FILE_EXTENSIONS.has(ext)) {
        return true;
    }

    // Allow relative media paths (non-external) that have an extension
    if (!lowerRaw.startsWith('http://') && !lowerRaw.startsWith('https://') && Boolean(ext)) {
        return true;
    }

    return false;
};

/**
 * Resolve full media URL for a variantItem.
 */
export const getMaterialDownloadUrl = (variantItem) => {
    const rawFile = variantItem?.file || variantItem?.uploadedFile || '';
    if (!rawFile) return '';
    return rawFile.startsWith('http') ? rawFile : getMediaUrl(rawFile);
};

/**
 * Build a clean filename from variantItem title and file extension.
 */
export const buildMaterialFilename = (variantItem, fileUrl = '') => {
    const ext = getMaterialExtension(fileUrl || variantItem?.file || '');
    const rawTitle = (variantItem?.title || '').trim();
    const safeTitle = rawTitle
        .replace(/[\\/:*?"<>|]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (safeTitle) {
        return ext ? `${safeTitle}.${ext}` : safeTitle;
    }

    const cleanUrl = (fileUrl || '').split('?')[0].split('#')[0];
    const urlFilename = cleanUrl.split('/').pop();
    return urlFilename || (ext ? `materi.${ext}` : 'materi');
};

/**
 * Trigger a browser download for a material file.
 * Uses fetch + Blob to ensure cross-origin media URLs download instead of opening in a new tab,
 * with an anchor fallback if fetch is blocked.
 */
export const downloadMaterialFile = async (fileUrl, filename) => {
    if (!fileUrl) return;

    try {
        const response = await fetch(fileUrl, { mode: 'cors' });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const blob = await response.blob();
        const objectUrl = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename || 'materi';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
    } catch {
        const link = document.createElement('a');
        link.href = fileUrl;
        link.download = filename || 'materi';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
};
