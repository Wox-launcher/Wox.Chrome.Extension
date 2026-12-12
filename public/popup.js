const badge = document.getElementById("badge");
const label = document.getElementById("connected");
const hint = document.getElementById("status");
const retry = document.getElementById("retry");
const background = chrome.runtime.connect({name: "status"});

background.onMessage.addListener(({status, detail}) => {
    badge.className = "badge is-" + status;
    label.textContent = {online: "Connected", connecting: "Connecting", offline: "Offline"}[status];
    hint.textContent = {
        online: "Your tabs are available in Wox.",
        connecting: "Waiting for Wox…",
        offline: "Enable “Connect browser extensions” in Wox’s Browser plugin settings. The extension retries automatically.",
    }[status];
    badge.title = detail || "";
    retry.hidden = status !== "offline";
});
retry.addEventListener("click", () => background.postMessage({method: "retry"}));
