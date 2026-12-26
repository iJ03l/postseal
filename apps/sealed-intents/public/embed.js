(function (root) {
  var scriptEl = document.currentScript;
  var defaultOrigin = scriptEl && scriptEl.src ? new URL(scriptEl.src).origin : window.location.origin;

  function resolveEl(target) {
    if (typeof target === "string") return document.querySelector(target);
    return target;
  }

  function mount(target, opts) {
    var container = resolveEl(target);
    if (!container) throw new Error("PostsealEmbed: target element not found");
    opts = opts || {};

    var base = (opts.origin || defaultOrigin).replace(/\/$/, "");
    var params = new URLSearchParams({ embed: "1" });
    if (opts.to) params.set("to", String(opts.to));
    if (opts.amount != null) params.set("amount", String(opts.amount));
    if (opts.minOut != null) params.set("minOut", String(opts.minOut));
    if (opts.payout) params.set("payout", String(opts.payout));
    if (opts.tab) params.set("tab", String(opts.tab));
    if (opts.pair) params.set("pair", String(opts.pair));
    if (opts.spy) params.set("spy", "1");

    var iframe = document.createElement("iframe");
    iframe.src = base + "/?" + params.toString();
    iframe.title = opts.title || "Postseal Sealed Intents";
    iframe.allow = "clipboard-write";
    iframe.style.width = "100%";
    iframe.style.maxWidth = opts.spy ? "960px" : "460px";
    iframe.style.minHeight = opts.spy ? "660px" : "520px";
    iframe.style.border = "0";
    iframe.style.background = "transparent";
    iframe.style.display = "block";
    iframe.style.margin = "0 auto";

    function onMessage(ev) {
      if (ev.origin !== base) return;
      var data = ev.data;
      if (!data || data.source !== "postseal-sealed-intents") return;
      if (data.type === "resize" && typeof data.height === "number" && data.height > 200) {
        iframe.style.height = Math.ceil(data.height) + "px";
      }
      if (data.type === "ready" && typeof opts.onReady === "function") opts.onReady(data);
      if (data.type === "paid" && typeof opts.onPaid === "function") opts.onPaid(data);
      if (data.type === "swapped" && typeof opts.onSwapped === "function") opts.onSwapped(data);
      if (data.type === "claimed" && typeof opts.onClaimed === "function") opts.onClaimed(data);
      container.dispatchEvent(new CustomEvent("postseal:" + data.type, { detail: data }));
    }

    window.addEventListener("message", onMessage);
    container.innerHTML = "";
    container.appendChild(iframe);

    return {
      iframe: iframe,
      destroy: function () {
        window.removeEventListener("message", onMessage);
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      },
    };
  }

  root.PostsealEmbed = { mount: mount };

  if (scriptEl && scriptEl.dataset && scriptEl.dataset.target) {
    var autoOpts = {
      to: scriptEl.dataset.to,
      amount: scriptEl.dataset.amount,
      minOut: scriptEl.dataset.minOut,
      payout: scriptEl.dataset.payout,
      tab: scriptEl.dataset.tab,
      pair: scriptEl.dataset.pair,
      spy: scriptEl.dataset.spy === "1" || scriptEl.dataset.spy === "true",
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        mount(scriptEl.dataset.target, autoOpts);
      });
    } else {
      mount(scriptEl.dataset.target, autoOpts);
    }
  }
})(window);
