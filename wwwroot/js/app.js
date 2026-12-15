import { PdfViewer } from './pdfViewer.js?v=20261213_v15';
import { SignatureManager } from './signatureManager.js?v=20261215_v29';
import { StampManager, SIGN_OPTIONS } from './stampManager.js?v=20261215_v28';
import { PdfExporter } from './pdfExporter.js?v=20261215_v26';
import { reportClientError } from './errorLogger.js?v=20261213_v11';
import {
    fetchSignatureData,
    base64ToFile,
    getDocumentKeyFromUrl
} from './getSignatureDataApi.js?v=20261215_v28';
import {
    saveSignedDocument,
    blobToBase64DataUrl,
    buildActionDesc
} from './saveSignatureDataApi.js?v=20261215_v22';

class App {
    constructor() {
        this.viewer = new PdfViewer();
        this.signatureManager = new SignatureManager();
        this.stampManager = new StampManager();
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
            btnPrevPage: null,
            btnNextPage: null,
            pageIndicator: null,
            btnZoomIn: null,
            btnZoomOut: null,
            btnResetZoom: null,
            btnPrint: null,
            btnDownloadPdf: null,
            btnDownloadPdfText: null,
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
        this.stampManager.init();
        this.signatureManager.onSaveLocalImage = () => this.showToast('تم حفظ صورة التوقيع على جهازك بنجاح', 'success');
        this.signatureManager.onEmptySaveImage = () => this.showToast('يرجى رسم أو رفع التوقيع أولاً قبل الحفظ على الجهاز', 'warning');
        this.signatureManager.onTargetPageChanged = async (targetInfo) => {
            if (this.viewer.isLoaded()) {
                await this.viewer.goToPage(targetInfo.pageNumber);
            }
            this.handleStampModeChanged(this.stampManager.getActiveMode());
        };
        this.stampManager.onTargetPageChanged = async (targetInfo) => {
            if (this.viewer.isLoaded()) {
                await this.viewer.goToPage(targetInfo.pageNumber);
            }
            this.handleStampModeChanged(this.stampManager.getActiveMode());
        };
        this.stampManager.onModeChanged = (mode) => this.handleStampModeChanged(mode);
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
                await this.signatureManager.applyApiSignerData(payload.signer);
            } else {
                this.signatureManager.resetSignerData();
            }

            await this.stampManager.applyApiOptions({
                signOption: payload.signOption,
                stampBase64: payload.stampBase64
            });
            this.handleStampModeChanged(this.stampManager.getActiveMode());

            if (payload.pdfBase64) {
                const fileName = `${this.documentKey}.pdf`;
                const pdfFile = base64ToFile(payload.pdfBase64, fileName, 'application/pdf');
                await this.loadPdfFile(pdfFile);
                return true;
            }

