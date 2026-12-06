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
