import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';

/**
 * Dropdown dengan fitur pencarian teks bawaan (Bootstrap-compatible).
 * Menggunakan React Portal ke document.body agar tidak pernah tertutup oleh
 * footer-wrapper, overflow parent, atau stacking context kartu lain, serta
 * otomatis membuka ke atas bila ruang di bawah terbatas.
 */
function SearchableSelect({
    options = [],
    value = '',
    onChange,
    placeholder = '-- Pilih --',
    searchPlaceholder = 'Ketik kata kunci untuk mencari...',
    className = '',
    style = {},
    disabled = false,
    allowEmpty = true,
    onSearchChange = null,
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 240, maxHeight: 220, openUp: false });
    const wrapperRef = useRef(null);
    const triggerRef = useRef(null);
    const menuRef = useRef(null);
    const inputRef = useRef(null);

    const updatePosition = useCallback(() => {
        if (!triggerRef.current) return;
        const rect = triggerRef.current.getBoundingClientRect();
        const viewportH = window.innerHeight || document.documentElement.clientHeight;
        const viewportW = window.innerWidth || document.documentElement.clientWidth;
        const desiredWidth = Math.max(rect.width, 250);
        const clampedLeft = Math.max(8, Math.min(rect.left, viewportW - desiredWidth - 8));
        const spaceBelow = viewportH - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
        const availSpace = openUp ? spaceAbove : spaceBelow;
        const listMaxHeight = Math.max(120, Math.min(220, availSpace - 54));
        const top = openUp ? Math.max(8, rect.top - 4) : rect.bottom + 4;

        setMenuPos({
            top,
            left: clampedLeft,
            width: Math.min(desiredWidth, viewportW - 16),
            maxHeight: listMaxHeight,
            openUp,
        });
    }, []);

    useEffect(() => {
        if (!open || typeof onSearchChange !== 'function') return undefined;
        const timer = setTimeout(() => {
            onSearchChange(query);
        }, 250);
        return () => clearTimeout(timer);
    }, [query, open, onSearchChange]);

    useEffect(() => {
        if (!open) return;
        updatePosition();
        const handleClickOutside = (e) => {
            const inWrapper = wrapperRef.current && wrapperRef.current.contains(e.target);
            const inMenu = menuRef.current && menuRef.current.contains(e.target);
            if (!inWrapper && !inMenu) {
                setOpen(false);
            }
        };
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') setOpen(false);
        };
        const handleReposition = () => updatePosition();
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('scroll', handleReposition, true);
        window.addEventListener('resize', handleReposition);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('scroll', handleReposition, true);
            window.removeEventListener('resize', handleReposition);
        };
    }, [open, updatePosition]);

    useEffect(() => {
        if (open) {
            setQuery('');
            setTimeout(() => {
                inputRef.current?.focus();
            }, 0);
        }
    }, [open]);

    const selectedOption = useMemo(
        () => options.find((opt) => String(opt.value) === String(value)),
        [options, value]
    );

    const filteredOptions = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter((opt) => String(opt.label || '').toLowerCase().includes(q));
    }, [options, query]);

    const handleSelect = (val) => {
        setOpen(false);
        setQuery('');
        if (onChange) onChange(val);
    };

    const menuNode = open ? (
        <div
            ref={menuRef}
            className="bg-white border rounded shadow-lg"
            style={{
                position: 'fixed',
                top: menuPos.top,
                left: menuPos.left,
                width: menuPos.width,
                transform: menuPos.openUp ? 'translateY(-100%)' : 'none',
                zIndex: 99999,
            }}
        >
            <div className="p-2 border-bottom bg-light">
                <div className="input-group input-group-sm">
                    <span className="input-group-text bg-white border-end-0 text-muted">
                        <i className="fas fa-search"></i>
                    </span>
                    <input
                        ref={inputRef}
                        type="text"
                        className="form-control form-control-sm border-start-0"
                        placeholder={searchPlaceholder}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    {query && (
                        <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm"
                            onClick={() => setQuery('')}
                            title="Bersihkan pencarian"
                        >
                            &times;
                        </button>
                    )}
                </div>
            </div>
            <div style={{ maxHeight: `${menuPos.maxHeight}px`, overflowY: 'auto' }}>
                {allowEmpty && !query.trim() && (
                    <button
                        type="button"
                        className={`dropdown-item small py-1 px-2 text-muted ${String(value) === '' ? 'bg-light fw-semibold' : ''}`}
                        style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}
                        onClick={() => handleSelect('')}
                    >
                        {placeholder}
                    </button>
                )}
                {filteredOptions.length === 0 ? (
                    <div className="px-3 py-2 small text-muted text-center">
                        Tidak ada pilihan yang cocok dengan &ldquo;{query}&rdquo;.
                    </div>
                ) : (
                    filteredOptions.map((opt) => {
                        const isSelected = String(opt.value) === String(value) && String(value) !== '';
                        return (
                            <button
                                key={String(opt.value)}
                                type="button"
                                className={`dropdown-item small py-1 px-2 border-bottom border-light ${isSelected ? 'bg-primary-subtle text-primary fw-semibold' : ''}`}
                                style={{ whiteSpace: 'normal', wordBreak: 'break-word', fontSize: '0.78rem' }}
                                onClick={() => handleSelect(opt.value)}
                            >
                                {opt.label}
                            </button>
                        );
                    })
                )}
            </div>
        </div>
    ) : null;

    return (
        <div
            ref={wrapperRef}
            className={`position-relative ${className}`}
            style={{ minWidth: 0, ...style }}
        >
            <button
                ref={triggerRef}
                type="button"
                disabled={disabled}
                onClick={() => !disabled && setOpen((prev) => !prev)}
                title={selectedOption ? selectedOption.label : placeholder}
                className="form-select form-select-sm bg-white text-start d-flex align-items-center justify-content-between gap-2"
                style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
            >
                <span className={`text-truncate ${selectedOption ? 'text-dark' : 'text-muted'}`}>
                    {selectedOption ? selectedOption.label : placeholder}
                </span>
            </button>
            {menuNode && typeof document !== 'undefined' ? createPortal(menuNode, document.body) : null}
        </div>
    );
}

export default SearchableSelect;
