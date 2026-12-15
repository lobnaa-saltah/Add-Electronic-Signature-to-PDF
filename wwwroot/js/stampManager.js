import { SIGN_OPTIONS } from './getSignatureDataApi.js?v=20261215_v28';
import { TargetPageDropdown, createDropdownCheckIcon } from './targetPageDropdown.js?v=20261215_v28';
import { ensureTransparentPngDataUrl } from './transparentPngUtils.js?v=20261215_v28';
import {
    OverlayDragController,
    computeOverlayPresetPosition,
    syncActiveButtonGroup
} from './overlayDragHelper.js?v=20261215_v28';

export { SIGN_OPTIONS };

const STAMP_SIZE_HEIGHT_PX = {
    small: 94,
    medium: 110,
    large: 128
};

const STAMP_MAX_WIDTH_PX = 230;

const MODE_OPTIONS_METADATA = {
    [SIGN_OPTIONS.SIGN_AND_STAMP]: {
        value: SIGN_OPTIONS.SIGN_AND_STAMP,
        title: 'الختم والتوقيع',
        desc: 'إرفاق الختم الإلكتروني والتوقيع معاً'
    },
    [SIGN_OPTIONS.SIGN]: {
        value: SIGN_OPTIONS.SIGN,
        title: 'التوقيع فقط',
        desc: 'إرفاق التوقيع الإلكتروني بدون ختم'
    },
    [SIGN_OPTIONS.STAMP]: {
        value: SIGN_OPTIONS.STAMP,
        title: 'الختم فقط',
        desc: 'إرفاق الختم الإلكتروني بدون توقيع'
    }
};

export class StampManager {
    constructor() {
        this.state = {
            allowedSignOption: SIGN_OPTIONS.SIGN,
            activeMode: SIGN_OPTIONS.SIGN,
            stampDataUrl: null,
            size: 'medium',
            preset: 'bottom-right',
            position: null
        };

        this.pageDropdown = null;
        this.onModeChanged = null;
        this.onTargetPageChanged = null;

        this.dom = {
            modeGroup: null,
            modeDropdown: null,
            modeBtn: null,
            modeText: null,
            modeMenu: null,
            signatureInputSection: null,
            controlsSection: null,
            statusPill: null,
            sidebarPreviewImg: null,
            sidebarPlaceholder: null,
            targetPageDropdown: null,
            targetPageBtn: null,
            targetPageText: null,
            targetPageMenu: null,
            positionLabel: null,
            card: null,
            cardImg: null,
            overlayContainer: null
        };

        this.dragController = null;
        this.stampProcessToken = 0;
        this.pendingPngPromise = null;
    }

    init() {
        this.loadSavedPreferences();
        this.cacheDomElements();
        this.bindEvents();
        this.applySize();
        this.syncSizeButtonsUI();
        this.syncPresetButtonsUI(this.state.preset || 'bottom-right');
        this.updatePositionLabel();
        this.renderAvailability();
    }

    loadSavedPreferences() {
        try {
            const raw = localStorage.getItem('stamp_prefs_v1');
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return;

            if (typeof parsed.size === 'string' && STAMP_SIZE_HEIGHT_PX[parsed.size]) {
                this.state.size = parsed.size;
            }
            if (typeof parsed.preset === 'string' && parsed.preset) {
                this.state.preset = parsed.preset;
            }
            if (parsed.position && typeof parsed.position.left === 'number' && typeof parsed.position.top === 'number') {
                this.state.position = { left: parsed.position.left, top: parsed.position.top };
            }
        } catch {
        }
    }

    persistPreferences() {
        try {
            localStorage.setItem('stamp_prefs_v1', JSON.stringify({
                size: this.state.size,
                preset: this.state.preset,
                position: this.state.position
            }));
        } catch {
        }
    }

