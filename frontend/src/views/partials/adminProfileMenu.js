export function getAdminMenuConfig(isSuperAdmin = false) {
    const corpuSubItems = [
        { to: '/admin/corpu-governance/', icon: 'fas fa-user-shield', text: 'Corpu Governance & Master Data' },
        { to: '/admin/hcdp/', icon: 'fas fa-sitemap', text: 'HCDP Tingkat Instansi' },
        { to: '/admin/corpu-idp-rekap/', icon: 'fas fa-clipboard-check', text: 'Verifikasi IDP (Kel. Keahlian & CLO)' },
        { to: '/admin/evaluation/', icon: 'fas fa-chart-line', text: 'Evaluasi Corpu' },
    ];

    const moreSubItems = [
        { to: '/admin/reports/', icon: 'fas fa-shield-alt', text: 'Moderasi & Masukan', requiresSuperAdmin: false },
        { to: '/admin/system/', icon: 'fas fa-server', text: 'Diagnostik & Sistem', requiresSuperAdmin: true },
    ].filter((sub) => !sub.requiresSuperAdmin || isSuperAdmin);

    const adminMenuItems = [
        { to: '/admin/dashboard/', icon: 'bi bi-grid-fill', text: 'Dashboard', shortText: 'Dashboard', requiresSuperAdmin: false },
        { to: '/admin/users/', icon: 'fas fa-users', text: 'Kelola Pengguna', shortText: 'Pengguna', requiresSuperAdmin: false },
        { to: '#asn-corpu', icon: 'fas fa-university', text: 'ASN Corpu (IDP/HCDP)', shortText: 'ASN Corpu', requiresSuperAdmin: false, children: corpuSubItems, menuKey: 'corpu' },
        { to: '/admin/content-management/', icon: 'fas fa-cogs', text: 'Manajemen Konten', shortText: 'Konten', requiresSuperAdmin: false },
        { to: '#lainnya', icon: 'fas fa-sliders-h', text: 'Moderasi & Sistem', shortText: 'Lainnya', requiresSuperAdmin: false, children: moreSubItems, menuKey: 'more' },
        { to: '/logout/', icon: 'fas fa-sign-out-alt', text: 'Keluar', shortText: 'Keluar', requiresSuperAdmin: false },
    ].filter((item) => !item.requiresSuperAdmin || isSuperAdmin);

    return { corpuSubItems, moreSubItems, adminMenuItems };
}
