const hostName = "com.woxlauncher.browser";
const retryAlarm = "wox-native-reconnect";
type Status = "offline" | "connecting" | "online";

let port: chrome.runtime.Port | undefined;
let connectionStatus: Status = "offline";
let detail = "";
let attemptStarted = 0;
const popups = new Set<chrome.runtime.Port>();

function publish(next: Status, message = "") {
    connectionStatus = next;
    detail = message;
    for (const popup of popups) popup.postMessage({status: connectionStatus, detail});
}

// A browser alarm survives a suspended MV3 worker. Keep it armed until Core
// acknowledges the handshake, including when the native host cannot be started.
function armRetry() {
    chrome.alarms.get(retryAlarm, (alarm) => {
        if (!alarm && connectionStatus !== "online") {
            chrome.alarms.create(retryAlarm, {periodInMinutes: 1});
        }
    });
}

function browserID(): string {
    const nav = navigator as Navigator & {brave?: unknown; userAgentData?: {brands: Array<{brand: string}>}};
    if (/Firefox\//.test(nav.userAgent)) return "firefox";
    if (/Edg\//.test(nav.userAgent)) return "edge";
    if (/OPR\//.test(nav.userAgent)) return "opera";
    if (nav.brave) return "brave";
    const brands = nav.userAgentData?.brands;
    if (brands?.some(({brand}) => brand === "Chromium") && !brands.some(({brand}) => brand === "Google Chrome")) return "chromium";
    return "chrome";
}

function connect() {
    if (port) return;
    publish("connecting");
    attemptStarted = Date.now();
    armRetry();
    let current: chrome.runtime.Port;
    try {
        current = chrome.runtime.connectNative(hostName);
    } catch (error) {
        publish("offline", String(error));
        return;
    }
    port = current;
    current.onDisconnect.addListener(() => {
        const reason = chrome.runtime.lastError?.message;
        if (port !== current) return;
        port = undefined;
        publish("offline", reason);
        armRetry();
    });
    current.onMessage.addListener((message) => {
        if (port !== current) return;
        if (message.method === "ready") {
            chrome.alarms.clear(retryAlarm);
            publish("online");
            syncTabs();
        } else if (message.method === "highlightTab") {
            const {tabId, windowId} = message.data;
            chrome.tabs.update(tabId, {active: true}, () => {
                if (!chrome.runtime.lastError) chrome.windows.update(windowId, {focused: true});
            });
        } else if (message.method === "openUrl") {
            chrome.tabs.create({url: message.data});
        }
    });
    current.postMessage({method: "hello", data: browserID()});
}

// Coalesce events arriving during a snapshot. A previous connection's
// asynchronous query must never overwrite tabs after a reconnect.
let syncing = false;
let dirty = false;
function syncTabs() {
    const current = port;
    if (!current || connectionStatus !== "online") return;
    if (syncing) {
        dirty = true;
        return;
    }
    syncing = true;
    chrome.windows.getLastFocused({}, (win) => {
        const focused = !chrome.runtime.lastError && win?.focused ? win.id : undefined;
        chrome.tabs.query({}, (tabs) => {
            if (!chrome.runtime.lastError && current === port) {
                current.postMessage({method: "tabs", data: tabs.map((tab) => ({
                    tabId: tab.id, windowId: tab.windowId, tabIndex: tab.index,
                    title: tab.title, url: tab.url, pinned: tab.pinned,
                    highlighted: tab.active && tab.windowId === focused,
                }))});
            }
            syncing = false;
            if (dirty) {
                dirty = false;
                syncTabs();
            }
        });
    });
}

chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.alarms.onAlarm.addListener(({name}) => {
    if (name !== retryAlarm || connectionStatus === "online") return;
    if (port && Date.now() - attemptStarted >= 60_000) {
        const stale = port;
        port = undefined;
        stale.disconnect();
    }
    connect();
});
chrome.tabs.onCreated.addListener(syncTabs);
chrome.tabs.onUpdated.addListener((_id, changes) => {
    if ("url" in changes || "title" in changes || "pinned" in changes) syncTabs();
});
chrome.tabs.onActivated.addListener(syncTabs);
chrome.tabs.onRemoved.addListener(syncTabs);
chrome.tabs.onMoved.addListener(syncTabs);
chrome.tabs.onAttached.addListener(syncTabs);
chrome.tabs.onDetached.addListener(syncTabs);
chrome.tabs.onReplaced?.addListener(syncTabs);
chrome.windows.onFocusChanged.addListener(syncTabs);

// The popup subscribes to state; closing it only removes the subscriber.
chrome.runtime.onConnect.addListener((popup) => {
    if (popup.name !== "status") return;
    popups.add(popup);
    popup.onDisconnect.addListener(() => popups.delete(popup));
    popup.onMessage.addListener((message) => {
        if (message.method === "retry") connect();
    });
    popup.postMessage({status: connectionStatus, detail});
});

connect();
