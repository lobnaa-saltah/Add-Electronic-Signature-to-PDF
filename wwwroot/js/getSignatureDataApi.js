import { buildApiUrl } from "./apiConfig.js?v=20261206_v2";

export const GET_SIGNATURE_DATA_PATH = "/api/signature/data";
export const DEFAULT_DOCUMENT_KEY = "DOC-2026-870";

export function getSignatureDataEndpoint(baseUrl) {
    return buildApiUrl(GET_SIGNATURE_DATA_PATH, baseUrl);
}

export function getDocumentKeyFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const key = (params.get("key") || "").trim();
    return key || DEFAULT_DOCUMENT_KEY;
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

    const response = await fetch(requestUrl, {
        method: "GET",
        headers: {
            Accept: "application/json"
        }
    });

    if (!response.ok) {
        throw new Error(`فشل جلب بيانات التوقيع من الخادم (HTTP ${response.status})`);
    }

    const data = await response.json();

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
