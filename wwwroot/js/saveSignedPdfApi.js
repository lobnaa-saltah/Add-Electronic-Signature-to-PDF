import { API_ENDPOINTS } from "./apiConfig.js?v=20261204_v16";

export const SAVE_SIGNED_PDF_ENDPOINT = API_ENDPOINTS.SAVE_SIGNED_PDF;

export async function saveSignedPdfDocument({
  documentId,
  signer,
  signedAt,
  pdfDataOrUrl,
  endpoint = SAVE_SIGNED_PDF_ENDPOINT,
}) {
  if (!pdfDataOrUrl) {
    return {
      saved: false,
      message: "No signed PDF document available to save.",
    };
  }

  const payload = {
    documentId: documentId || "",
    signer: {
      fullName: signer?.fullName || "",
      jobTitle: signer?.jobTitle || "",
      signatureImage: signer?.signatureImage || null,
    },
    signedAt: signedAt || null,
    signedPdf: pdfDataOrUrl,
  };

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.success === false) {
    return {
      saved: false,
      message: result.message || "Failed to save signed PDF document.",
      response: result,
    };
  }

  return {
    saved: true,
    message: result.message || "Signed PDF document saved successfully.",
    response: result,
  };
}