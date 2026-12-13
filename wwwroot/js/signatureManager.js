import { getCurrentDateTimeLabel } from './signatureTimeUtils.js?v=20261206_v1';

export class SignatureManager {
    constructor() {
        this.state = {
            enabled: true,
            personTitle: '',
            personName: '',
            timestamp: '',
            signatureDataUrl: null,
            apiDocumentId: '',
            apiOriginalSignature: '',
            hasCustomUpdate: false,
            position: { left: 25, top: 650 },
            preset: 'bottom-left',
            size: 'compact',
            targetPage: 'last',
            totalPages: 0
        };
        this.lastSavedSignatureUrl = null;
        this.lastSignatureSource = null;
        this.onSaveLocalImage = null;
        this.onEmptySaveImage = null;
        this.onTargetPageChanged = null;

        this.dom = {
            card: null,
            handle: null,
            titleDisplay: null,
            nameDisplay: null,
            imgDisplay: null,
            placeholderDisplay: null,
            timestampDisplay: null,
            chkEnable: null,
            enableToggleLabel: null,
            panelTitle: null,
            targetPageSelect: null,
            positionLabel: null,
            infoNote: null,
            canvas: null,
            canvasHint: null,
            btnClear: null,
            btnSaveAsImg: null,
            btnUpload: null,
            fileInput: null,
            overlayContainer: null
        };

        this.ctx = null;
        this.isDrawing = false;
        this.isDragging = false;
        this.dragOffset = { x: 0, y: 0 };
        this.cachedContainerRect = null;
        this.cachedCardWidth = 200;
        this.cachedCardHeight = 110;
        this.clockIntervalId = null;

        this.onDragMove = this.onDragMove.bind(this);
        this.onDragEnd = this.onDragEnd.bind(this);
    }

    init() {
        this.loadSavedState();
        this.cacheDomElements();
        this.refreshTimestamp();
        if (this.state.signatureDataUrl) {
            this.lastSavedSignatureUrl = this.state.signatureDataUrl;
        }
        this.syncInputsWithState();
        this.bindEvents();
        this.setupCanvas();
        this.applySize();
        this.syncSizeButtonsUI();
        this.updateCardDisplay();
        this.applyPosition();
        this.startClockSync();
    }

    startClockSync() {
        if (this.clockIntervalId) {
            clearInterval(this.clockIntervalId);
        }
        if (typeof setInterval !== 'function') return;

        this.clockIntervalId = setInterval(() => {
            if (this.isDragging) return;
            const latestLabel = this.formatCurrentDateTime();
            if (latestLabel && latestLabel !== this.state.timestamp) {
                this.state.timestamp = latestLabel;
                if (this.dom.timestampDisplay) {
                    this.dom.timestampDisplay.textContent = latestLabel;
                }
            }
        }, 10000);
    }

    loadSavedState() {
        try {
            const saved = localStorage.getItem('signature_state_v2');
            if (!saved) return;

            const parsed = JSON.parse(saved);
            if (!parsed || typeof parsed !== 'object') return;

            if (typeof parsed.enabled === 'boolean') {
                this.state.enabled = parsed.enabled;
            }
            if (parsed.position && typeof parsed.position.left === 'number' && typeof parsed.position.top === 'number') {
                this.state.position = { left: parsed.position.left, top: parsed.position.top };
            }
            if (typeof parsed.preset === 'string' && parsed.preset) {
                this.state.preset = parsed.preset;
            }
            if (typeof parsed.size === 'string' && parsed.size) {
                this.state.size = parsed.size;
            }

            if (
                'signatureDataUrl' in parsed ||
                'personName' in parsed ||
                'personTitle' in parsed ||
                'apiOriginalSignature' in parsed ||
                'hasCustomUpdate' in parsed
            ) {
                this.persistState();
            }
        } catch (e) {
            console.warn('Could not load saved signature state:', e);
        }
    }

    persistState() {
        try {
            const persistedPreferences = {
                enabled: this.state.enabled,
                position: this.state.position,
                preset: this.state.preset,
                size: this.state.size
            };
            localStorage.setItem('signature_state_v2', JSON.stringify(persistedPreferences));
        } catch (e) {
            console.warn('Could not persist signature state:', e);
        }
    }

