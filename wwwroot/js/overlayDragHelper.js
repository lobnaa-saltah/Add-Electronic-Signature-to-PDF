export function syncActiveButtonGroup(selector, attributeName, activeValue) {
    document.querySelectorAll(selector).forEach((btn) => {
        btn.classList.toggle('active', Boolean(activeValue) && btn.getAttribute(attributeName) === activeValue);
    });
}

export function computeOverlayPresetPosition(
    preset,
    containerW,
    containerH,
    cardW,
    cardH,
    defaultPreset = 'bottom-left',
    pad = 25
) {
    const resolvedPreset = preset || defaultPreset;
    const bottomTop = Math.max(0, containerH - cardH - pad);

    switch (resolvedPreset) {
        case 'bottom-center':
            return {
                left: Math.max(0, Math.floor((containerW - cardW) / 2)),
                top: bottomTop
            };
        case 'bottom-right':
            return {
                left: Math.max(0, containerW - cardW - pad),
                top: bottomTop
            };
        case 'bottom-left':
        default:
            return {
                left: pad,
                top: bottomTop
            };
    }
}

export class OverlayDragController {
    constructor({
        cardEl,
        containerEl,
        getDimensions,
        onMove,
        onEnd
    }) {
        this.cardEl = cardEl || null;
        this.containerEl = containerEl || null;
        this.getDimensions = getDimensions;
        this.onMove = onMove;
        this.onEnd = onEnd;

        this.isDragging = false;
        this.dragOffset = { x: 0, y: 0 };
        this.cachedContainerRect = null;
        this.cachedCardWidth = 140;
        this.cachedCardHeight = 110;

        this.handleDragMove = this.handleDragMove.bind(this);
        this.handleDragEnd = this.handleDragEnd.bind(this);
    }

    attach() {
        if (!this.cardEl) return;
        this.cardEl.addEventListener('mousedown', (e) => this.handleDragStart(e));
        this.cardEl.addEventListener('touchstart', (e) => this.handleDragStart(e), { passive: false });
    }

    handleDragStart(e) {
        if (!this.cardEl) return;
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return;

        let clientX;
        let clientY;
        if (e.type === 'touchstart') {
            const touch = e.touches[0];
            clientX = touch.clientX;
            clientY = touch.clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }

        const rect = this.cardEl.getBoundingClientRect();
        this.dragOffset.x = clientX - rect.left;
        this.dragOffset.y = clientY - rect.top;

        if (this.containerEl) {
            this.cachedContainerRect = this.containerEl.getBoundingClientRect();
        }
        const dims = typeof this.getDimensions === 'function'
            ? this.getDimensions()
            : { width: this.cardEl.offsetWidth || 140, height: this.cardEl.offsetHeight || 110 };
        this.cachedCardWidth = dims.width;
        this.cachedCardHeight = dims.height;

        this.isDragging = true;
        this.cardEl.classList.add('is-dragging');

        window.addEventListener('mousemove', this.handleDragMove);
        window.addEventListener('mouseup', this.handleDragEnd);
        window.addEventListener('touchmove', this.handleDragMove, { passive: false });
        window.addEventListener('touchend', this.handleDragEnd);
    }

    handleDragMove(e) {
        if (!this.isDragging || !this.cachedContainerRect) return;
        if (e.cancelable) e.preventDefault();

        const clientX = e.type.startsWith('touch') ? e.touches[0].clientX : e.clientX;
        const clientY = e.type.startsWith('touch') ? e.touches[0].clientY : e.clientY;

        let left = clientX - this.cachedContainerRect.left - this.dragOffset.x;
        let top = clientY - this.cachedContainerRect.top - this.dragOffset.y;

        const maxLeft = Math.max(0, this.cachedContainerRect.width - this.cachedCardWidth);
        const maxTop = Math.max(0, this.cachedContainerRect.height - this.cachedCardHeight);

        left = Math.max(0, Math.min(left, maxLeft));
        top = Math.max(0, Math.min(top, maxTop));

        if (typeof this.onMove === 'function') {
            this.onMove({ left: Math.round(left), top: Math.round(top) });
        }
    }

    handleDragEnd() {
        this.isDragging = false;
        this.cachedContainerRect = null;
        if (this.cardEl) {
            this.cardEl.classList.remove('is-dragging');
        }
        window.removeEventListener('mousemove', this.handleDragMove);
        window.removeEventListener('mouseup', this.handleDragEnd);
        window.removeEventListener('touchmove', this.handleDragMove);
        window.removeEventListener('touchend', this.handleDragEnd);

        if (typeof this.onEnd === 'function') {
            this.onEnd();
        }
    }
}
