import { buildApiUrl } from "./apiConfig.js?v=20261206_v3";
import { reportClientError } from "./errorLogger.js?v=20261213_v11";

export const GET_SIGNATURE_DATA_PATH = "/api/signature/data";
export const DEFAULT_DOCUMENT_KEY = "DOC-2026-870";

export const SIGN_OPTIONS = {
    SIGN: "Sign",
    STAMP: "Stamp",
    SIGN_AND_STAMP: "SignandStamp"
};

export function getSignatureDataEndpoint(baseUrl) {
    return buildApiUrl(GET_SIGNATURE_DATA_PATH, baseUrl);
}

export function getDocumentKeyFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const key = (params.get("key") || "").trim();
    return key || DEFAULT_DOCUMENT_KEY;
}

export function normalizeImageBase64(rawValue) {
    if (!rawValue) return null;
    const trimmed = String(rawValue).trim();
    if (!trimmed || /^(null|undefined)$/i.test(trimmed)) return null;
    if (/^data:/i.test(trimmed)) {
        return trimmed;
    }
    return `data:image/png;base64,${trimmed}`;
}

export function normalizeCanStampFlag(rawValue) {
    if (rawValue === true) return true;
    if (typeof rawValue === "string") {
        return rawValue.trim().toLowerCase() === "true";
    }
    return false;
}

export function normalizeSignOption(rawSignOption, rawCanStamp) {
    if (typeof rawSignOption === "string" && rawSignOption.trim()) {
        const cleaned = rawSignOption.trim().toLowerCase().replace(/[\s_-]+/g, "");
        if (cleaned === "stamp" || cleaned === "stamponly") {
            return SIGN_OPTIONS.STAMP;
        }
        if (cleaned === "sign" || cleaned === "signature" || cleaned === "signonly") {
            return SIGN_OPTIONS.SIGN;
        }
        if (cleaned === "signandstamp" || cleaned === "stampandsignature" || cleaned === "both") {
            return SIGN_OPTIONS.SIGN_AND_STAMP;
        }
    }

    return normalizeCanStampFlag(rawCanStamp) ? SIGN_OPTIONS.SIGN_AND_STAMP : SIGN_OPTIONS.SIGN;
}

export function normalizePdfBase64(rawValue) {
    if (rawValue === null || rawValue === undefined) return null;
    const trimmed = String(rawValue).trim();
    if (!trimmed || /^(null|undefined)$/i.test(trimmed)) {
        return null;
    }
    return trimmed;
}

function hasPdfMagicHeader(bytes) {
    if (!bytes || bytes.length < 5) return false;
    let offset = 0;
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        offset = 3;
    }
    const maxScan = Math.min(bytes.length - 5, 64);
    while (offset <= maxScan) {
        const b = bytes[offset];
        if (b === 0x20 || b === 0x09 || b === 0x0D || b === 0x0A) {
            offset++;
            continue;
        }
        break;
    }
    if (offset + 5 > bytes.length) return false;
    return bytes[offset] === 0x25
        && bytes[offset + 1] === 0x50
        && bytes[offset + 2] === 0x44
        && bytes[offset + 3] === 0x46
        && bytes[offset + 4] === 0x2D;
}

function buildSafeBytesPreview(bytes) {
    if (!bytes || bytes.length === 0) return "Length=0";
    const len = Math.min(bytes.length, 24);
    const hexParts = [];
    let ascii = "";
    for (let i = 0; i < len; i++) {
        const b = bytes[i];
        hexParts.push(b.toString(16).padStart(2, "0").toUpperCase());
        ascii += b >= 0x20 && b <= 0x7E ? String.fromCharCode(b) : ".";
    }
    return `Length=${bytes.length}, HeaderHex=${hexParts.join("-")}, HeaderAscii="${ascii}"`;
}

