import { API_ENDPOINTS } from "./apiConfig.js?v=20261204_v16";

export const VERIFY_OTP_ENDPOINT = API_ENDPOINTS.VERIFY_OTP;

export function validateOtpInputFormat(otpCode) {
  const cleaned = String(otpCode ?? "").trim();
  if (!cleaned) {
    return { valid: false, code: "", error: "Please enter the OTP code." };
  }
  if (!/^\d{4,6}$/.test(cleaned)) {
    return {
      valid: false,
      code: cleaned,
      error: "OTP code must be 4 to 6 digits.",
    };
  }
  return { valid: true, code: cleaned, error: null };
}

export async function verifySignatureOtp({
  documentId,
  otpCode,
  endpoint = VERIFY_OTP_ENDPOINT,
}) {
  const check = validateOtpInputFormat(otpCode);
  if (!check.valid) {
    return {
      verified: false,
      message: check.error,
    };
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      documentId: documentId || "",
      otpCode: check.code,
    }),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.verified === false) {
    return {
      verified: false,
      message: data.message || "Invalid OTP code. Please try again.",
    };
  }

  return {
    verified: true,
    message: data.message || "OTP verified successfully.",
  };
}