export const BRIDGE = `<script>
(function () {
  var commenting = false;
  var editing = false;
  var picked = [];
  var outlines = null;
  function pieceOf(node) {
    return node && node.closest ? node.closest("[data-el]") : null;
  }
  function nodeOf(name) {
    return document.querySelector('[data-el="' + CSS.escape(name) + '"]');
  }
  function describe(name) {
    var node = nodeOf(name);
    if (!node) return null;
    var cs = getComputedStyle(node);
    return {
      el: name,
      text: node.children.length ? null : node.textContent,
      background: cs.backgroundColor,
      color: cs.color,
      fontSize: parseFloat(cs.fontSize),
      fontWeight: cs.fontWeight,
      padding: parseFloat(cs.paddingTop),
      radius: parseFloat(cs.borderTopLeftRadius),
      hidden: cs.display === "none"
    };
  }
  function outline(node, name, solid, index) {
    var box = node.getBoundingClientRect();
    var frame = document.createElement("div");
    frame.style.cssText = "position:absolute;pointer-events:none;border-radius:4px;left:" + (box.left + scrollX - 2) + "px;top:" + (box.top + scrollY - 2) + "px;width:" + (box.width + 4) + "px;height:" + (box.height + 4) + "px;border:2px " + (solid ? "solid" : "dashed") + " #4E6FFF";
    var tag = document.createElement("span");
    tag.textContent = (index ? index + " · " : "") + name;
    tag.style.cssText = "position:absolute;left:-2px;top:-21px;background:#4E6FFF;color:#fff;font:600 11px system-ui,sans-serif;padding:2px 6px;border-radius:4px 4px 4px 0;white-space:nowrap";
    frame.appendChild(tag);
    outlines.appendChild(frame);
  }
  function drawOutlines(hovered) {
    if (outlines) outlines.remove();
    outlines = document.createElement("div");
    outlines.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646";
    picked.forEach(function (name, index) {
      var node = nodeOf(name);
      if (node) outline(node, name, true, picked.length > 1 ? index + 1 : 0);
    });
    if (hovered && picked.indexOf(hovered.getAttribute("data-el")) === -1) outline(hovered, hovered.getAttribute("data-el"), false, 0);
    document.body.appendChild(outlines);
  }
  function palette() {
    var counts = {};
    var nodes = document.body ? document.body.getElementsByTagName("*") : [];
    for (var i = 0; i < nodes.length && i < 3000; i++) {
      var cs = getComputedStyle(nodes[i]);
      [cs.backgroundColor, cs.color].forEach(function (value) {
        if (!value || value === "transparent" || value.replace(/ /g, "").slice(-3) === ",0)") return;
        counts[value] = (counts[value] || 0) + 1;
      });
    }
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 12);
  }
  ["gesturestart", "gesturechange", "gestureend"].forEach(function (type) {
    document.addEventListener(type, function (event) { event.preventDefault(); }, { passive: false });
  });
  document.addEventListener("mousemove", function (event) {
    if (!editing) return;
    drawOutlines(pieceOf(event.target));
  });
  document.addEventListener("click", function (event) {
    if (!editing) return;
    event.preventDefault();
    event.stopPropagation();
    var target = pieceOf(event.target);
    if (!target) return;
    var name = target.getAttribute("data-el");
    if (event.shiftKey) {
      var at = picked.indexOf(name);
      if (at === -1) picked.push(name);
      else picked.splice(at, 1);
    } else {
      picked = [name];
    }
    drawOutlines(null);
    parent.postMessage({ type: "edit-pick", els: picked.slice(), info: picked.length ? describe(picked[0]) : null }, "*");
  }, true);
  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data || {};
    if (data.type === "mode") {
      commenting = !!data.comment;
      editing = !!data.edit;
      if (!editing) {
        picked = [];
        if (outlines) outlines.remove();
      }
      document.documentElement.style.cursor = commenting || editing ? "crosshair" : "";
      if (editing) parent.postMessage({ type: "edit-ready", palette: palette() }, "*");
    }
    if (data.type === "edit-select") {
      picked = (data.els || []).filter(function (name) { return !!nodeOf(name); });
      drawOutlines(null);
      parent.postMessage({ type: "edit-pick", els: picked.slice(), info: picked.length ? describe(picked[0]) : null }, "*");
    }
    if (data.type === "edit-apply") {
      (data.els || []).forEach(function (name) {
        var node = nodeOf(name);
        if (!node) return;
        if (data.prop === "text") node.textContent = data.value;
        else node.style.setProperty(data.prop, data.value);
      });
      drawOutlines(null);
      if (picked.length) parent.postMessage({ type: "edit-info", info: describe(picked[0]) }, "*");
    }
    if (data.type === "pins") drawPins(data.pins || []);
    if (data.type === "settle") settle(data.id);
    if (data.type === "probe") {
      var hit = document.elementFromPoint(data.x * innerWidth, data.y * innerHeight);
      var piece = hit && hit.closest("[data-el]");
      parent.postMessage({ type: "probed", id: data.id, el: piece ? piece.getAttribute("data-el") : null }, "*");
    }
    if (data.type === "boxes") whenSettled().then(function () { measure(data.id); });
  });
  function measure(id) {
    var boxes = {};
    document.querySelectorAll("[data-el]").forEach(function (node) {
      var name = node.getAttribute("data-el");
      var box = node.getBoundingClientRect();
      if (!name || boxes[name] || (!box.width && !box.height)) return;
      boxes[name] = { left: (box.left + scrollX) / innerWidth, top: (box.top + scrollY) / innerHeight, width: box.width / innerWidth, height: box.height / innerHeight };
    });
    parent.postMessage({ type: "boxes", id: id, boxes: boxes }, "*");
  }
  document.addEventListener("click", function (event) {
    if (!commenting) return;
    event.preventDefault();
    event.stopPropagation();
    var target = event.target.closest("[data-el]");
    parent.postMessage({ type: "pick", el: target ? target.getAttribute("data-el") : null }, "*");
  }, true);
  function nextFrame() {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () { resolve(); });
      setTimeout(resolve, 250);
    });
  }
  function loaded() {
    if (document.readyState === "complete") return Promise.resolve();
    return new Promise(function (resolve) { addEventListener("load", function () { resolve(); }, { once: true }); });
  }
  var settled = null;
  function whenSettled() {
    var fonts = function () { return document.fonts ? document.fonts.ready : null; };
    if (!settled) settled = loaded().then(nextFrame).then(fonts).then(nextFrame, nextFrame).then(nextFrame);
    return settled;
  }
  function settle(id) {
    whenSettled().then(function () {
      parent.postMessage({ type: "settled", id: id }, "*");
    });
  }
  function drawPins(pins) {
    var old = document.getElementById("__screenbook_pins");
    if (old) old.remove();
    var layer = document.createElement("div");
    layer.id = "__screenbook_pins";
    layer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647";
    pins.forEach(function (pin) {
      var target = pin.el && document.querySelector('[data-el="' + CSS.escape(pin.el) + '"]');
      if (!target) return;
      var box = target.getBoundingClientRect();
      var badge = document.createElement("button");
      badge.textContent = pin.count;
      badge.title = pin.el;
      var left = box.right + 6;
      if (left + 26 > document.documentElement.clientWidth) left = box.left - 32;
      if (left < 0) left = box.right - 30;
      var top = Math.max(0, box.top - 14);
      badge.style.cssText = "position:absolute;left:" + (left + scrollX) + "px;top:" + (top + scrollY) + "px;width:26px;height:26px;border-radius:50% 50% 50% 3px;border:2px solid #fff;background:" + pin.color + ";color:#fff;font:700 11px system-ui,sans-serif;display:grid;place-items:center;box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:pointer;padding:0";
      badge.addEventListener("click", function (event) {
        event.stopPropagation();
        parent.postMessage({ type: "open", el: pin.el }, "*");
      });
      layer.appendChild(badge);
    });
    document.body.appendChild(layer);
  }
  var names = [];
  document.querySelectorAll("[data-el]").forEach(function (node) {
    var name = node.getAttribute("data-el");
    if (name && names.indexOf(name) === -1) names.push(name);
  });
  parent.postMessage({ type: "ready", els: names }, "*");
})();
</script>`;
