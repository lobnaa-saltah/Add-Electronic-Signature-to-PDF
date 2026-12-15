import { buildAppUrl } from './apiConfig.js?v=20261206_v3';
import { buildActionDesc } from './saveSignatureDataApi.js?v=20261215_v22';

const ENDPOINT_PATHS = {
    STAMP_SIGNATURE: 'api/document/stamp-signature'
};

function measureScaledBox(element, pageData) {
    const displayWidth = pageData.displayWidth || 600;
    const displayHeight = pageData.displayHeight || 800;
    const pointWidth = pageData.pointWidth || 595.28;
    const pointHeight = pageData.pointHeight || 841.89;

    const scaleX = pointWidth / displayWidth;
    const scaleY = pointHeight / displayHeight;

    return {
        x: element.offsetLeft * scaleX,
        y: element.offsetTop * scaleY,
        width: element.offsetWidth * scaleX,
        height: element.offsetHeight * scaleY
    };
}

export class PdfExporter {
    static async export({
        rawFile,
        signatureElement = null,
        includeSignature = true,
        sigPageData = null,
        sigPageIndex = null,
        stampElement = null,
        stampDataUrl = null,
        includeStamp = false,
        stampPageData = null,
        stampPageIndex = null,
        targetPageData = null,
        pageIndex = -1,
        actionDesc = '',
        originalFileName = 'document.pdf'
    }) {
        const resolvedSigPageData = sigPageData || targetPageData;
        const resolvedStampPageData = stampPageData || targetPageData;
        const resolvedSigIndex = sigPageIndex !== null && sigPageIndex !== undefined ? sigPageIndex : pageIndex;
        const resolvedStampIndex = stampPageIndex !== null && stampPageIndex !== undefined ? stampPageIndex : resolvedSigIndex;

        const hasSignatureTarget = Boolean(includeSignature && signatureElement && resolvedSigPageData);
        const hasStampTarget = Boolean(includeStamp && stampElement && stampDataUrl && resolvedStampPageData);

        if (!rawFile || (!hasSignatureTarget && !hasStampTarget)) {
            throw new Error('بيانات تصدير ملف الـ PDF غير مكتملة.');
        }

        const resolvedActionDesc = actionDesc || buildActionDesc({
            includeSignature: hasSignatureTarget,
            sigPageNumber: resolvedSigIndex >= 0 ? resolvedSigIndex + 1 : 1,
            includeStamp: hasStampTarget,
            stampPageNumber: resolvedStampIndex >= 0 ? resolvedStampIndex + 1 : 1
        });

        const formData = new FormData();
        formData.append('file', rawFile, originalFileName);
        formData.append('pageIndex', resolvedSigIndex.toString());
        formData.append('stampPageIndex', resolvedStampIndex.toString());
        if (resolvedActionDesc) {
            formData.append('actionDesc', resolvedActionDesc);
        }

        if (hasSignatureTarget) {
            if (typeof window.html2canvas === 'undefined') {
                throw new Error('مكتبة التقاط التوقيع الإلكتروني (html2canvas) غير متوفرة.');
            }

            const prevSigDisplay = signatureElement.style.display;
            signatureElement.style.display = 'block';
            const sigBox = measureScaledBox(signatureElement, resolvedSigPageData);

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

            formData.append('signatureBase64', signatureBase64);
            formData.append('sigX', sigBox.x.toFixed(2));
            formData.append('sigY', sigBox.y.toFixed(2));
            formData.append('sigWidth', sigBox.width.toFixed(2));
            formData.append('sigHeight', sigBox.height.toFixed(2));
        }

        if (hasStampTarget) {
            const prevStampDisplay = stampElement.style.display;
            stampElement.style.display = 'block';
            const stampBox = measureScaledBox(stampElement, resolvedStampPageData);
            stampElement.style.display = prevStampDisplay;

            formData.append('stampBase64', stampDataUrl);
            formData.append('stampX', stampBox.x.toFixed(2));
            formData.append('stampY', stampBox.y.toFixed(2));
            formData.append('stampWidth', stampBox.width.toFixed(2));
            formData.append('stampHeight', stampBox.height.toFixed(2));
        }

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

        const headerActionDesc = response.headers?.get('X-Action-Desc') || resolvedActionDesc;
        const blob = await response.blob();

        return {
            success: true,
            blob,
            fileName: originalFileName,
            actionDesc: headerActionDesc
        };
    }
}
