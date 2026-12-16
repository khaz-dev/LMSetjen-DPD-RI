import React from "react";
import OptionSelector from "../OptionSelector/OptionSelector";
import SupervisorSearchSelect from "./SupervisorSearchSelect";

/**
 * Displays and allows editing of internal HR details (Jenjang Jabatan,
 * Atasan Langsung via searchable employee lookup) and displays Bawahan Langsung
 * for Setjen DPD RI employees.
 */
function InternalEmployeeDetails({
    profileData,
    jenjangOptions = [],
    jenjangOptionsLoading = false,
    onJenjangChange,
    onAtasanSelect,
    disabled = false,
}) {
    const {
        asn_jenjang_jabatan,
        atasan_nip,
        atasan_nama,
        atasan_jabatan,
        atasan_unit,
        atasan_synced_at,
        bawahan_langsung,
    } = profileData || {};

    const subordinates = Array.isArray(bawahan_langsung) ? bawahan_langsung : [];

    return (
        <>
            <div className="col-md-6 col-12">
                <OptionSelector
                    value={asn_jenjang_jabatan || ""}
                    onChange={onJenjangChange}
                    onBlur={onJenjangChange}
                    options={jenjangOptions}
                    name="asn_jenjang_jabatan"
                    id="asn_jenjang_jabatan"
                    label="Jenjang Jabatan"
                    icon="fas fa-ranking-star"
                    placeholder="Pilih jenjang jabatan..."
                    required={false}
                    disabled={disabled}
                    displayKey="name"
                    valueKey="name"
                    isLoading={jenjangOptionsLoading}
                />
            </div>

            <div className="col-12">
                <hr className="my-2 opacity-25" />
            </div>

            <div className="col-md-6 col-12">
                <label className="compact-label" htmlFor="supervisorSearchInput">
                    <i className="fas fa-user-tie me-1 text-muted"></i> Atasan Langsung
                </label>
                <SupervisorSearchSelect
                    atasanNip={atasan_nip}
                    atasanNama={atasan_nama}
                    atasanJabatan={atasan_jabatan}
                    atasanUnit={atasan_unit}
                    atasanSyncedAt={atasan_synced_at}
                    onSelect={onAtasanSelect}
                    disabled={disabled}
                />
            </div>

            <div className="col-md-6 col-12">
                <label className="compact-label d-flex align-items-center gap-2">
                    <span>
                        <i className="fas fa-users me-1 text-muted"></i> Bawahan Langsung
                    </span>
                    {subordinates.length > 0 && (
                        <span className="badge bg-secondary">{subordinates.length}</span>
                    )}
                </label>
                <div
                    className="p-3 rounded-3 border"
                    style={{
                        backgroundColor: "var(--bs-tertiary-bg, #f8fafc)",
                        minHeight: "136px",
                        maxHeight: "220px",
                        overflowY: "auto",
                    }}
                >
                    {subordinates.length > 0 ? (
                        <div className="d-flex flex-column gap-2">
                            {subordinates.map((sub, idx) => (
                                <div
                                    key={sub.nip || idx}
                                    className="p-2 rounded-2 border bg-white"
                                    style={{ fontSize: "0.875rem", lineHeight: 1.35 }}
                                >
                                    <div className="fw-semibold text-dark">
                                        {sub.nama || "-"}
                                    </div>
                                    <div className="text-muted small">
                                        {sub.nip && (
                                            <span className="font-monospace me-2">
                                                {sub.nip}
                                            </span>
                                        )}
                                        {sub.jabatan && <span>• {sub.jabatan}</span>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-muted fst-italic small">
                            {atasan_synced_at
                                ? "Tidak ada bawahan langsung"
                                : "Belum disinkronkan"}
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}

export default InternalEmployeeDetails;
