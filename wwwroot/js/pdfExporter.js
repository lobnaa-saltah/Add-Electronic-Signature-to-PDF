import { buildAppUrl } from './apiConfig.js?v=20261206_v3';

const ENDPOINT_PATHS = {
    STAMP_SIGNATURE: 'api/document/stamp-signature'
};

export class PdfExporter {
    static async export({
        rawFile,
        signatureElement,
        targetPageData,
        lastPageData,
        pageIndex = -1,
        originalFileName = 'document.pdf'
    }) {
        const resolvedPageData = targetPageData || lastPageData;
        if (!rawFile || !signatureElement || !resolvedPageData) {
            throw new Error('بيانات تصدير ملف الـ PDF غير مكتملة.');
        }

        if (typeof window.html2canvas === 'undefined') {
            throw new Error('مكتبة التقاط التوقيع الإلكتروني (html2canvas) غير متوفرة.');
        }

        const prevSigDisplay = signatureElement.style.display;
        signatureElement.style.display = 'block';

        let sigCanvas;
        try {
            sigCanvas = await window.html2canvas(signatureElement, {
                scale: 3,
                backgroundColor: null,
                logging: false,
                useCORS: true
            });
        } finally {
            signatureElement.style.display = prevSigDisplay;
        }

        const signatureBase64 = sigCanvas.toDataURL('image/png');

        const displayWidth = resolvedPageData.displayWidth || 600;
        const displayHeight = resolvedPageData.displayHeight || 800;
        const pointWidth = resolvedPageData.pointWidth || 595.28;
        const pointHeight = resolvedPageData.pointHeight || 841.89;

        const sigScaleX = pointWidth / displayWidth;
        const sigScaleY = pointHeight / displayHeight;

        const sigLeft = signatureElement.offsetLeft;
        const sigTop = signatureElement.offsetTop;
        const sigWidth = signatureElement.offsetWidth;
        const sigHeight = signatureElement.offsetHeight;

        const pdfSigX = sigLeft * sigScaleX;
        const pdfSigY = sigTop * sigScaleY;
        const pdfSigWidth = sigWidth * sigScaleX;
        const pdfSigHeight = sigHeight * sigScaleY;

        const formData = new FormData();
        formData.append('file', rawFile, originalFileName);
        formData.append('signatureBase64', signatureBase64);
        formData.append('pageIndex', pageIndex.toString());
        formData.append('sigX', pdfSigX.toFixed(2));
        formData.append('sigY', pdfSigY.toFixed(2));
        formData.append('sigWidth', pdfSigWidth.toFixed(2));
        formData.append('sigHeight', pdfSigHeight.toFixed(2));

        const response = await fetch(buildAppUrl(ENDPOINT_PATHS.STAMP_SIGNATURE), {
            method: 'POST',
            body: formData
        });

        if (!response.ok) {
            let errorMsg = 'فشل في تثبيت التوقيع الإلكتروني على الـ PDF عبر الخادم.';
            try {
                const errJson = await response.json();
                if (errJson.errorMessage) errorMsg = errJson.errorMessage;
            } catch {
            }
            throw new Error(errorMsg);
        }

        const blob = await response.blob();

        return {
            success: true,
            blob,
            fileName: originalFileName
        };
    }
}
