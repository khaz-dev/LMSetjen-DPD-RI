import Swal from 'sweetalert2';

export async function confirmAction({
    title = 'Konfirmasi Tindakan',
    text = 'Apakah Anda yakin ingin melanjutkan tindakan ini?',
    confirmText = 'Ya, Lanjutkan',
    cancelText = 'Batal',
    icon = 'warning',
    confirmButtonColor = '#dc3545',
} = {}) {
    const res = await Swal.fire({
        title,
        text,
        icon,
        showCancelButton: true,
        confirmButtonText: confirmText,
        cancelButtonText: cancelText,
        confirmButtonColor,
        cancelButtonColor: '#6c757d',
        reverseButtons: true,
    });
    return Boolean(res.isConfirmed);
}

export async function promptNumber({
    title = 'Masukkan Nilai',
    text = '',
    defaultValue = 0,
    confirmText = 'Simpan',
    cancelText = 'Batal',
    min = 0,
} = {}) {
    const res = await Swal.fire({
        title,
        text,
        input: 'number',
        inputValue: String(defaultValue ?? 0),
        inputAttributes: { min: String(min), step: '1' },
        showCancelButton: true,
        confirmButtonText: confirmText,
        cancelButtonText: cancelText,
        confirmButtonColor: '#0f766e',
        cancelButtonColor: '#6c757d',
        reverseButtons: true,
        inputValidator: (value) => {
            if (value === '' || Number.isNaN(Number(value)) || Number(value) < min) {
                return `Masukkan angka minimal ${min}`;
            }
            return null;
        },
    });
    if (!res.isConfirmed) return null;
    return Number(res.value || 0);
}

export async function promptText({
    title = 'Masukkan Catatan',
    text = '',
    inputPlaceholder = 'Tuliskan catatan...',
    defaultValue = '',
    confirmText = 'Kirim',
    cancelText = 'Batal',
    confirmButtonColor = '#d97706',
    requiredMessage = 'Catatan wajib diisi.',
} = {}) {
    const res = await Swal.fire({
        title,
        text,
        input: 'textarea',
        inputValue: defaultValue,
        inputPlaceholder,
        showCancelButton: true,
        confirmButtonText: confirmText,
        cancelButtonText: cancelText,
        confirmButtonColor,
        cancelButtonColor: '#6c757d',
        reverseButtons: true,
        inputValidator: (value) => {
            if (!value || !value.trim()) {
                return requiredMessage;
            }
            return null;
        },
    });
    if (!res.isConfirmed) return null;
    return (res.value || '').trim();
}
