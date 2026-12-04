import {
    VERIFY_OTP_ENDPOINT,
    validateOtpInputFormat,
    verifySignatureOtp
} from './verifySignatureOtpApi.js?v=20261204_v16';

/**
 * Manages the OTP verification modal UI prior to final signed PDF persistence.
 */
export class OtpModalController {
    constructor({ onNotify, setButtonLoading } = {}) {
        this.onNotify = typeof onNotify === 'function' ? onNotify : () => {};
        this.setButtonLoading = typeof setButtonLoading === 'function' ? setButtonLoading : () => {};
        this.getDocumentId = () => '';
        this.isVerifying = false;
        this.pendingResolve = null;

        this.dom = {
            backdrop: null,
            input: null,
            errorBox: null,
            btnConfirm: null,
            btnCancel: null,
            btnClose: null
        };
    }

    init({ getDocumentId } = {}) {
        if (typeof getDocumentId === 'function') {
            this.getDocumentId = getDocumentId;
        }

        this.dom.backdrop = document.getElementById('otpModalBackdrop');
        this.dom.input = document.getElementById('otpCodeInput');
        this.dom.errorBox = document.getElementById('otpModalError');
        this.dom.btnConfirm = document.getElementById('btnConfirmOtpVerify');
        this.dom.btnCancel = document.getElementById('btnCancelOtpModal');
        this.dom.btnClose = document.getElementById('btnCloseOtpModal');

        this.bindEvents();
    }

    bindEvents() {
        if (this.dom.btnConfirm) {
            this.dom.btnConfirm.addEventListener('click', () => this.handleConfirm());
        }
        if (this.dom.btnCancel) {
            this.dom.btnCancel.addEventListener('click', () => this.close(false));
        }
        if (this.dom.btnClose) {
            this.dom.btnClose.addEventListener('click', () => this.close(false));
        }
        if (this.dom.backdrop) {
            this.dom.backdrop.addEventListener('click', (e) => {
                if (e.target === this.dom.backdrop && !this.isVerifying) {
                    this.close(false);
                }
            });
        }
        if (this.dom.input) {
            this.dom.input.addEventListener('input', () => this.setError(''));
            this.dom.input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this.handleConfirm();
                }
            });
        }
        document.addEventListener('keydown', (e) => {
            if (
                e.key === 'Escape' &&
                this.dom.backdrop &&
                this.dom.backdrop.style.display === 'flex' &&
                !this.isVerifying
            ) {
                this.close(false);
            }
        });
    }

    setError(message) {
        if (!this.dom.errorBox) return;
        if (message) {
            this.dom.errorBox.textContent = message;
            this.dom.errorBox.style.display = 'block';
        } else {
            this.dom.errorBox.textContent = '';
            this.dom.errorBox.style.display = 'none';
        }
    }

    close(verified = false) {
        if (this.isVerifying && !verified) return;
        if (this.dom.backdrop) {
            this.dom.backdrop.style.display = 'none';
        }
        if (this.dom.input) {
            this.dom.input.disabled = false;
        }
        if (this.dom.btnCancel) {
            this.dom.btnCancel.disabled = false;
        }
        this.setError('');

        if (this.pendingResolve) {
            const resolve = this.pendingResolve;
            this.pendingResolve = null;
            resolve(verified);
        }
    }

    requestVerification() {
        if (!this.dom.backdrop || !this.dom.input) {
            this.onNotify('تعذر فتح نافذة التحقق من رمز OTP.', 'error');
            return Promise.resolve(false);
        }

        if (this.pendingResolve) {
            this.pendingResolve(false);
            this.pendingResolve = null;
        }

        this.dom.input.value = '';
        this.dom.input.disabled = false;
        this.setError('');
        this.dom.backdrop.style.display = 'flex';
        setTimeout(() => this.dom.input.focus(), 40);

        return new Promise((resolve) => {
            this.pendingResolve = resolve;
        });
    }

    async handleConfirm() {
        if (this.isVerifying || !this.dom.input) return;

        const validation = validateOtpInputFormat(this.dom.input.value);
        if (!validation.valid) {
            this.setError(validation.error);
            this.onNotify(validation.error, 'error');
            this.dom.input.focus();
            return;
        }

        this.isVerifying = true;
        this.setError('');
        this.dom.input.disabled = true;
        if (this.dom.btnCancel) this.dom.btnCancel.disabled = true;
        this.setButtonLoading(this.dom.btnConfirm, true, 'جارِ التحقق...');

        let verifiedOk = false;
        try {
            const result = await verifySignatureOtp({
                documentId: this.getDocumentId() || '',
                otpCode: validation.code,
                endpoint: VERIFY_OTP_ENDPOINT
            });

            if (!result || result.verified !== true) {
                const errMessage = result?.message || 'Invalid OTP code. Please try again.';
                this.setError(errMessage);
                this.onNotify(errMessage, 'error');
                return;
            }

            verifiedOk = true;
        } catch (err) {
            console.error('OTP verification request failed:', err);
            const errMessage = err?.message || 'OTP verification failed. Please try again.';
            this.setError(errMessage);
            this.onNotify(errMessage, 'error');
        } finally {
            this.isVerifying = false;
            this.setButtonLoading(this.dom.btnConfirm, false);
            if (this.dom.input) this.dom.input.disabled = false;
            if (this.dom.btnCancel) this.dom.btnCancel.disabled = false;
        }

        if (verifiedOk) {
            this.close(true);
            this.onNotify('OTP verified successfully.', 'success');
        } else if (this.dom.input) {
            this.dom.input.focus();
            this.dom.input.select();
        }
    }
}
