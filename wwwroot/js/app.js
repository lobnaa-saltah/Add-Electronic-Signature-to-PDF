import { PdfViewer } from './pdfViewer.js?v=20261204_v16';
import { SignatureManager } from './signatureManager.js?v=20261204_v16';
import { PdfExporter } from './pdfExporter.js?v=20261204_v16';
import { DocumentStorage } from './documentStorage.js?v=20261204_v16';
import {
    loadInitialSignaturePayload,
    resolveFetchUrl,
    blobToDataUrl
} from './signatureApi.js?v=20261204_v16';
import { saveUpdatedSignature } from './saveSignatureImageApi.js?v=20261204_v16';
import { checkSignatureUpdateStatus } from './signatureChangeDetector.js?v=20261204_v16';
import { OtpModalController } from './otpModal.js?v=20261204_v16';
import {
    SAVE_SIGNED_PDF_ENDPOINT,
    saveSignedPdfDocument
} from './saveSignedPdfApi.js?v=20261204_v16';

class App {
    constructor() {
        this.viewer = new PdfViewer();
        this.signatureManager = new SignatureManager();
        this.otpModal = new OtpModalController({
            onNotify: (msg, type) => this.showToast(msg, type),
            setButtonLoading: (btn, loading, text) => this.setButtonLoading(btn, loading, text)
        });
        this.documentId = '';
        this.autoSaveTimer = null;
        this.isOtpVerified = false;

        this.dom = {
            dropZone: null,
            canvasArea: null,
            pdfPageImage: null,
            overlayContainer: null,
            pageContainer: null,
            mainWorkspace: null,
            btnPrevPage: null,
            btnNextPage: null,
            pageIndicator: null,
            btnZoomIn: null,
            btnZoomOut: null,
            btnResetZoom: null,
            btnPrint: null,
            btnDownloadPdf: null,
            printOnlyContainer: null,
            sigSyncStatusPill: null,
            sigSyncStatusText: null,
            feedbackToast: null,
            feedbackMessage: null
        };

        this.toastTimeout = null;
    }

    async init() {
        this.cacheDom();
        this.viewer.attach({
            pageImage: this.dom.pdfPageImage,
            overlayContainer: this.dom.overlayContainer,
            pageContainer: this.dom.pageContainer
        });

        this.signatureManager.init();
        this.signatureManager.onSignatureChange = (newSigDataUrl) => this.handleSignatureChanged(newSigDataUrl);
        this.otpModal.init({ getDocumentId: () => this.documentId });
        this.bindEvents();

        const loadedFromApi = await this.loadFromSignatureApi();
        if (!loadedFromApi) {
            const restored = await this.restoreSessionDocument();
            if (!restored) {
                this.showEmptyState();
                await this.checkUrlForPdf();
            }
        }
    }

    async loadFromSignatureApi() {
        try {
            this.showToast('جارِ تحميل المستند وبيانات التوقيع...', 'info');
            const payload = await loadInitialSignaturePayload();
            this.documentId = payload.documentId || '';

            if (payload.signer) {
                const applyResult = await this.signatureManager.applyApiSignerData(payload.signer, this.documentId);
                if (applyResult?.restoredLocalUpdate) {
                    const savedTimeTag = this.signatureManager.state.timestamp
                        ? `(${this.signatureManager.state.timestamp})`
                        : '';
                    this.updateSignatureSyncUI('updated', 'تم تحديث التوقيع وحفظه تلقائياً في الـ API', savedTimeTag);
                } else if (this.signatureManager.state.signatureDataUrl) {
                    this.updateSignatureSyncUI('idle', 'التوقيع الأصلي من الـ API (لم يتم تعديله بعد)');
                } else {
                    this.updateSignatureSyncUI('warning', 'لم يتم إرفاق توقيع بعد');
                }
            }

            if (payload.pdfUrl) {
                const fetchUrl = resolveFetchUrl(payload.pdfUrl);
                const pdfRes = await fetch(fetchUrl);
                if (!pdfRes.ok) {
                    let errMsg = `فشل تحميل ملف الـ PDF (HTTP ${pdfRes.status})`;
                    try {
                        const errJson = await pdfRes.json();
                        if (errJson.errorMessage) errMsg = errJson.errorMessage;
                    } catch {
                    }
                    throw new Error(errMsg);
                }

                const pdfBlob = await pdfRes.blob();
                const fileName = this.extractPdfFileName(payload.pdfUrl, payload.documentId);
                const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
                await this.loadPdfFile(pdfFile, false);
                return true;
            }
        } catch (err) {
            console.error('Failed to load initial signature API payload:', err);
            this.showToast(`تعذر تحميل البيانات من الـ API: ${err.message}`, 'error');
        }
        return false;
    }

