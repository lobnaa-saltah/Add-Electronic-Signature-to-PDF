export function createDropdownCheckIcon() {
    const checkSpan = document.createElement('span');
    checkSpan.className = 'sig-dropdown-option-check';
    checkSpan.setAttribute('aria-hidden', 'true');

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

    const polyline = document.createElementNS(svgNS, 'polyline');
    polyline.setAttribute('points', '20 6 9 17 4 12');
    svg.appendChild(polyline);
    checkSpan.appendChild(svg);
    return checkSpan;
}

export class TargetPageDropdown {
    constructor({
        dropdownEl,
        buttonEl,
        textEl,
        menuEl,
        onChange = null
    } = {}) {
        this.dropdownEl = dropdownEl || null;
        this.buttonEl = buttonEl || null;
        this.textEl = textEl || null;
        this.menuEl = menuEl || null;
        this.onChange = onChange;

        this.totalPages = 0;
        this.targetPage = '1';
    }

    init() {
        if (!this.buttonEl || !this.dropdownEl) return;

        this.buttonEl.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this.buttonEl.disabled) return;
            this.toggleMenu();
        });

        document.addEventListener('click', (e) => {
            if (this.dropdownEl && !this.dropdownEl.contains(e.target)) {
                this.closeMenu();
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.closeMenu();
            }
        });
    }

    setDocumentPageCount(totalPages) {
        const normalizedTotal = Math.max(0, parseInt(totalPages, 10) || 0);
        this.totalPages = normalizedTotal;

        if (normalizedTotal <= 1) {
            this.targetPage = '1';
        } else if (this.targetPage !== 'last') {
            const parsedPage = parseInt(this.targetPage, 10);
            if (!parsedPage || parsedPage < 1 || parsedPage >= normalizedTotal) {
                this.targetPage = '1';
            }
        }

        this.renderOptions();
    }

    reset() {
        this.totalPages = 0;
        this.targetPage = '1';
        this.closeMenu();
        this.renderOptions();
    }

    toggleMenu(forceOpen) {
        if (!this.dropdownEl || !this.buttonEl) return;
        const willOpen = typeof forceOpen === 'boolean'
            ? forceOpen
            : !this.dropdownEl.classList.contains('is-open');
        this.dropdownEl.classList.toggle('is-open', willOpen);
        this.buttonEl.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }

    closeMenu() {
        this.toggleMenu(false);
    }

    setTargetPage(value, notify = false) {
        const total = this.totalPages || 0;
        let nextTarget = '1';

        if (value === 'last' && total > 1) {
            nextTarget = 'last';
        } else {
            const parsed = parseInt(value, 10);
            if (total > 1 && parsed === total) {
                nextTarget = 'last';
            } else if (parsed >= 1 && (total === 0 || parsed <= total)) {
                nextTarget = String(parsed);
            }
        }

        this.targetPage = nextTarget;
        this.syncUI();
        this.closeMenu();

        if (notify && typeof this.onChange === 'function') {
            this.onChange({
                targetPage: nextTarget,
                isLastPage: this.isLastPageSelected(),
                pageNumber: this.getTargetPageNumber(total),
                pageIndex: this.getTargetPageIndex(total)
            });
        }
    }

    isLastPageSelected() {
        const total = this.totalPages || 0;
        return total > 1 && this.targetPage === 'last';
    }

    getTargetPageNumber(totalPages = this.totalPages) {
        const total = Math.max(0, parseInt(totalPages, 10) || 0);
        if (total <= 1) return 1;
        if (this.targetPage === 'last') return total;

        const parsed = parseInt(this.targetPage, 10);
        if (!parsed || parsed < 1 || parsed > total) {
            return 1;
        }
        return parsed;
    }

    getTargetPageIndex(totalPages = this.totalPages) {
        const total = Math.max(0, parseInt(totalPages, 10) || 0);
        if (total === 0) return -1;
        return this.getTargetPageNumber(total) - 1;
    }

    getOptionLabel(value, total = this.totalPages) {
        if (total > 1 && (value === 'last' || parseInt(value, 10) === total)) {
            return `صفحة ${total} (الأخيرة)`;
        }
        if (value === 'last') {
            return 'صفحة 1';
        }
        return `صفحة ${value}`;
    }

    getShortPageLabel() {
        const total = this.totalPages || 0;
        const pageNum = this.getTargetPageNumber(total);
        const isLastMultiPage = total > 1 && this.isLastPageSelected();
        return isLastMultiPage ? `صفحة ${pageNum} (الأخيرة)` : `صفحة ${pageNum}`;
    }

    getPanelPageLabel() {
        const total = this.totalPages || 0;
        const pageNum = this.getTargetPageNumber(total);
        return total > 0 ? `صفحة ${pageNum} من ${total}` : this.getShortPageLabel();
    }

    createOptionItem(value, label) {
        const li = document.createElement('li');
        li.setAttribute('role', 'none');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sig-dropdown-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('data-page-value', value);

        const textSpan = document.createElement('span');
        textSpan.textContent = label;

        const checkSpan = createDropdownCheckIcon();

        btn.append(textSpan, checkSpan);
        btn.addEventListener('click', () => {
            this.setTargetPage(value, true);
        });

        li.appendChild(btn);
        return li;
    }

    syncUI() {
        const total = this.totalPages || 0;
        if (this.textEl) {
            this.textEl.textContent = this.getOptionLabel(this.targetPage, total);
        }
        if (this.buttonEl) {
            this.buttonEl.disabled = total <= 0;
        }
        if (this.menuEl) {
            this.menuEl.querySelectorAll('.sig-dropdown-option').forEach((optBtn) => {
                const isSelected = optBtn.getAttribute('data-page-value') === this.targetPage;
                optBtn.classList.toggle('is-selected', isSelected);
                optBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });
        }
    }

    renderOptions() {
        const menu = this.menuEl;
        const total = this.totalPages || 0;

        if (menu) {
            menu.innerHTML = '';
            if (total <= 1) {
                menu.appendChild(
                    this.createOptionItem('1', this.getOptionLabel('1', total))
                );
            } else {
                for (let pageNum = 1; pageNum < total; pageNum++) {
                    const val = String(pageNum);
                    menu.appendChild(
                        this.createOptionItem(val, this.getOptionLabel(val, total))
                    );
                }
                menu.appendChild(
                    this.createOptionItem('last', this.getOptionLabel('last', total))
                );
            }
        }

        this.syncUI();
    }
}
