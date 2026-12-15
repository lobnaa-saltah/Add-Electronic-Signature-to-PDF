import { buildApiUrl } from "./apiConfig.js?v=20261206_v3";
import { reportClientError } from "./errorLogger.js?v=20261213_v11";

export const SAVE_SIGNATURE_DATA_PATH = "/api/signature/save";

export function getSaveSignatureDataEndpoint(baseUrl) {
    return buildApiUrl(SAVE_SIGNATURE_DATA_PATH, baseUrl);
}

export function blobToBase64DataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error("تعذر قراءة بيانات الملف."));
        reader.readAsDataURL(blob);
    });
}

async function postSignatureSave(payload, endpoint) {
    const targetEndpoint = endpoint
        ? String(endpoint).trim().replace(/\/+$/, "")
        : getSaveSignatureDataEndpoint();

    let response;
    try {
        response = await fetch(targetEndpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json"
            },
            body: JSON.stringify(payload)
        });
    } catch (networkErr) {
        await reportClientError({
            source: "saveSignatureDataApi.postSignatureSave",
            message: networkErr?.message || "Network failure saving signature data",
            requestUrl: targetEndpoint,
            key: payload?.key || "",
            details: `Action=${payload?.action || ""}`,
            stack: networkErr?.stack || ""
        });
        if (networkErr && typeof networkErr === "object") {
            networkErr._loggedToServer = true;
        }
        throw networkErr;
    }

    const contentType = response.headers?.get("content-type") || "";
    const rawText = await response.text().catch(() => "");
    let data = {};
    let parseFailed = false;
    if (rawText) {
        try {
            data = JSON.parse(rawText);
        } catch {
            parseFailed = true;
            data = {};
        }
    }

    if (!response.ok || data?.success === false || parseFailed) {
        const msg = data?.message || `فشل الحفظ عبر الـ API (HTTP ${response.status})`;
        await reportClientError({
            source: "saveSignatureDataApi.postSignatureSave",
            message: parseFailed ? `Invalid JSON response on save (${msg})` : msg,
            requestUrl: targetEndpoint,
            key: payload?.key || "",
            httpStatus: response.status,
            details: `Action=${payload?.action || ""}\nContent-Type: ${contentType}\nBodyPreview: ${rawText.slice(0, 500)}`
        });
        const apiErr = new Error(msg);
        apiErr._loggedToServer = true;
        throw apiErr;
    }

    return data;
}

export function buildActionDesc({
    includeSignature = false,
    sigPageNumber = 1,
    includeStamp = false,
    stampPageNumber = 1
} = {}) {
    if (includeStamp && includeSignature) {
        if (stampPageNumber === sigPageNumber) {
            return `Stamp and Sign page no ${stampPageNumber}`;
        }
        return `Stamp page no ${stampPageNumber}, Sign page no ${sigPageNumber}`;
    }
    if (includeStamp) {
        return `Stamp page no ${stampPageNumber}`;
    }
    if (includeSignature) {
        return `Sign page no ${sigPageNumber}`;
    }
    return "";
}

export async function saveSignedDocument({
    key,
    signer,
    signedPdfBase64,
    signOption,
    actionDesc,
    endpoint
}) {
    if (!signedPdfBase64) {
        throw new Error("لا توجد بيانات ملف PDF موقّع للحفظ.");
    }

    const payload = {
        key: key || "",
        action: "save_document",
        ActionDesc: actionDesc || "",
        signer: {
            fullName: signer?.fullName || "",
            jobTitle: signer?.jobTitle || "",
            signatureImageBase64: signer?.signatureImageBase64 || null
        },
        signedPdfBase64
    };

    if (signOption) {
        payload.SignOption = signOption;
    }

    const apiResponse = await postSignatureSave(payload, endpoint);

    return {
        saved: true,
        action: "save_document",
        actionDesc: payload.ActionDesc,
        key: payload.key,
        message: apiResponse?.message || "تم إضافة التوقيع وحفظ الملف بنجاح!",
        response: apiResponse
    };
}
