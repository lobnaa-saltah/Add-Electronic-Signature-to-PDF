import { API_ENDPOINTS } from "./apiConfig.js?v=20261204_v16";
import { getCurrentDateTimeLabel } from "./signatureTimeUtils.js?v=20261204_v16";
import {
  checkSignatureUpdateStatus,
  hasSignatureChanged,
} from "./signatureChangeDetector.js?v=20261204_v16";

export { checkSignatureUpdateStatus, hasSignatureChanged };

export const SAVE_SIGNATURE_ENDPOINT = API_ENDPOINTS.SAVE_SIGNATURE_IMAGE;

export function applySignatureWithAutoTimestamp(currentSigner, newSignatureImage) {
  return {
    ...currentSigner,
    signatureImage: newSignatureImage,
    signedAt: newSignatureImage ? getCurrentDateTimeLabel() : null,
  };
}

export async function saveUpdatedSignature({
  documentId,
  currentSigner,
  newSignatureImage,
}) {
  const check = checkSignatureUpdateStatus(
    currentSigner?.signatureImage,
    newSignatureImage
  );

  if (!check.isUpdated) {
    return {
      updated: false,
      reason: check.status,
      message: check.message,
      signer: currentSigner,
    };
  }

  const updatedAt = getCurrentDateTimeLabel();
  const payloadToSend = {
    documentId: documentId || "",
    fullName: currentSigner?.fullName || "",
    jobTitle: currentSigner?.jobTitle || "",
    signatureImage: newSignatureImage,
    signedAt: updatedAt,
  };

  const response = await fetch(SAVE_SIGNATURE_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payloadToSend),
  });

  if (!response.ok) {
    throw new Error(`Failed to save signature (${response.status})`);
  }

  const apiResult = await response.json();

  return {
    updated: true,
    reason: "UPDATED",
    message: apiResult?.message || "Signature image saved and updated successfully.",
    apiResponse: apiResult,
    signer: {
      ...currentSigner,
      signatureImage: newSignatureImage,
      signedAt: updatedAt,
    },
  };
}