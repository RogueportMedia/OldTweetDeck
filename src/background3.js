const SUPPORTED_ORIGINS = [
    "https://xitter.sackettalum.net",
    "https://xitter.space",
];

function resolveTargetOrigin(request, sender) {
    const candidate = request?.origin || sender?.url || "";
    try {
        const parsed = new URL(candidate);
        if (SUPPORTED_ORIGINS.includes(parsed.origin)) {
            return parsed.origin;
        }
    } catch (e) {}
    return SUPPORTED_ORIGINS[0];
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "getcookie") {
        (async () => {
            try {
                const origin = resolveTargetOrigin(request, sender);
                const cookies = await chrome.cookies.getAll({ url: origin });
                sendResponse(cookies);
            } catch (error) {
                console.error("Failed to read Xitter cookies:", error);
                sendResponse([]);
            }
        })();
        return true;
    }
});
