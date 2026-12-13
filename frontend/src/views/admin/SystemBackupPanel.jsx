import React, { useState, useEffect, useCallback } from 'react';
import Swal from 'sweetalert2';
import Toast from '../plugin/Toast';
import useAxios from '../../utils/useAxios';

function SystemBackupPanel({ refreshTrigger = 0 }) {
    const [backups, setBackups] = useState([]);
    const [restoreState, setRestoreState] = useState(null);
    const [summary, setSummary] = useState({
        total_count: 0,
        database_count: 0,
        application_count: 0,
        total_size_human: '0 B',
        backup_dir: ''
    });
    const [loading, setLoading] = useState(true);
    const [creatingType, setCreatingType] = useState(null); // 'database' | 'application' | 'both' | null
    const [downloadingFile, setDownloadingFile] = useState(null);
    const [deletingFile, setDeletingFile] = useState(null);
    const [restoringFile, setRestoringFile] = useState(null);
    const [bulkDeleting, setBulkDeleting] = useState(false);
    const [selectedFiles, setSelectedFiles] = useState([]);
    const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'database' | 'application'

    const fetchBackups = useCallback(async () => {
        setLoading(true);
        try {
            const res = await useAxios.get('/admin/backups/');
            const list = res.data?.backups || [];
            setBackups(list);
            setRestoreState(res.data?.restore_state || null);
            if (res.data?.summary) {
                setSummary(res.data.summary);
            }
            // Keep only still-existing & non-protected selections
            const selectableSet = new Set(list.filter((b) => !b.is_protected).map((b) => b.filename));
            setSelectedFiles((prev) => prev.filter((name) => selectableSet.has(name)));
        } catch (err) {
            const msg = err.response?.data?.error || 'Gagal memuat daftar backup sistem.';
            Toast().fire({ icon: 'error', title: msg });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchBackups();
    }, [fetchBackups, refreshTrigger]);

    const handleManualBackup = async (backupType) => {
        const labelMap = {
            database: 'Backup Database (.sql)',
            application: 'Backup Aplikasi (.tar.gz)',
            both: 'Backup Database & Aplikasi Sekaligus'
        };

        const confirm = await Swal.fire({
            title: `Jalankan ${labelMap[backupType]}?`,
            text: 'Proses ini akan membuat file backup baru di server. Proses mungkin memakan waktu beberapa detik hingga menit tergantung ukuran data.',
            icon: 'question',
            iconColor: '#0d9488',
            showCancelButton: true,
            confirmButtonText: '<i class="fas fa-play me-1"></i> Ya, Jalankan Backup',
            cancelButtonText: 'Batal',
            confirmButtonColor: '#0d9488',
            cancelButtonColor: '#6c757d'
        });

        if (!confirm.isConfirmed) return;

        setCreatingType(backupType);
        try {
            const res = await useAxios.post('/admin/backups/', { backup_type: backupType });
            const createdNames = (res.data?.created || []).map((c) => c.filename).join(', ');
            const hasPartialErrors = res.data?.errors && Object.keys(res.data.errors).length > 0;

            if (hasPartialErrors) {
                const errDetails = Object.entries(res.data.errors)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(' | ');
                Toast().fire({
                    icon: 'warning',
                    title: res.data?.message || 'Sebagian backup selesai',
                    text: errDetails
                });
            } else {
                Toast().fire({
                    icon: 'success',
                    title: 'Backup Manual Berhasil',
                    text: createdNames || 'File backup baru telah tersimpan.'
                });
            }
            await fetchBackups();
        } catch (err) {
            const errData = err.response?.data;
            const detail = errData?.errors
                ? Object.entries(errData.errors).map(([k, v]) => `${k}: ${v}`).join(' | ')
                : errData?.error || 'Gagal menjalankan backup manual.';
            Toast().fire({ icon: 'error', title: 'Backup Gagal', text: detail });
        } finally {
            setCreatingType(null);
        }
    };

    const handleDownload = async (item) => {
        setDownloadingFile(item.filename);
        try {
            const res = await useAxios.get(`/admin/backups/${encodeURIComponent(item.filename)}/download/`, {
                responseType: 'blob'
            });
            const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = blobUrl;
            link.setAttribute('download', item.filename);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(blobUrl);
            Toast().fire({ icon: 'success', title: `Mengunduh ${item.filename}` });
        } catch (err) {
            let errText;
            if (err.response?.data instanceof Blob) {
                try {
                    const parsed = JSON.parse(await err.response.data.text());
                    errText = parsed?.error;
                } catch {
                    errText = undefined;
                }
            } else {
                errText = err.response?.data?.error;
            }
            Toast().fire({
                icon: 'error',
                title: 'Gagal mengunduh file backup',
                text: errText
            });
        } finally {
            setDownloadingFile(null);
        }
    };

    const handleDelete = async (item) => {
        if (item.is_protected) {
            Toast().fire({
                icon: 'warning',
                title: 'Backup Terbaru Dilindungi',
                text: 'Backup terbaru yang valid tidak dapat dihapus agar sistem tetap aman.'
            });
            return;
        }

        const confirm = await Swal.fire({
            title: 'Hapus File Backup?',
            html: `
                <div class="text-start small">
                    <p class="mb-2">Anda akan menghapus permanen file backup berikut dari server:</p>
                    <div class="p-2 rounded bg-light border font-monospace mb-2 text-break">
                        ${item.filename}
                    </div>
                    <div class="text-muted">
                        Tipe: <strong>${item.type === 'database' ? 'Database (.sql)' : 'Aplikasi (.tar.gz)'}</strong> &bull;
                        Ukuran: <strong>${item.size_human}</strong>
                    </div>
                </div>
            `,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: '<i class="fas fa-trash-alt me-1"></i> Ya, Hapus Permanen',
            cancelButtonText: 'Batal',
            confirmButtonColor: '#dc3545',
            cancelButtonColor: '#6c757d'
        });

        if (!confirm.isConfirmed) return;

        setDeletingFile(item.filename);
        try {
            const res = await useAxios.delete(`/admin/backups/${encodeURIComponent(item.filename)}/`);
            Toast().fire({
                icon: 'success',
                title: res.data?.message || 'Backup berhasil dihapus'
            });
            await fetchBackups();
        } catch (err) {
            Toast().fire({
                icon: 'error',
                title: 'Gagal menghapus backup',
                text: err.response?.data?.error || undefined
            });
        } finally {
            setDeletingFile(null);
        }
    };

    const handleBulkDelete = async () => {
        if (selectedFiles.length === 0) return;

        const confirm = await Swal.fire({
            title: `Hapus ${selectedFiles.length} File Backup Terpilih?`,
            html: `
                <div class="text-start small">
                    <p class="mb-2">File berikut akan dihapus permanen dari server:</p>
                    <div class="p-2 rounded bg-light border font-monospace mb-2" style="max-height: 150px; overflow-y: auto;">
                        ${selectedFiles.map((f) => `<div>&bull; ${f}</div>`).join('')}
                    </div>
                    <div class="text-muted">Backup berstatus <strong>Terbaru &bull; Dilindungi</strong> tetap aman dan tidak akan terhapus.</div>
                </div>
            `,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: `<i class="fas fa-trash-alt me-1"></i> Ya, Hapus ${selectedFiles.length} File`,
            cancelButtonText: 'Batal',
            confirmButtonColor: '#dc3545',
            cancelButtonColor: '#6c757d'
        });

        if (!confirm.isConfirmed) return;

        setBulkDeleting(true);
        try {
            const res = await useAxios.post('/admin/backups/bulk-delete/', {
                filenames: selectedFiles
            });
            Toast().fire({
                icon: 'success',
                title: res.data?.message || `${selectedFiles.length} file backup dihapus`
            });
            setSelectedFiles([]);
            await fetchBackups();
        } catch (err) {
            Toast().fire({
                icon: 'error',
                title: 'Gagal menghapus backup terpilih',
                text: err.response?.data?.error || undefined
            });
        } finally {
            setBulkDeleting(false);
        }
    };

    const handleRestoreDatabase = async (filename, isReturnToLatest = false) => {
        const confirm = await Swal.fire({
            title: isReturnToLatest ? 'Kembalikan Database ke Versi Terbaru?' : 'Restore Database dari Backup?',
            html: `
                <div class="text-start small">
                    <p class="mb-2">Database produksi akan di-restore menggunakan file:</p>
                    <div class="p-2 rounded bg-light border font-monospace mb-2 text-break">
                        ${filename}
                    </div>
                    <div class="alert alert-info py-2 px-3 mb-0">
                        <i class="fas fa-shield-alt me-1"></i>
                        <strong>Safety Snapshot Otomatis:</strong> Sebelum menimpa database, sistem otomatis membuat backup kondisi terkini sehingga Anda tetap dapat kembali ke versi terbaru kapan saja.
                    </div>
                </div>
            `,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: isReturnToLatest
                ? '<i class="fas fa-undo me-1"></i> Ya, Kembalikan ke Versi Terbaru'
                : '<i class="fas fa-history me-1"></i> Ya, Restore Database',
            cancelButtonText: 'Batal',
            confirmButtonColor: '#0d9488',
            cancelButtonColor: '#6c757d'
        });

        if (!confirm.isConfirmed) return;

        setRestoringFile(filename);
        try {
            const res = await useAxios.post(`/admin/backups/${encodeURIComponent(filename)}/restore/`);
            Toast().fire({
                icon: 'success',
                title: res.data?.message || 'Restore database berhasil',
                text: res.data?.safety_snapshot
                    ? `Safety snapshot tersimpan: ${res.data.safety_snapshot}`
                    : undefined
            });
            await fetchBackups();
        } catch (err) {
            Toast().fire({
                icon: 'error',
                title: 'Restore Database Gagal',
                text: err.response?.data?.error || 'Terjadi kesalahan saat restore database.'
            });
        } finally {
            setRestoringFile(null);
        }
    };

    const handleShowAppRestoreGuide = (item) => {
        const restoreCmd = [
            `# 1. Buat safety backup kondisi aplikasi saat ini`,
            `./deploy-on-production.sh --mode update-only --verbose`,
            `# 2. Ekstrak arsip aplikasi terpilih & rebuild container`,
            `tar -xzf backups/${item.filename} --strip-components=1 -C .`,
            `docker compose up -d --build`
        ].join('\n');

        const revertLatestCmd = [
            `# Kembalikan aplikasi ke versi kode terbaru di branch main`,
            `git checkout main && git pull --ff-only origin main`,
            `./deploy-on-production.sh --mode update-only --verbose`
        ].join('\n');

        Swal.fire({
            title: 'Restore Aplikasi (.tar.gz)',
            width: 680,
            html: `
                <div class="text-start small">
                    <p class="mb-2">
                        Restore kode aplikasi memerlukan rebuild &amp; restart container Docker agar perubahan frontend/backend aktif.
                        Jalankan perintah berikut di server production untuk <strong>${item.filename}</strong>:
                    </p>
                    <pre class="p-2 rounded bg-dark text-light font-monospace mb-3" style="font-size: 0.78rem; white-space: pre-wrap;">${restoreCmd}</pre>
                    <p class="mb-1 fw-bold text-teal">
                        <i class="fas fa-undo me-1"></i> Untuk kembali ke versi terbaru setelah rollback:
                    </p>
                    <pre class="p-2 rounded bg-light border text-dark font-monospace mb-0" style="font-size: 0.78rem; white-space: pre-wrap;">${revertLatestCmd}</pre>
                </div>
            `,
            confirmButtonText: '<i class="fas fa-copy me-1"></i> Salin Perintah Restore',
            showCancelButton: true,
            cancelButtonText: 'Tutup',
            confirmButtonColor: '#0d9488'
        }).then((result) => {
            if (result.isConfirmed && navigator.clipboard) {
                navigator.clipboard.writeText(`${restoreCmd}\n\n${revertLatestCmd}`);
                Toast().fire({ icon: 'success', title: 'Perintah restore disalin ke clipboard' });
            }
        });
    };

    const formatDateTime = (isoStr) => {
        if (!isoStr) return '-';
        try {
            return new Date(isoStr).toLocaleString('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
        } catch {
            return isoStr;
        }
    };

    const filteredBackups = backups.filter((b) => {
        if (typeFilter === 'all') return true;
        return b.type === typeFilter;
    });

    const selectableVisible = filteredBackups.filter((b) => !b.is_protected).map((b) => b.filename);
    const allVisibleSelected =
        selectableVisible.length > 0 && selectableVisible.every((name) => selectedFiles.includes(name));

    const toggleSelectAll = () => {
        if (allVisibleSelected) {
            setSelectedFiles((prev) => prev.filter((name) => !selectableVisible.includes(name)));
        } else {
            setSelectedFiles((prev) => Array.from(new Set([...prev, ...selectableVisible])));
        }
    };

    const toggleSelectOne = (filename) => {
        setSelectedFiles((prev) =>
            prev.includes(filename) ? prev.filter((f) => f !== filename) : [...prev, filename]
        );
    };

    const busy = !!creatingType || !!restoringFile || bulkDeleting;

    return (
        <div className="d-flex flex-column gap-4">
            {/* Active Restore State Banner (Revert to Latest) */}
            {restoreState?.pre_restore_snapshot && (
                <div className="alert alert-warning border-warning shadow-sm d-flex justify-content-between align-items-center flex-wrap gap-3 mb-0">
                    <div>
                        <div className="fw-bold text-dark">
                            <i className="fas fa-history me-2 text-warning"></i>
                            Database Sedang Menggunakan Versi Restore: <code>{restoreState.active_restored_from}</code>
                        </div>
                        <div className="small text-muted">
                            Di-restore pada {formatDateTime(restoreState.restored_at)}. Safety snapshot versi sebelum restore tersimpan di{' '}
                            <code>{restoreState.pre_restore_snapshot}</code>.
                        </div>
                    </div>
                    <button
                        type="button"
                        className="btn btn-sm btn-dark fw-bold"
                        onClick={() => handleRestoreDatabase(restoreState.pre_restore_snapshot, true)}
                        disabled={busy}
                    >
                        {restoringFile === restoreState.pre_restore_snapshot ? (
                            <span><i className="fas fa-spinner fa-spin me-1"></i> Mengembalikan...</span>
                        ) : (
                            <span><i className="fas fa-undo me-1"></i> Kembalikan ke Versi Terbaru</span>
                        )}
                    </button>
                </div>
            )}

            {/* Summary Stats */}
            <div className="row g-3">
                <div className="col-md-3 col-6">
                    <div className="card test-card shadow-sm border-0 h-100">
                        <div className="card-body">
                            <div className="text-muted small mb-1">Total File Backup</div>
                            <div className="h4 fw-bold mb-0 text-dark">{summary.total_count}</div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3 col-6">
                    <div className="card test-card shadow-sm border-0 h-100">
                        <div className="card-body">
                            <div className="text-muted small mb-1">Backup Database (.sql)</div>
                            <div className="h4 fw-bold mb-0 text-primary">{summary.database_count}</div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3 col-6">
                    <div className="card test-card shadow-sm border-0 h-100">
                        <div className="card-body">
                            <div className="text-muted small mb-1">Backup Aplikasi (.tar.gz)</div>
                            <div className="h4 fw-bold mb-0 text-teal">{summary.application_count}</div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3 col-6">
                    <div className="card test-card shadow-sm border-0 h-100">
                        <div className="card-body">
                            <div className="text-muted small mb-1">Total Ukuran</div>
                            <div className="h4 fw-bold mb-0 text-dark">{summary.total_size_human}</div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Manual Backup Controls */}
            <div className="card test-card shadow-sm border-0">
                <div className="card-header bg-white py-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <div>
                        <h6 className="mb-0 fw-bold text-dark">
                            <i className="fas fa-plus-circle me-2 text-teal"></i> Backup Manual (On-Demand)
                        </h6>
                        <small className="text-muted">
                            Buat cadangan database atau source aplikasi secara manual sebelum perubahan penting.
                        </small>
                    </div>
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary"
                        onClick={fetchBackups}
                        disabled={loading || busy}
                    >
                        <i className={`fas fa-sync-alt me-1 ${loading ? 'fa-spin' : ''}`}></i> Muat Ulang
                    </button>
                </div>
                <div className="card-body">
                    <div className="d-flex flex-wrap gap-2">
                        <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => handleManualBackup('database')}
                            disabled={busy}
                        >
                            {creatingType === 'database' ? (
                                <span><i className="fas fa-spinner fa-spin me-2"></i> Membackup Database...</span>
                            ) : (
                                <span><i className="fas fa-database me-2"></i> Backup Database (.sql)</span>
                            )}
                        </button>
                        <button
                            type="button"
                            className="btn btn-outline-primary"
                            onClick={() => handleManualBackup('application')}
                            disabled={busy}
                        >
                            {creatingType === 'application' ? (
                                <span><i className="fas fa-spinner fa-spin me-2"></i> Membackup Aplikasi...</span>
                            ) : (
                                <span><i className="fas fa-file-archive me-2"></i> Backup Aplikasi (.tar.gz)</span>
                            )}
                        </button>
                        <button
                            type="button"
                            className="btn btn-dark"
                            onClick={() => handleManualBackup('both')}
                            disabled={busy}
                        >
                            {creatingType === 'both' ? (
                                <span><i className="fas fa-spinner fa-spin me-2"></i> Membackup Keduanya...</span>
                            ) : (
                                <span><i className="fas fa-layer-group me-2"></i> Backup Keduanya (DB + Aplikasi)</span>
                            )}
                        </button>
                    </div>
                </div>
            </div>

            {/* Backup List Table */}
            <div className="card test-card shadow-sm border-0">
                <div className="card-header bg-white py-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <div>
                        <h6 className="mb-0 fw-bold text-dark">
                            <i className="fas fa-hdd me-2 text-primary"></i> Daftar Backup Database &amp; Aplikasi
                        </h6>
                        <small className="text-muted">
                            Backup terbaru yang valid dilindungi otomatis. Centang item arsip atau file kosong (0 B) untuk hapus massal.
                        </small>
                    </div>
                    <div className="d-flex align-items-center flex-wrap gap-2">
                        {selectedFiles.length > 0 && (
                            <div className="d-inline-flex align-items-center gap-2 me-2">
                                <button
                                    type="button"
                                    className="btn btn-sm btn-danger fw-bold"
                                    onClick={handleBulkDelete}
                                    disabled={busy}
                                >
                                    {bulkDeleting ? (
                                        <span><i className="fas fa-spinner fa-spin me-1"></i> Menghapus...</span>
                                    ) : (
                                        <span><i className="fas fa-trash-alt me-1"></i> Hapus Terpilih ({selectedFiles.length})</span>
                                    )}
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-secondary"
                                    onClick={() => setSelectedFiles([])}
                                    disabled={busy}
                                >
                                    Batal Pilih
                                </button>
                            </div>
                        )}
                        <div className="btn-group btn-group-sm" role="group">
                            <button
                                type="button"
                                className={`btn ${typeFilter === 'all' ? 'btn-dark' : 'btn-outline-secondary'}`}
                                onClick={() => setTypeFilter('all')}
                            >
                                Semua ({summary.total_count})
                            </button>
                            <button
                                type="button"
                                className={`btn ${typeFilter === 'database' ? 'btn-primary' : 'btn-outline-secondary'}`}
                                onClick={() => setTypeFilter('database')}
                            >
                                Database ({summary.database_count})
                            </button>
                            <button
                                type="button"
                                className={`btn ${typeFilter === 'application' ? 'btn-primary' : 'btn-outline-secondary'}`}
                                onClick={() => setTypeFilter('application')}
                            >
                                Aplikasi ({summary.application_count})
                            </button>
                        </div>
                    </div>
                </div>
                <div className="card-body p-0">
                    {loading ? (
                        <div className="text-center py-5 text-muted">
                            <i className="fas fa-spinner fa-spin fa-2x mb-2"></i>
                            <div className="small">Memuat daftar file backup...</div>
                        </div>
                    ) : filteredBackups.length === 0 ? (
                        <div className="text-center py-5 text-muted">
                            <i className="fas fa-folder-open fa-2x mb-2 opacity-50"></i>
                            <div className="fw-semibold">Belum ada file backup ditemukan</div>
                            <div className="small">Jalankan backup manual di atas atau deploy dengan mode <code>update-with-data-refresh</code>.</div>
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0">
                                <thead className="table-light">
                                    <tr>
                                        <th className="ps-3" style={{ width: '40px' }}>
                                            <input
                                                type="checkbox"
                                                className="form-check-input"
                                                checked={allVisibleSelected}
                                                onChange={toggleSelectAll}
                                                disabled={selectableVisible.length === 0 || busy}
                                                title="Pilih semua backup yang dapat dihapus"
                                            />
                                        </th>
                                        <th>Nama File</th>
                                        <th>Tipe</th>
                                        <th>Waktu Backup</th>
                                        <th>Ukuran</th>
                                        <th>Status</th>
                                        <th className="text-end pe-3">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredBackups.map((item) => (
                                        <tr
                                            key={item.filename}
                                            className={selectedFiles.includes(item.filename) ? 'table-active' : ''}
                                        >
                                            <td className="ps-3">
                                                <input
                                                    type="checkbox"
                                                    className="form-check-input"
                                                    checked={selectedFiles.includes(item.filename)}
                                                    onChange={() => toggleSelectOne(item.filename)}
                                                    disabled={item.is_protected || busy}
                                                    title={
                                                        item.is_protected
                                                            ? 'Backup terbaru dilindungi dan tidak dapat dipilih untuk dihapus'
                                                            : 'Pilih untuk hapus massal'
                                                    }
                                                />
                                            </td>
                                            <td className="font-monospace small fw-semibold text-dark text-break">
                                                {item.filename}
                                            </td>
                                            <td>
                                                {item.type === 'database' ? (
                                                    <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                                        <i className="fas fa-database me-1"></i> Database
                                                    </span>
                                                ) : (
                                                    <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">
                                                        <i className="fas fa-file-archive me-1"></i> Aplikasi
                                                    </span>
                                                )}
                                            </td>
                                            <td className="small text-muted">
                                                {formatDateTime(item.created_at)}
                                            </td>
                                            <td className="small fw-semibold">
                                                {item.size_human}
                                            </td>
                                            <td>
                                                {!item.is_valid ? (
                                                    <span
                                                        className="badge bg-danger-subtle text-danger border border-danger-subtle"
                                                        title="File berukuran 0 B (kosong) dan dapat dihapus"
                                                    >
                                                        <i className="fas fa-exclamation-triangle me-1"></i> Kosong (0 B)
                                                    </span>
                                                ) : item.is_protected ? (
                                                    <span
                                                        className="badge bg-success-subtle text-success border border-success-subtle"
                                                        title="Backup terbaru dilindungi dari penghapusan tidak sengaja"
                                                    >
                                                        <i className="fas fa-shield-alt me-1"></i> Terbaru &bull; Dilindungi
                                                    </span>
                                                ) : item.is_safety_snapshot ? (
                                                    <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">
                                                        <i className="fas fa-camera me-1"></i> Safety Snapshot
                                                    </span>
                                                ) : (
                                                    <span className="badge bg-light text-secondary border">
                                                        Arsip
                                                    </span>
                                                )}
                                            </td>
                                            <td className="text-end pe-3">
                                                <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                                                    {item.type === 'database' ? (
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-outline-success"
                                                            onClick={() => handleRestoreDatabase(item.filename, false)}
                                                            disabled={!item.is_valid || busy}
                                                            title={
                                                                item.is_valid
                                                                    ? 'Restore database dari file ini (membuat safety snapshot otomatis)'
                                                                    : 'File 0 B tidak dapat di-restore'
                                                            }
                                                        >
                                                            {restoringFile === item.filename ? (
                                                                <i className="fas fa-spinner fa-spin"></i>
                                                            ) : (
                                                                <span><i className="fas fa-history me-1"></i> Restore</span>
                                                            )}
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-outline-success"
                                                            onClick={() => handleShowAppRestoreGuide(item)}
                                                            disabled={!item.is_valid || busy}
                                                            title="Lihat & salin perintah restore aplikasi di server"
                                                        >
                                                            <i className="fas fa-terminal me-1"></i> Restore
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-outline-primary"
                                                        onClick={() => handleDownload(item)}
                                                        disabled={downloadingFile === item.filename || busy}
                                                        title="Unduh file backup"
                                                    >
                                                        {downloadingFile === item.filename ? (
                                                            <i className="fas fa-spinner fa-spin"></i>
                                                        ) : (
                                                            <span><i className="fas fa-download me-1"></i> Download</span>
                                                        )}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={`btn btn-sm ${item.is_protected ? 'btn-outline-secondary' : 'btn-outline-danger'}`}
                                                        onClick={() => handleDelete(item)}
                                                        disabled={item.is_protected || deletingFile === item.filename || busy}
                                                        title={
                                                            item.is_protected
                                                                ? 'Backup terbaru dilindungi dan tidak dapat dihapus'
                                                                : 'Hapus file backup'
                                                        }
                                                    >
                                                        {deletingFile === item.filename ? (
                                                            <i className="fas fa-spinner fa-spin"></i>
                                                        ) : (
                                                            <span>
                                                                <i className={`fas ${item.is_protected ? 'fa-lock' : 'fa-trash-alt'} me-1`}></i>
                                                                Hapus
                                                            </span>
                                                        )}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default SystemBackupPanel;