export function base64ToFile(base64Input, fileName = "document.pdf", mimeType = "application/pdf") {
    const normalizedInput = normalizePdfBase64(base64Input);
    if (!normalizedInput) {
        throw new Error("بيانات ملف الـ PDF غير متوفرة.");
    }

    const commaIdx = normalizedInput.indexOf(",");
    const rawPayload = commaIdx >= 0 ? normalizedInput.slice(commaIdx + 1) : normalizedInput;
    let base64Clean = rawPayload.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!base64Clean || /^(null|undefined)$/i.test(base64Clean)) {
        throw new Error("بيانات ملف الـ PDF غير متوفرة.");
    }

    const padLen = base64Clean.length % 4;
    if (padLen === 2) base64Clean += "==";
    else if (padLen === 3) base64Clean += "=";

    let binaryString;
    try {
        binaryString = atob(base64Clean);
    } catch (decodeErr) {
        reportClientError({
            source: "getSignatureDataApi.base64ToFile",
            message: decodeErr?.message || "Invalid Base64 PDF payload",
            details: `InputLength=${normalizedInput.length}, Prefix=${normalizedInput.slice(0, 48)}`,
            stack: decodeErr?.stack || ""
        });
        const err = new Error("تعذر فك ترميز ملف الـ PDF المستلم من الخادم.");
        err._loggedToServer = true;
        throw err;
    }

    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }

    if (!hasPdfMagicHeader(bytes)) {
        reportClientError({
            source: "getSignatureDataApi.base64ToFile",
            message: "Decoded PDF Base64 does not start with %PDF- header",
            details: buildSafeBytesPreview(bytes)
        });
        const err = new Error("البيانات المستلمة من الخادم ليست ملف PDF صالحاً.");
        err._loggedToServer = true;
        throw err;
    }

    return new File([bytes], fileName, { type: mimeType });
}

export async function fetchSignatureData({
    key = getDocumentKeyFromUrl(),
    endpoint
} = {}) {
    const resolvedKey = (key || DEFAULT_DOCUMENT_KEY).trim();
    const targetEndpoint = endpoint
        ? String(endpoint).trim().replace(/\/+$/, "")
        : getSignatureDataEndpoint();
    const requestUrl = `${targetEndpoint}?key=${encodeURIComponent(resolvedKey)}`;

    let response;
    try {
        response = await fetch(requestUrl, {
            method: "GET",
            cache: "no-store",
            headers: {
                Accept: "application/json"
            }
        });
    } catch (networkErr) {
        await reportClientError({
            source: "getSignatureDataApi.fetchSignatureData",
            message: networkErr?.message || "Network failure fetching signature data",
            requestUrl,
            key: resolvedKey,
            stack: networkErr?.stack || ""
        });
        if (networkErr && typeof networkErr === "object") {
            networkErr._loggedToServer = true;
        }
        throw networkErr;
    }

    const contentType = response.headers?.get("content-type") || "";
    const rawText = await response.text().catch(() => "");

    if (!response.ok) {
        const msg = `فشل جلب بيانات التوقيع من الخادم (HTTP ${response.status})`;
        await reportClientError({
            source: "getSignatureDataApi.fetchSignatureData",
            message: msg,
            requestUrl,
            key: resolvedKey,
            httpStatus: response.status,
            details: `Content-Type: ${contentType}\nBodyPreview: ${rawText.slice(0, 500)}`
        });
        const httpErr = new Error(msg);
        httpErr._loggedToServer = true;
        throw httpErr;
    }

    let data;
    try {
        data = JSON.parse(rawText);
    } catch (parseErr) {
        await reportClientError({
            source: "getSignatureDataApi.fetchSignatureData",
            message: parseErr?.message || "Invalid JSON response from signature GET API",
            requestUrl,
            key: resolvedKey,
            httpStatus: response.status,
            details: `Content-Type: ${contentType}\nBodyPreview: ${rawText.slice(0, 500)}`,
            stack: parseErr?.stack || ""
        });
        if (parseErr && typeof parseErr === "object") {
            parseErr._loggedToServer = true;
        }
        throw parseErr;
    }

    const rawSignOption = data?.SignOption ?? data?.signOption;
    const rawCanStamp = data?.canStamp ?? data?.CanStamp;
    const signOption = normalizeSignOption(rawSignOption, rawCanStamp);
    const canStamp = signOption === SIGN_OPTIONS.STAMP || signOption === SIGN_OPTIONS.SIGN_AND_STAMP;
    const rawStamp = data?.stampBase64 ?? data?.StampBase64 ?? data?.signer?.stampBase64 ?? data?.signer?.StampBase64;
    const stampBase64 = canStamp ? normalizeImageBase64(rawStamp) : null;

    return {
        key: data?.key || resolvedKey,
        pdfBase64: normalizePdfBase64(data?.pdfBase64),
        signOption,
        canStamp,
        stampBase64,
        signer: {
            fullName: data?.signer?.fullName || "",
            jobTitle: data?.signer?.jobTitle || "",
            signatureImageBase64: normalizeImageBase64(data?.signer?.signatureImageBase64)
        }
    };
}
