import { getCurrentDateTimeLabel } from './signatureTimeUtils.js?v=20261206_v1';
import { TargetPageDropdown } from './targetPageDropdown.js?v=20261215_v28';
import {
    OverlayDragController,
    computeOverlayPresetPosition,
    syncActiveButtonGroup
} from './overlayDragHelper.js?v=20261215_v28';

export class SignatureManager {
    constructor() {
        this.state = {
            enabled: true,
            personTitle: '',
            personName: '',
            timestamp: '',
            signatureDataUrl: null,
            position: { left: 25, top: 650 },
            preset: 'bottom-left',
            size: 'compact',
            targetPage: '1',
            totalPages: 0
        };
        this.lastSignatureSource = null;
        this.signOptionMode = 'Sign';
        this.pageDropdown = null;
        this.onSaveLocalImage = null;
        this.onEmptySaveImage = null;
        this.onTargetPageChanged = null;

        this.dom = {
            card: null,
            titleDisplay: null,
            nameDisplay: null,
            imgDisplay: null,
            placeholderDisplay: null,
            timestampDisplay: null,
            chkEnable: null,
            enableToggleLabel: null,
            panelTitle: null,
            targetPageDropdown: null,
            targetPageBtn: null,
            targetPageText: null,
            targetPageMenu: null,
            targetPageLabel: null,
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
        this.dragController = null;
        this.clockIntervalId = null;
    }

    init() {
        this.loadSavedState();
        this.cacheDomElements();
        this.refreshTimestamp();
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
            if (this.dragController && this.dragController.isDragging) return;
            const latestLabel = getCurrentDateTimeLabel();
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
        this.dom.targetPageLabel = document.getElementById('sigTargetPageLabel');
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

        this.pageDropdown = new TargetPageDropdown({
            dropdownEl: this.dom.targetPageDropdown,
            buttonEl: this.dom.targetPageBtn,
            textEl: this.dom.targetPageText,
            menuEl: this.dom.targetPageMenu,
            onChange: (targetInfo) => {
                this.state.targetPage = targetInfo.targetPage;
                this.updateTargetPageLabels();
                if (typeof this.onTargetPageChanged === 'function') {
                    this.onTargetPageChanged(targetInfo);
                }
            }
        });
        this.pageDropdown.init();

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
                this.persistState();
            }
        });
        this.dragController.attach();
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
        this.state.timestamp = getCurrentDateTimeLabel();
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
        this.lastSignatureSource = null;
        this.updateCardDisplay();
    }

    resetSignerData() {
        this.state.personTitle = '';
        this.state.personName = '';
        this.state.signatureDataUrl = null;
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

    async applyApiSignerData(signer) {
        if (!signer) {
            this.resetSignerData();
            return;
        }

        const rawIncomingSig = signer.signatureImageBase64 ?? signer.signatureImage ?? '';
        const incomingSigBase64 = typeof rawIncomingSig === 'string' ? rawIncomingSig.trim() : '';

        this.state.personTitle = typeof signer.jobTitle === 'string' ? signer.jobTitle : '';
        this.state.personName = typeof signer.fullName === 'string' ? signer.fullName : '';

        this.refreshTimestamp();

        if (incomingSigBase64) {
            const normalizedDataUrl = /^data:/i.test(incomingSigBase64)
                ? incomingSigBase64
                : `data:image/png;base64,${incomingSigBase64}`;

            this.state.signatureDataUrl = normalizedDataUrl;
            this.lastSignatureSource = 'image';
            this.loadImageOntoCanvas(normalizedDataUrl);
            if (this.dom.canvasHint) {
                this.dom.canvasHint.style.display = 'none';
            }
        } else {
            this.state.signatureDataUrl = null;
            this.lastSignatureSource = null;
            this.clearCanvasVisual();
        }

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
        if (this.state.preset && this.dom.overlayContainer && this.dom.overlayContainer.clientHeight > 0) {
            this.setPositionPreset(this.state.preset);
        }
        this.persistState();
    }

    applySize() {
        if (!this.dom.card) return;
        this.dom.card.classList.remove('size-mini', 'size-compact', 'size-standard');
        if (this.state.size && this.state.size !== 'compact') {
            this.dom.card.classList.add('size-' + this.state.size);
        }
    }

    getCardDimensions() {
        return {
            width: this.dom.card?.offsetWidth || (this.state.size === 'mini' ? 175 : this.state.size === 'standard' ? 230 : 200),
            height: this.dom.card?.offsetHeight || (this.state.size === 'mini' ? 94 : this.state.size === 'standard' ? 128 : 110)
        };
    }

    syncSizeButtonsUI() {
        syncActiveButtonGroup('[data-sig-size]', 'data-sig-size', this.state.size || 'compact');
    }

    syncPresetButtonsUI(preset) {
        syncActiveButtonGroup('[data-sig-preset]', 'data-sig-preset', preset);
    }

    setPositionPreset(preset) {
        if (!this.dom.card || !this.dom.overlayContainer) return;
        const containerW = this.dom.overlayContainer.clientWidth || 600;
        const containerH = this.dom.overlayContainer.clientHeight || 800;
        const { width: cardW, height: cardH } = this.getCardDimensions();
        this.state.position = computeOverlayPresetPosition(preset, containerW, containerH, cardW, cardH, 'bottom-left');
        this.state.preset = preset || 'bottom-left';
        this.applyPosition();
        this.persistState();
    }

    setDocumentPageCount(totalPages) {
        const normalizedTotal = Math.max(0, parseInt(totalPages, 10) || 0);
        this.state.totalPages = normalizedTotal;
        if (this.pageDropdown) {
            this.pageDropdown.setDocumentPageCount(normalizedTotal);
            this.state.targetPage = this.pageDropdown.targetPage;
        }
        this.updateTargetPageLabels();
    }

    resetPageSelection() {
        this.state.totalPages = 0;
        this.state.targetPage = '1';
        if (this.pageDropdown) {
            this.pageDropdown.reset();
        }
        this.updateTargetPageLabels();
    }

    getTargetPageNumber(totalPages = this.state.totalPages) {
        return this.pageDropdown ? this.pageDropdown.getTargetPageNumber(totalPages) : 1;
    }

    getTargetPageIndex(totalPages = this.state.totalPages) {
        return this.pageDropdown ? this.pageDropdown.getTargetPageIndex(totalPages) : -1;
    }

    setSignOptionMode(mode) {
        this.signOptionMode = mode || 'Sign';
        this.updateTargetPageLabels();
    }

    updateTargetPageLabels(overrideShortLabel = null, overridePanelLabel = null) {
        const total = this.state.totalPages || 0;
        const shortPageLabel = overrideShortLabel || (this.pageDropdown ? this.pageDropdown.getShortPageLabel() : 'صفحة 1');
        const panelPageLabel = overridePanelLabel || (this.pageDropdown ? this.pageDropdown.getPanelPageLabel() : shortPageLabel);
        const sigShortLabel = this.pageDropdown ? this.pageDropdown.getShortPageLabel() : 'صفحة 1';

        let panelPrefix = 'التوقيع الإلكتروني';
        let infoText = `💡 يمكنك سحب بطاقة التوقيع بحرية بالماوس لضبط موضعها بدقة داخل ${sigShortLabel}.`;

        if (this.signOptionMode === 'Stamp') {
            panelPrefix = 'الختم الإلكتروني';
            infoText = `💡 يمكنك سحب الختم الإلكتروني بحرية بالماوس لضبط موضعه بدقة داخل ${shortPageLabel}.`;
        } else if (this.signOptionMode === 'SignandStamp') {
            panelPrefix = 'التوقيع والختم الإلكتروني';
            infoText = `💡 يمكنك سحب بطاقة التوقيع والختم بحرية بالماوس لضبط موضعهما بدقة داخل الصفحة المختارة.`;
        }

        if (this.dom.panelTitle) {
            this.dom.panelTitle.textContent = (this.signOptionMode === 'SignandStamp' && total > 0 && !overridePanelLabel)
                ? `${panelPrefix} (${total} صفحات)`
                : `${panelPrefix} (${panelPageLabel})`;
        }
        if (this.dom.targetPageLabel) {
            this.dom.targetPageLabel.textContent = 'صفحة التوقيع:';
        }
        if (this.dom.enableToggleLabel) {
            this.dom.enableToggleLabel.title = `تفعيل / تعطيل ${panelPrefix}`;
        }
        if (this.dom.positionLabel) {
            this.dom.positionLabel.textContent = `موضع التوقيع في ${sigShortLabel}:`;
        }
        if (this.dom.infoNote) {
            this.dom.infoNote.textContent = infoText;
        }
    }

    updatePageVisibility(currentPage, totalPages) {
        if (!this.dom.card) {
            this.dom.card = document.getElementById('signatureCard');
        }
        if (!this.dom.card) return;

        const targetPageNum = this.getTargetPageNumber(totalPages);
        const isTargetPage = (totalPages > 0 && currentPage === targetPageNum);
        const isHiddenByMode = this.signOptionMode === 'Stamp';
        if (this.state.enabled && isTargetPage && !isHiddenByMode) {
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