    cacheDomElements() {
        this.dom.modeGroup = document.getElementById('stampModeControlGroup');
        this.dom.modeDropdown = document.getElementById('stampModeDropdown');
        this.dom.modeBtn = document.getElementById('stampModeBtn');
        this.dom.modeText = document.getElementById('stampModeText');
        this.dom.modeMenu = document.getElementById('stampModeMenu');
        this.dom.signatureInputSection = document.getElementById('signatureInputSection');
        this.dom.controlsSection = document.getElementById('stampControlsSection');
        this.dom.statusPill = document.getElementById('stampStatusPill');
        this.dom.sidebarPreviewImg = document.getElementById('stampSidebarPreviewImg');
        this.dom.sidebarPlaceholder = document.getElementById('stampSidebarPlaceholder');
        this.dom.targetPageDropdown = document.getElementById('stampTargetPageDropdown');
        this.dom.targetPageBtn = document.getElementById('stampTargetPageBtn');
        this.dom.targetPageText = document.getElementById('stampTargetPageText');
        this.dom.targetPageMenu = document.getElementById('stampTargetPageMenu');
        this.dom.positionLabel = document.getElementById('stampPositionLabel');
        this.dom.card = document.getElementById('stampCard');
        this.dom.cardImg = document.getElementById('stampCardImg');
        this.dom.overlayContainer = document.getElementById('signatureOverlayContainer');
    }

    bindEvents() {
        if (this.dom.modeBtn && this.dom.modeDropdown) {
            this.dom.modeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleModeMenu();
            });