    extractPdfFileName(pdfUrl, documentId) {
        if (documentId) {
            return `${documentId}.pdf`;
        }
        try {
            const parsed = new URL(pdfUrl, window.location.origin);
            const lastSeg = parsed.pathname.split('/').filter(Boolean).pop();
            if (lastSeg && lastSeg.toLowerCase().endsWith('.pdf')) {
                return lastSeg;
            }
        } catch {
        }
        return 'document.pdf';
    }

    async restoreSessionDocument() {
        try {
            const saved = await DocumentStorage.getCurrentDoc();
            if (saved && saved.file) {
                await this.loadPdfFile(saved.file, false, saved.meta, true);
                return true;
            }
        } catch (e) {
            console.warn('Could not restore document from storage:', e);
        }
        return false;
    }

    cacheDom() {
        this.dom.dropZone = document.getElementById('pdfDropZone');
        this.dom.canvasArea = document.getElementById('canvasArea');
        this.dom.pdfPageImage = document.getElementById('pdfPageImage');
        this.dom.overlayContainer = document.getElementById('signatureOverlayContainer');
        this.dom.pageContainer = document.getElementById('pdfPageContainer');
        this.dom.mainWorkspace = document.getElementById('mainWorkspace');

        this.dom.btnPrevPage = document.getElementById('btnPrevPage');
        this.dom.btnNextPage = document.getElementById('btnNextPage');
        this.dom.pageIndicator = document.getElementById('pageIndicator');
        this.dom.btnZoomIn = document.getElementById('btnZoomIn');
        this.dom.btnZoomOut = document.getElementById('btnZoomOut');
        this.dom.btnResetZoom = document.getElementById('btnResetZoom');
        this.dom.btnPrint = document.getElementById('btnPrintDocument');
        this.dom.btnDownloadPdf = document.getElementById('btnDownloadPdf');
        this.dom.printOnlyContainer = document.getElementById('printOnlyContainer');
        this.dom.sigSyncStatusPill = document.getElementById('sigSyncStatusPill');
        this.dom.sigSyncStatusText = document.getElementById('sigSyncStatusText');

        this.dom.feedbackToast = document.getElementById('feedbackToast');
        this.dom.feedbackMessage = document.getElementById('feedbackToastMsg');
    }

    bindEvents() {
        const chkEnableSig = document.getElementById('chkEnableSignature');
        if (chkEnableSig) {
            chkEnableSig.addEventListener('change', () => {
                this.signatureManager.updatePageVisibility(
                    this.viewer.getCurrentPageNumber(),
                    this.viewer.pages ? this.viewer.pages.length : 0
                );
            });
        }

        const dropTargets = [this.dom.dropZone, this.dom.mainWorkspace].filter(Boolean);
        dropTargets.forEach(target => {
            target.addEventListener('dragover', (e) => this.handleDragOver(e));
            target.addEventListener('dragleave', (e) => this.handleDragLeave(e));
            target.addEventListener('drop', (e) => this.handleFileDrop(e));
        });

        if (this.dom.btnPrevPage) {
            this.dom.btnPrevPage.addEventListener('click', () => this.handlePrevPageClick());
        }
        if (this.dom.btnNextPage) {
            this.dom.btnNextPage.addEventListener('click', () => this.handleNextPageClick());
        }

        if (this.dom.btnZoomIn) {
            this.dom.btnZoomIn.addEventListener('click', () => this.handleZoomInClick());
        }
        if (this.dom.btnZoomOut) {
            this.dom.btnZoomOut.addEventListener('click', () => this.handleZoomOutClick());
        }
        if (this.dom.btnResetZoom) {
            this.dom.btnResetZoom.addEventListener('click', () => this.handleResetZoomClick());
        }

        if (this.dom.btnPrint) {
            this.dom.btnPrint.addEventListener('click', () => this.handlePrintClick());
        }

        if (this.dom.btnDownloadPdf) {
            this.dom.btnDownloadPdf.addEventListener('click', () => this.handleExportPdf());
        }

        window.addEventListener('beforeprint', () => {
            if (this.viewer.isLoaded()) {
                this.preparePrintPages();
            }
        });

        this.viewer.onDocumentLoaded = (info) => this.handleViewerDocumentLoaded(info);
        this.viewer.onPageChanged = (state) => this.handleViewerPageChanged(state);
    }

