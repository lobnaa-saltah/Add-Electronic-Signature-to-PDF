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
