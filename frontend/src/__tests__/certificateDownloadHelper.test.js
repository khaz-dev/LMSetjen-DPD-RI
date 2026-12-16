import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockAddPage = vi.fn();
const mockAddImage = vi.fn();
const mockSave = vi.fn();

vi.mock('jspdf', () => ({
    default: class MockJsPDF {
        addPage(...args) { return mockAddPage(...args); }
        addImage(...args) { return mockAddImage(...args); }
        save(...args) { return mockSave(...args); }
    }
}));

vi.mock('html2canvas', () => ({
    default: vi.fn()
}));

const mockSwalFire = vi.fn();
vi.mock('sweetalert2', () => ({
    default: {
        fire: (...args) => mockSwalFire(...args),
        close: vi.fn()
    }
}));

vi.mock('../views/plugin/Toast', () => ({
    default: () => ({ fire: vi.fn() })
}));

vi.mock('../utils/axios', () => ({
    default: { get: vi.fn() }
}));

import { createZipBlob, promptCertificateDownload, downloadMultiPageCertificateAsPDF } from '../utils/certificateDownloadHelper';

describe('certificateDownloadHelper', () => {
    const originalImage = global.Image;
    const originalCreateObjectURL = window.URL.createObjectURL;
    const originalRevokeObjectURL = window.URL.revokeObjectURL;
    let clickedLinks = [];

    beforeEach(() => {
        vi.clearAllMocks();
        clickedLinks = [];

        global.Image = class MockImage {
            set src(val) {
                this._src = val;
                setTimeout(() => {
                    if (this.onload) this.onload();
                }, 0);
            }
            get src() {
                return this._src;
            }
        };

        window.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
        window.URL.revokeObjectURL = vi.fn();

        vi.spyOn(document.body, 'appendChild').mockImplementation((el) => {
            if (el.tagName === 'A') {
                clickedLinks.push({
                    href: el.href,
                    download: el.getAttribute('download')
                });
            }
            return el;
        });
        vi.spyOn(HTMLElement.prototype, 'click').mockImplementation(() => {});
    });

    afterEach(() => {
        global.Image = originalImage;
        window.URL.createObjectURL = originalCreateObjectURL;
        window.URL.revokeObjectURL = originalRevokeObjectURL;
        vi.restoreAllMocks();
    });

    it('creates a valid ZIP archive containing multiple files', async () => {
        const file1 = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
        const file2 = new Uint8Array([137, 80, 78, 71, 5, 6, 7, 8]);

        const blob = createZipBlob([
            { name: 'Sertifikat_Hal1_Sertifikat.png', data: file1 },
            { name: 'Sertifikat_Hal2_Transkrip.png', data: file2 }
        ]);

        expect(blob.type).toBe('application/zip');
        const buf = await blob.arrayBuffer();
        const view = new DataView(buf);

        // Local file header signature at offset 0
        expect(view.getUint32(0, true)).toBe(0x04034b50);

        // End of central directory signature at end - 22
        const eocdOffset = buf.byteLength - 22;
        expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
        expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
        expect(view.getUint16(eocdOffset + 10, true)).toBe(2);
    });

    it('downloads a 2-page PDF when imageUrls has 2 pages and PDF is selected', async () => {
        mockSwalFire.mockResolvedValue({ isConfirmed: true, value: 'pdf' });

        await promptCertificateDownload({
            imageUrls: ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'],
            pageCount: 2,
            certificateId: 'CERT-001',
            courseTitle: 'Diklat Teknis'
        });

        expect(mockAddImage).toHaveBeenCalledTimes(2);
        expect(mockAddPage).toHaveBeenCalledTimes(1);
        expect(mockSave).toHaveBeenCalledWith('Sertifikat_Diklat_Teknis_CERT-001.pdf');
    });

    it('downloads a .zip containing 2 PNGs at root level even when certificateId has slashes', async () => {
        mockSwalFire.mockResolvedValue({ isConfirmed: true, value: 'png' });

        await promptCertificateDownload({
            imageUrls: ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'],
            pageCount: 2,
            certificateId: 'KP.04/LMS/412274/DPDRI/XI',
            courseTitle: 'Uji Coba E-Learning'
        });

        expect(window.URL.createObjectURL).toHaveBeenCalledTimes(1);
        const createdBlob = window.URL.createObjectURL.mock.calls[0][0];
        expect(createdBlob.type).toBe('application/zip');
        expect(clickedLinks[0].download).toBe('Sertifikat_Uji_Coba_E-Learning_KP.04_LMS_412274_DPDRI_XI_PNG.zip');

        // Verify ZIP entry filenames contain no path separators ('/' or '\\')
        const buf = await createdBlob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const view = new DataView(buf);
        const nameLen = view.getUint16(26, true);
        const firstEntryName = new TextDecoder().decode(bytes.slice(30, 30 + nameLen));
        expect(firstEntryName).toBe('Sertifikat_Uji_Coba_E-Learning_KP.04_LMS_412274_DPDRI_XI_Hal1_Sertifikat.png');
        expect(firstEntryName).not.toContain('/');
        expect(firstEntryName).not.toContain('\\');
    });

    it('supports backward-compatible page2Url prop for 2-page downloads', async () => {
        mockSwalFire.mockResolvedValue({ isConfirmed: true, value: 'pdf' });

        await promptCertificateDownload({
            imageUrl: 'data:image/png;base64,AAAA',
            page2Url: 'data:image/png;base64,BBBB',
            pageCount: 2,
            certificateId: 'CERT-003',
            courseTitle: 'Diklat'
        });

        expect(mockAddImage).toHaveBeenCalledTimes(2);
        expect(mockAddPage).toHaveBeenCalledTimes(1);
    });

    it('downloads a single 1-page PDF and single PNG when only 1 page exists', async () => {
        mockSwalFire.mockResolvedValueOnce({ isConfirmed: true, value: 'pdf' });
        await promptCertificateDownload({
            imageUrl: 'data:image/png;base64,AAAA',
            pageCount: 1,
            certificateId: 'CERT-004',
            courseTitle: 'Diklat'
        });

        expect(mockAddImage).toHaveBeenCalledTimes(1);
        expect(mockAddPage).toHaveBeenCalledTimes(0);

        vi.clearAllMocks();
        clickedLinks = [];
        mockSwalFire.mockResolvedValueOnce({ isConfirmed: true, value: 'png' });
        await promptCertificateDownload({
            imageUrl: 'data:image/png;base64,AAAA',
            pageCount: 1,
            certificateId: 'CERT-004',
            courseTitle: 'Diklat'
        });

        expect(window.URL.createObjectURL).not.toHaveBeenCalled();
        expect(clickedLinks[0].download).toBe('Sertifikat_Diklat_CERT-004.png');
    });

    it('downloadMultiPageCertificateAsPDF adds each page in landscape A4', async () => {
        await downloadMultiPageCertificateAsPDF(
            ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'],
            'Test_2_Halaman.pdf'
        );

        expect(mockAddImage).toHaveBeenCalledTimes(2);
        expect(mockAddPage).toHaveBeenCalledTimes(1);
        expect(mockSave).toHaveBeenCalledWith('Test_2_Halaman.pdf');
    });
});