    handleDragOver(event) {
        event.preventDefault();
        event.stopPropagation();
        if (this.dom.dropZone) {
            this.dom.dropZone.classList.add('drag-active');
        }
    }

    handleDragLeave(event) {
        event.preventDefault();
        event.stopPropagation();
        if (this.dom.dropZone) {
            this.dom.dropZone.classList.remove('drag-active');
        }
    }

    handleFileDrop(event) {
        event.preventDefault();
        event.stopPropagation();
        if (this.dom.dropZone) {
            this.dom.dropZone.classList.remove('drag-active');
        }
        if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length > 0) {
            this.loadPdfFile(event.dataTransfer.files[0]);
        }
    }

    async handlePrevPageClick() {
        await this.viewer.prevPage();
    }

    async handleNextPageClick() {
        await this.viewer.nextPage();
    }

    async handleZoomInClick() {
        await this.viewer.zoomIn();
    }

    async handleZoomOutClick() {
        await this.viewer.zoomOut();
    }

    async handleResetZoomClick() {
        await this.viewer.resetZoom();
    }

    handlePrintClick() {
        if (!this.viewer.isLoaded()) {
            this.showToast('يرجى استيراد ملف PDF أولاً قبل الطباعة', 'warning');
            return;
        }

        try {
            const prepared = this.preparePrintPages();
            if (!prepared) {
                this.showToast('فشل في تجهيز صفحات الطباعة', 'error');
                return;
            }

            const originalTitle = document.title;
            document.title = ' ';

            setTimeout(() => {
                window.print();
                setTimeout(() => {
                    document.title = originalTitle;
                }, 500);
            }, 120);
        } catch (err) {
            console.error('Error during printing:', err);
            this.showToast('حدث خطأ أثناء تجهيز الطباعة: ' + err.message, 'error');
        }
    }

    handleViewerDocumentLoaded(info) {
        this.updatePaginationUI(1, info.totalPages);
        this.signatureManager.updatePageVisibility(1, info.totalPages);
        this.showLoadedState();

        if (info.totalPages > 1) {
            // Jump directly to last page where electronic signature applies
            setTimeout(() => {
                this.viewer.goToPage(info.totalPages);
                this.showToast(`تم تحميل المستند والانتقال لآخر صفحة (${info.totalPages}) لإضافة التوقيع الإلكتروني`, 'success');
            }, 50);
        } else {
            this.showToast('تم تحميل المستند العربي بدقة عالية 100%', 'success');
        }
    }

    handleViewerPageChanged(state) {
        this.updatePaginationUI(state.currentPage, state.totalPages);
        if (this.signatureManager && typeof this.signatureManager.updatePageVisibility === 'function') {
            this.signatureManager.updatePageVisibility(state.currentPage, state.totalPages);
        }
    }

    async loadPdfFile(file, saveToStorage = true, meta = null, isRestore = false) {
        if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
            this.showToast('عذراً، النظام يدعم ملفات PDF حصراً لضمان أعلى دقة وسلامة للمستند', 'error');
            return;
        }

        try {
            this.isOtpVerified = false;
            await this.viewer.load(file, file.name);

            if (saveToStorage) {
                await DocumentStorage.saveCurrentDoc(file, {
                    preset: this.signatureManager.state.preset || 'bottom-left'
                });
            }

            if (window.location.search) {
                window.history.replaceState({}, document.title, window.location.pathname);
            }

            if (meta && meta.preset) {
                this.signatureManager.setPositionPreset(meta.preset);
                this.signatureManager.syncPresetButtonsUI(meta.preset);
            }
        } catch (err) {
            console.error('Error loading PDF file:', err);
            if (isRestore) {
                console.warn('Could not restore cached session document. Resetting storage.');
                try {
                    await DocumentStorage.clearCurrentDoc();
                } catch {}
                this.showEmptyState();
            } else {
                const message = (err && err.message) ? err.message : 'حدث خطأ أثناء تحميل ملف PDF. يرجى التأكد من سلامة الملف';
                this.showToast(message, 'error');
            }
        }
    }

    async checkUrlForPdf() {
        const urlParams = new URLSearchParams(window.location.search);
        const fileParam = urlParams.get('file');
        if (fileParam) {
            try {
                const res = await fetch(fileParam);
                if (res.ok) {
                    const blob = await res.blob();
                    const fileName = fileParam.split('/').pop() || 'document.pdf';
                    const file = new File([blob], fileName, { type: 'application/pdf' });
                    await this.loadPdfFile(file, true);
                }
            } catch (err) {
                console.warn('Could not auto-load file from URL:', err);
            }
        }
    }

    updateSignatureSyncUI(statusType, message, ltrTag = '') {
        if (!this.dom.sigSyncStatusPill || !this.dom.sigSyncStatusText) return;
        this.dom.sigSyncStatusPill.className = `sig-sync-status status-${statusType}`;

        const textEl = this.dom.sigSyncStatusText;
        textEl.textContent = '';

        const parts = String(message || '').split(/(API)/g);
        parts.forEach(part => {
            if (part === 'API') {
                const bdi = document.createElement('bdi');
                bdi.dir = 'ltr';
                bdi.style.unicodeBidi = 'isolate';
                bdi.textContent = 'API';
                textEl.appendChild(bdi);
            } else if (part) {
                textEl.appendChild(document.createTextNode(part));
            }
        });

        if (ltrTag) {
            textEl.appendChild(document.createTextNode(' '));
            const timeSpan = document.createElement('span');
            timeSpan.className = 'sig-sync-time';
            timeSpan.dir = 'ltr';
            timeSpan.textContent = ltrTag;
            textEl.appendChild(timeSpan);
        }
    }

    handleSignatureChanged(newSignatureImage) {
        this.isOtpVerified = false;
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
            this.autoSaveTimer = null;
        }

        const baselineSigner = this.signatureManager.getBaselineSigner();
        const statusCheck = checkSignatureUpdateStatus(baselineSigner.signatureImage, newSignatureImage);

        if (statusCheck.status === 'NO_SIGNATURE') {
            this.updateSignatureSyncUI('warning', 'تم مسح التوقيع — لا يوجد توقيع حالياً');
            return;
        }

        if (statusCheck.status === 'NO_CHANGE') {
            this.updateSignatureSyncUI('idle', 'التوقيع مطابق للنسخة الأصلية (لم يتغير)');
            return;
        }

        // Genuine update detected -> auto-save to API after brief debounce
        this.updateSignatureSyncUI('saving', 'تم تعديل التوقيع — جارِ الحفظ التلقائي في الـ API...');
        this.autoSaveTimer = setTimeout(() => {
            this.autoSaveTimer = null;
            this.handleSaveSignatureImageToApi(newSignatureImage);
        }, 600);
    }

    async handleSaveSignatureImageToApi(newSignatureImage) {
        const baselineSigner = this.signatureManager.getBaselineSigner();
        const statusCheck = checkSignatureUpdateStatus(baselineSigner.signatureImage, newSignatureImage);

        if (!statusCheck.isUpdated) {
            return {
                updated: false,
                reason: statusCheck.status,
                message: statusCheck.message,
                signer: baselineSigner
            };
        }

        try {
            this.updateSignatureSyncUI('saving', 'جارِ حفظ التحديث تلقائياً في الـ API...');
            const result = await saveUpdatedSignature({
                documentId: this.documentId,
                currentSigner: baselineSigner,
                newSignatureImage: newSignatureImage
            });

            if (result.updated) {
                this.signatureManager.markSignatureSaved(result.signer);
                const savedTimeTag = result.signer?.signedAt ? `(${result.signer.signedAt})` : '';
                this.updateSignatureSyncUI('updated', 'تم تحديث التوقيع وحفظه تلقائياً في الـ API', savedTimeTag);
                this.showToast('تم تحديث التوقيع وحفظه تلقائياً في الـ API بنجاح', 'success');
            }
            return result;
        } catch (err) {
            console.error('Failed to auto-save updated signature via API:', err);
            this.updateSignatureSyncUI('error', `تعذر الحفظ التلقائي في الـ API: ${err.message}`);
            this.showToast(`تعذر حفظ صورة التوقيع في الـ API: ${err.message}`, 'warning');
            return null;
        }
    }

    async handleExportPdf() {
        if (!this.viewer.isLoaded()) {
            this.showToast('يرجى استيراد ملف PDF أولاً لإتمام التصدير', 'warning');
            return;
        }

        if (!this.signatureManager || !this.signatureManager.isEnabled()) {
            this.showToast('يرجى تفعيل التوقيع الإلكتروني أولاً قبل التصدير', 'warning');
            return;
        }

        // Step A: Validate/verify OTP first; abort final save if not verified
        if (!this.isOtpVerified) {
            const verified = await this.otpModal.requestVerification();
            if (!verified) {
                return;
            }
            this.isOtpVerified = true;
        }

        try {
            this.setButtonLoading(this.dom.btnDownloadPdf, true, 'جارِ تثبيت التوقيع...');

            if (this.autoSaveTimer) {
                clearTimeout(this.autoSaveTimer);
                this.autoSaveTimer = null;
            }
            const sigState = this.signatureManager.state || {};
            const currentSigUrl = sigState.signatureDataUrl;
            if (currentSigUrl) {
                await this.handleSaveSignatureImageToApi(currentSigUrl);
            }

            const exportResult = await PdfExporter.export({
                rawFile: this.viewer.getRawFile(),
                signatureElement: this.signatureManager.getSignatureElement(),
                lastPageData: this.viewer.getLastPageData(),
                pageIndex: -1,
                originalFileName: this.viewer.getFileName()
            });

            // Step B: Persist the signed PDF document via the backend API
            const signedPdfDataUrl = exportResult?.blob
                ? await blobToDataUrl(exportResult.blob)
                : null;

            const currentSigner = {
                fullName: sigState.personName || '',
                jobTitle: sigState.personTitle || '',
                signatureImage: sigState.signatureDataUrl || null
            };

            const saveResult = await saveSignedPdfDocument({
                documentId: this.documentId,
                signer: currentSigner,
                signedAt: sigState.timestamp || null,
                pdfDataOrUrl: signedPdfDataUrl,
                endpoint: SAVE_SIGNED_PDF_ENDPOINT
            });

            // Step C: Show clear visual feedback for success or failure
            if (!saveResult || saveResult.saved !== true) {
                const errMsg = saveResult?.message || 'Failed to save signed PDF document.';
                this.showToast(errMsg, 'error');
                return;
            }

            this.isOtpVerified = false;
            this.showToast('تم حفظ ملف الـ PDF الموقّع بنجاح!', 'success');
        } catch (err) {
            console.error('Failed to export or save signed PDF:', err);
            this.showToast(`حدث خطأ أثناء حفظ أو تصدير ملف PDF: ${err.message}`, 'error');
        } finally {
            this.setButtonLoading(this.dom.btnDownloadPdf, false);
        }
    }

    preparePrintPages() {
        let printContainer = this.dom.printOnlyContainer || document.getElementById('printOnlyContainer');
        if (!printContainer) {
            printContainer = document.createElement('div');
            printContainer.id = 'printOnlyContainer';
            printContainer.className = 'print-only-container';
            document.body.appendChild(printContainer);
            this.dom.printOnlyContainer = printContainer;
        }
        printContainer.innerHTML = '';

        const pages = this.viewer.pages;
        if (!pages || pages.length === 0) return false;

        const containerW = (this.dom.pageContainer && this.dom.pageContainer.offsetWidth > 0)
            ? this.dom.pageContainer.offsetWidth
            : 744;
        const containerH = (this.dom.pageContainer && this.dom.pageContainer.offsetHeight > 0)
            ? this.dom.pageContainer.offsetHeight
            : 1052;

        const isSigEnabled = Boolean(this.signatureManager && this.signatureManager.isEnabled());
        const sigElement = isSigEnabled ? this.signatureManager.getSignatureElement() : null;
        let signatureClone = null;
        if (sigElement) {
            signatureClone = sigElement.cloneNode(true);
            signatureClone.id = 'signatureCard_print';
            const sigHandle = signatureClone.querySelector('.signature-drag-handle-pill');
            if (sigHandle) sigHandle.remove();
            signatureClone.style.pointerEvents = 'none';
            signatureClone.style.display = 'block';
            signatureClone.style.boxShadow = 'none';

            const sigLeft = (this.signatureManager.state && this.signatureManager.state.position) ? this.signatureManager.state.position.left : 25;
            const sigTop = (this.signatureManager.state && this.signatureManager.state.position) ? this.signatureManager.state.position.top : 650;
            const sigW = (this.signatureManager.state && this.signatureManager.state.size === 'mini') ? 175 : (this.signatureManager.state.size === 'standard' ? 230 : 200);

            const leftPct = Math.max(0, Math.min(95, (sigLeft / containerW) * 100));
            const topPct = Math.max(0, Math.min(95, (sigTop / containerH) * 100));
            const widthPct = Math.max(5, Math.min(100 - leftPct, (sigW / containerW) * 100));

            signatureClone.style.left = `${leftPct.toFixed(2)}%`;
            signatureClone.style.top = `${topPct.toFixed(2)}%`;
            signatureClone.style.width = `${widthPct.toFixed(2)}%`;
        }

        pages.forEach((page, index) => {
            const pageWrapper = document.createElement('div');
            pageWrapper.className = 'print-page-wrapper';

            const img = document.createElement('img');
            img.className = 'print-page-img';
            img.src = page.imageBase64;
            img.alt = `صفحة ${index + 1}`;
            pageWrapper.appendChild(img);

            const overlay = document.createElement('div');
            overlay.className = 'print-page-overlay';

            if (isSigEnabled && index === pages.length - 1 && signatureClone) {
                const pageSig = signatureClone.cloneNode(true);
                pageSig.style.display = 'block';
                overlay.appendChild(pageSig);
            }

            if (overlay.hasChildNodes()) {
                pageWrapper.appendChild(overlay);
            }

            printContainer.appendChild(pageWrapper);
        });

        return true;
    }

    updatePaginationUI(current, total) {
        if (this.dom.pageIndicator) {
            this.dom.pageIndicator.textContent = `صفحة ${current} من ${total}`;
        }
        if (this.dom.btnPrevPage) {
            this.dom.btnPrevPage.disabled = current <= 1;
        }
        if (this.dom.btnNextPage) {
            this.dom.btnNextPage.disabled = current >= total;
        }
    }

    showEmptyState() {
        if (this.dom.dropZone) this.dom.dropZone.style.display = 'flex';
        if (this.dom.canvasArea) this.dom.canvasArea.style.display = 'none';
        if (this.dom.btnDownloadPdf) this.dom.btnDownloadPdf.disabled = true;
        if (this.dom.btnPrint) this.dom.btnPrint.disabled = true;
        if (this.dom.btnPrevPage) this.dom.btnPrevPage.disabled = true;
        if (this.dom.btnNextPage) this.dom.btnNextPage.disabled = true;
    }

    showLoadedState() {
        if (this.dom.dropZone) this.dom.dropZone.style.display = 'none';
        if (this.dom.canvasArea) this.dom.canvasArea.style.display = 'block';
        if (this.dom.btnDownloadPdf) this.dom.btnDownloadPdf.disabled = false;
        if (this.dom.btnPrint) this.dom.btnPrint.disabled = false;
    }

    setButtonLoading(button, isLoading, text = '') {
        if (!button) return;
        if (isLoading) {
            button.dataset.originalHtml = button.innerHTML;
            button.disabled = true;
            button.innerHTML = `
                <span class="btn-spinner"></span>
                <span>${text}</span>
            `;
        } else {
            if (button.dataset.originalHtml) {
                button.innerHTML = button.dataset.originalHtml;
            }
            button.disabled = false;
        }
    }

    showToast(message, type = 'info') {
        if (!this.dom.feedbackToast || !this.dom.feedbackMessage) return;
        this.dom.feedbackMessage.textContent = message;

        this.dom.feedbackToast.className = `feedback-toast toast-${type} show`;
        if (this.toastTimeout) clearTimeout(this.toastTimeout);
        this.toastTimeout = setTimeout(() => {
            if (this.dom.feedbackToast) {
                this.dom.feedbackToast.classList.remove('show');
            }
        }, 4000);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const app = new App();
    app.init();
    window.__docApp = app;
});