    cacheDomElements() {
        this.dom.card = document.getElementById('signatureCard');
        this.dom.handle = document.getElementById('signatureDragHandle');
        this.dom.titleDisplay = document.getElementById('sigPersonTitleDisplay');
        this.dom.nameDisplay = document.getElementById('sigPersonNameDisplay');
        this.dom.imgDisplay = document.getElementById('sigImgDisplay');
        this.dom.placeholderDisplay = document.getElementById('sigPlaceholderDisplay');
        this.dom.timestampDisplay = document.getElementById('sigTimestampDisplay');

        this.dom.chkEnable = document.getElementById('chkEnableSignature');
        this.dom.enableToggleLabel = document.getElementById('sigEnableToggleLabel');
        this.dom.panelTitle = document.getElementById('sigPanelTitle');
        this.dom.targetPageDropdown = document.getElementById('sigTargetPageDropdown');
        this.dom.targetPageBtn = document.getElementById('sigTargetPageBtn');
        this.dom.targetPageText = document.getElementById('sigTargetPageText');
        this.dom.targetPageMenu = document.getElementById('sigTargetPageMenu');
        this.dom.positionLabel = document.getElementById('sigPositionLabel');
        this.dom.infoNote = document.getElementById('sigInfoNote');

        this.dom.canvas = document.getElementById('signaturePadCanvas');
        this.dom.canvasHint = document.getElementById('canvasSignHint');
        this.dom.btnClear = document.getElementById('btnClearSignature');
        this.dom.btnSaveAsImg = document.getElementById('btnSaveSigAsImg');
        this.dom.btnUpload = document.getElementById('btnUploadSigImg');
        this.dom.fileInput = document.getElementById('sigFileInput');

        this.dom.overlayContainer = document.getElementById('signatureOverlayContainer');
    }

    syncInputsWithState() {
        if (this.dom.chkEnable) this.dom.chkEnable.checked = this.state.enabled;
        this.syncPresetButtonsUI(this.state.preset || 'bottom-left');
    }

