import React, { useState, useEffect, useRef } from "react";
import useAxios from "../../utils/useAxios";

/**
 * Searchable selector for choosing an internal Setjen DPD RI supervisor (Atasan Langsung)
 * by NIP, full name, or position name.
 */
function SupervisorSearchSelect({
    atasanNip,
    atasanNama,
    atasanJabatan,
    atasanUnit,
    atasanSyncedAt,
    onSelect,
    disabled = false,
    emptyHint = "Cari di atas untuk memilih atasan langsung",
    inputId = "supervisorSearchInput",
}) {
    const [searchQuery, setSearchQuery] = useState("");
    const [searchResults, setSearchResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const [showDropdown, setShowDropdown] = useState(false);
    const dropdownRef = useRef(null);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setShowDropdown(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    useEffect(() => {
        if (!showDropdown) return;
        const timer = setTimeout(async () => {
            setSearching(true);
            try {
                const res = await useAxios.get(
                    `employee/supervisors/?q=${encodeURIComponent(searchQuery.trim())}`
                );
                setSearchResults(res.data?.results || []);
            } catch (err) {
                setSearchResults([]);
            } finally {
                setSearching(false);
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [searchQuery, showDropdown]);

    const handleSelectSupervisor = (emp) => {
        setShowDropdown(false);
        setSearchQuery("");
        if (onSelect) {
            onSelect({
                atasan_nip: emp.nip || "",
                atasan_nama: emp.nama || "",
                atasan_jabatan: emp.jabatan || "",
                atasan_unit: emp.unit || "",
            });
        }
    };

    const handleClearSupervisor = () => {
        if (onSelect) {
            onSelect({
                atasan_nip: "",
                atasan_nama: "",
                atasan_jabatan: "",
                atasan_unit: "",
            });
        }
    };

    return (
        <div ref={dropdownRef}>
            <div className="position-relative mb-2">
                <div className="input-group-compact">
                    <span className="input-group-icon">
                        <i className="fas fa-magnifying-glass"></i>
                    </span>
                    <input
                        type="text"
                        id={inputId}
                        className="form-control compact-input"
                        placeholder="Cari berdasarkan NIP, nama, atau jabatan..."
                        value={searchQuery}
                        onFocus={() => setShowDropdown(true)}
                        onChange={(e) => {
                            setSearchQuery(e.target.value);
                            setShowDropdown(true);
                        }}
                        disabled={disabled}
                        autoComplete="off"
                    />
                </div>

                {showDropdown && (
                    <div
                        className="position-absolute w-100 mt-1 bg-white border rounded-3 shadow-sm"
                        style={{ zIndex: 1060, maxHeight: "240px", overflowY: "auto" }}
                    >
                        {searching ? (
                            <div className="p-3 text-center text-muted small">
                                <span className="spinner-border spinner-border-sm me-2"></span>
                                Mencari pegawai...
                            </div>
                        ) : searchResults.length > 0 ? (
                            searchResults.map((emp) => (
                                <button
                                    key={emp.user_id || emp.nip}
                                    type="button"
                                    className="w-100 text-start btn btn-link text-decoration-none px-3 py-2 border-bottom"
                                    style={{ color: "inherit", fontSize: "0.85rem" }}
                                    onClick={() => handleSelectSupervisor(emp)}
                                >
                                    <div className="fw-semibold text-dark">{emp.nama}</div>
                                    <div className="text-muted small">
                                        {emp.nip && <span className="font-monospace me-2">{emp.nip}</span>}
                                        {emp.jabatan && <span>• {emp.jabatan}</span>}
                                    </div>
                                    {emp.unit && (
                                        <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                            {emp.unit}
                                        </div>
                                    )}
                                </button>
                            ))
                        ) : (
                            <div className="p-3 text-center text-muted small">
                                Pegawai tidak ditemukan.
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div
                className="p-3 rounded-3 border"
                style={{
                    backgroundColor: "var(--bs-tertiary-bg, #f8fafc)",
                    minHeight: "84px",
                }}
            >
                {atasanNama ? (
                    <div className="d-flex justify-content-between align-items-start gap-2">
                        <div className="d-flex flex-column gap-1">
                            <div className="fw-semibold text-dark">{atasanNama}</div>
                            {atasanNip && (
                                <div className="text-muted small font-monospace">
                                    NIP: {atasanNip}
                                </div>
                            )}
                            {atasanJabatan && (
                                <div className="text-secondary small">
                                    <i className="fas fa-briefcase me-1"></i>
                                    {atasanJabatan}
                                </div>
                            )}
                            {atasanUnit && (
                                <div className="text-muted small">
                                    <i className="fas fa-sitemap me-1"></i>
                                    {atasanUnit}
                                </div>
                            )}
                        </div>
                        <button
                            type="button"
                            className="btn btn-sm btn-outline-danger py-0 px-2"
                            onClick={handleClearSupervisor}
                            disabled={disabled}
                            title="Hapus atasan langsung"
                        >
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                ) : (
                    <div className="text-muted fst-italic small">
                        {atasanSyncedAt ? `Tidak ada atasan langsung (${emptyHint})` : emptyHint}
                    </div>
                )}
            </div>
        </div>
    );
}

export default SupervisorSearchSelect;
