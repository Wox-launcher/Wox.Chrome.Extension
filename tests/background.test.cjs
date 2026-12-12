const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const script = ts.transpile(fs.readFileSync(path.join(__dirname, "../src/background.ts"), "utf8"), {target: ts.ScriptTarget.ES2020});

function event() {
    const listeners = [];
    return {addListener: (fn) => listeners.push(fn), fire: (...args) => listeners.forEach((fn) => fn(...args))};
}

function worker(alarms = new Map()) {
    const ports = [];
    const runtime = {onInstalled: event(), onStartup: event(), onConnect: event(),
        connectNative: (name) => {
            assert.equal(name, "com.woxlauncher.browser");
            const port = {onMessage: event(), onDisconnect: event(), messages: [],
                postMessage(message) { this.messages.push(message); }};
            ports.push(port);
            return port;
        },
    };
    const alarmAPI = {onAlarm: event(), get: (name, cb) => cb(alarms.get(name)),
        create: (name, alarm) => alarms.set(name, alarm), clear: (name) => alarms.delete(name)};
    const tabs = {query: (_, cb) => cb([{id: 7, windowId: 2, index: 0, active: true, url: "https://example.org/"}])};
    for (const name of ["onCreated","onUpdated","onActivated","onRemoved","onMoved","onAttached","onDetached"]) tabs[name] = event();
    const windows = {getLastFocused: (_, cb) => cb({focused: true, id: 2}), onFocusChanged: event()};
    vm.runInNewContext(script, {chrome: {runtime, tabs, windows, alarms: alarmAPI}, navigator: {userAgent:"Firefox/140.0"}});
    return {ports, runtime, alarmAPI, tabs};
}

test("connecting and recovering from a Wox restart never requires a popup", () => {
    const alarms = new Map();
    const {ports, runtime} = worker(alarms);
    runtime.onStartup.fire();
    runtime.onInstalled.fire();
    assert.equal(ports.length, 1);
    ports[0].onDisconnect.fire();
    assert.ok(alarms.has("wox-native-reconnect"));

    // Simulate worker eviction while Wox is offline. The browser owns the alarm.
    const next = worker(alarms);
    next.alarmAPI.onAlarm.fire({name:"wox-native-reconnect"});
    assert.equal(next.ports.length, 1);
    const connected = next.ports[0];
    assert.equal(connected.messages[0].method, "hello");
    connected.onMessage.fire({method:"ready"});
    assert.equal(connected.messages[1].data[0].tabIndex, 0);
    assert.equal(alarms.size, 0);

    connected.onDisconnect.fire();
    next.alarmAPI.onAlarm.fire({name:"wox-native-reconnect"});
    assert.equal(next.ports.length, 2);
    next.ports[1].onMessage.fire({method:"ready"});
    connected.onDisconnect.fire();
    next.tabs.onRemoved.fire();
    assert.equal(next.ports[1].messages.at(-1).method, "tabs");
    assert.equal(next.ports.length, 2);
});

test("a popup reads the acknowledged connection and closing it leaves the host alive", () => {
    const {ports, runtime} = worker();
    const statuses = [];
    const popup = {name:"status", onDisconnect:event(), onMessage:event(), postMessage: (s) => statuses.push(s.status)};
    runtime.onConnect.fire(popup);
    assert.deepEqual(statuses, ["connecting"]);
    ports[0].onMessage.fire({method:"ready"});
    assert.equal(statuses.at(-1), "online");
    popup.onDisconnect.fire();
    ports[0].onDisconnect.fire();
    assert.equal(statuses.at(-1), "online");
});
