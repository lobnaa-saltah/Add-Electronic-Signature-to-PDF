/**
 * Evaluates whether a signature has been newly provided or modified
 * compared to the previously stored signature value.
 */
export function checkSignatureUpdateStatus(oldSignature, newSignature) {
  const prev = (oldSignature || "").trim();
  const next = (newSignature || "").trim();

  if (!next) {
    return {
      isUpdated: false,
      status: "NO_SIGNATURE",
      message: "No signature provided.",
    };
  }

  if (prev === next) {
    return {
      isUpdated: false,
      status: "NO_CHANGE",
      message: "No changes were made to the signature.",
    };
  }

  return {
    isUpdated: true,
    status: "UPDATED",
    message: "Signature image saved and updated successfully.",
  };
}

/**
 * Returns true only when a genuine new or modified signature value is provided.
 */
export function hasSignatureChanged(oldSignature, newSignature) {
  return checkSignatureUpdateStatus(oldSignature, newSignature).isUpdated;
}
