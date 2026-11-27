function ensureModalStyles() {
    if (document.getElementById("otd-modal-styles")) return;
    const style = document.createElement("style");
    style.id = "otd-modal-styles";
    style.textContent = /*css*/`
.otd-modal {
    position: fixed;
    z-index: 9999;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    overflow: auto;
    background-color: rgba(0, 0, 0, 0.55);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    box-sizing: border-box;
}

.otd-modal-content {
    width: min(520px, 100%);
    border-radius: 12px;
    padding: 24px;
    background-color: #ffffff;
    color: #0f1419;
    position: relative;
    max-height: 85vh;
    overflow-y: auto;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 14px;
    line-height: 1.5;
    animation: otd-opac 0.18s ease-out;
}
html.dark .otd-modal-content {
    background-color: #15202b;
    color: #f7f9f9;
    border: 1px solid #38444d;
}
@keyframes otd-opac {
    0% { opacity: 0; transform: translateY(6px); }
    100% { opacity: 1; transform: translateY(0); }
}

.otd-modal-close {
    color: #8899a6;
    font-size: 22px;
    font-weight: bold;
    top: 10px;
    right: 14px;
    position: absolute;
    cursor: pointer;
    line-height: 1;
}
.otd-modal-close:hover,
.otd-modal-close:focus {
    color: #0f1419;
    text-decoration: none;
}
html.dark .otd-modal-close:hover,
html.dark .otd-modal-close:focus {
    color: #ffffff;
}
.xitter-token-form h2 {
    margin: 0 0 8px 0;
    font-size: 20px;
    font-weight: 700;
}
.xitter-token-form p {
    margin: 0 0 12px 0;
    color: #536471;
}
html.dark .xitter-token-form p {
    color: #8b98a5;
}
.xitter-token-form a {
    color: #1d9bf0;
    text-decoration: none;
}
.xitter-token-form a:hover {
    text-decoration: underline;
}
.xitter-token-form input[type="password"],
.xitter-token-form input[type="text"] {
    width: 100%;
    box-sizing: border-box;
    padding: 10px 12px;
    border-radius: 6px;
    border: 1px solid #cfd9de;
    background: #ffffff;
    color: #0f1419;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 13px;
    margin-bottom: 12px;
}
html.dark .xitter-token-form input[type="password"],
html.dark .xitter-token-form input[type="text"] {
    background: #1e2732;
    border-color: #38444d;
    color: #f7f9f9;
}
.xitter-token-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
}
.xitter-token-btn {
    padding: 9px 16px;
    border-radius: 9999px;
    border: 1px solid transparent;
    font-weight: 700;
    font-size: 14px;
    cursor: pointer;
    background: #1d9bf0;
    color: #ffffff;
}
.xitter-token-btn:hover:not(:disabled) {
    background: #1a8cd8;
}
.xitter-token-btn:disabled {
    opacity: 0.6;
    cursor: default;
}
.xitter-token-btn-secondary {
    background: transparent;
    border-color: #cfd9de;
    color: inherit;
}
html.dark .xitter-token-btn-secondary {
    border-color: #536471;
}
.xitter-token-btn-secondary:hover:not(:disabled) {
    background: rgba(128, 128, 128, 0.14);
}
.xitter-token-btn-danger {
    background: #f4212e;
    color: #ffffff;
}
.xitter-token-btn-danger:hover:not(:disabled) {
    background: #dc1e29;
}
.xitter-token-divider {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 14px 0;
    color: #536471;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
}
.xitter-token-divider::before,
.xitter-token-divider::after {
    content: "";
    flex: 1;
    border-top: 1px solid #eff3f4;
}
html.dark .xitter-token-divider::before,
html.dark .xitter-token-divider::after {
    border-top-color: #38444d;
}
.xitter-token-status {
    margin: 8px 0 0 0;
    font-size: 13px;
    min-height: 18px;
}
.xitter-token-status.is-error {
    color: #f4212e;
}
.xitter-token-status.is-success {
    color: #00ba7c;
}
`;
    (document.head || document.documentElement).appendChild(style);
}

function createModal(html, className, onclose, canclose) {
    ensureModalStyles();
    const modal = document.createElement("div");
    modal.classList.add("otd-modal");
    const modal_content = document.createElement("div");
    modal_content.classList.add("otd-modal-content");
    if (className) modal_content.classList.add(className);
    modal_content.innerHTML = html;
    modal.appendChild(modal_content);

    const allowDismiss = canclose !== false;
    function removeModal() {
        modal.remove();
        document.dispatchEvent(new Event("findActiveTweet"));
        document.removeEventListener("keydown", escapeEvent);
        if (onclose) onclose();
        const modals = document.getElementsByClassName("modal");
        if (modals.length === 0 && document.body) {
            document.body.style.overflowY = "auto";
        }
    }
    modal.removeModal = removeModal;

    function escapeEvent(e) {
        if (!allowDismiss) return;
        if (e.key === "Escape" || (e.altKey && e.keyCode === 78)) {
            if (typeof canclose !== "function" || canclose()) removeModal();
        }
    }

    if (allowDismiss) {
        const close = document.createElement("span");
        close.classList.add("otd-modal-close");
        close.title = "ESC";
        close.innerHTML = "&times;";
        close.addEventListener("click", removeModal);
        modal_content.appendChild(close);
        modal.addEventListener("click", e => {
            if (e.target === modal && (typeof canclose !== "function" || canclose())) {
                removeModal();
            }
        });
    }

    if (document.body) {
        document.body.style.overflowY = "hidden";
    }
    document.addEventListener("keydown", escapeEvent);
    (document.body || document.documentElement).appendChild(modal);
    return modal;
}

window.createModal = createModal;
window.ensureModalStyles = ensureModalStyles;