            reportClientError({
                severity: 'WARNING',
                source: 'app.loadFromSignatureApi',
                message: 'Signature GET API returned null or empty pdfBase64',
                key: this.documentKey
            });
        } catch (err) {
            this.signatureManager.resetSignerData();
            this.stampManager.resetStampData();
            this.handleStampModeChanged(SIGN_OPTIONS.SIGN);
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

    cacheDom() {
        this.dom.waitingState = document.getElementById('pdfWaitingState');
        this.dom.waitingSpinnerBox = document.getElementById('waitingSpinnerBox');
        this.dom.waitingTitle = document.getElementById('waitingStateTitle');
        this.dom.waitingSubtitle = document.getElementById('waitingStateSubtitle');
        this.dom.canvasArea = document.getElementById('canvasArea');
        this.dom.pdfPageImage = document.getElementById('pdfPageImage');
        this.dom.overlayContainer = document.getElementById('signatureOverlayContainer');
        this.dom.pageContainer = document.getElementById('pdfPageContainer');

        this.dom.btnPrevPage = document.getElementById('btnPrevPage');
        this.dom.btnNextPage = document.getElementById('btnNextPage');
        this.dom.pageIndicator = document.getElementById('pageIndicator');
        this.dom.btnZoomIn = document.getElementById('btnZoomIn');
        this.dom.btnZoomOut = document.getElementById('btnZoomOut');
        this.dom.btnResetZoom = document.getElementById('btnResetZoom');
        this.dom.btnPrint = document.getElementById('btnPrintDocument');
        this.dom.btnDownloadPdf = document.getElementById('btnDownloadPdf');
        this.dom.btnDownloadPdfText = document.getElementById('btnDownloadPdfText');
        this.dom.printOnlyContainer = document.getElementById('printOnlyContainer');

        this.dom.feedbackToast = document.getElementById('feedbackToast');
        this.dom.feedbackMessage = document.getElementById('feedbackToastMsg');
    }

    bindEvents() {
        const chkEnableSig = document.getElementById('chkEnableSignature');
        if (chkEnableSig) {
            chkEnableSig.addEventListener('change', () => {
                this.syncActiveOverlayVisibility(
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

    handleStampModeChanged(mode) {
        const resolvedMode = mode || SIGN_OPTIONS.SIGN;
        this.signatureManager.setSignOptionMode(resolvedMode);

        if (resolvedMode === SIGN_OPTIONS.STAMP) {
            this.signatureManager.updateTargetPageLabels(
                this.stampManager.getShortPageLabel(),
                this.stampManager.getPanelPageLabel()
            );
        }

        if (this.dom.btnDownloadPdfText) {
            if (resolvedMode === SIGN_OPTIONS.STAMP) {
                this.dom.btnDownloadPdfText.textContent = 'إضافة الختم على الملف';
            } else if (resolvedMode === SIGN_OPTIONS.SIGN_AND_STAMP) {
                this.dom.btnDownloadPdfText.textContent = 'إضافة التوقيع والختم';
            } else {
                this.dom.btnDownloadPdfText.textContent = 'إضافة التوقيع على الملف';
            }
        }

        if (this.viewer.isLoaded()) {
            this.syncActiveOverlayVisibility(
                this.viewer.getCurrentPageNumber(),
                this.viewer.pages ? this.viewer.pages.length : 0
            );
        }
    }

    syncActiveOverlayVisibility(currentPage, totalPages) {
        this.signatureManager.updatePageVisibility(currentPage, totalPages);
        this.stampManager.updatePageVisibility(
            this.signatureManager.isEnabled(),
            currentPage,
            totalPages
        );
    }

    handleViewerDocumentLoaded(info) {
        this.signatureManager.setDocumentPageCount(info.totalPages);
        this.stampManager.setDocumentPageCount(info.totalPages);
        this.handleStampModeChanged(this.stampManager.getActiveMode());
        this.updatePaginationUI(1, info.totalPages);
        this.syncActiveOverlayVisibility(1, info.totalPages);
        this.showLoadedState();
        this.showToast('تم تحميل المستند العربي بدقة عالية 100%', 'success');
    }

    handleViewerPageChanged(state) {
        this.updatePaginationUI(state.currentPage, state.totalPages);
        if (this.signatureManager && typeof this.signatureManager.updatePageVisibility === 'function') {
            this.syncActiveOverlayVisibility(state.currentPage, state.totalPages);
        }
    }

    async loadPdfFile(file) {
        if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
            this.showToast('عذراً، النظام يدعم ملفات PDF حصراً لضمان أعلى دقة وسلامة للمستند', 'error');
            return;
        }

        try {
            await this.viewer.load(file, file.name);
        } catch (err) {
            console.error('Error loading PDF file:', err);
            const message = (err && err.message) ? err.message : 'حدث خطأ أثناء تحميل ملف PDF. يرجى التأكد من سلامة الملف';
            this.showToast(message, 'error');
        }
    }

    async handleExportPdf() {
        if (!this.viewer.isLoaded()) {
            this.showToast('يرجى انتظار تحميل ملف PDF أولاً', 'warning');
            return;
        }

        const includeSignature = this.stampManager.isSignatureActive();
        const includeStamp = this.stampManager.isStampActive();

        if (!this.signatureManager || !this.signatureManager.isEnabled()) {
            const disabledMsg = includeStamp && !includeSignature
                ? 'يرجى تفعيل الختم الإلكتروني أولاً قبل التصدير'
                : 'يرجى تفعيل التوقيع الإلكتروني أولاً قبل التصدير';
            this.showToast(disabledMsg, 'warning');
            return;
        }

        if (includeSignature && !this.signatureManager.hasValidSignature()) {
            this.showToast('يجب التوقيع أولاً', 'error');
            return;
        }

        if (includeStamp && !this.stampManager.hasValidStamp()) {
            this.showToast('بيانات صورة الختم الإلكتروني غير متوفرة', 'error');
            return;
        }

        try {
            const loadingText = includeStamp && !includeSignature
                ? 'جارِ إضافة الختم وحفظ الملف...'
                : 'جارِ إضافة التوقيع وحفظ الملف...';
            this.setButtonLoading(this.dom.btnDownloadPdf, true, loadingText);

            const totalPages = this.viewer.pages ? this.viewer.pages.length : 0;
            const sigPageNumber = this.signatureManager.getTargetPageNumber(totalPages);
            const sigPageIndex = this.signatureManager.getTargetPageIndex(totalPages);
            const stampPageNumber = this.stampManager.getTargetPageNumber(totalPages);
            const stampPageIndex = this.stampManager.getTargetPageIndex(totalPages);

            const previewTargetPage = includeSignature ? sigPageNumber : stampPageNumber;
            if (this.viewer.getCurrentPageNumber() !== previewTargetPage) {
                await this.viewer.goToPage(previewTargetPage);
            }

            if (includeSignature) {
                this.signatureManager.refreshTimestamp();
                this.signatureManager.updateCardDisplay();
            }

            const stampDataUrl = includeStamp ? await this.stampManager.toPngDataUrl() : null;
            const actionDesc = buildActionDesc({
                includeSignature,
                sigPageNumber,
                includeStamp,
                stampPageNumber
            });

            const exportResult = await PdfExporter.export({
                rawFile: this.viewer.getRawFile(),
                signatureElement: includeSignature ? this.signatureManager.getSignatureElement() : null,
                includeSignature,
                sigPageData: includeSignature ? this.viewer.getPageData(sigPageIndex) : null,
                sigPageIndex,
                stampElement: includeStamp ? this.stampManager.getStampElement() : null,
                stampDataUrl,
                includeStamp,
                stampPageData: includeStamp ? this.viewer.getPageData(stampPageIndex) : null,
                stampPageIndex,
                actionDesc,
                originalFileName: this.viewer.getFileName()
            });

            const signedPdfBase64 = exportResult?.blob
                ? await blobToBase64DataUrl(exportResult.blob)
                : null;

            const latestSigState = this.signatureManager.state || {};
            const finalActionDesc = exportResult?.actionDesc || actionDesc;
            const saveResult = await saveSignedDocument({
                key: this.documentKey,
                signer: {
                    fullName: latestSigState.personName || '',
                    jobTitle: latestSigState.personTitle || '',
                    signatureImageBase64: includeSignature ? (latestSigState.signatureDataUrl || null) : null
                },
                signedPdfBase64,
                signOption: this.stampManager.getActiveMode(),
                actionDesc: finalActionDesc
            });

            const fallbackSuccessMsg = includeStamp && !includeSignature
                ? 'تم إضافة الختم وحفظ الملف بنجاح!'
                : 'تم إضافة التوقيع وحفظ الملف بنجاح!';
            const hasArabicMsg = saveResult?.message && /[\u0600-\u06FF]/.test(saveResult.message);
            this.showToast(hasArabicMsg ? saveResult.message : fallbackSuccessMsg, 'success');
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
            this.dom.btnDownloadPdfText = document.getElementById('btnDownloadPdfText');
        }
    }

    cloneOverlayForPrint(element, containerW, containerH, cloneId, handleSelector) {
        if (!element) return null;
        const clone = element.cloneNode(true);
        clone.id = cloneId;
        const handle = handleSelector ? clone.querySelector(handleSelector) : null;
        if (handle) handle.remove();
        clone.style.pointerEvents = 'none';
        clone.style.display = 'block';
        clone.style.boxShadow = 'none';

        const left = element.offsetLeft;
        const top = element.offsetTop;
        const width = element.offsetWidth;

        const leftPct = Math.max(0, Math.min(95, (left / containerW) * 100));
        const topPct = Math.max(0, Math.min(95, (top / containerH) * 100));
        const widthPct = Math.max(5, Math.min(100 - leftPct, (width / containerW) * 100));

        clone.style.left = `${leftPct.toFixed(2)}%`;
        clone.style.top = `${topPct.toFixed(2)}%`;
        clone.style.width = `${widthPct.toFixed(2)}%`;
        return clone;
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

        const sigPageIndex = this.signatureManager.getTargetPageIndex(pages.length);
        const stampPageIndex = this.stampManager.getTargetPageIndex(pages.length);
        const sigPageData = this.viewer.getPageData(sigPageIndex);
        const stampPageData = this.viewer.getPageData(stampPageIndex);

        const fallbackW = (this.dom.pageContainer && this.dom.pageContainer.offsetWidth > 0) ? this.dom.pageContainer.offsetWidth : 744;
        const fallbackH = (this.dom.pageContainer && this.dom.pageContainer.offsetHeight > 0) ? this.dom.pageContainer.offsetHeight : 1052;
        const sigContainerW = (sigPageData && sigPageData.displayWidth > 0) ? sigPageData.displayWidth : fallbackW;
        const sigContainerH = (sigPageData && sigPageData.displayHeight > 0) ? sigPageData.displayHeight : fallbackH;
        const stampContainerW = (stampPageData && stampPageData.displayWidth > 0) ? stampPageData.displayWidth : fallbackW;
        const stampContainerH = (stampPageData && stampPageData.displayHeight > 0) ? stampPageData.displayHeight : fallbackH;

        const isEnabled = Boolean(this.signatureManager && this.signatureManager.isEnabled());
        const includeSignature = isEnabled && this.stampManager.isSignatureActive();
        const includeStamp = isEnabled && this.stampManager.isStampActive() && this.stampManager.hasValidStamp();

        let signatureClone = null;
        if (includeSignature) {
            this.signatureManager.refreshTimestamp();
            this.signatureManager.updateCardDisplay();
            const sigEl = this.signatureManager.getSignatureElement();
            if (sigEl) {
                const prevDisplay = sigEl.style.display;
                sigEl.style.display = 'block';
                signatureClone = this.cloneOverlayForPrint(
                    sigEl,
                    sigContainerW,
                    sigContainerH,
                    'signatureCard_print',
                    '.signature-drag-handle-pill'
                );
                sigEl.style.display = prevDisplay;
            }
        }

        let stampClone = null;
        if (includeStamp) {
            const stampEl = this.stampManager.getStampElement();
            if (stampEl) {
                const prevDisplay = stampEl.style.display;
                stampEl.style.display = 'block';
                stampClone = this.cloneOverlayForPrint(
                    stampEl,
                    stampContainerW,
                    stampContainerH,
                    'stampCard_print',
                    '.stamp-drag-handle-pill'
                );
                stampEl.style.display = prevDisplay;
            }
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

            if (index === sigPageIndex && signatureClone) {
                overlay.appendChild(signatureClone.cloneNode(true));
            }
            if (index === stampPageIndex && stampClone) {
                overlay.appendChild(stampClone.cloneNode(true));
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
        if (this.stampManager) {
            this.stampManager.resetPageSelection();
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
