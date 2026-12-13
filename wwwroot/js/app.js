import { PdfViewer } from './pdfViewer.js?v=20261213_v13';
import { SignatureManager } from './signatureManager.js?v=20261213_v10';
import { PdfExporter } from './pdfExporter.js?v=20261208_v7';
import { DocumentStorage } from './documentStorage.js?v=20261206_v1';
import { reportClientError } from './errorLogger.js?v=20261213_v11';
import {
    fetchSignatureData,
    base64ToFile,
    getDocumentKeyFromUrl
} from './getSignatureDataApi.js?v=20261213_v11';
import {
    saveSignedDocument,
    blobToBase64DataUrl
} from './saveSignatureDataApi.js?v=20261213_v12';

class App {
    constructor() {
        this.viewer = new PdfViewer();
        this.signatureManager = new SignatureManager();
        this.documentKey = getDocumentKeyFromUrl();

        this.dom = {
            waitingState: null,
            waitingSpinnerBox: null,
            waitingTitle: null,
            waitingSubtitle: null,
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
        this.signatureManager.onSaveLocalImage = () => this.showToast('تم حفظ صورة التوقيع على جهازك بنجاح', 'success');
        this.signatureManager.onEmptySaveImage = () => this.showToast('يرجى رسم أو رفع التوقيع أولاً قبل الحفظ على الجهاز', 'warning');
        this.signatureManager.onTargetPageChanged = async (targetInfo) => {
            if (this.viewer.isLoaded()) {
                await this.viewer.goToPage(targetInfo.pageNumber);
            }
        };
        this.bindEvents();

        const loadedFromApi = await this.loadFromSignatureApi();
        if (!loadedFromApi) {
            this.showEmptyState(
                'تعذر تحميل المستند',
                'تعذر جلب ملف الـ PDF من الخادم حالياً. تأكد من تشغيل الخادم ثم أعد تحميل الصفحة.',
                'error'
            );
        }
    }

    async loadFromSignatureApi() {
        try {
            this.showEmptyState('جاري تحميل المستند...', 'جاري تحميل الملف وبيانات التوقيع من الخادم');
            this.showToast('جارِ تحميل المستند وبيانات التوقيع...', 'info');
            const payload = await fetchSignatureData();
            this.documentKey = payload.key || getDocumentKeyFromUrl();

            if (payload.signer) {
                await this.signatureManager.applyApiSignerData(payload.signer, this.documentKey);
            } else {
                this.signatureManager.resetSignerData();
            }

            if (payload.pdfBase64) {
                const fileName = `${this.documentKey}.pdf`;
                const pdfFile = base64ToFile(payload.pdfBase64, fileName, 'application/pdf');
                await this.loadPdfFile(pdfFile, false);
                return true;
            }
        } catch (err) {
            this.signatureManager.resetSignerData();
            console.error('Failed to load signature API data:', err);
            if (!err?._loggedToServer) {
                reportClientError({
                    source: 'app.loadFromSignatureApi',
                    message: err?.message || 'Failed to load signature API data',
                    key: this.documentKey,
                    stack: err?.stack || ''
                });
            }
            this.showToast('تعذر تحميل البيانات من الـ API', 'error');
        }
        return false;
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
        this.dom.waitingState = document.getElementById('pdfWaitingState');
        this.dom.waitingSpinnerBox = document.getElementById('waitingSpinnerBox');
        this.dom.waitingTitle = document.getElementById('waitingStateTitle');
        this.dom.waitingSubtitle = document.getElementById('waitingStateSubtitle');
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

        window.addEventListener('error', (event) => {
            reportClientError({
                source: 'window.error',
                message: event?.message || 'Uncaught window error',
                key: this.documentKey,
                details: event?.filename ? `${event.filename}:${event.lineno}:${event.colno}` : '',
                stack: event?.error?.stack || ''
            });
        });

        window.addEventListener('unhandledrejection', (event) => {
            const reason = event?.reason;
            if (reason?._loggedToServer) return;
            reportClientError({
                source: 'window.unhandledrejection',
                message: reason?.message || String(reason || 'Unhandled promise rejection'),
                key: this.documentKey,
                stack: reason?.stack || ''
            });
        });

        this.viewer.onDocumentLoaded = (info) => this.handleViewerDocumentLoaded(info);
        this.viewer.onPageChanged = (state) => this.handleViewerPageChanged(state);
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
        this.signatureManager.setDocumentPageCount(info.totalPages);
        this.updatePaginationUI(1, info.totalPages);
        this.signatureManager.updatePageVisibility(1, info.totalPages);
        this.showLoadedState();
        this.showToast('تم تحميل المستند العربي بدقة عالية 100%', 'success');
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
            await this.viewer.load(file, file.name);

            if (saveToStorage) {
                await DocumentStorage.saveCurrentDoc(file, {
                    preset: this.signatureManager.state.preset || 'bottom-left'
                });
            }

            const params = new URLSearchParams(window.location.search);
            if (params.has('file')) {
                params.delete('file');
                const nextQuery = params.toString();
                const nextUrl = nextQuery ? `${window.location.pathname}?${nextQuery}` : window.location.pathname;
                window.history.replaceState({}, document.title, nextUrl);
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

    async handleExportPdf() {
        if (!this.viewer.isLoaded()) {
            this.showToast('يرجى انتظار تحميل ملف PDF أولاً', 'warning');
            return;
        }

        if (!this.signatureManager || !this.signatureManager.isEnabled()) {
            this.showToast('يرجى تفعيل التوقيع الإلكتروني أولاً قبل التصدير', 'warning');
            return;
        }

        if (!this.signatureManager.hasValidSignature()) {
            this.showToast('يجب التوقيع أولاً', 'error');
            return;
        }

        try {
            this.setButtonLoading(this.dom.btnDownloadPdf, true, 'جارِ إضافة التوقيع وحفظ الملف...');

            const totalPages = this.viewer.pages ? this.viewer.pages.length : 0;
            const targetPageNumber = this.signatureManager.getTargetPageNumber(totalPages);
            const targetPageIndex = this.signatureManager.getTargetPageIndex(totalPages);

            if (this.viewer.getCurrentPageNumber() !== targetPageNumber) {
                await this.viewer.goToPage(targetPageNumber);
            }

            this.signatureManager.refreshTimestamp();
            this.signatureManager.updateCardDisplay();

            const exportResult = await PdfExporter.export({
                rawFile: this.viewer.getRawFile(),
                signatureElement: this.signatureManager.getSignatureElement(),
                targetPageData: this.viewer.getPageData(targetPageIndex),
                pageIndex: targetPageIndex,
                originalFileName: this.viewer.getFileName()
            });

            const signedPdfBase64 = exportResult?.blob
                ? await blobToBase64DataUrl(exportResult.blob)
                : null;

            const latestSigState = this.signatureManager.state || {};
            const saveResult = await saveSignedDocument({
                key: this.documentKey,
                signer: {
                    fullName: latestSigState.personName || '',
                    jobTitle: latestSigState.personTitle || '',
                    signatureImageBase64: latestSigState.signatureDataUrl || null
                },
                signedPdfBase64
            });

            const hasArabicMsg = saveResult?.message && /[\u0600-\u06FF]/.test(saveResult.message);
            this.showToast(hasArabicMsg ? saveResult.message : 'تم إضافة التوقيع وحفظ الملف بنجاح!', 'success');
        } catch (err) {
            console.error('Failed to save signed PDF:', err);
            if (!err?._loggedToServer) {
                reportClientError({
                    source: 'app.handleExportPdf',
                    message: err?.message || 'Failed to save signed PDF',
                    key: this.documentKey,
                    stack: err?.stack || ''
                });
            }
            const hasArabicErr = err?.message && /[\u0600-\u06FF]/.test(err.message);
            this.showToast(hasArabicErr ? err.message : 'تعذر حفظ ملف الـ PDF', 'error');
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

        const targetPageIndex = this.signatureManager.getTargetPageIndex(pages.length);
        const targetPageData = this.viewer.getPageData(targetPageIndex);

        const containerW = (targetPageData && targetPageData.displayWidth > 0)
            ? targetPageData.displayWidth
            : ((this.dom.pageContainer && this.dom.pageContainer.offsetWidth > 0) ? this.dom.pageContainer.offsetWidth : 744);
        const containerH = (targetPageData && targetPageData.displayHeight > 0)
            ? targetPageData.displayHeight
            : ((this.dom.pageContainer && this.dom.pageContainer.offsetHeight > 0) ? this.dom.pageContainer.offsetHeight : 1052);

        const isSigEnabled = Boolean(this.signatureManager && this.signatureManager.isEnabled());
        if (isSigEnabled) {
            this.signatureManager.refreshTimestamp();
            this.signatureManager.updateCardDisplay();
        }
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

            if (isSigEnabled && index === targetPageIndex && signatureClone) {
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

    ensureWaitingErrorIcon() {
        if (!this.dom.waitingSpinnerBox) return;
        if (this.dom.waitingSpinnerBox.querySelector('.waiting-error-icon')) return;

        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('class', 'waiting-error-icon');
        svg.setAttribute('id', 'waitingErrorIcon');
        svg.setAttribute('width', '26');
        svg.setAttribute('height', '26');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');

        const circle = document.createElementNS(svgNS, 'circle');
        circle.setAttribute('cx', '12');
        circle.setAttribute('cy', '12');
        circle.setAttribute('r', '10');

        const line1 = document.createElementNS(svgNS, 'line');
        line1.setAttribute('x1', '12');
        line1.setAttribute('y1', '8');
        line1.setAttribute('x2', '12');
        line1.setAttribute('y2', '12');

        const line2 = document.createElementNS(svgNS, 'line');
        line2.setAttribute('x1', '12');
        line2.setAttribute('y1', '16');
        line2.setAttribute('x2', '12.01');
        line2.setAttribute('y2', '16');

        svg.append(circle, line1, line2);
        this.dom.waitingSpinnerBox.appendChild(svg);
    }

    showEmptyState(
        title = 'جاري تحميل المستند...',
        subtitle = 'جاري تحميل الملف وبيانات التوقيع من الخادم',
        stateType = title.includes('جاري') ? 'loading' : 'paused'
    ) {
        if (this.dom.waitingTitle) this.dom.waitingTitle.textContent = title;
        if (this.dom.waitingSubtitle) this.dom.waitingSubtitle.textContent = subtitle;
        if (this.dom.waitingState) {
            this.dom.waitingState.classList.toggle('is-error', stateType === 'error');
            this.dom.waitingState.style.display = 'flex';
        }
        if (this.dom.waitingSpinnerBox) {
            if (stateType === 'error') {
                this.ensureWaitingErrorIcon();
            }
            this.dom.waitingSpinnerBox.classList.toggle('is-error', stateType === 'error');
            this.dom.waitingSpinnerBox.classList.toggle('is-paused', stateType === 'paused');
        }
        if (this.dom.canvasArea) this.dom.canvasArea.style.display = 'none';
        if (this.dom.btnDownloadPdf) this.dom.btnDownloadPdf.disabled = true;
        if (this.dom.btnPrint) this.dom.btnPrint.disabled = true;
        if (this.dom.btnPrevPage) this.dom.btnPrevPage.disabled = true;
        if (this.dom.btnNextPage) this.dom.btnNextPage.disabled = true;
        if (this.signatureManager) {
            this.signatureManager.resetPageSelection();
        }
    }

    showLoadedState() {
        if (this.dom.waitingState) this.dom.waitingState.style.display = 'none';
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
