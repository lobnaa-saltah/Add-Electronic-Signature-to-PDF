import { API_ENDPOINTS } from "./apiConfig.js?v=20261204_v16";

export const SIGNATURE_DATA_ENDPOINT = API_ENDPOINTS.SIGNATURE_DATA;

export function normalizeApiUrl(rawUrl) {
  if (!rawUrl) return null;
  let trimmed = String(rawUrl).trim();
  if (/^\/https?:\/\//i.test(trimmed)) {
    trimmed = trimmed.slice(1);
  }
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  return new URL(trimmed, window.location.origin).href;
}

export function resolveFetchUrl(rawUrl) {
  const normalized = normalizeApiUrl(rawUrl);
  if (!normalized) return null;
  if (/^(data:|blob:)/i.test(normalized)) {
    return normalized;
  }
  const parsed = new URL(normalized, window.location.origin);
  if (parsed.origin !== window.location.origin) {
    return `${API_ENDPOINTS.FETCH_REMOTE}?url=${encodeURIComponent(normalized)}`;
  }
  return normalized;
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function loadInitialSignaturePayload() {
  const response = await fetch(SIGNATURE_DATA_ENDPOINT, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP error ${response.status}`);
  }

  const rawData = await response.json();
  const rawSignatureSource =
    rawData.signer?.signatureImageUrl ?? rawData.signer?.signatureImage ?? null;

  const resolvedPdfUrl = normalizeApiUrl(rawData.pdfUrl);
  const resolvedSignatureImage = normalizeApiUrl(rawSignatureSource);

  return {
    documentId: rawData.documentId ?? "",
    pdfUrl: resolvedPdfUrl,
    signer: {
      fullName: rawData.signer?.fullName ?? "",
      jobTitle: rawData.signer?.jobTitle ?? "",
      signatureImage: resolvedSignatureImage,
      signedAt: rawData.signer?.signedAt ?? null,
    },
  };
}
