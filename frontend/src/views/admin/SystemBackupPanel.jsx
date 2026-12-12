import React, { useState, useEffect, useCallback } from 'react';
import Swal from 'sweetalert2';
import Toast from '../plugin/Toast';
import useAxios from '../../utils/useAxios';

function SystemBackupPanel({ refreshTrigger = 0 }) {
    const [backups, setBackups] = useState([]);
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
    const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'database' | 'application'

    const fetchBackups = useCallback(async () => {
        setLoading(true);
        try {
            const res = await useAxios.get('/admin/backups/');
            setBackups(res.data?.backups || []);
            if (res.data?.summary) {
                setSummary(res.data.summary);
            }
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
                text: 'Backup terbaru untuk masing-masing kategori tidak dapat dihapus agar sistem tetap aman.'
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

    return (
        <div className="d-flex flex-column gap-4">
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
                        disabled={loading || !!creatingType}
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
                            disabled={!!creatingType}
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
                            disabled={!!creatingType}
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
                            disabled={!!creatingType}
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
                            Backup terbaru untuk setiap kategori dilindungi otomatis agar tidak terhapus tidak sengaja.
                        </small>
                    </div>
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
                                        <th className="ps-3">Nama File</th>
                                        <th>Tipe</th>
                                        <th>Waktu Backup</th>
                                        <th>Ukuran</th>
                                        <th>Status</th>
                                        <th className="text-end pe-3">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredBackups.map((item) => (
                                        <tr key={item.filename}>
                                            <td className="ps-3 font-monospace small fw-semibold text-dark text-break">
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
                                                {item.is_protected ? (
                                                    <span
                                                        className="badge bg-success-subtle text-success border border-success-subtle"
                                                        title="Backup terbaru dilindungi dari penghapusan tidak sengaja"
                                                    >
                                                        <i className="fas fa-shield-alt me-1"></i> Terbaru &bull; Dilindungi
                                                    </span>
                                                ) : (
                                                    <span className="badge bg-light text-secondary border">
                                                        Arsip
                                                    </span>
                                                )}
                                            </td>
                                            <td className="text-end pe-3">
                                                <div className="d-inline-flex gap-2">
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-outline-primary"
                                                        onClick={() => handleDownload(item)}
                                                        disabled={downloadingFile === item.filename}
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
                                                        disabled={item.is_protected || deletingFile === item.filename}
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