    bindEvents() {
        if (this.dom.chkEnable) {
            this.dom.chkEnable.addEventListener('change', (e) => {
                this.state.enabled = e.target.checked;
                this.persistState();
                const container = document.getElementById('signatureControlsBody');
                if (container) {
                    container.style.opacity = this.state.enabled ? '1' : '0.5';
                    container.style.pointerEvents = this.state.enabled ? 'auto' : 'none';
                }
            });
        }

        if (this.dom.targetPageBtn && this.dom.targetPageDropdown) {
            this.dom.targetPageBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.dom.targetPageBtn.disabled) return;
                this.toggleTargetPageMenu();
            });

            document.addEventListener('click', (e) => {
                if (this.dom.targetPageDropdown && !this.dom.targetPageDropdown.contains(e.target)) {
                    this.closeTargetPageMenu();
                }
            });

            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    this.closeTargetPageMenu();
                }
            });
        }

        if (this.dom.btnClear) {
            this.dom.btnClear.addEventListener('click', () => this.clearSignature());
        }

        if (this.dom.btnSaveAsImg) {
            this.dom.btnSaveAsImg.addEventListener('click', () => this.saveSignatureAsImage());
        }

        if (this.dom.btnUpload && this.dom.fileInput) {
            this.dom.btnUpload.addEventListener('click', () => this.dom.fileInput.click());
            this.dom.fileInput.addEventListener('change', (e) => {
                const file = e.target.files && e.target.files[0];
                if (file) {
                    this.uploadSignatureFile(file);
                }
            });
        }

        document.querySelectorAll('[data-sig-size]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const size = e.currentTarget.getAttribute('data-sig-size');
                this.setSignatureSize(size);
            });
        });

        document.querySelectorAll('[data-sig-preset]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const preset = e.currentTarget.getAttribute('data-sig-preset');
                this.setPositionPreset(preset);
                this.syncPresetButtonsUI(preset);
            });
        });

        if (this.dom.card) {
            this.dom.card.addEventListener('mousedown', (e) => this.onDragStart(e));
            this.dom.card.addEventListener('touchstart', (e) => this.onDragStart(e), { passive: false });
        }
    }

    setupCanvas() {
        const canvas = this.dom.canvas;
        if (!canvas) return;

        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const w = rect.width || 310;
        const h = rect.height || 110;

        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);

        this.ctx = canvas.getContext('2d');
        this.ctx.scale(dpr, dpr);
        this.ctx.lineWidth = 2.4;
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';
        this.ctx.strokeStyle = '#0f172a';

        if (this.state.signatureDataUrl) {
            this.loadImageOntoCanvas(this.state.signatureDataUrl);
            if (this.dom.canvasHint) this.dom.canvasHint.style.display = 'none';
        }

        canvas.addEventListener('pointerdown', (e) => {
            this.isDrawing = true;
            try { canvas.setPointerCapture(e.pointerId); } catch {}
            const cRect = canvas.getBoundingClientRect();
            const x = e.clientX - cRect.left;
            const y = e.clientY - cRect.top;
            this.ctx.beginPath();
            this.ctx.moveTo(x, y);
            if (this.dom.canvasHint) {
                this.dom.canvasHint.style.display = 'none';
            }
        });

        canvas.addEventListener('pointermove', (e) => {
            if (!this.isDrawing) return;
            const cRect = canvas.getBoundingClientRect();
            const x = e.clientX - cRect.left;
            const y = e.clientY - cRect.top;
            this.ctx.lineTo(x, y);
            this.ctx.stroke();
        });

        const stopDrawing = (e) => {
            if (!this.isDrawing) return;
            this.isDrawing = false;
            try { canvas.releasePointerCapture(e.pointerId); } catch {}
            this.syncSignatureFromCanvas();
        };

        canvas.addEventListener('pointerup', stopDrawing);
        canvas.addEventListener('pointercancel', stopDrawing);
    }

    refreshTimestamp() {
        this.state.timestamp = this.formatCurrentDateTime();
    }

    isCanvasBlank() {
        const canvas = this.dom.canvas;
        if (!canvas || !this.ctx || !canvas.width || !canvas.height) return true;
        try {
            const pixelData = this.ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            for (let i = 3; i < pixelData.length; i += 4) {
                if (pixelData[i] !== 0) {
                    return false;
                }
            }
            return true;
        } catch {
            return false;
        }
    }

    hasValidSignature() {
        const sig = typeof this.state.signatureDataUrl === 'string'
            ? this.state.signatureDataUrl.trim()
            : '';
        if (!sig) return false;
        if (this.lastSignatureSource === 'canvas' && this.dom.canvas && this.ctx && this.isCanvasBlank()) {
            return false;
        }
        return true;
    }

    syncSignatureFromCanvas() {
        if (!this.dom.canvas) return;
        if (this.isCanvasBlank()) {
            this.state.signatureDataUrl = null;
            this.lastSignatureSource = null;
            this.clearCanvasVisual();
            this.updateCardDisplay();
            return;
        }
        this.state.signatureDataUrl = this.dom.canvas.toDataURL('image/png');
        this.lastSignatureSource = 'canvas';
        this.refreshTimestamp();
        this.updateCardDisplay();
        this.persistState();
    }

    clearCanvasVisual() {
        if (this.dom.canvas && this.ctx) {
            const rect = this.dom.canvas.getBoundingClientRect();
            this.ctx.clearRect(0, 0, rect.width || 310, rect.height || 110);
        }
        if (this.dom.canvasHint) {
            this.dom.canvasHint.style.display = 'block';
        }
        if (this.dom.fileInput) {
            this.dom.fileInput.value = '';
        }
    }

    clearSignature() {
        if (!this.dom.canvas || !this.ctx) return;
        this.clearCanvasVisual();
        this.state.signatureDataUrl = null;
        this.state.hasCustomUpdate = false;
        this.lastSignatureSource = null;
        this.updateCardDisplay();
    }

    resetSignerData() {
        this.state.personTitle = '';
        this.state.personName = '';
        this.state.signatureDataUrl = null;
        this.state.apiDocumentId = '';
        this.state.apiOriginalSignature = '';
        this.state.hasCustomUpdate = false;
        this.lastSavedSignatureUrl = null;
        this.lastSignatureSource = null;
        this.clearCanvasVisual();
        this.updateCardDisplay();
    }

    saveSignatureAsImage() {
        if (!this.state.signatureDataUrl) {
            if (typeof this.onEmptySaveImage === 'function') {
                this.onEmptySaveImage();
            }
            return false;
        }

        const a = document.createElement('a');
        a.href = this.state.signatureDataUrl;
        a.download = `signature_${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        if (typeof this.onSaveLocalImage === 'function') {
            this.onSaveLocalImage(this.state.signatureDataUrl);
        }
        return true;
    }

    uploadSignatureFile(file) {
        if (!file || !file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            const dataUrl = e.target.result;
            this.loadImageOntoCanvas(dataUrl);
            this.state.signatureDataUrl = dataUrl;
            this.lastSignatureSource = 'image';
            if (this.dom.canvasHint) this.dom.canvasHint.style.display = 'none';
            this.refreshTimestamp();
            this.updateCardDisplay();
            this.persistState();
        };
        reader.readAsDataURL(file);
    }

    loadImageOntoCanvas(dataUrl) {
        if (!this.ctx || !this.dom.canvas) return;
        const img = new Image();
        img.onload = () => {
            const rect = this.dom.canvas.getBoundingClientRect();
            const w = rect.width || 310;
            const h = rect.height || 110;
            this.ctx.clearRect(0, 0, w, h);

            const scale = Math.min(w / img.width, h / img.height, 1);
            const drawW = img.width * scale;
            const drawH = img.height * scale;
            const drawX = (w - drawW) / 2;
            const drawY = (h - drawH) / 2;
            this.ctx.drawImage(img, drawX, drawY, drawW, drawH);
        };
        img.src = dataUrl;
    }

    async applyApiSignerData(signer, documentKey = '') {
        if (!signer) {
            this.resetSignerData();
            return { restoredLocalUpdate: false };
        }

        const normalizedKey = documentKey || '';
        const rawIncomingSig = signer.signatureImageBase64 ?? signer.signatureImage ?? '';
        const incomingSigBase64 = typeof rawIncomingSig === 'string' ? rawIncomingSig.trim() : '';

        this.state.personTitle = typeof signer.jobTitle === 'string' ? signer.jobTitle : '';
        this.state.personName = typeof signer.fullName === 'string' ? signer.fullName : '';
        this.state.apiDocumentId = normalizedKey;
        this.state.apiOriginalSignature = incomingSigBase64;
        this.state.hasCustomUpdate = false;

        this.refreshTimestamp();

        if (incomingSigBase64) {
            const normalizedDataUrl = /^data:/i.test(incomingSigBase64)
                ? incomingSigBase64
                : `data:image/png;base64,${incomingSigBase64}`;

            this.state.signatureDataUrl = normalizedDataUrl;
            this.lastSavedSignatureUrl = normalizedDataUrl;
            this.lastSignatureSource = 'image';
            this.loadImageOntoCanvas(normalizedDataUrl);
            if (this.dom.canvasHint) {
                this.dom.canvasHint.style.display = 'none';
            }
        } else {
            this.state.signatureDataUrl = null;
            this.lastSavedSignatureUrl = null;
            this.lastSignatureSource = null;
            this.clearCanvasVisual();
        }

        this.updateCardDisplay();
        return { restoredLocalUpdate: false };
    }

    getBaselineSigner() {
        return {
            fullName: this.state.personName || '',
            jobTitle: this.state.personTitle || '',
            signatureImage: this.lastSavedSignatureUrl
        };
    }

    markSignatureSaved(savedSigner) {
        if (!savedSigner) return;
        const resolvedSig = savedSigner.signatureImageBase64 || savedSigner.signatureImage || this.state.signatureDataUrl;
        this.lastSavedSignatureUrl = resolvedSig;
        this.state.signatureDataUrl = resolvedSig;
        this.state.hasCustomUpdate = true;
        this.updateCardDisplay();
    }

    updateCardDisplay() {
        if (this.dom.titleDisplay) {
            this.dom.titleDisplay.textContent = this.state.personTitle || '—';
        }
        if (this.dom.nameDisplay) {
            this.dom.nameDisplay.textContent = this.state.personName || '—';
        }
        if (this.dom.timestampDisplay) {
            this.dom.timestampDisplay.textContent = this.state.timestamp || '—';
        }

        if (this.dom.imgDisplay && this.dom.placeholderDisplay) {
            if (this.state.signatureDataUrl) {
                this.dom.imgDisplay.src = this.state.signatureDataUrl;
                this.dom.imgDisplay.style.display = 'block';
                this.dom.placeholderDisplay.style.display = 'none';
            } else {
                this.dom.imgDisplay.src = '';
                this.dom.imgDisplay.style.display = 'none';
                this.dom.placeholderDisplay.style.display = 'block';
            }
        }

        this.persistState();
    }

    formatCurrentDateTime() {
        return getCurrentDateTimeLabel();
    }

    applyPosition() {
        if (!this.dom.card) return;
        this.dom.card.style.left = `${this.state.position.left}px`;
        this.dom.card.style.top = `${this.state.position.top}px`;
        this.dom.card.style.bottom = 'auto';
        this.dom.card.style.height = 'auto';
    }

    setSignatureSize(size) {
        this.state.size = size || 'compact';
        this.applySize();
        this.syncSizeButtonsUI();
        this.persistState();
    }

    applySize() {
        if (!this.dom.card) return;
        this.dom.card.classList.remove('size-mini', 'size-compact', 'size-standard');
        if (this.state.size && this.state.size !== 'compact') {
            this.dom.card.classList.add('size-' + this.state.size);
        }
        this.cachedCardWidth = this.dom.card.offsetWidth || (this.state.size === 'mini' ? 175 : this.state.size === 'standard' ? 230 : 200);
        this.cachedCardHeight = this.dom.card.offsetHeight || (this.state.size === 'mini' ? 95 : this.state.size === 'standard' ? 130 : 110);
    }

    syncSizeButtonsUI() {
        const currentSize = this.state.size || 'compact';
        document.querySelectorAll('[data-sig-size]').forEach(b => {
            if (b.getAttribute('data-sig-size') === currentSize) {
                b.classList.add('active');
            } else {
                b.classList.remove('active');
            }
        });
    }

    syncPresetButtonsUI(preset) {
        document.querySelectorAll('[data-sig-preset]').forEach(b => {
            if (b.getAttribute('data-sig-preset') === preset) {
                b.classList.add('active');
            } else {
                b.classList.remove('active');
            }
        });
    }

    setPositionPreset(preset) {
        if (!this.dom.card || !this.dom.overlayContainer) return;
        const containerW = this.dom.overlayContainer.clientWidth || 600;
        const containerH = this.dom.overlayContainer.clientHeight || 800;
        const cardW = this.dom.card.offsetWidth || (this.state.size === 'mini' ? 175 : this.state.size === 'standard' ? 230 : 200);
        const cardH = this.dom.card.offsetHeight || (this.state.size === 'mini' ? 95 : this.state.size === 'standard' ? 130 : 110);
        const pad = 25;

        switch (preset) {
            case 'bottom-left':
                this.state.position = { left: pad, top: Math.max(0, containerH - cardH - pad) };
                break;
            case 'bottom-center':
                this.state.position = {
                    left: Math.max(0, Math.floor((containerW - cardW) / 2)),
                    top: Math.max(0, containerH - cardH - pad)
                };
                break;
            case 'bottom-right':
                this.state.position = {
                    left: Math.max(0, containerW - cardW - pad),
                    top: Math.max(0, containerH - cardH - pad)
                };
                break;
            default:
                this.state.position = { left: pad, top: Math.max(0, containerH - cardH - pad) };
        }
        this.state.preset = preset;
        this.applyPosition();
        this.persistState();
    }

    onDragStart(e) {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return;

        let clientX;
        let clientY;
        if (e.type === 'touchstart') {
            const touch = e.touches[0];
            clientX = touch.clientX;
            clientY = touch.clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }

        const rect = this.dom.card.getBoundingClientRect();
        this.dragOffset.x = clientX - rect.left;
        this.dragOffset.y = clientY - rect.top;

        if (this.dom.overlayContainer) {
            this.cachedContainerRect = this.dom.overlayContainer.getBoundingClientRect();
        }
        this.cachedCardWidth = this.dom.card.offsetWidth || (this.state.size === 'mini' ? 175 : this.state.size === 'standard' ? 230 : 200);
        this.cachedCardHeight = this.dom.card.offsetHeight || (this.state.size === 'mini' ? 95 : this.state.size === 'standard' ? 130 : 110);

        this.isDragging = true;
        this.dom.card.classList.add('is-dragging');

        window.addEventListener('mousemove', this.onDragMove);
        window.addEventListener('mouseup', this.onDragEnd);
        window.addEventListener('touchmove', this.onDragMove, { passive: false });
        window.addEventListener('touchend', this.onDragEnd);
    }

    onDragMove(e) {
        if (!this.isDragging || !this.cachedContainerRect) return;
        if (e.cancelable) e.preventDefault();

        const clientX = e.type.startsWith('touch') ? e.touches[0].clientX : e.clientX;
        const clientY = e.type.startsWith('touch') ? e.touches[0].clientY : e.clientY;

        let left = clientX - this.cachedContainerRect.left - this.dragOffset.x;
        let top = clientY - this.cachedContainerRect.top - this.dragOffset.y;

        const maxLeft = Math.max(0, this.cachedContainerRect.width - this.cachedCardWidth);
        const maxTop = Math.max(0, this.cachedContainerRect.height - this.cachedCardHeight);

        left = Math.max(0, Math.min(left, maxLeft));
        top = Math.max(0, Math.min(top, maxTop));

        this.state.position = { left: Math.round(left), top: Math.round(top) };
        this.applyPosition();
    }

    onDragEnd() {
        this.isDragging = false;
        this.cachedContainerRect = null;
        if (this.dom.card) {
            this.dom.card.classList.remove('is-dragging');
        }
        window.removeEventListener('mousemove', this.onDragMove);
        window.removeEventListener('mouseup', this.onDragEnd);
        window.removeEventListener('touchmove', this.onDragMove);
        window.removeEventListener('touchend', this.onDragEnd);
        this.state.preset = null;
        this.syncPresetButtonsUI(null);
        this.persistState();
    }

    setDocumentPageCount(totalPages) {
        const normalizedTotal = Math.max(0, parseInt(totalPages, 10) || 0);
        this.state.totalPages = normalizedTotal;

        if (this.state.targetPage !== 'last') {
            const parsedPage = parseInt(this.state.targetPage, 10);
            if (!parsedPage || parsedPage < 1 || parsedPage >= normalizedTotal) {
                this.state.targetPage = 'last';
            }
        }

        this.renderTargetPageOptions();
        this.updateTargetPageLabels();
    }

    resetPageSelection() {
        this.state.totalPages = 0;
        this.state.targetPage = 'last';
        this.closeTargetPageMenu();
        this.renderTargetPageOptions();
        this.updateTargetPageLabels();
    }

    toggleTargetPageMenu(forceOpen) {
        if (!this.dom.targetPageDropdown || !this.dom.targetPageBtn) return;
        const willOpen = typeof forceOpen === 'boolean'
            ? forceOpen
            : !this.dom.targetPageDropdown.classList.contains('is-open');
        this.dom.targetPageDropdown.classList.toggle('is-open', willOpen);
        this.dom.targetPageBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }

    closeTargetPageMenu() {
        this.toggleTargetPageMenu(false);
    }

    setTargetPage(value, notify = false) {
        const total = this.state.totalPages || 0;
        let nextTarget = 'last';

        if (value !== 'last') {
            const parsed = parseInt(value, 10);
            if (parsed >= 1 && (total === 0 || parsed < total)) {
                nextTarget = String(parsed);
            }
        }

        this.state.targetPage = nextTarget;
        this.syncTargetPageDropdownUI();
        this.updateTargetPageLabels();
        this.closeTargetPageMenu();

        if (notify && typeof this.onTargetPageChanged === 'function') {
            this.onTargetPageChanged({
                targetPage: nextTarget,
                isLastPage: this.isLastPageSelected(),
                pageNumber: this.getTargetPageNumber(total),
                pageIndex: this.getTargetPageIndex(total)
            });
        }
    }

    isLastPageSelected() {
        return this.state.targetPage === 'last';
    }

    getTargetPageNumber(totalPages = this.state.totalPages) {
        const total = Math.max(0, parseInt(totalPages, 10) || 0);
        if (total === 0) return 1;
        if (this.state.targetPage === 'last') return total;

        const parsed = parseInt(this.state.targetPage, 10);
        if (!parsed || parsed < 1 || parsed > total) {
            return total;
        }
        return parsed;
    }

    getTargetPageIndex(totalPages = this.state.totalPages) {
        const total = Math.max(0, parseInt(totalPages, 10) || 0);
        if (total === 0) return -1;
        return this.getTargetPageNumber(total) - 1;
    }

    getTargetPageOptionLabel(value, total = this.state.totalPages) {
        if (value === 'last' || (total > 0 && parseInt(value, 10) === total)) {
            return total > 0 ? `صفحة ${total} (الأخيرة)` : 'الصفحة الأخيرة';
        }
        return `صفحة ${value}`;
    }

    createTargetPageOptionItem(value, label) {
        const li = document.createElement('li');
        li.setAttribute('role', 'none');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sig-dropdown-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('data-page-value', value);

        const textSpan = document.createElement('span');
        textSpan.textContent = label;

        const checkSpan = document.createElement('span');
        checkSpan.className = 'sig-dropdown-option-check';
        checkSpan.setAttribute('aria-hidden', 'true');

        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('width', '13');
        svg.setAttribute('height', '13');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.5');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');

        const polyline = document.createElementNS(svgNS, 'polyline');
        polyline.setAttribute('points', '20 6 9 17 4 12');
        svg.appendChild(polyline);
        checkSpan.appendChild(svg);

        btn.append(textSpan, checkSpan);
        btn.addEventListener('click', () => {
            this.setTargetPage(value, true);
        });

        li.appendChild(btn);
        return li;
    }

    syncTargetPageDropdownUI() {
        const total = this.state.totalPages || 0;
        if (this.dom.targetPageText) {
            this.dom.targetPageText.textContent = this.getTargetPageOptionLabel(this.state.targetPage, total);
        }
        if (this.dom.targetPageBtn) {
            this.dom.targetPageBtn.disabled = total <= 0;
        }
        if (this.dom.targetPageMenu) {
            this.dom.targetPageMenu.querySelectorAll('.sig-dropdown-option').forEach(optBtn => {
                const isSelected = optBtn.getAttribute('data-page-value') === this.state.targetPage;
                optBtn.classList.toggle('is-selected', isSelected);
                optBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });
        }
    }

    renderTargetPageOptions() {
        const menu = this.dom.targetPageMenu;
        const total = this.state.totalPages || 0;

        if (menu) {
            menu.innerHTML = '';

            if (total <= 0) {
                menu.appendChild(
                    this.createTargetPageOptionItem('last', this.getTargetPageOptionLabel('last', 0))
                );
            } else {
                for (let pageNum = 1; pageNum < total; pageNum++) {
                    const val = String(pageNum);
                    menu.appendChild(
                        this.createTargetPageOptionItem(val, this.getTargetPageOptionLabel(val, total))
                    );
                }
                menu.appendChild(
                    this.createTargetPageOptionItem('last', this.getTargetPageOptionLabel('last', total))
                );
            }
        }

        this.syncTargetPageDropdownUI();
    }

    updateTargetPageLabels() {
        const total = this.state.totalPages || 0;
        const isLast = this.isLastPageSelected();
        const pageNum = this.getTargetPageNumber(total);
        const pagePhrase = isLast ? 'آخر صفحة' : `صفحة ${pageNum}`;
        const pageInfoPhrase = isLast ? 'الصفحة الأخيرة' : `صفحة ${pageNum}`;

        if (this.dom.panelTitle) {
            this.dom.panelTitle.textContent = `التوقيع الإلكتروني (${pagePhrase})`;
        }
        if (this.dom.enableToggleLabel) {
            this.dom.enableToggleLabel.title = `تفعيل / تعطيل التوقيع الإلكتروني في ${pagePhrase}`;
        }
        if (this.dom.positionLabel) {
            this.dom.positionLabel.textContent = `موضع التوقيع في ${pagePhrase}:`;
        }
        if (this.dom.infoNote) {
            this.dom.infoNote.textContent = `💡 يمكنك سحب بطاقة التوقيع بحرية بالماوس لضبط موضعها بدقة داخل ${pageInfoPhrase}.`;
        }
    }

    updatePageVisibility(currentPage, totalPages) {
        if (!this.dom.card) {
            this.dom.card = document.getElementById('signatureCard');
        }
        if (!this.dom.card) return;

        const targetPageNum = this.getTargetPageNumber(totalPages);
        const isTargetPage = (totalPages > 0 && currentPage === targetPageNum);
        if (this.state.enabled && isTargetPage) {
            this.dom.card.style.display = 'block';
            if (this.dom.overlayContainer && this.dom.overlayContainer.clientHeight > 0) {
                if (this.state.preset) {
                    this.setPositionPreset(this.state.preset);
                } else {
                    const maxLeft = Math.max(0, this.dom.overlayContainer.clientWidth - (this.dom.card.offsetWidth || 200));
                    const maxTop = Math.max(0, this.dom.overlayContainer.clientHeight - (this.dom.card.offsetHeight || 110));
                    this.state.position.left = Math.max(0, Math.min(this.state.position.left, maxLeft));
                    this.state.position.top = Math.max(0, Math.min(this.state.position.top, maxTop));
                    this.applyPosition();
                }
            }
        } else {
            this.dom.card.style.display = 'none';
        }
    }

    getSignatureElement() {
        return this.dom.card;
    }

    isEnabled() {
        return Boolean(this.state.enabled && this.dom.card);
    }
}

