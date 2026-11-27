// Xitter's API at https://xitter.sackettalum.net/api/v1 uses OAuth 2 Bearer
// tokens and does not require Twitter's x-client-transaction-id solver.
(function initXitterDeviceId() {
    try {
        if (!localStorage.device_id) {
            if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
                localStorage.device_id = crypto.randomUUID();
            } else {
                const uuid = new Array(36);
                for (let i = 0; i < 36; i++) {
                    uuid[i] = Math.floor(Math.random() * 16);
                }
                uuid[14] = 4;
                uuid[19] = (uuid[19] & ~(1 << 2)) | (1 << 3);
                uuid[8] = uuid[13] = uuid[18] = uuid[23] = "-";
                localStorage.device_id = uuid.map(x => x.toString(16)).join("");
            }
        }
    } catch (e) {
        console.warn("Unable to initialize device_id:", e);
    }
})();
