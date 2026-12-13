import { buildApiUrl } from "./apiConfig.js?v=20261206_v3";
import { reportClientError } from "./errorLogger.js?v=20261213_v11";

export const GET_SIGNATURE_DATA_PATH = "/api/signature/data";
export const DEFAULT_DOCUMENT_KEY = "DOC-2026-870";

export function getSignatureDataEndpoint(baseUrl) {
    return buildApiUrl(GET_SIGNATURE_DATA_PATH, baseUrl);
}

function readRawDocumentKeyFromUrl() {
    const params = new URLSearchParams(window.location.search);
    return (params.get("key") || "").trim();
}

export function hasDocumentKeyInUrl() {
    return Boolean(readRawDocumentKeyFromUrl());
}

export function getDocumentKeyFromUrl() {
    return readRawDocumentKeyFromUrl() || DEFAULT_DOCUMENT_KEY;
}

export function normalizeSignatureImageBase64(rawValue) {
    if (!rawValue) return null;
    const trimmed = String(rawValue).trim();
    if (!trimmed) return null;
    if (/^data:/i.test(trimmed)) {
        return trimmed;
    }
    return `data:image/png;base64,${trimmed}`;
}

export function base64ToFile(base64Input, fileName = "document.pdf", mimeType = "application/pdf") {
    if (!base64Input) {
        throw new Error("بيانات ملف الـ PDF غير متوفرة.");
    }

    const raw = String(base64Input).trim();
    const commaIdx = raw.indexOf(",");
    const base64Clean = (commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw).replace(/\s+/g, "");

    const binaryString = atob(base64Clean);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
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

    return {
        key: data?.key || resolvedKey,
        pdfBase64: data?.pdfBase64 || null,
        signer: {
            fullName: data?.signer?.fullName || "",
            jobTitle: data?.signer?.jobTitle || "",
            signatureImageBase64: normalizeSignatureImageBase64(data?.signer?.signatureImageBase64)
        }
    };
}
