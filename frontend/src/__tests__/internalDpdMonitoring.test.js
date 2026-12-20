import { describe, it, expect } from "vitest";
import {
    getParticipantProgressStatus,
    computeInternalMonitoringStats,
    normalizeWhatsAppPhone,
    buildWhatsAppSingleUrl,
    buildWhatsAppGroupText,
} from "../components/CourseDetail/InternalDpdMonitoringPanel";
import {
    computeAsn20JpStats,
    buildAsn20JpWhatsAppSingleUrl,
    buildAsn20JpWhatsAppGroupText,
} from "../components/CourseDetail/Asn20JpMonitoringPanel";

describe("InternalDpdMonitoringPanel helpers", () => {
    it("classifies all 4 participant progress statuses accurately", () => {
        expect(
            getParticipantProgressStatus({
                completion_stats: { is_enrolled: false },
                integrity_check: { has_certificate: false },
            })
        ).toBe("not_enrolled");

        expect(
            getParticipantProgressStatus({
                completion_stats: { is_enrolled: true, completion_percentage: 100 },
                integrity_check: { has_certificate: true },
            })
        ).toBe("completed");

        expect(
            getParticipantProgressStatus({
                completion_stats: { is_enrolled: true, completion_percentage: 100, has_started: true },
                integrity_check: { has_certificate: false },
            })
        ).toBe("in_progress");

        expect(
            getParticipantProgressStatus({
                completion_stats: { is_enrolled: true, completion_percentage: 0, has_started: false },
                learning_stats: { has_pre: false, has_post: false },
                quiz_stats: { passed_quizzes: 0 },
                gamification_stats: { completed_games: 0 },
                integrity_check: { has_certificate: false },
            })
        ).toBe("not_started");
    });

    it("computes Internal DPD RI monitoring stats & grouping across 5 dimensions", () => {
        const sampleStudents = [
            {
                user_id: 1,
                full_name: "Pegawai A",
                employee_info: {
                    user_type: "INTERNAL",
                    pangkat_golongan: "Penata (III/c)",
                    unit_langsung: "Bagian SDM",
                    unit_organisasi: "Biro OKK",
                    jabatan: "Analis SDM",
                    jenjang_jabatan: "JF Ahli Muda",
                },
                completion_stats: { is_enrolled: true, completion_percentage: 100, has_started: true },
                integrity_check: { has_certificate: true },
            },
            {
                user_id: 2,
                full_name: "Pegawai B",
                employee_info: {
                    user_type: "INTERNAL",
                    pangkat_golongan: "Penata (III/c)",
                    unit_langsung: "Bagian SDM",
                    unit_organisasi: "Biro OKK",
                    jabatan: "Analis SDM",
                    jenjang_jabatan: "JF Ahli Muda",
                },
                completion_stats: { is_enrolled: false, completion_percentage: 0, has_started: false },
                integrity_check: { has_certificate: false },
            },
            {
                user_id: 3,
                full_name: "Peserta Umum",
                employee_info: { user_type: "UMUM" },
                completion_stats: { is_enrolled: true, completion_percentage: 50, has_started: true },
                integrity_check: { has_certificate: false },
            },
        ];

        const stats = computeInternalMonitoringStats(sampleStudents, "unit_langsung");
        expect(stats.total).toBe(2);
        expect(stats.enrolledCount).toBe(1);
        expect(stats.completed).toBe(1);
        expect(stats.notEnrolled).toBe(1);
        expect(stats.participationRate).toBe(50);
        expect(stats.completionRate).toBe(50);
        expect(stats.groups).toHaveLength(1);
        expect(stats.groups[0]).toMatchObject({
            name: "Bagian SDM",
            total: 2,
            completed: 1,
            notEnrolled: 1,
            completionRate: 50,
        });
    });

    it("normalizes WhatsApp phone numbers and builds valid wa.me URLs", () => {
        expect(normalizeWhatsAppPhone("0812-3456-7890")).toBe("6281234567890");
        expect(normalizeWhatsAppPhone("+62 811 2233 445")).toBe("628112233445");
        expect(normalizeWhatsAppPhone("123")).toBe("");

        const urlWithPhone = buildWhatsAppSingleUrl(
            {
                full_name: "Budi",
                employee_info: { phone: "081234567890" },
                completion_stats: { is_enrolled: false },
            },
            "Diklat SPBE"
        );
        expect(urlWithPhone.startsWith("https://wa.me/6281234567890?text=")).toBe(true);

        const groupMsg = buildWhatsAppGroupText(
            [
                {
                    full_name: "Budi",
                    employee_info: { nip: "199001012020011001" },
                    completion_stats: { is_enrolled: false },
                },
            ],
            "Diklat SPBE",
            "Biro OKK"
        );
        expect(groupMsg).toContain("Diklat SPBE");
        expect(groupMsg).toContain("Biro OKK");
        expect(groupMsg).toContain("Budi (199001012020011001)");
    });
});

describe("Asn20JpMonitoringPanel helpers", () => {
    it("computes 20 JP annual compliance stats & grouping for Internal DPD RI", () => {
        const records = [
            {
                user_id: 1,
                full_name: "Pegawai A",
                nip: "199001012020011001",
                status: "MEMENUHI_SYARAT",
                total_jp: 24,
                unit_organisasi: "Biro OKK",
                phone: "081234567890",
            },
            {
                user_id: 2,
                full_name: "Pegawai B",
                nip: "199102022020012002",
                status: "SEDANG_BERJALAN",
                total_jp: 12,
                unit_organisasi: "Biro OKK",
            },
            {
                user_id: 3,
                full_name: "Pegawai C",
                nip: "199203032020011003",
                status: "BELUM_MEMULAI",
                total_jp: 0,
                unit_organisasi: "Biro Perencanaan",
            },
        ];

        const stats = computeAsn20JpStats(records, "unit_organisasi");
        expect(stats.total).toBe(3);
        expect(stats.compliant).toBe(1);
        expect(stats.inProgress).toBe(1);
        expect(stats.notStarted).toBe(1);
        expect(stats.complianceRate).toBe(33);
        expect(stats.avgJp).toBe(12);
        expect(stats.groups).toHaveLength(2);

        const waUrl = buildAsn20JpWhatsAppSingleUrl(records[1], 2026);
        expect(waUrl.startsWith("https://wa.me/?text=")).toBe(true);

        const waGroup = buildAsn20JpWhatsAppGroupText(records, 2026, "Biro OKK");
        expect(waGroup).toContain("Pegawai B");
        expect(waGroup).not.toContain("Pegawai A");
    });
});