            document.addEventListener('click', (e) => {
                if (this.dom.modeDropdown && !this.dom.modeDropdown.contains(e.target)) {
                    this.closeModeMenu();
                }
            });

            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    this.closeModeMenu();
                }
            });
        }

        this.pageDropdown = new TargetPageDropdown({
            dropdownEl: this.dom.targetPageDropdown,
            buttonEl: this.dom.targetPageBtn,
            textEl: this.dom.targetPageText,
            menuEl: this.dom.targetPageMenu,
            onChange: (targetInfo) => {
                this.updatePositionLabel();
                if (typeof this.onTargetPageChanged === 'function') {
                    this.onTargetPageChanged(targetInfo);
                }
            }
        });
        this.pageDropdown.init();

        document.querySelectorAll('[data-stamp-size]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const size = e.currentTarget.getAttribute('data-stamp-size');
                this.setStampSize(size);
            });
        });

        document.querySelectorAll('[data-stamp-preset]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const preset = e.currentTarget.getAttribute('data-stamp-preset');
                this.setPositionPreset(preset);
                this.syncPresetButtonsUI(preset);
            });
        });

        this.dragController = new OverlayDragController({
            cardEl: this.dom.card,
            containerEl: this.dom.overlayContainer,
            getDimensions: () => this.getCardDimensions(),
            onMove: (position) => {
                this.state.position = position;
                this.applyPosition();
            },
            onEnd: () => {
                this.state.preset = null;
                this.syncPresetButtonsUI(null);
                this.persistPreferences();
            }
        });
        this.dragController.attach();

        if (this.dom.cardImg) {
            this.dom.cardImg.addEventListener('load', () => {
                this.applySize();
                if (!this.dom.card || this.dom.card.style.display === 'none') return;
                if (this.state.preset) {
                    this.setPositionPreset(this.state.preset);
                } else {
                    this.clampPosition();
                }
            });
        }
    }

    getAvailableModesForSignOption(signOption) {
        if (signOption === SIGN_OPTIONS.STAMP) {
            return [SIGN_OPTIONS.STAMP];
        }
        if (signOption === SIGN_OPTIONS.SIGN_AND_STAMP) {
            return [SIGN_OPTIONS.SIGN_AND_STAMP, SIGN_OPTIONS.SIGN, SIGN_OPTIONS.STAMP];
        }
        return [SIGN_OPTIONS.SIGN];
    }

    createModeOptionElement(meta) {
        const li = document.createElement('li');
        li.setAttribute('role', 'none');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sig-dropdown-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('data-stamp-mode', meta.value);

        const contentSpan = document.createElement('span');
        contentSpan.className = 'stamp-mode-option-content';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'stamp-mode-option-title';
        titleSpan.textContent = meta.title;

        const descSpan = document.createElement('span');
        descSpan.className = 'stamp-mode-option-desc';
        descSpan.textContent = meta.desc;

        contentSpan.append(titleSpan, descSpan);

        const checkSpan = createDropdownCheckIcon();

        btn.append(contentSpan, checkSpan);
        btn.addEventListener('click', () => {
            this.setMode(meta.value, true);
            this.closeModeMenu();
        });

        li.appendChild(btn);
        return li;
    }

    renderModeOptions() {
        if (!this.dom.modeMenu) return;
        this.dom.modeMenu.innerHTML = '';

        const modes = this.getAvailableModesForSignOption(this.state.allowedSignOption);
        modes.forEach((modeKey) => {
            const meta = MODE_OPTIONS_METADATA[modeKey];
            if (meta) {
                this.dom.modeMenu.appendChild(this.createModeOptionElement(meta));
            }
        });
    }

    toggleModeMenu(forceOpen) {
        if (!this.dom.modeDropdown || !this.dom.modeBtn) return;
        const willOpen = typeof forceOpen === 'boolean'
            ? forceOpen
            : !this.dom.modeDropdown.classList.contains('is-open');
        this.dom.modeDropdown.classList.toggle('is-open', willOpen);
        this.dom.modeBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }

    closeModeMenu() {
        this.toggleModeMenu(false);
    }

    async applyApiOptions({ signOption = SIGN_OPTIONS.SIGN, stampBase64 = null } = {}) {
        const resolvedAllowed = Object.values(SIGN_OPTIONS).includes(signOption)
            ? signOption
            : SIGN_OPTIONS.SIGN;

        this.state.allowedSignOption = resolvedAllowed;
        this.state.activeMode = resolvedAllowed;

        const rawStampUrl = (resolvedAllowed === SIGN_OPTIONS.STAMP || resolvedAllowed === SIGN_OPTIONS.SIGN_AND_STAMP) && stampBase64
            ? stampBase64
            : null;

        this.stampProcessToken += 1;
        const currentToken = this.stampProcessToken;
        this.state.stampDataUrl = rawStampUrl;

        this.closeModeMenu();
        this.renderModeOptions();
        this.renderAvailability();

        if (rawStampUrl) {
            this.pendingPngPromise = ensureTransparentPngDataUrl(rawStampUrl);
            const transparentPng = await this.pendingPngPromise;
            if (currentToken === this.stampProcessToken && transparentPng) {
                this.state.stampDataUrl = transparentPng;
                this.renderAvailability();
            }
        } else {
            this.pendingPngPromise = null;
        }
    }

    resetStampData() {
        this.stampProcessToken += 1;
        this.pendingPngPromise = null;
        this.applyApiOptions({
            signOption: SIGN_OPTIONS.SIGN,
            stampBase64: null
        });
    }

    renderAvailability() {
        if (this.dom.modeGroup) {
            const showDropdown = this.state.allowedSignOption === SIGN_OPTIONS.SIGN_AND_STAMP;
            this.dom.modeGroup.style.display = showDropdown ? '' : 'none';
        }

        const hasStamp = this.hasValidStampImage();
        if (this.dom.sidebarPreviewImg && this.dom.sidebarPlaceholder) {
            if (hasStamp) {
                this.dom.sidebarPreviewImg.src = this.state.stampDataUrl;
                this.dom.sidebarPreviewImg.style.display = 'block';
                this.dom.sidebarPlaceholder.style.display = 'none';
            } else {
                this.dom.sidebarPreviewImg.src = '';
                this.dom.sidebarPreviewImg.style.display = 'none';
                this.dom.sidebarPlaceholder.style.display = 'inline';
            }
        }

        if (this.dom.cardImg) {
            this.dom.cardImg.src = hasStamp ? this.state.stampDataUrl : '';
        }

        if (this.dom.statusPill) {
            this.dom.statusPill.textContent = hasStamp ? 'جاهز' : 'غير متوفر';
            this.dom.statusPill.classList.toggle('is-missing', !hasStamp);
        }

        this.syncModeUI();
    }

    setMode(mode, notify = false) {
        const allowedModes = this.getAvailableModesForSignOption(this.state.allowedSignOption);
        const resolved = allowedModes.includes(mode) ? mode : allowedModes[0];
        this.state.activeMode = resolved;
        this.syncModeUI();

        if (notify && typeof this.onModeChanged === 'function') {
            this.onModeChanged(resolved);
        }
    }

    syncModeUI() {
        const activeMode = this.state.activeMode;
        const meta = MODE_OPTIONS_METADATA[activeMode] || MODE_OPTIONS_METADATA[SIGN_OPTIONS.SIGN];

        if (this.dom.modeText) {
            this.dom.modeText.textContent = meta.title;
        }

        if (this.dom.modeMenu) {
            this.dom.modeMenu.querySelectorAll('[data-stamp-mode]').forEach((optionBtn) => {
                const isSelected = optionBtn.getAttribute('data-stamp-mode') === activeMode;
                optionBtn.classList.toggle('is-selected', isSelected);
                optionBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });
        }

        if (this.dom.signatureInputSection) {
            this.dom.signatureInputSection.style.display = activeMode === SIGN_OPTIONS.STAMP ? 'none' : '';
        }

        if (this.dom.controlsSection) {
            const showStampControls = activeMode === SIGN_OPTIONS.STAMP || activeMode === SIGN_OPTIONS.SIGN_AND_STAMP;
            this.dom.controlsSection.style.display = showStampControls ? '' : 'none';
            this.dom.controlsSection.classList.toggle('with-top-divider', this.isSignatureActive());
        }
    }

    isSignatureActive() {
        return this.state.activeMode === SIGN_OPTIONS.SIGN || this.state.activeMode === SIGN_OPTIONS.SIGN_AND_STAMP;
    }

    isStampActive() {
        return this.state.activeMode === SIGN_OPTIONS.STAMP || this.state.activeMode === SIGN_OPTIONS.SIGN_AND_STAMP;
    }

    getActiveMode() {
        return this.state.activeMode;
    }

    hasValidStampImage() {
        return typeof this.state.stampDataUrl === 'string' && this.state.stampDataUrl.trim().length > 0;
    }

    hasValidStamp() {
        return this.isStampActive() && this.hasValidStampImage();
    }

    setDocumentPageCount(totalPages) {
        if (this.pageDropdown) {
            this.pageDropdown.setDocumentPageCount(totalPages);
        }
        this.updatePositionLabel();
    }

    resetPageSelection() {
        if (this.pageDropdown) {
            this.pageDropdown.reset();
        }
        this.updatePositionLabel();
    }

    updatePositionLabel() {
        if (this.dom.positionLabel) {
            this.dom.positionLabel.textContent = `موضع الختم في ${this.getShortPageLabel()}:`;
        }
    }

    getTargetPageNumber(totalPages) {
        return this.pageDropdown ? this.pageDropdown.getTargetPageNumber(totalPages) : 1;
    }

    getTargetPageIndex(totalPages) {
        return this.pageDropdown ? this.pageDropdown.getTargetPageIndex(totalPages) : -1;
    }

    getShortPageLabel() {
        return this.pageDropdown ? this.pageDropdown.getShortPageLabel() : 'صفحة 1';
    }

    getPanelPageLabel() {
        return this.pageDropdown ? this.pageDropdown.getPanelPageLabel() : 'صفحة 1';
    }

    getCardDimensions() {
        const targetH = STAMP_SIZE_HEIGHT_PX[this.state.size] || STAMP_SIZE_HEIGHT_PX.medium;
        const img = this.dom.cardImg;
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            let width = Math.round(targetH * (img.naturalWidth / img.naturalHeight));
            width = Math.max(60, Math.min(STAMP_MAX_WIDTH_PX, width));
            const height = Math.round(width * (img.naturalHeight / img.naturalWidth));
            return { width, height };
        }
        return {
            width: targetH,
            height: targetH
        };
    }

    setStampSize(size) {
        this.state.size = STAMP_SIZE_HEIGHT_PX[size] ? size : 'medium';
        this.applySize();
        this.syncSizeButtonsUI();
        if (this.state.preset) {
            this.setPositionPreset(this.state.preset);
        } else {
            this.clampPosition();
        }
        this.persistPreferences();
    }

    applySize() {
        if (!this.dom.card) return;
        const dims = this.getCardDimensions();
        this.dom.card.style.width = `${dims.width}px`;
        this.dom.card.style.height = `${dims.height}px`;
    }

    syncSizeButtonsUI() {
        syncActiveButtonGroup('[data-stamp-size]', 'data-stamp-size', this.state.size || 'medium');
    }

    syncPresetButtonsUI(preset) {
        syncActiveButtonGroup('[data-stamp-preset]', 'data-stamp-preset', preset);
    }

    applyPosition() {
        if (!this.dom.card || !this.state.position) return;
        this.dom.card.style.left = `${this.state.position.left}px`;
        this.dom.card.style.top = `${this.state.position.top}px`;
        this.dom.card.style.bottom = 'auto';
    }

    setPositionPreset(preset) {
        if (!this.dom.card || !this.dom.overlayContainer) return;
        const containerW = this.dom.overlayContainer.clientWidth || 600;
        const containerH = this.dom.overlayContainer.clientHeight || 800;
        const { width: cardW, height: cardH } = this.getCardDimensions();
        this.state.preset = preset || 'bottom-right';
        this.state.position = computeOverlayPresetPosition(this.state.preset, containerW, containerH, cardW, cardH, 'bottom-right');
        this.syncPresetButtonsUI(this.state.preset);
        this.applyPosition();
        this.persistPreferences();
    }

    clampPosition() {
        if (!this.dom.card || !this.dom.overlayContainer || !this.state.position) return;
        const { width: cardW, height: cardH } = this.getCardDimensions();
        const maxLeft = Math.max(0, this.dom.overlayContainer.clientWidth - cardW);
        const maxTop = Math.max(0, this.dom.overlayContainer.clientHeight - cardH);

        this.state.position = {
            left: Math.max(0, Math.min(this.state.position.left, maxLeft)),
            top: Math.max(0, Math.min(this.state.position.top, maxTop))
        };
        this.applyPosition();
    }

    updatePageVisibility(enabled, currentPage, totalPages) {
        if (!this.dom.card) return;
        const targetPageNumber = this.getTargetPageNumber(totalPages);
        const shouldShow = Boolean(
            enabled &&
            this.hasValidStamp() &&
            totalPages > 0 &&
            currentPage === targetPageNumber
        );

        if (!shouldShow) {
            this.dom.card.style.display = 'none';
            return;
        }

        this.applySize();
        this.dom.card.style.display = 'block';
        if (this.dom.overlayContainer && this.dom.overlayContainer.clientHeight > 0) {
            if (!this.state.position || this.state.preset) {
                this.setPositionPreset(this.state.preset || 'bottom-right');
            } else {
                this.clampPosition();
            }
        }
    }

    getStampElement() {
        return this.dom.card;
    }

    async toPngDataUrl() {
        if (!this.hasValidStamp()) return null;

        if (this.pendingPngPromise) {
            const converted = await this.pendingPngPromise;
            if (converted) {
                this.state.stampDataUrl = converted;
            }
        }

        const img = this.dom.cardImg;
        if (img && img.src) {
            if (!img.complete) {
                await img.decode().catch(() => {});
            }
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0);
                    return canvas.toDataURL('image/png');
                }
            }
        }

        return this.state.stampDataUrl;
    }
}
