/**
 * Mengembalikan elemen yang sedang berada dalam mode fullscreen browser.
 */
export const getFullscreenElement = () => {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
};

/**
 * Mengecek apakah halaman sedang dalam mode fullscreen browser.
 */
export const isDocumentFullscreen = () => {
    return Boolean(getFullscreenElement());
};

/**
 * Meminta fullscreen pada wadah induk yang stabil (document.documentElement)
 * agar transisi otomatis antar-materi/kuis/gamifikasi tidak memicu unmount
 * fullscreenElement dan tidak keluar dari mode fullscreen.
 */
export const requestUnifiedFullscreen = async (fallbackElement = null) => {
    const target = document.documentElement || fallbackElement;
    if (!target) return false;
    try {
        if (target.requestFullscreen) {
            await target.requestFullscreen();
            return true;
        }
        if (target.webkitRequestFullscreen) {
            target.webkitRequestFullscreen();
            return true;
        }
    } catch {
        // Abaikan jika browser menolak permintaan fullscreen
    }
    if (fallbackElement && fallbackElement !== target) {
        try {
            if (fallbackElement.requestFullscreen) {
                await fallbackElement.requestFullscreen();
                return true;
            }
            if (fallbackElement.webkitRequestFullscreen) {
                fallbackElement.webkitRequestFullscreen();
                return true;
            }
        } catch {
            // Abaikan fallback error
        }
    }
    return false;
};

/**
 * Keluar dari seluruh level tumpukan fullscreen browser (misal saat
 * document.documentElement dan elemen player bertumpuk di fullscreen stack).
 */
export const exitAllFullscreen = async () => {
    try {
        while (document.fullscreenElement || document.webkitFullscreenElement) {
            if (document.exitFullscreen) {
                await document.exitFullscreen();
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
                break;
            } else {
                break;
            }
        }
    } catch {
        // Abaikan jika browser sudah keluar fullscreen di tengah loop
    }
};
