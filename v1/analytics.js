// Deliberately separate from the bridge, licensing and the site's visitor tracking.
(function () {
    "use strict";
    var toggle = document.getElementById("gsAnalytics");
    if (!toggle) return;
    var storageKey = "ghost-store.stats.v1";
    var visitor = "";
    var visible = !window.IntersectionObserver;
    var counted = false;

    function readVisitor() {
        try {
            var id = window.localStorage.getItem(storageKey);
            return /^store-[a-f0-9-]{36}$/.test(id) ? id : "";
        } catch (_) { return ""; }
    }

    function send(event, props) {
        if (!visitor) return;
        try {
            props.surface = "plugin_store";
            props.$current_url = "https://store.ghostproxifier.com/v1/";
            props.$pathname = "/v1/";
            props.$host = "store.ghostproxifier.com";
            props.$process_person_profile = false;
            props.$geoip_disable = true;
            props.$ip = null;
            fetch("https://t.ghostproxifier.com/capture/", {
                method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
                keepalive: true, headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    token: "phc_nF89Du7x954MRygk3pGNsnJ3GUdTZGeTKXXdnmJmwi9M", distinct_id: visitor,
                    event: event, properties: props
                })
            }).catch(function () {});
        } catch (_) { /* Analytics must never interrupt a store operation. */ }
    }

    function pageview() {
        if (!visitor || !visible || document.hidden || counted) return;
        counted = true;
        send("$pageview", {});
    }

    function sync() {
        visitor = readVisitor();
        toggle.checked = !!visitor;
        pageview();
    }
    toggle.addEventListener("change", function () {
        visitor = "";
        try {
            if (toggle.checked) visitor = "store-" + window.crypto.randomUUID();
            if (visitor) window.localStorage.setItem(storageKey, visitor);
            else window.localStorage.removeItem(storageKey);
        } catch (_) { /* Storage may be blocked in a third-party iframe. */ }
        toggle.checked = !!visitor;
        pageview();
    });
    window.addEventListener("storage", function (e) {
        if (e.key === storageKey || e.key === null) sync();
    });
    document.addEventListener("visibilitychange", pageview);
    // The host hides and reuses the same iframe when switching store tabs.
    if (window.IntersectionObserver) {
        new IntersectionObserver(function (records) {
            records.forEach(function (record) {
                visible = record.isIntersecting;
                if (!visible) counted = false;
                pageview();
            });
        }).observe(document.documentElement);
    }
    window.ghostStoreStats = {
        click: function (action, id, name, tier) {
            var props = { plugin_id: id, plugin_name: name };
            if (action === "install") send("plugin_install_click", props);
            if (action === "buy" && ["month", "quarter", "year"].indexOf(tier) >= 0) {
                props.tier = tier;
                send("plugin_buy_click", props);
            }
        }
    };
    sync();
    document.getElementById("gsAnalyticsLabel").hidden = false;
})();
