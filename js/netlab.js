/* Blackbat Net Lab: network simulation, IOS/PC command line, Packet Tracer-style workspace */
(function () {
  "use strict";

  var NL = (typeof window !== "undefined" ? window : globalThis).BBNetLab;
  if (!NL) return;

  /* =====================================================================
     IPv4 helpers
     ===================================================================== */

  function parseIp(s) {
    var m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*$/.exec(String(s == null ? "" : s));
    if (!m) return null;
    var n = 0;
    for (var i = 1; i <= 4; i++) {
      var o = +m[i];
      if (o > 255) return null;
      n = n * 256 + o;
    }
    return n;
  }

  function ipStr(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
  }

  function isIp(s) {
    return parseIp(s) !== null;
  }

  function isMask(s) {
    var n = parseIp(s);
    if (n === null) return false;
    var inv = ~n >>> 0;
    return ((inv + 1) & inv) === 0;
  }

  function prefixOf(mask) {
    var n = parseIp(mask);
    var c = 0;
    for (var i = 0; i < 32; i++) if (n & (1 << i)) c++;
    return c;
  }

  function maskOfPrefix(p) {
    return p <= 0 ? "0.0.0.0" : ipStr((0xffffffff << (32 - p)) >>> 0);
  }

  function netOf(ip, mask) {
    return (parseIp(ip) & parseIp(mask)) >>> 0;
  }

  function inNet(ip, netIp, mask) {
    return netOf(ip, mask) === netOf(netIp, mask);
  }

  function overlaps(ipA, maskA, ipB, maskB) {
    var m = maskOfPrefix(Math.min(prefixOf(maskA), prefixOf(maskB)));
    return netOf(ipA, m) === netOf(ipB, m);
  }

  function pad(s, n) {
    s = String(s);
    while (s.length < n) s += " ";
    return s;
  }

  function padL(s, n) {
    s = String(s);
    while (s.length < n) s = " " + s;
    return s;
  }

  function shortPort(name) {
    return String(name)
      .replace("FastEthernet", "Fa")
      .replace("GigabitEthernet", "Gig")
      .replace("Serial", "S");
  }

  function cdpPort(name) {
    return String(name)
      .replace("FastEthernet", "Fas ")
      .replace("GigabitEthernet", "Gig ")
      .replace("Serial", "Ser ");
  }

  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  /* =====================================================================
     Topology queries
     ===================================================================== */

  function D(net, id) {
    return net.devices[id];
  }

  function allPorts(net, id) {
    var d = D(net, id);
    if (d.kind === "pc") return [d.nic.name];
    if (d.kind === "switch") return Object.keys(d.ports);
    return Object.keys(d.interfaces);
  }

  function adminUp(net, id, port) {
    var d = D(net, id);
    if (!d) return false;
    if (d.kind === "pc") return port === d.nic.name && d.nic.up !== false;
    if (d.kind === "switch") return !!d.ports[port] && !d.ports[port].shutdown;
    return !!d.interfaces[port] && !d.interfaces[port].shutdown;
  }

  function linkAt(net, id, port) {
    for (var k = 0; k < net.links.length; k++) {
      var l = net.links[k];
      if (l.a[0] === id && l.a[1] === port) return { link: l, self: l.a, peer: l.b };
      if (l.b[0] === id && l.b[1] === port) return { link: l, self: l.b, peer: l.a };
    }
    return null;
  }

  function linksOf(net, id) {
    return net.links.filter(function (l) {
      return l.a[0] === id || l.b[0] === id;
    });
  }

  function linkUp(net, l) {
    return adminUp(net, l.a[0], l.a[1]) && adminUp(net, l.b[0], l.b[1]);
  }

  function isDceEnd(net, id, port) {
    var la = linkAt(net, id, port);
    return !!(la && la.link.type === "serial" && la.link.dce === id);
  }

  function serialClocked(net, l) {
    var end = l.a[0] === l.dce ? l.a : l.b;
    var i = D(net, end[0]).interfaces[end[1]];
    return !!(i && i.clockRate);
  }

  function portStatus(net, id, port) {
    if (!adminUp(net, id, port)) return { status: "administratively down", protocol: "down" };
    var la = linkAt(net, id, port);
    if (!la || !adminUp(net, la.peer[0], la.peer[1])) return { status: "down", protocol: "down" };
    if (la.link.type === "serial" && !serialClocked(net, la.link)) return { status: "up", protocol: "down" };
    return { status: "up", protocol: "up" };
  }

  function portOper(net, id, port) {
    return portStatus(net, id, port).protocol === "up";
  }

  function vlanStatus(net, id) {
    var d = D(net, id);
    var v = d.vlan1 || { shutdown: true };
    if (v.shutdown) return { status: "administratively down", protocol: "down" };
    if (d.kind !== "switch") return { status: "down", protocol: "down" };
    var any = allPorts(net, id).some(function (p) { return portOper(net, id, p); });
    return any ? { status: "up", protocol: "up" } : { status: "up", protocol: "down" };
  }

  function l3Ifaces(net, id) {
    var d = D(net, id);
    var out = [];
    if (d.kind === "pc") {
      if (isIp(d.nic.ip) && isMask(d.nic.mask)) {
        out.push({ name: d.nic.name, ip: d.nic.ip, mask: d.nic.mask, oper: portOper(net, id, d.nic.name) });
      }
    } else if (d.kind === "router") {
      Object.keys(d.interfaces).forEach(function (n) {
        var i = d.interfaces[n];
        if (isIp(i.ip) && isMask(i.mask)) out.push({ name: n, ip: i.ip, mask: i.mask, oper: portOper(net, id, n) });
      });
    }
    return out;
  }

  function ifaceIp(net, id, port) {
    var d = D(net, id);
    if (!d || !port) return null;
    if (d.kind === "pc") return isIp(d.nic.ip) ? d.nic.ip : null;
    if (d.kind === "router" && d.interfaces[port] && isIp(d.interfaces[port].ip)) return d.interfaces[port].ip;
    return null;
  }

  function ownerOf(net, ip) {
    var ids = Object.keys(net.devices);
    for (var k = 0; k < ids.length; k++) {
      var hit = l3Ifaces(net, ids[k]).filter(function (i) { return i.ip === ip; })[0];
      if (hit) return { dev: ids[k], port: hit.name };
    }
    return null;
  }

  function macOf(net, id, port) {
    var d = D(net, id);
    if (d.kind === "pc") return d.nic.mac;
    if (d.kind === "switch") {
      var idx = allPorts(net, id).indexOf(port) + 1;
      return d.mac.slice(0, 12) + (idx < 16 ? "0" : "") + idx.toString(16).toUpperCase();
    }
    var n = Object.keys(d.interfaces).indexOf(port) + 1;
    return d.macBase + (n < 16 ? "0" : "") + n.toString(16).toUpperCase();
  }

  function eui64(mac) {
    var hex = mac.replace(/\./g, "");
    var first = (parseInt(hex.slice(0, 2), 16) ^ 2).toString(16);
    var full = (first.length < 2 ? "0" : "") + first + hex.slice(2, 6) + "FFFE" + hex.slice(6);
    var groups = [];
    for (var i = 0; i < 16; i += 4) groups.push(full.slice(i, i + 4).replace(/^0+(?=.)/, ""));
    return ("FE80::" + groups.join(":")).toUpperCase();
  }

  /* Endpoints reachable at layer 2 from a port, walking through switches. */
  function segment(net, id, port) {
    var start = linkAt(net, id, port);
    if (!start || start.link.type !== "ethernet" || !linkUp(net, start.link)) return [];
    var out = [];
    var seenSw = {};
    var queue = [{ end: start.peer, path: [id, start.peer[0]] }];
    while (queue.length) {
      var q = queue.shift();
      var devId = q.end[0];
      var d = D(net, devId);
      if (d.kind === "switch") {
        if (seenSw[devId]) continue;
        seenSw[devId] = true;
        linksOf(net, devId).forEach(function (l) {
          if (l.type !== "ethernet" || !linkUp(net, l)) return;
          var other = l.a[0] === devId ? l.b : l.a;
          if (other[0] === id && other[1] === port) return;
          queue.push({ end: other, path: q.path.concat(other[0]) });
        });
      } else {
        out.push({ dev: devId, port: q.end[1], path: q.path });
      }
    }
    return out;
  }

  /* =====================================================================
     Routing
     ===================================================================== */

  function lookupIn(table, ip) {
    var n = parseIp(ip);
    var best = null;
    table.forEach(function (e) {
      if (((n & parseIp(e.mask)) >>> 0) === parseIp(e.network) && (!best || e.prefix > best.prefix)) best = e;
    });
    return best;
  }

  function routeTable(net, id) {
    var d = D(net, id);
    if (d.kind !== "router") return [];
    var conn = [];
    l3Ifaces(net, id).forEach(function (i) {
      if (!i.oper) return;
      conn.push({ code: "C", network: ipStr(netOf(i.ip, i.mask)), mask: i.mask, prefix: prefixOf(i.mask), iface: i.name, nextHop: "", l2nh: "" });
    });
    var installed = [];
    var pending = d.routes.filter(function (r) { return isIp(r.network) && isMask(r.mask); });
    for (var pass = 0; pass < 5 && pending.length; pass++) {
      var still = [];
      pending.forEach(function (r) {
        var ent = null;
        var base = { code: "S", network: r.network, mask: r.mask, prefix: prefixOf(r.mask), nextHop: r.nextHop || "" };
        if (r.iface) {
          if (portOper(net, id, r.iface)) {
            ent = base;
            ent.iface = r.iface;
            ent.l2nh = isIp(r.nextHop) ? r.nextHop : "";
          }
        } else if (isIp(r.nextHop)) {
          var via = lookupIn(conn.concat(installed), r.nextHop);
          if (via) {
            ent = base;
            ent.iface = via.iface;
            ent.l2nh = via.code === "C" ? r.nextHop : via.l2nh || via.nextHop;
          }
        }
        if (ent) installed.push(ent);
        else still.push(r);
      });
      if (still.length === pending.length) break;
      pending = still;
    }
    return conn.concat(installed).sort(function (a, b) {
      var na = parseIp(a.network);
      var nb = parseIp(b.network);
      return na !== nb ? na - nb : a.prefix - b.prefix;
    });
  }

  /* =====================================================================
     Packet walk: forwards one packet hop by hop through the current state
     ===================================================================== */

  var MAX_STEPS = 600;

  function initTtl(net, id) {
    return D(net, id).kind === "router" ? 255 : 128;
  }

  function walk(net, srcId, dstIp, opts) {
    opts = opts || {};
    var cur = srcId;
    var inPort = null;
    var ttl = opts.ttl != null ? opts.ttl : initTtl(net, srcId);
    var hops = [];
    var arp = [];

    function fail(reason, extra) {
      var o = { result: reason, at: cur, inPort: inPort, hops: hops, arp: arp };
      if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
      return o;
    }

    for (var step = 0; step < MAX_STEPS; step++) {
      var d = D(net, cur);
      var mine = l3Ifaces(net, cur).filter(function (i) { return i.oper && i.ip === dstIp; })[0];
      if (mine || (step === 0 && /^127\./.test(dstIp))) {
        return { result: "ok", at: cur, atPort: mine ? mine.name : null, inPort: inPort, hops: hops, arp: arp };
      }
      var egress;
      var nh;
      if (d.kind === "pc") {
        if (step > 0) return fail("drop");
        var nic = d.nic;
        if (!isIp(nic.ip) || !isMask(nic.mask)) return fail("nosrc");
        if (!portOper(net, cur, nic.name)) return fail("nolink");
        if (inNet(dstIp, nic.ip, nic.mask)) nh = dstIp;
        else if (!isIp(d.gateway)) return fail("nogw");
        else if (!inNet(d.gateway, nic.ip, nic.mask)) return fail("gwoff", { nh: d.gateway });
        else nh = d.gateway;
        egress = nic.name;
      } else if (d.kind === "router") {
        if (step > 0) {
          ttl -= 1;
          if (ttl <= 0) return fail("ttl");
        }
        var r = lookupIn(routeTable(net, cur), dstIp);
        if (!r) return fail("unreach");
        egress = r.iface;
        nh = r.code === "C" ? dstIp : r.l2nh || dstIp;
      } else {
        return fail("drop");
      }

      var la = linkAt(net, cur, egress);
      if (!la || !portOper(net, cur, egress)) return fail("nolink");
      var next;
      var nextPort;
      var path;
      if (la.link.type === "serial") {
        next = la.peer[0];
        nextPort = la.peer[1];
        path = [cur, next];
      } else {
        var target = null;
        segment(net, cur, egress).some(function (e) {
          var own = l3Ifaces(net, e.dev).filter(function (i) {
            return i.name === e.port && i.oper && i.ip === nh;
          })[0];
          if (own) target = e;
          return !!own;
        });
        if (!target) return fail("arp", { nh: nh, egress: egress });
        arp.push(cur + "|" + nh + "|" + target.dev + "|" + target.port);
        var myIp = ifaceIp(net, cur, egress);
        if (myIp) arp.push(target.dev + "|" + myIp + "|" + cur + "|" + egress);
        next = target.dev;
        nextPort = target.port;
        path = target.path;
      }
      hops.push({ from: cur, out: egress, nh: nh, to: next, inPort: nextPort, path: path, serial: la.link.type === "serial" });
      cur = next;
      inPort = nextPort;
    }
    return fail("ttl");
  }

  function srcIpFor(net, id, dstIp) {
    var d = D(net, id);
    if (d.kind === "pc") return isIp(d.nic.ip) ? d.nic.ip : null;
    var own = l3Ifaces(net, id).filter(function (i) { return i.oper && i.ip === dstIp; })[0];
    if (own) return own.ip;
    var r = lookupIn(routeTable(net, id), dstIp);
    if (!r) return null;
    return ifaceIp(net, id, r.iface);
  }

  function routersForwarded(net, hops) {
    var c = 0;
    hops.forEach(function (h, i) {
      if (i > 0 && D(net, h.from).kind === "router") c++;
    });
    return c;
  }

  /* One ICMP echo: forward leg, then the reply leg (or the ICMP error's way home). */
  function probe(net, srcId, dstIp, opts) {
    var srcIp = srcIpFor(net, srcId, dstIp);
    var fwd = walk(net, srcId, dstIp, opts);
    var res = { fwd: fwd, back: null, srcIp: srcIp, arp: fwd.arp.slice(), kind: "timeout" };
    if (fwd.result === "ok") {
      if (fwd.at === srcId) {
        res.kind = "reply";
        res.ttl = initTtl(net, srcId);
        res.back = { hops: [], arp: [] };
        return res;
      }
      if (!srcIp) return res;
      var back = walk(net, fwd.at, srcIp, {});
      res.back = back;
      res.arp = res.arp.concat(back.arp);
      if (back.result === "ok" && back.at === srcId) {
        res.kind = "reply";
        res.ttl = initTtl(net, fwd.at) - routersForwarded(net, back.hops);
      } else {
        res.failAt = back.at;
        res.failReason = back.result;
        res.leg = "return";
      }
      return res;
    }
    if (fwd.result === "unreach" || fwd.result === "ttl") {
      if (fwd.at === srcId) {
        res.kind = fwd.result === "unreach" ? "noroute" : "timeout";
        res.failAt = srcId;
        res.failReason = fwd.result;
        return res;
      }
      var errIp = ifaceIp(net, fwd.at, fwd.inPort);
      var eb = srcIp && errIp ? walk(net, fwd.at, srcIp, {}) : null;
      if (eb && eb.result === "ok" && eb.at === srcId) {
        res.kind = fwd.result;
        res.from = errIp;
        res.back = eb;
        res.arp = res.arp.concat(eb.arp);
      } else {
        res.failAt = fwd.at;
        res.failReason = fwd.result;
        res.leg = "forward";
      }
      return res;
    }
    if (fwd.result === "nosrc" || fwd.result === "nogw") {
      res.kind = fwd.result;
      return res;
    }
    res.failAt = fwd.at;
    res.failReason = fwd.result;
    res.leg = "forward";
    return res;
  }

  function rttOf(res) {
    var t = 0;
    var hops = res.fwd.hops.concat(res.back ? res.back.hops : []);
    hops.forEach(function (h) {
      t += h.serial ? 1 + Math.random() * 3.2 : Math.random() * 0.7;
    });
    return Math.max(0, Math.round(t));
  }

  function reachable(net, fromId, toId, toIp) {
    var res = probe(net, fromId, toIp, {});
    var owner = ownerOf(net, toIp);
    return { ok: res.kind === "reply" && !!owner && owner.dev === toId, res: res };
  }

  var Sim = {
    parseIp: parseIp, ipStr: ipStr, isIp: isIp, isMask: isMask, prefixOf: prefixOf, netOf: netOf, inNet: inNet,
    portStatus: portStatus, routeTable: routeTable, walk: walk, probe: probe, reachable: reachable, ownerOf: ownerOf,
    segment: segment, l3Ifaces: l3Ifaces
  };
  NL.Sim = Sim;

  if (typeof document === "undefined") return;

  /* =====================================================================
     App state + persistence
     ===================================================================== */

  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var LAYOUT = NL.LAYOUT;
  var SVGNS = "http://www.w3.org/2000/svg";

  var app = {
    root: null,
    mode: "lobby",
    play: null,
    net: null,
    pos: null,
    view: { x: 0, y: 0, w: 1000, h: 600 },
    selected: null,
    panel: null,
    lastTab: {},
    sessions: {},
    arp: {},
    amber: {},
    events: [],
    checks: [],
    showPortLabels: true,
    timer: null,
    lobbyTimer: null,
    lastTick: 0,
    saveAt: 0,
    els: {}
  };

  function emptyStore() {
    return { v: 1, days: {}, notes: {}, stats: { streak: 0, best: 0, lastSolved: null, solved: 0, played: 0, bestMs: null } };
  }

  function loadStore() {
    try {
      var raw = localStorage.getItem(NL.STORAGE_KEY);
      if (!raw) return emptyStore();
      var s = JSON.parse(raw);
      if (!s || s.v !== 1 || typeof s.days !== "object") return emptyStore();
      s.stats = s.stats || emptyStore().stats;
      s.notes = s.notes && typeof s.notes === "object" ? s.notes : {};
      return s;
    } catch (e) {
      return emptyStore();
    }
  }

  var store = loadStore();

  function saveStore() {
    if (app.play && app.play.kind === "daily") app.play.record.net = app.net;
    try {
      localStorage.setItem(NL.STORAGE_KEY, JSON.stringify(store));
    } catch (e) {
      /* storage full or blocked: progress stays in memory */
    }
  }

  function currentStreak() {
    var st = store.stats;
    var today = NL.dayKey();
    if (!st.lastSolved) return 0;
    if (st.lastSolved === today || st.lastSolved === NL.previousDayKey(today)) return st.streak;
    return 0;
  }

  /* =====================================================================
     Small DOM helpers
     ===================================================================== */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function $(sel, ctx) {
    return (ctx || document).querySelector(sel);
  }

  function fmtClock(ms) {
    var s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m + ":" + (sec < 10 ? "0" : "") + sec;
  }

  function fmtShort(ms) {
    var s = Math.floor(ms / 1000);
    var m = Math.floor(s / 60);
    var sec = s % 60;
    return m + ":" + (sec < 10 ? "0" : "") + sec;
  }

  function labTime() {
    return app.play ? fmtClock(app.play.record.elapsedMs) : "00:00:00";
  }

  function logEvent(text, kind) {
    app.events.unshift({ t: labTime(), text: text, kind: kind || "info" });
    if (app.events.length > 40) app.events.length = 40;
    renderEvents();
  }

  var toastTimer = 0;
  function toast(text, kind) {
    var el = app.els.toast;
    if (!el) return;
    el.textContent = text;
    el.className = "nl-toast is-on" + (kind ? " is-" + kind : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.className = "nl-toast";
    }, 2200);
  }

  /* =====================================================================
     Console sessions
     ===================================================================== */

  var MAX_LINES = 700;

  function bootBanner(d) {
    if (d.kind === "switch") {
      return [
        "Cisco IOS Software, C2960 Software (C2960-LANBASE-M), Version 12.2(25)FX, RELEASE SOFTWARE (fc1)",
        "Copyright (c) 1986-2005 by Cisco Systems, Inc.",
        "Compiled Wed 12-Oct-05 22:05 by pt_team",
        "",
        "Press RETURN to get started!"
      ];
    }
    return [
      "Cisco IOS Software, 1841 Software (C1841-ADVIPSERVICESK9-M), Version 12.4(15)T1, RELEASE SOFTWARE (fc2)",
      "Technical Support: http://www.cisco.com/techsupport",
      "Copyright (c) 1986-2007 by Cisco Systems, Inc.",
      "Compiled Wed 18-Jul-07 04:52 by pt_team",
      "",
      "Press RETURN to get started!"
    ];
  }

  function session(id) {
    if (app.sessions[id]) return app.sessions[id];
    var d = D(app.net, id);
    var s = {
      id: id,
      kind: d.kind,
      lines: [],
      history: [],
      hIdx: -1,
      mode: d.kind === "pc" ? "pc" : "boot",
      iface: null,
      busy: false,
      abort: false,
      view: null,
      iosLog: [],
      saved: null
    };
    app.sessions[id] = s;
    if (d.kind === "pc") {
      out(s, "Packet Tracer PC Command Line 1.0", "dim");
    } else {
      out(s, bootBanner(d).join("\n"), "dim");
    }
    return s;
  }

  function out(s, text, cls) {
    var added = [];
    String(text).split("\n").forEach(function (t) {
      if (s.filter && cls !== "err" && !s.filter(t)) return;
      var line = { t: t, c: cls || "" };
      s.lines.push(line);
      added.push(line);
    });
    if (s.lines.length > MAX_LINES) s.lines.splice(0, s.lines.length - MAX_LINES);
    if (s.view) s.view.append(added);
  }

  function outInline(s, text) {
    var last = s.lines[s.lines.length - 1];
    if (!last) return out(s, text);
    last.t += text;
    if (s.view) s.view.updateLast(last);
  }

  function promptOf(s) {
    var d = D(app.net, s.id);
    if (s.mode === "pc") return "C:\\>";
    if (s.mode === "boot") return "";
    var suffix = { user: ">", priv: "#", config: "(config)#", "if": "(config-if)#" }[s.mode];
    return d.hostname + suffix;
  }

  /* =====================================================================
     Configuration API (shared by CLI and Config forms)
     ===================================================================== */

  function snapshot(net) {
    var snap = {};
    Object.keys(net.devices).forEach(function (id) {
      allPorts(net, id).forEach(function (p) {
        var st = portStatus(net, id, p);
        snap[id + "|" + p] = st.status + "/" + st.protocol;
      });
    });
    return snap;
  }

  function emitDiff(before, after) {
    Object.keys(after).forEach(function (key) {
      if (before[key] === after[key]) return;
      var parts = key.split("|");
      var id = parts[0];
      var port = parts[1];
      var d = D(app.net, id);
      var b = before[key].split("/");
      var a = after[key].split("/");
      if (d.kind === "switch" && a[0] === "up" && b[0] !== "up") app.amber[key] = Date.now() + 2600;
      if (d.kind !== "pc") {
        var s = session(id);
        if (a[0] !== b[0]) {
          var tag = a[0] === "down" ? "%LINK-3-UPDOWN" : "%LINK-5-CHANGED";
          out(s, "", "log");
          out(s, tag + ": Interface " + port + ", changed state to " + a[0], "log");
        }
        if (a[1] !== b[1]) {
          out(s, "", "log");
          out(s, "%LINEPROTO-5-UPDOWN: Line protocol on Interface " + port + ", changed state to " + a[1], "log");
        }
      }
      var kind = a[1] === "up" ? "up" : "down";
      logEvent(id + " " + shortPort(port) + " is now " + (a[0] === "administratively down" ? "admin down" : a[0] + "/" + a[1]), kind);
    });
  }

  function commit(desc, fn) {
    var before = snapshot(app.net);
    var res = fn(app.net) || {};
    if (res.error) return res;
    var after = snapshot(app.net);
    emitDiff(before, after);
    app.arp = {};
    if (desc) logEvent(desc, "cfg");
    afterNetChange();
    return res;
  }

  function afterNetChange() {
    if (app.play) app.play.record.cmds = (app.play.record.cmds || 0) + 1;
    saveStore();
    renderCanvas();
    scheduleAmberRefresh();
  }

  var Cfg = {
    ifaceIp: function (id, port, ip, mask) {
      var d = D(app.net, id);
      if (port === "Vlan1") {
        if (!isIp(ip) || !isMask(mask)) return { error: "% Invalid input detected at '^' marker." };
        return commit(id + " Vlan1 address set to " + ip, function () {
          d.vlan1 = d.vlan1 || { shutdown: true };
          d.vlan1.ip = ip;
          d.vlan1.mask = mask;
        });
      }
      if (!isIp(ip)) return { error: "% Invalid input detected at '^' marker." };
      if (!isMask(mask) || prefixOf(mask) === 0) return { error: "% Invalid input detected at '^' marker." };
      var n = parseIp(ip);
      var p = prefixOf(mask);
      if (p < 31) {
        var host = n & ~parseIp(mask);
        var hostMask = ~parseIp(mask) >>> 0;
        if ((host >>> 0) === 0 || (host >>> 0) === hostMask) return { error: "Bad mask /" + p + " for address " + ip };
      }
      var clash = null;
      Object.keys(d.interfaces).forEach(function (n2) {
        var o = d.interfaces[n2];
        if (n2 === port || !isIp(o.ip) || !isMask(o.mask)) return;
        if (overlaps(ip, mask, o.ip, o.mask)) clash = n2;
      });
      if (clash) return { error: "% " + ipStr(netOf(ip, mask)) + " overlaps with " + clash };
      return commit(id + " " + shortPort(port) + " address set to " + ip + "/" + p, function () {
        d.interfaces[port].ip = ip;
        d.interfaces[port].mask = mask;
      });
    },
    clearIfaceIp: function (id, port) {
      var d = D(app.net, id);
      return commit(id + " " + shortPort(port) + " address removed", function () {
        if (port === "Vlan1") {
          d.vlan1 = d.vlan1 || { shutdown: true };
          d.vlan1.ip = "";
          d.vlan1.mask = "";
          return;
        }
        d.interfaces[port].ip = "";
        d.interfaces[port].mask = "";
      });
    },
    shutdown: function (id, port, down) {
      var d = D(app.net, id);
      return commit(null, function () {
        if (port === "Vlan1") {
          d.vlan1 = d.vlan1 || { ip: "", mask: "" };
          d.vlan1.shutdown = down;
        } else if (d.kind === "pc") d.nic.up = !down;
        else if (d.kind === "switch") d.ports[port].shutdown = down;
        else d.interfaces[port].shutdown = down;
      });
    },
    clockRate: function (id, port, rate) {
      var d = D(app.net, id);
      if (rate && !isDceEnd(app.net, id, port)) return { error: "This command applies only to DCE interfaces" };
      return commit(id + " " + shortPort(port) + (rate ? " clock rate " + rate : " clock rate removed"), function () {
        d.interfaces[port].clockRate = rate || null;
      });
    },
    description: function (id, port, text) {
      var d = D(app.net, id);
      if (d.kind === "router" && d.interfaces[port]) d.interfaces[port].description = text;
      saveStore();
      return { ok: true };
    },
    addRoute: function (id, network, mask, nextHop, iface) {
      var d = D(app.net, id);
      if (!isIp(network) || !isMask(mask)) return { error: "% Invalid input detected at '^' marker." };
      if (netOf(network, mask) !== parseIp(network)) return { error: "%Inconsistent address and mask" };
      if (!nextHop && !iface) return { error: "% Incomplete command." };
      if (nextHop && !isIp(nextHop)) return { error: "% Invalid input detected at '^' marker." };
      var own = nextHop && l3Ifaces(app.net, id).some(function (i) { return i.ip === nextHop; });
      if (own) return { error: "%Invalid next hop address (it's this router)" };
      var dup = d.routes.some(function (r) {
        return r.network === network && r.mask === mask && (r.nextHop || "") === (nextHop || "") && (r.iface || "") === (iface || "");
      });
      if (dup) return { ok: true };
      return commit(id + " static route " + network + "/" + prefixOf(mask) + " via " + (nextHop || iface), function () {
        d.routes.push({ network: network, mask: mask, nextHop: nextHop || "", iface: iface || "" });
      });
    },
    removeRoute: function (id, network, mask, nextHop, iface) {
      var d = D(app.net, id);
      var idx = -1;
      d.routes.forEach(function (r, i) {
        if (idx >= 0) return;
        if (r.network !== network || r.mask !== mask) return;
        if (nextHop && r.nextHop !== nextHop) return;
        if (iface && r.iface !== iface) return;
        idx = i;
      });
      if (idx < 0) return { error: "%No matching route to delete" };
      var r = d.routes[idx];
      return commit(id + " static route " + r.network + "/" + prefixOf(r.mask) + " removed", function () {
        d.routes.splice(idx, 1);
      });
    },
    removeRouteAt: function (id, idx) {
      var d = D(app.net, id);
      var r = d.routes[idx];
      if (!r) return { error: "No such route" };
      return commit(id + " static route " + r.network + "/" + prefixOf(r.mask) + " removed", function () {
        d.routes.splice(idx, 1);
      });
    },
    hostname: function (id, name) {
      var d = D(app.net, id);
      if (!/^[A-Za-z][A-Za-z0-9_-]{0,62}$/.test(name)) return { error: "% Hostname contains one or more illegal characters." };
      d.hostname = name;
      saveStore();
      return { ok: true };
    },
    pcAddress: function (id, ip, mask) {
      var d = D(app.net, id);
      if (ip === "" && mask === "") {
        return commit(id + " address cleared", function () {
          d.nic.ip = "";
          d.nic.mask = "";
          d.dhcp = false;
        });
      }
      if (!isIp(ip)) return { error: "Invalid IP address." };
      if (!isMask(mask) || prefixOf(mask) === 0 || prefixOf(mask) > 30) return { error: "Invalid subnet mask." };
      var host = (parseIp(ip) & ~parseIp(mask)) >>> 0;
      if (host === 0) return { error: "This is the network address of the subnet." };
      if (host === ~parseIp(mask) >>> 0) return { error: "This is the broadcast address of the subnet." };
      return commit(id + " address set to " + ip + "/" + prefixOf(mask), function () {
        d.nic.ip = ip;
        d.nic.mask = mask;
        d.dhcp = false;
      });
    },
    pcGateway: function (id, gw) {
      var d = D(app.net, id);
      if (gw !== "" && !isIp(gw)) return { error: "Invalid gateway address." };
      return commit(id + " gateway set to " + (gw || "(none)"), function () {
        d.gateway = gw;
      });
    },
    pcDns: function (id, dns) {
      var d = D(app.net, id);
      if (dns !== "" && !isIp(dns)) return { error: "Invalid DNS server address." };
      d.dns = dns;
      saveStore();
      return { ok: true };
    },
    pcDhcp: function (id) {
      var d = D(app.net, id);
      var mac = d.nic.mac.replace(/\./g, "");
      var apipa = "169.254." + (parseInt(mac.slice(8, 10), 16) || 1) + "." + (parseInt(mac.slice(10, 12), 16) || 1);
      return commit(id + " DHCP failed, APIPA " + apipa, function () {
        d.dhcp = true;
        d.nic.ip = apipa;
        d.nic.mask = "255.255.0.0";
        d.gateway = "";
      });
    }
  };

  function recordIOS(id, lines) {
    var s = session(id);
    lines.forEach(function (l) {
      s.iosLog.push(l);
    });
    if (s.iosLog.length > 80) s.iosLog.splice(0, s.iosLog.length - 80);
    if (s.mode !== "boot") {
      out(s, lines.join("\n"), "cmd");
    }
  }

  /* =====================================================================
     IOS command line
     ===================================================================== */

  function kw(tok, word, min) {
    if (!tok) return false;
    tok = tok.toLowerCase();
    return tok.length >= (min || 1) && word.indexOf(tok) === 0;
  }

  function normIface(net, id, raw) {
    var s = String(raw || "").replace(/\s+/g, "").toLowerCase();
    var m = /^([a-z]+)(\d+(?:\/\d+)*)$/.exec(s);
    if (!m) return null;
    var types = { fastethernet: "FastEthernet", serial: "Serial", gigabitethernet: "GigabitEthernet", vlan: "Vlan" };
    var full = null;
    Object.keys(types).some(function (t) {
      if (t.indexOf(m[1]) === 0) full = types[t];
      return !!full;
    });
    if (!full) return null;
    var proper = full + m[2];
    var list = allPorts(net, id).concat(["Vlan1"]);
    return list.indexOf(proper) >= 0 ? proper : null;
  }

  function tokenOffsets(line) {
    var offs = [];
    var re = /\S+/g;
    var m;
    while ((m = re.exec(line))) offs.push(m.index);
    return offs;
  }

  function invalidAt(s, line, idx) {
    var offs = tokenOffsets(line);
    var col = promptOf(s).length + (offs[idx] != null ? offs[idx] : line.length);
    out(s, new Array(col + 1).join(" ") + "^", "err");
    out(s, "% Invalid input detected at '^' marker.", "err");
    out(s, "");
  }

  function incomplete(s) {
    out(s, "% Incomplete command.", "err");
    out(s, "");
  }

  var HELP = {
    user: [
      ["enable", "Turn on privileged commands"],
      ["exit", "Exit from the EXEC"],
      ["ping", "Send echo messages"],
      ["show", "Show running system information"],
      ["traceroute", "Trace route to destination"]
    ],
    priv: [
      ["clear", "Reset functions"],
      ["configure", "Enter configuration mode"],
      ["copy", "Copy from one file to another"],
      ["disable", "Turn off privileged commands"],
      ["exit", "Exit from the EXEC"],
      ["ping", "Send echo messages"],
      ["show", "Show running system information"],
      ["traceroute", "Trace route to destination"],
      ["write", "Write running configuration to memory"]
    ],
    config: [
      ["do", "To run exec commands in config mode"],
      ["end", "Exit from configure mode"],
      ["exit", "Exit from configure mode"],
      ["hostname", "Set system's network name"],
      ["interface", "Select an interface to configure"],
      ["ip", "Global IP configuration subcommands"],
      ["no", "Negate a command or set its defaults"]
    ],
    "if": [
      ["clock", "Configure serial interface clock"],
      ["description", "Interface specific description"],
      ["do", "To run exec commands in config mode"],
      ["exit", "Exit from interface configuration mode"],
      ["ip", "Interface Internet Protocol config commands"],
      ["no", "Negate a command or set its defaults"],
      ["shutdown", "Shutdown the selected interface"]
    ],
    show: [
      ["arp", "ARP table"],
      ["cdp", "CDP information"],
      ["controllers", "Interface controller status"],
      ["interfaces", "Interface status and configuration"],
      ["ip", "IP information"],
      ["running-config", "Current operating configuration"],
      ["startup-config", "Contents of startup configuration"],
      ["version", "System hardware and software status"]
    ],
    showSwitch: [
      ["interfaces", "Interface status and configuration"],
      ["ip", "IP information"],
      ["mac-address-table", "MAC forwarding table"],
      ["running-config", "Current operating configuration"],
      ["vlan", "VTP VLAN status"]
    ]
  };

  function printHelp(s, list) {
    list.forEach(function (h) {
      out(s, "  " + pad(h[0], 16) + h[1]);
    });
    out(s, "");
  }

  var COMPLETE = {
    user: ["enable", "exit", "logout", "ping", "show", "traceroute"],
    priv: ["clear", "configure", "copy", "disable", "exit", "ping", "show", "traceroute", "write"],
    config: ["do", "end", "exit", "hostname", "interface", "ip", "no"],
    "if": ["clock", "description", "do", "end", "exit", "interface", "ip", "no", "shutdown"],
    show: ["arp", "cdp", "controllers", "interfaces", "ip", "mac-address-table", "running-config", "startup-config", "version", "vlan"],
    pc: ["arp", "cls", "exit", "help", "ipconfig", "ping", "tracert"]
  };

  function completeLine(s, value) {
    var parts = value.split(" ");
    var list;
    if (parts.length === 1) list = COMPLETE[s.mode];
    else if (parts.length === 2 && kw(parts[0], "show", 2)) list = COMPLETE.show;
    if (!list) return value;
    var last = parts[parts.length - 1].toLowerCase();
    if (!last) return value;
    var hits = list.filter(function (w) { return w.indexOf(last) === 0; });
    if (hits.length !== 1) return value;
    parts[parts.length - 1] = hits[0];
    return parts.join(" ") + " ";
  }

  function iosRun(s, raw) {
    var line = raw.replace(/\s+$/, "");
    if (s.mode === "boot") {
      s.mode = "user";
      out(s, "");
      return;
    }
    if (!line.trim()) return;
    var t = line.trim().split(/\s+/);
    if (/\?$/.test(line)) {
      if (t.length > 1 && kw(t[0], "show", 2)) printHelp(s, D(app.net, s.id).kind === "switch" ? HELP.showSwitch : HELP.show);
      else printHelp(s, HELP[s.mode] || HELP.user);
      return;
    }
    var bar = line.indexOf("|");
    if (bar !== -1) return pipedShow(s, line, bar);
    if ((s.mode === "config" || s.mode === "if") && kw(t[0], "do", 2)) {
      if (t.length === 1) return incomplete(s);
      return execCmd(s, t.slice(1), line, 1);
    }
    if (s.mode === "user" || s.mode === "priv") return execCmd(s, t, line, 0);
    if (s.mode === "config") return configCmd(s, t, line);
    if (s.mode === "if") return ifCmd(s, t, line);
  }

  function pipedShow(s, line, bar) {
    var head = line.slice(0, bar).replace(/\s+$/, "");
    var ht = head.trim().split(/\s+/);
    var isShow = kw(ht[0], "show", 2) || (kw(ht[0], "do", 2) && kw(ht[1], "show", 2));
    if (!isShow) return invalidAt(s, line, ht.length);
    var ft = line.slice(bar + 1).trim().split(/\s+/);
    var mode = kw(ft[0], "include", 1) ? "include" : kw(ft[0], "exclude", 1) ? "exclude" : kw(ft[0], "begin", 1) ? "begin" : "";
    if (!mode) return ft[0] ? invalidAt(s, line, ht.length + 1) : incomplete(s);
    var expr = ft.slice(1).join(" ");
    if (!expr) return incomplete(s);
    var re;
    try {
      re = new RegExp(expr);
    } catch (e) {
      re = new RegExp(expr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    }
    var started = false;
    s.filter = function (txt) {
      var hit = re.test(txt);
      if (mode === "include") return hit;
      if (mode === "exclude") return !hit;
      if (hit) started = true;
      return started;
    };
    try {
      iosRun(s, head);
    } finally {
      s.filter = null;
    }
  }

  function execCmd(s, t, line, base) {
    var d = D(app.net, s.id);
    var c = t[0].toLowerCase();
    var priv = s.mode !== "user";
    if (kw(c, "enable", 2)) {
      if (s.mode === "user") s.mode = "priv";
      return;
    }
    if (kw(c, "disable", 4) && !base) {
      s.mode = "user";
      return;
    }
    if (kw(c, "configure", 4)) {
      if (!priv || base) return invalidAt(s, line, base);
      if (t[1] && !kw(t[1], "terminal", 1)) return invalidAt(s, line, base + 1);
      out(s, "Enter configuration commands, one per line.  End with CNTL/Z.");
      s.mode = "config";
      return;
    }
    if (kw(c, "show", 2)) return showCmd(s, t.slice(1), line, base + 1);
    if (kw(c, "ping", 2)) {
      if (!t[1]) return incomplete(s);
      if (!isIp(t[1])) {
        out(s, "Translating \"" + t[1] + "\"...domain server (255.255.255.255)", "dim");
        out(s, "% Unrecognized host or address, or protocol not running.", "err");
        out(s, "");
        return;
      }
      return iosPing(s, t[1]);
    }
    if (kw(c, "traceroute", 3)) {
      if (!t[1]) return incomplete(s);
      if (!isIp(t[1])) {
        out(s, "% Unrecognized host or address.", "err");
        return;
      }
      return iosTrace(s, t[1]);
    }
    if ((kw(c, "exit", 3) || kw(c, "logout", 4) || kw(c, "quit", 4)) && !base) {
      s.mode = "boot";
      out(s, "");
      out(s, d.hostname + " con0 is now available", "dim");
      out(s, "");
      out(s, "Press RETURN to get started.", "dim");
      return;
    }
    if (kw(c, "write", 2) && priv) {
      s.saved = buildRunning(s.id);
      out(s, "Building configuration...");
      out(s, "[OK]");
      return;
    }
    if (kw(c, "copy", 2) && priv) {
      if (t[1] && kw(t[1], "running-config", 1) && t[2] && kw(t[2], "startup-config", 1)) {
        out(s, "Destination filename [startup-config]? ");
        s.saved = buildRunning(s.id);
        out(s, "Building configuration...");
        out(s, "[OK]");
        return;
      }
      return invalidAt(s, line, base + 1);
    }
    if (kw(c, "clear", 3) && priv) {
      if (t[1] && (kw(t[1], "arp-cache", 3) || (kw(t[1], "ip", 2) && t[2] && kw(t[2], "arp", 2)))) {
        Object.keys(app.arp).forEach(function (k) {
          if (k.split("|")[0] === s.id) delete app.arp[k];
        });
        return;
      }
      return t[1] ? invalidAt(s, line, base + 1) : incomplete(s);
    }
    if (kw(c, "terminal", 4)) return;
    if (t.length === 1 && !base) {
      out(s, "Translating \"" + t[0] + "\"...domain server (255.255.255.255)", "dim");
      out(s, "% Unknown command or computer name, or unable to find computer address", "err");
      out(s, "");
      return;
    }
    invalidAt(s, line, base);
  }

  function showCmd(s, a, line, base) {
    var d = D(app.net, s.id);
    var priv = s.mode !== "user";
    if (!a[0]) return incomplete(s);
    var w = a[0];
    if (kw(w, "ip", 2)) {
      if (!a[1]) return incomplete(s);
      if (kw(a[1], "interface", 3)) {
        if (a[2] && !kw(a[2], "brief", 2)) return invalidAt(s, line, base + 2);
        return out(s, showIpIntBrief(s.id));
      }
      if (kw(a[1], "route", 2) && d.kind === "router") return out(s, showIpRoute(s.id));
      if (kw(a[1], "arp", 2)) return out(s, showArp(s.id));
      return invalidAt(s, line, base + 1);
    }
    if (kw(w, "running-config", 3)) {
      if (!priv) return invalidAt(s, line, base);
      return out(s, buildRunning(s.id));
    }
    if (kw(w, "startup-config", 3)) {
      if (!priv) return invalidAt(s, line, base);
      if (!s.saved) return out(s, "startup-config is not present");
      return out(s, s.saved.replace("Current configuration", "Using").replace(/^Building configuration\.\.\.\n\n/, ""));
    }
    if (kw(w, "interfaces", 3)) {
      if (a[1] && kw(a[1], "status", 2) && d.kind === "switch") return out(s, showIntStatus(s.id));
      if (a[1]) {
        var nm = normIface(app.net, s.id, a.slice(1).join(""));
        if (!nm || nm === "Vlan1") return invalidAt(s, line, base + 1);
        return out(s, showInterface(s.id, nm));
      }
      return out(s, allPorts(app.net, s.id).map(function (p) { return showInterface(s.id, p); }).join("\n"));
    }
    if (kw(w, "controllers", 4) && d.kind === "router") {
      var ports = a[1] ? [normIface(app.net, s.id, a.slice(1).join(""))] : ["Serial0/0/0", "Serial0/0/1"];
      if (!ports[0] || !/^Serial/.test(ports[0])) {
        if (ports[0] && /^Fast/.test(ports[0])) return out(s, "Interface " + ports[0] + "\nHardware is AMD Am79c970\nADDR: 63D60CDC, FASTSEND: 0, MCI_INDEX: 0");
        return invalidAt(s, line, base + 1);
      }
      return out(s, ports.map(function (p) { return showController(s.id, p); }).join("\n"));
    }
    if (kw(w, "cdp", 2)) {
      if (!a[1] || !kw(a[1], "neighbors", 1)) return a[1] ? invalidAt(s, line, base + 1) : incomplete(s);
      return out(s, showCdp(s.id));
    }
    if (kw(w, "arp", 2)) return out(s, showArp(s.id));
    if (kw(w, "version", 3)) return out(s, showVersion(s.id));
    if (kw(w, "history", 4)) return out(s, s.history.slice(-10).map(function (h) { return "  " + h; }).join("\n"));
    if (kw(w, "clock", 3)) {
      var now = new Date();
      return out(s, "*" + now.toUTCString().replace("GMT", "UTC"));
    }
    if (d.kind === "switch" && (kw(w, "mac-address-table", 3) || (kw(w, "mac", 3) && a[1] && kw(a[1], "address-table", 1)))) {
      return out(s, showMacTable(s.id));
    }
    if (d.kind === "switch" && kw(w, "vlan", 1)) return out(s, showVlan(s.id));
    invalidAt(s, line, base);
  }

  function configCmd(s, t, line) {
    var d = D(app.net, s.id);
    var c = t[0].toLowerCase();
    if (kw(c, "exit", 3)) {
      s.mode = "priv";
      return;
    }
    if (kw(c, "end", 3)) return endConfig(s);
    if (kw(c, "hostname", 3)) {
      if (!t[1]) return incomplete(s);
      var r = Cfg.hostname(s.id, t[1]);
      if (r.error) out(s, r.error, "err");
      else renderPanelHeader();
      return;
    }
    if (kw(c, "interface", 3)) return enterIface(s, t, line, 1);
    if (kw(c, "ip", 2)) {
      if (!t[1]) return incomplete(s);
      if (kw(t[1], "route", 3) && d.kind === "router") return ipRouteCmd(s, t, line, false);
      if (kw(t[1], "domain-lookup", 3) || kw(t[1], "domain-name", 8) || kw(t[1], "default-gateway", 3)) return;
      return invalidAt(s, line, 1);
    }
    if (kw(c, "no", 2)) {
      if (!t[1]) return incomplete(s);
      if (kw(t[1], "ip", 2) && t[2] && kw(t[2], "route", 3) && d.kind === "router") return ipRouteCmd(s, t.slice(1), line, true);
      if (kw(t[1], "ip", 2) && t[2] && kw(t[2], "domain-lookup", 3)) return;
      if (kw(t[1], "shutdown", 4)) return invalidAt(s, line, 1);
      return invalidAt(s, line, 1);
    }
    if (kw(c, "router", 3) && d.kind === "router") {
      out(s, "% Dynamic routing protocols are disabled on this lab image. Use static routes (ip route).", "err");
      return;
    }
    if (kw(c, "enable", 2) || kw(c, "service", 3) || kw(c, "banner", 3) || kw(c, "line", 2) || kw(c, "spanning-tree", 3) || kw(c, "cdp", 3)) return;
    invalidAt(s, line, 0);
  }

  function endConfig(s) {
    s.mode = "priv";
    s.iface = null;
    out(s, "");
    out(s, "%SYS-5-CONFIG_I: Configured from console by console", "log");
    out(s, "");
  }

  function enterIface(s, t, line, idx) {
    if (!t[idx]) return incomplete(s);
    var nm = normIface(app.net, s.id, t.slice(idx).join(""));
    if (!nm) return invalidAt(s, line, idx);
    if (nm === "Vlan1") {
      var d = D(app.net, s.id);
      d.vlan1 = d.vlan1 || { ip: "", mask: "", shutdown: true };
    }
    s.mode = "if";
    s.iface = nm;
  }

  function ipRouteCmd(s, t, line, negate) {
    var off = negate ? 1 : 0;
    var net = t[2];
    var mask = t[3];
    if (!net || !mask) return incomplete(s);
    if (!isIp(net)) return invalidAt(s, line, 2 + off);
    if (!isMask(mask)) return invalidAt(s, line, 3 + off);
    var rest = t.slice(4);
    if (rest.length && /^\d+$/.test(rest[rest.length - 1]) && rest.length > 1) rest = rest.slice(0, -1);
    var nh = "";
    var ifc = "";
    if (rest.length) {
      if (isIp(rest[0])) nh = rest[0];
      else {
        ifc = normIface(app.net, s.id, rest.join("")) || normIface(app.net, s.id, rest[0]) || "";
        if (!ifc || ifc === "Vlan1") return invalidAt(s, line, 4 + off);
        if (rest[1] && isIp(rest[rest.length - 1])) nh = rest[rest.length - 1];
      }
    } else if (!negate) {
      return incomplete(s);
    }
    var r = negate ? Cfg.removeRoute(s.id, net, mask, nh, ifc) : Cfg.addRoute(s.id, net, mask, nh, ifc);
    if (r.error) out(s, r.error, "err");
  }

  function ifCmd(s, t, line) {
    var d = D(app.net, s.id);
    var c = t[0].toLowerCase();
    var port = s.iface;
    var isSw = d.kind === "switch";
    var isVlan = port === "Vlan1";
    var r;
    if (kw(c, "exit", 3)) {
      s.mode = "config";
      s.iface = null;
      return;
    }
    if (kw(c, "end", 3)) return endConfig(s);
    if (kw(c, "interface", 3)) return enterIface(s, t, line, 1);
    if (kw(c, "shutdown", 4)) {
      Cfg.shutdown(s.id, port, true);
      return;
    }
    if (kw(c, "no", 2)) {
      if (!t[1]) return incomplete(s);
      if (kw(t[1], "shutdown", 4)) {
        Cfg.shutdown(s.id, port, false);
        return;
      }
      if (kw(t[1], "ip", 2) && t[2] && kw(t[2], "address", 3) && (!isSw || isVlan)) {
        Cfg.clearIfaceIp(s.id, port);
        return;
      }
      if (kw(t[1], "clock", 2) && !isSw && /^Serial/.test(port)) {
        Cfg.clockRate(s.id, port, null);
        return;
      }
      if (kw(t[1], "description", 3)) {
        Cfg.description(s.id, port, "");
        return;
      }
      return invalidAt(s, line, 1);
    }
    if (kw(c, "ip", 2)) {
      if (!t[1]) return incomplete(s);
      if (kw(t[1], "address", 3)) {
        if (isSw && !isVlan) return invalidAt(s, line, 1);
        if (!t[2] || !t[3]) return incomplete(s);
        if (!isIp(t[2])) return invalidAt(s, line, 2);
        if (!isMask(t[3])) return invalidAt(s, line, 3);
        r = Cfg.ifaceIp(s.id, port, t[2], t[3]);
        if (r.error) out(s, r.error, "err");
        return;
      }
      return invalidAt(s, line, 1);
    }
    if (kw(c, "clock", 2) && !isSw && /^Serial/.test(port)) {
      if (!t[1] || !kw(t[1], "rate", 1)) return t[1] ? invalidAt(s, line, 1) : incomplete(s);
      if (!t[2]) return incomplete(s);
      var rates = [1200, 2400, 4800, 9600, 19200, 38400, 56000, 64000, 72000, 125000, 128000, 148000, 250000, 500000, 800000, 1000000, 1300000, 2000000, 4000000];
      var rate = parseInt(t[2], 10);
      if (rates.indexOf(rate) < 0) return invalidAt(s, line, 2);
      r = Cfg.clockRate(s.id, port, rate);
      if (r.error) out(s, r.error, "err");
      return;
    }
    if (kw(c, "description", 3)) {
      Cfg.description(s.id, port, t.slice(1).join(" "));
      return;
    }
    if (kw(c, "bandwidth", 2) || kw(c, "duplex", 3) || kw(c, "speed", 2) || (kw(c, "switchport", 2) && isSw) || kw(c, "spanning-tree", 3)) return;
    if (kw(c, "encapsulation", 3) && !isSw) {
      if (t[1] && kw(t[1], "hdlc", 1)) return;
      out(s, "% Encapsulation is locked to HDLC on this lab image.", "err");
      return;
    }
    invalidAt(s, line, 0);
  }

  /* ---------- IOS show output ---------- */

  function showIpIntBrief(id) {
    var d = D(app.net, id);
    var lines = ["Interface              IP-Address      OK? Method Status                Protocol"];
    function row(name, ip, st) {
      lines.push(pad(name, 23) + pad(ip || "unassigned", 16) + "YES " + pad(ip ? "manual" : "unset", 7) + pad(st.status, 22) + st.protocol);
    }
    allPorts(app.net, id).forEach(function (p) {
      var ip = d.kind === "router" && isIp(d.interfaces[p].ip) ? d.interfaces[p].ip : "";
      row(p, ip, portStatus(app.net, id, p));
    });
    row("Vlan1", d.vlan1 && isIp(d.vlan1.ip) ? d.vlan1.ip : "", vlanStatus(app.net, id));
    return lines.join("\n");
  }

  function showIpRoute(id) {
    var table = routeTable(app.net, id);
    var lines = [
      "Codes: C - connected, S - static, I - IGRP, R - RIP, M - mobile, B - BGP",
      "       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area",
      "       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2",
      "       E1 - OSPF external type 1, E2 - OSPF external type 2, E - EGP",
      "       i - IS-IS, L1 - IS-IS level-1, L2 - IS-IS level-2, ia - IS-IS inter area",
      "       * - candidate default, U - per-user static route, o - ODR",
      "       P - periodic downloaded static route",
      ""
    ];
    var def = table.filter(function (e) { return e.prefix === 0; })[0];
    lines.push(def ? "Gateway of last resort is " + (def.nextHop || "0.0.0.0") + " to network 0.0.0.0" : "Gateway of last resort is not set");
    lines.push("");
    table.forEach(function (e) {
      var code = e.code === "S" && e.prefix === 0 ? "S*" : e.code;
      var dest = e.network + "/" + e.prefix;
      if (e.code === "C") lines.push(pad(code, 5) + dest + " is directly connected, " + e.iface);
      else if (e.nextHop) lines.push(pad(code, 5) + dest + " [1/0] via " + e.nextHop);
      else lines.push(pad(code, 5) + dest + " is directly connected, " + e.iface);
    });
    return lines.join("\n");
  }

  function showInterface(id, p) {
    var d = D(app.net, id);
    var st = portStatus(app.net, id, p);
    var proto = st.protocol === "up" ? "up (connected)" : st.status === "administratively down" ? "down (disabled)" : st.status === "up" ? "down (disabled)" : "down (disabled)";
    var lines = [p + " is " + st.status + ", line protocol is " + proto];
    if (d.kind === "router") {
      var i = d.interfaces[p];
      if (/^Serial/.test(p)) {
        lines.push("  Hardware is HD64570");
        if (i.description) lines.push("  Description: " + i.description);
        if (isIp(i.ip)) lines.push("  Internet address is " + i.ip + "/" + prefixOf(i.mask));
        lines.push("  MTU 1500 bytes, BW 1544 Kbit, DLY 20000 usec,");
        lines.push("     reliability 255/255, txload 1/255, rxload 1/255");
        lines.push("  Encapsulation HDLC, loopback not set, keepalive set (10 sec)");
      } else {
        var mac = macOf(app.net, id, p).toLowerCase();
        lines.push("  Hardware is Lance, address is " + mac + " (bia " + mac + ")");
        if (i.description) lines.push("  Description: " + i.description);
        if (isIp(i.ip)) lines.push("  Internet address is " + i.ip + "/" + prefixOf(i.mask));
        lines.push("  MTU 1500 bytes, BW 100000 Kbit, DLY 100 usec,");
        lines.push("     reliability 255/255, txload 1/255, rxload 1/255");
        lines.push("  Encapsulation ARPA, loopback not set");
        lines.push("  ARP type: ARPA, ARP Timeout 04:00:00, ");
        lines.push(st.protocol === "up" ? "  Full-duplex, 100Mb/s" : "  Auto-duplex, Auto-speed");
      }
    } else {
      var m = macOf(app.net, id, p).toLowerCase();
      lines.push("  Hardware is Lance, address is " + m + " (bia " + m + ")");
      lines.push("  BW 100000 Kbit, DLY 1000 usec,");
      lines.push("     reliability 255/255, txload 1/255, rxload 1/255");
      lines.push("  Encapsulation ARPA, loopback not set");
      lines.push(st.protocol === "up" ? "  Full-duplex, 100Mb/s" : "  Auto-duplex, Auto-speed");
    }
    lines.push("  5 minute input rate 0 bits/sec, 0 packets/sec");
    lines.push("  5 minute output rate 0 bits/sec, 0 packets/sec");
    return lines.join("\n");
  }

  function showController(id, p) {
    var la = linkAt(app.net, id, p);
    var i = D(app.net, id).interfaces[p];
    var cable;
    if (!la) cable = "No serial cable attached";
    else if (la.link.dce === id) cable = "DCE V.35, " + (i.clockRate ? "clock rate " + i.clockRate : "no clock");
    else cable = serialClocked(app.net, la.link) ? "DTE V.35 TX and RX clocks detected." : "DTE V.35, no clock";
    return [
      "Interface " + p,
      "Hardware is PowerQUICC MPC860",
      cable,
      "idb at 0x81081AC4, driver data structure at 0x81084AC0",
      "SCC Registers:",
      "General [GSMR]=0x2:0x00000000, Protocol-specific [PSMR]=0x8",
      "Events [SCCE]=0x0000, Mask [SCCM]=0x0000, Status [SCCS]=0x00",
      "Transmit on Idle [TODR]=0x0, Data Sync [DSR]=0x7E7E",
      ""
    ].join("\n");
  }

  function showCdp(id) {
    var lines = [
      "Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge",
      "                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone",
      "Device ID    Local Intrfce   Holdtme    Capability   Platform    Port ID"
    ];
    linksOf(app.net, id).forEach(function (l) {
      var self = l.a[0] === id ? l.a : l.b;
      var peer = l.a[0] === id ? l.b : l.a;
      var pd = D(app.net, peer[0]);
      if (pd.kind === "pc" || !portOper(app.net, id, self[1])) return;
      var cap = pd.kind === "router" ? "R" : "S";
      var plat = pd.kind === "router" ? "C1841" : "2960";
      lines.push(pad(pd.hostname, 13) + pad(cdpPort(self[1]), 16) + pad("163", 11) + pad("    " + cap, 13) + pad(plat, 12) + cdpPort(peer[1]));
    });
    return lines.join("\n");
  }

  function showArp(id) {
    var d = D(app.net, id);
    var lines = ["Protocol  Address          Age (min)  Hardware Addr   Type   Interface"];
    if (d.kind === "router") {
      Object.keys(d.interfaces).forEach(function (p) {
        var i = d.interfaces[p];
        if (/^Fast/.test(p) && isIp(i.ip) && portOper(app.net, id, p)) {
          lines.push("Internet  " + pad(i.ip, 17) + pad("-", 11) + pad(macOf(app.net, id, p).toLowerCase(), 16) + "ARPA   " + p);
        }
      });
    }
    arpEntries(id).forEach(function (e) {
      lines.push("Internet  " + pad(e.ip, 17) + pad("1", 11) + pad(e.mac.toLowerCase(), 16) + "ARPA   " + e.port);
    });
    return lines.join("\n");
  }

  function arpEntries(id) {
    var seen = {};
    var outList = [];
    Object.keys(app.arp).forEach(function (k) {
      var p = k.split("|");
      if (p[0] !== id || seen[p[1]]) return;
      if (!D(app.net, p[2])) return;
      seen[p[1]] = true;
      var la = null;
      allPorts(app.net, id).some(function (port) {
        var hit = segment(app.net, id, port).some(function (e) { return e.dev === p[2]; });
        if (hit) la = port;
        return hit;
      });
      outList.push({ ip: p[1], mac: macOf(app.net, p[2], p[3]), port: la || "" });
    });
    return outList;
  }

  function showVersion(id) {
    var d = D(app.net, id);
    var up = app.play ? Math.floor(app.play.record.elapsedMs / 60000) : 0;
    if (d.kind === "switch") {
      return [
        "Cisco IOS Software, C2960 Software (C2960-LANBASE-M), Version 12.2(25)FX, RELEASE SOFTWARE (fc1)",
        "Copyright (c) 1986-2005 by Cisco Systems, Inc.",
        "",
        d.hostname + " uptime is 2 hours, " + (14 + up) + " minutes",
        "System image file is \"flash:c2960-lanbase-mz.122-25.FX.bin\"",
        "",
        "cisco WS-C2960-24TT (RC32300) processor (revision C0) with 21039K bytes of memory.",
        "24 FastEthernet/IEEE 802.3 interface(s)",
        "2 Gigabit Ethernet/IEEE 802.3 interface(s)",
        "",
        "Base ethernet MAC Address       : " + d.mac,
        "Configuration register is 0xF"
      ].join("\n");
    }
    return [
      "Cisco IOS Software, 1841 Software (C1841-ADVIPSERVICESK9-M), Version 12.4(15)T1, RELEASE SOFTWARE (fc2)",
      "Technical Support: http://www.cisco.com/techsupport",
      "Copyright (c) 1986-2007 by Cisco Systems, Inc.",
      "",
      "ROM: System Bootstrap, Version 12.3(8r)T8, RELEASE SOFTWARE (fc1)",
      "",
      d.hostname + " uptime is 2 hours, " + (14 + up) + " minutes",
      "System returned to ROM by power-on",
      "System image file is \"flash:c1841-advipservicesk9-mz.124-15.T1.bin\"",
      "",
      "Cisco 1841 (revision 5.0) with 114688K/16384K bytes of memory.",
      "Processor board ID FTX0947Z18E",
      "M860 processor: part number 0, mask 49",
      "2 FastEthernet/IEEE 802.3 interface(s)",
      "2 Low-speed serial(sync/async) network interface(s)",
      "191K bytes of NVRAM.",
      "63488K bytes of ATA CompactFlash (Read/Write)",
      "Configuration register is 0x2102"
    ].join("\n");
  }

  function showMacTable(id) {
    var lines = [
      "          Mac Address Table",
      "-------------------------------------------",
      "",
      "Vlan    Mac Address       Type        Ports",
      "----    -----------       --------    -----",
      ""
    ];
    allPorts(app.net, id).forEach(function (p) {
      if (!portOper(app.net, id, p)) return;
      var la = linkAt(app.net, id, p);
      if (!la) return;
      var pd = D(app.net, la.peer[0]);
      if (pd.kind === "switch") return;
      lines.push("   1    " + pad(macOf(app.net, la.peer[0], la.peer[1]).toLowerCase(), 18) + pad("DYNAMIC", 12) + shortPort(p));
    });
    return lines.join("\n");
  }

  function showVlan(id) {
    var ports = allPorts(app.net, id).map(shortPort);
    var rows = [];
    for (var i = 0; i < ports.length; i += 4) rows.push(ports.slice(i, i + 4).join(", "));
    var lines = [
      "",
      "VLAN Name                             Status    Ports",
      "---- -------------------------------- --------- -------------------------------",
      "1    default                          active    " + rows[0]
    ];
    rows.slice(1).forEach(function (r) {
      lines.push(pad("", 48) + r);
    });
    lines.push("1002 fddi-default                     active    ");
    lines.push("1003 token-ring-default               active    ");
    lines.push("1004 fddinet-default                  active    ");
    lines.push("1005 trnet-default                    active    ");
    return lines.join("\n");
  }

  function showIntStatus(id) {
    var lines = ["Port      Name               Status       Vlan       Duplex  Speed Type"];
    allPorts(app.net, id).forEach(function (p) {
      var st = portStatus(app.net, id, p);
      var label = st.status === "administratively down" ? "disabled" : st.protocol === "up" ? "connected" : "notconnect";
      var type = /^Gig/.test(p) ? "10/100/1000BaseTX" : "10/100BaseTX";
      lines.push(pad(shortPort(p), 10) + pad("", 19) + pad(label, 13) + pad("1", 11) + pad("auto", 8) + pad("auto", 6) + type);
    });
    return lines.join("\n");
  }

  function buildRunning(id) {
    var d = D(app.net, id);
    var b = ["!", "version 12." + (d.kind === "switch" ? "2" : "4"), "no service timestamps log datetime msec", "no service timestamps debug datetime msec", "no service password-encryption", "!", "hostname " + d.hostname, "!", "!", "!"];
    if (d.kind === "router") {
      b.push("ip cef", "no ipv6 cef", "!", "!", "!");
      Object.keys(d.interfaces).forEach(function (p) {
        var i = d.interfaces[p];
        b.push("interface " + p);
        if (i.description) b.push(" description " + i.description);
        b.push(isIp(i.ip) ? " ip address " + i.ip + " " + i.mask : " no ip address");
        if (/^Fast/.test(p)) b.push(" duplex auto", " speed auto");
        if (/^Serial/.test(p) && i.clockRate && linkAt(app.net, id, p) && linkAt(app.net, id, p).link.dce === id) b.push(" clock rate " + i.clockRate);
        if (i.shutdown) b.push(" shutdown");
        b.push("!");
      });
      b.push("interface Vlan1");
      b.push(d.vlan1 && isIp(d.vlan1.ip) ? " ip address " + d.vlan1.ip + " " + d.vlan1.mask : " no ip address");
      if (!d.vlan1 || d.vlan1.shutdown) b.push(" shutdown");
      b.push("!", "ip classless");
      d.routes.forEach(function (r) {
        b.push("ip route " + r.network + " " + r.mask + (r.iface ? " " + r.iface : "") + (r.nextHop ? " " + r.nextHop : ""));
      });
      b.push("!", "ip flow-export version 9", "!", "!", "!");
    } else {
      b.push("spanning-tree mode pvst", "spanning-tree extend system-id", "!");
      allPorts(app.net, id).forEach(function (p) {
        b.push("interface " + p);
        if (d.ports[p].shutdown) b.push(" shutdown");
        b.push("!");
      });
      b.push("interface Vlan1");
      b.push(d.vlan1 && isIp(d.vlan1.ip) ? " ip address " + d.vlan1.ip + " " + d.vlan1.mask : " no ip address");
      if (!d.vlan1 || d.vlan1.shutdown) b.push(" shutdown");
      b.push("!", "!");
    }
    b.push("line con 0", "!", "line aux 0", "!", "line vty 0 4", " login", "!", "!", "!", "end");
    var body = b.join("\n");
    return "Building configuration...\n\nCurrent configuration : " + (body.length + 1) + " bytes\n" + body;
  }

  /* ---------- Echo + trace (IOS + PC) ---------- */

  function warmArp(res) {
    var cold = res.arp.some(function (k) { return !app.arp[k]; });
    res.arp.forEach(function (k) {
      app.arp[k] = true;
    });
    return cold;
  }

  function startBusy(s) {
    s.busy = true;
    s.abort = false;
    if (s.view) s.view.setBusy(true);
  }

  function endBusy(s) {
    s.busy = false;
    s.abort = false;
    if (s.view) s.view.setBusy(false);
  }

  function iosPing(s, dst) {
    startBusy(s);
    out(s, "Type escape sequence to abort.");
    out(s, "Sending 5, 100-byte ICMP Echos to " + dst + ", timeout is 2 seconds:");
    out(s, "");
    var i = 0;
    var ok = 0;
    var times = [];
    if (app.play) app.play.record.pings++;
    function step() {
      if (s.abort) {
        out(s, "");
        out(s, "Success rate is " + Math.round((ok / Math.max(i, 1)) * 100) + " percent (" + ok + "/" + i + ")");
        return endBusy(s);
      }
      if (i >= 5) {
        var line = "Success rate is " + Math.round((ok / 5) * 100) + " percent (" + ok + "/5)";
        if (ok) {
          var mn = Math.min.apply(null, times);
          var mx = Math.max.apply(null, times);
          var av = Math.round(times.reduce(function (a, b) { return a + b; }, 0) / times.length);
          line += ", round-trip min/avg/max = " + mn + "/" + av + "/" + mx + " ms";
        }
        out(s, line);
        out(s, "");
        saveStore();
        renderDockStats();
        return endBusy(s);
      }
      var res = probe(app.net, s.id, dst, {});
      var cold = warmArp(res);
      if (i === 0) animateProbe(s.id, res);
      var ch;
      var delay = 160;
      if (res.kind === "reply" && !(cold && i === 0)) {
        ch = "!";
        ok++;
        times.push(Math.max(1, rttOf(res)));
      } else if (res.kind === "unreach") {
        ch = "U";
      } else if (res.kind === "ttl") {
        ch = "&";
      } else {
        ch = ".";
        delay = 520;
      }
      outInline(s, ch);
      i++;
      setTimeout(step, REDUCED ? 30 : delay);
    }
    setTimeout(step, 120);
  }

  function traceRows(srcId, dst, max) {
    var rows = [];
    var srcIp = srcIpFor(app.net, srcId, dst);
    for (var t = 1; t <= max; t++) {
      var w = walk(app.net, srcId, dst, { ttl: t });
      if (w.result === "ok") {
        var back = srcIp ? walk(app.net, w.at, srcIp, {}) : null;
        if (w.at === srcId || (back && back.result === "ok" && back.at === srcId)) rows.push({ ip: dst, done: true, hops: w.hops.length });
        else rows.push({ timeout: true });
        if (rows[rows.length - 1].done) break;
        continue;
      }
      if (w.result === "ttl" || w.result === "unreach") {
        var ip = ifaceIp(app.net, w.at, w.inPort);
        var eb = srcIp && ip && w.at !== srcId ? walk(app.net, w.at, srcIp, {}) : null;
        if (eb && eb.result === "ok" && eb.at === srcId) {
          rows.push({ ip: ip, unreach: w.result === "unreach", hops: w.hops.length });
          if (w.result === "unreach") break;
        } else {
          rows.push({ timeout: true });
          if (w.at === srcId) break;
        }
        continue;
      }
      rows.push({ timeout: true, fatal: w.result === "nosrc" || w.result === "nogw" });
      if (w.result === "nosrc" || w.result === "nogw") break;
    }
    return rows;
  }

  function iosTrace(s, dst) {
    startBusy(s);
    out(s, "Type escape sequence to abort.");
    out(s, "Tracing the route to " + dst);
    out(s, "");
    var rows = traceRows(s.id, dst, 30);
    var i = 0;
    function step() {
      if (s.abort || i >= rows.length) {
        out(s, "");
        return endBusy(s);
      }
      var r = rows[i];
      var n = padL(i + 1, 3) + "   ";
      if (r.timeout) out(s, n + "*         *         *");
      else {
        var ms = function () { return padL(Math.max(0, Math.round((r.hops || 1) * (0.6 + Math.random() * 1.4))), 2) + " msec  "; };
        out(s, n + pad(r.ip, 16) + ms() + ms() + ms() + (r.unreach ? "!H" : ""));
      }
      i++;
      setTimeout(step, REDUCED ? 20 : r.timeout ? 260 : 140);
    }
    setTimeout(step, 120);
  }

  /* =====================================================================
     PC command prompt
     ===================================================================== */

  function pcRun(s, raw) {
    var d = D(app.net, s.id);
    var line = raw.trim();
    if (!line) return;
    var t = line.split(/\s+/);
    var c = t[0].toLowerCase();
    if (c === "ipconfig") {
      if (t[1] && t[1].toLowerCase() === "/all") return out(s, ipconfigText(d, true));
      if (t[1] && (t[1].toLowerCase() === "/release" || t[1].toLowerCase() === "/renew")) {
        if (!d.dhcp) {
          out(s, "");
          out(s, "   DHCP is not enabled on FastEthernet0.", "err");
          out(s, "");
          return;
        }
        out(s, "");
        out(s, "   DHCP request failed. APIPA is being used.", "err");
        out(s, "");
        return;
      }
      if (t[1] && isIp(t[1])) {
        if (!t[2]) {
          out(s, "Invalid Command.", "err");
          return;
        }
        var r = Cfg.pcAddress(s.id, t[1], t[2]);
        if (r.error) return out(s, r.error, "err");
        if (t[3]) {
          var g = Cfg.pcGateway(s.id, t[3]);
          if (g.error) return out(s, g.error, "err");
        }
        refreshPanelForms();
        return;
      }
      if (t[1]) return out(s, "Invalid Command.", "err");
      return out(s, ipconfigText(d, false));
    }
    if (c === "ping") return pcPing(s, t.slice(1));
    if (c === "tracert") {
      if (!t[1] || !isIp(t[t.length - 1])) {
        out(s, "Unable to resolve target system name " + (t[1] || "") + ".", "err");
        return;
      }
      return pcTrace(s, t[t.length - 1]);
    }
    if (c === "arp") {
      if (t[1] === "-d") {
        Object.keys(app.arp).forEach(function (k) {
          if (k.split("|")[0] === s.id) delete app.arp[k];
        });
        return;
      }
      if (t[1] === "-a" || t[1] === "-g") {
        var list = arpEntries(s.id);
        if (!list.length) return out(s, "No ARP Entries Found");
        out(s, "  Internet Address      Physical Address      Type");
        list.forEach(function (e) {
          out(s, "  " + pad(e.ip, 22) + pad(e.mac.toLowerCase().replace(/\./g, "").replace(/(..)(?!$)/g, "$1-"), 22) + "dynamic");
        });
        return;
      }
      return out(s, "Invalid Command.", "err");
    }
    if (c === "cls" || c === "clear") {
      s.lines.length = 0;
      if (s.view) s.view.redraw();
      return;
    }
    if (c === "hostname") return out(s, d.name);
    if (c === "help" || c === "?") {
      out(s, "Available Commands:");
      [["?", "Display the list of available commands"], ["arp", "Display the arp table"], ["cls", "Clear screen"], ["exit", "Quits the CMD.EXE program (command interpreter)"], ["help", "Display the list of available commands"], ["hostname", "Displays the name of the host"], ["ipconfig", "Display network configuration for each network adapter"], ["ping", "Send echo messages"], ["tracert", "Trace route to destination"]].forEach(function (h) {
        out(s, pad(h[0], 12) + h[1]);
      });
      return;
    }
    if (c === "exit") {
      if (app.panel && app.panel.dev === s.id) {
        app.panel.app = null;
        renderPanelBody();
      }
      return;
    }
    out(s, "Invalid Command.", "err");
  }

  function ipconfigText(d, all) {
    var nic = d.nic;
    var lines = ["", "FastEthernet0 Connection:(default port)", ""];
    if (all) {
      lines.push("   Connection-specific DNS Suffix..: ");
      lines.push("   Physical Address................: " + nic.mac);
      lines.push("   DHCP Enabled....................: " + (d.dhcp ? "Yes" : "No"));
    } else {
      lines.push("   Connection-specific DNS Suffix..: ");
    }
    lines.push("   Link-local IPv6 Address.........: " + eui64(nic.mac));
    lines.push("   IPv6 Address....................: ::");
    lines.push("   IPv4 Address....................: " + (isIp(nic.ip) ? nic.ip : "0.0.0.0"));
    lines.push("   Subnet Mask.....................: " + (isIp(nic.mask) ? nic.mask : "0.0.0.0"));
    lines.push("   Default Gateway.................: ::");
    lines.push("                                     " + (isIp(d.gateway) ? d.gateway : "0.0.0.0"));
    if (all) {
      lines.push("   DNS Servers.....................: ::");
      lines.push("                                     " + (isIp(d.dns) ? d.dns : "0.0.0.0"));
    }
    lines.push("");
    if (nic.up === false || !portOper(app.net, d.id, nic.name)) {
      lines.splice(1, 0, "Media State.....................: Media disconnected");
    }
    return lines.join("\n");
  }

  function pcPing(s, args) {
    var count = 4;
    var target = null;
    for (var i = 0; i < args.length; i++) {
      if (args[i] === "-n" && args[i + 1]) {
        count = Math.max(1, Math.min(20, parseInt(args[i + 1], 10) || 4));
        i++;
      } else if (args[i] === "-t") {
        count = 12;
      } else target = args[i];
    }
    if (!target) {
      out(s, "Invalid Command.", "err");
      return;
    }
    if (!isIp(target)) {
      out(s, "Ping request could not find host " + target + ". Please check the name and try again.", "err");
      return;
    }
    if (app.play) app.play.record.pings++;
    startBusy(s);
    out(s, "");
    out(s, "Pinging " + target + " with 32 bytes of data:");
    out(s, "");
    var sent = 0;
    var recv = 0;
    var echoOk = 0;
    var times = [];
    function finish() {
      out(s, "");
      out(s, "Ping statistics for " + target + ":");
      var lost = sent - recv;
      out(s, "    Packets: Sent = " + sent + ", Received = " + recv + ", Lost = " + lost + " (" + Math.round((lost / Math.max(sent, 1)) * 100) + "% loss),");
      if (times.length) {
        var mn = Math.min.apply(null, times);
        var mx = Math.max.apply(null, times);
        var av = Math.round(times.reduce(function (a, b) { return a + b; }, 0) / times.length);
        out(s, "Approximate round trip times in milli-seconds:");
        out(s, "    Minimum = " + mn + "ms, Maximum = " + mx + "ms, Average = " + av + "ms");
      }
      out(s, "");
      endBusy(s);
      saveStore();
      renderDockStats();
      if (echoOk > 0) onPcPingSuccess(s.id, target);
    }
    function step() {
      if (s.abort) {
        out(s, "Control-C");
        out(s, "^C");
        return finish();
      }
      if (sent >= count) return finish();
      var res = probe(app.net, s.id, target, {});
      var cold = warmArp(res);
      if (sent === 0) animateProbe(s.id, res);
      sent++;
      var delay = 1000;
      if (res.kind === "reply" && !(cold && sent === 1 && res.fwd.hops.length > 0)) {
        var rt = rttOf(res);
        out(s, "Reply from " + target + ": bytes=32 time" + (rt < 1 ? "<1ms" : "=" + rt + "ms") + " TTL=" + res.ttl, "ok");
        recv++;
        echoOk++;
        times.push(rt);
        delay = 420 + rt * 10;
      } else if (res.kind === "unreach") {
        out(s, "Reply from " + res.from + ": Destination host unreachable.", "warn");
        recv++;
        delay = 360;
      } else if (res.kind === "ttl") {
        out(s, "Reply from " + res.from + ": TTL expired in transit.", "warn");
        recv++;
        delay = 360;
      } else if (res.kind === "nosrc" || res.kind === "nogw") {
        out(s, "PING: transmit failed. General failure. ", "err");
        delay = 220;
      } else {
        out(s, "Request timed out.", "err");
        delay = 1100;
      }
      setTimeout(step, REDUCED ? 40 : delay);
    }
    setTimeout(step, 160);
  }

  function pcTrace(s, dst) {
    startBusy(s);
    out(s, "");
    out(s, "Tracing route to " + dst + " over a maximum of 30 hops: ");
    out(s, "");
    var rows = traceRows(s.id, dst, 30);
    var i = 0;
    function cell(r) {
      var v = Math.max(0, Math.round((r.hops || 1) * (0.4 + Math.random() * 1.6) - 0.5));
      return pad(v + " ms", 10);
    }
    function step() {
      if (s.abort) {
        out(s, "Control-C");
        out(s, "^C");
        return endBusy(s);
      }
      if (i >= rows.length) {
        out(s, "");
        out(s, "Trace complete.");
        out(s, "");
        return endBusy(s);
      }
      var r = rows[i];
      var n = padL(i + 1, 3) + "   ";
      if (r.fatal) out(s, "Unable to contact IP driver. General failure.", "err");
      else if (r.timeout) out(s, n + pad("*", 10) + pad("*", 10) + pad("*", 10) + "Request timed out.", "err");
      else if (r.unreach) out(s, n + cell(r) + cell(r) + cell(r) + r.ip + " reports: Destination host unreachable.", "warn");
      else out(s, n + cell(r) + cell(r) + cell(r) + r.ip);
      i++;
      setTimeout(step, REDUCED ? 20 : r.timeout ? 520 : 200);
    }
    setTimeout(step, 160);
  }

  /* =====================================================================
     Terminal view (shared by IOS CLI and PC Command Prompt)
     ===================================================================== */

  function mountTerminal(host, s) {
    host.innerHTML =
      '<div class="nl-term" data-kind="' + s.kind + '">' +
      '<div class="nl-term__scroll"><div class="nl-term__out" role="log" aria-live="polite"></div>' +
      '<div class="nl-term__line"><span class="nl-term__prompt"></span><span class="nl-term__echo"><span class="nl-term__b"></span><span class="nl-term__cur">&nbsp;</span><span class="nl-term__a"></span></span>' +
      '<input class="nl-term__input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" aria-label="Command input" />' +
      "</div></div>" +
      '<div class="nl-term__foot"><span class="nl-term__hint">' + (s.kind === "pc" ? "Try: ipconfig &middot; ping 192.168.3.10 &middot; tracert" : D(app.net, s.id).kind === "switch" ? "Try: enable &middot; show interfaces status &middot; show mac address-table &middot; ?" : "Try: enable &middot; show ip interface brief &middot; show ip route &middot; ?") + '</span><span class="nl-term__keys"><button type="button" class="nl-mini-btn" data-term="copy">Copy</button><button type="button" class="nl-mini-btn" data-term="clear">Clear</button></span></div>' +
      "</div>";
    var root = $(".nl-term", host);
    var scroll = $(".nl-term__scroll", root);
    var outEl = $(".nl-term__out", root);
    var lineEl = $(".nl-term__line", root);
    var promptEl = $(".nl-term__prompt", root);
    var input = $(".nl-term__input", root);
    var bEl = $(".nl-term__b", root);
    var aEl = $(".nl-term__a", root);
    var curEl = $(".nl-term__cur", root);
    var lastDiv = null;

    function lineDiv(l) {
      var div = document.createElement("div");
      div.className = "nl-term__l" + (l.c ? " is-" + l.c : "");
      div.textContent = l.t || "\u00a0";
      return div;
    }

    function stick() {
      scroll.scrollTop = scroll.scrollHeight;
    }

    function redraw() {
      outEl.innerHTML = "";
      var frag = document.createDocumentFragment();
      s.lines.forEach(function (l) {
        lastDiv = lineDiv(l);
        frag.appendChild(lastDiv);
      });
      outEl.appendChild(frag);
      refreshPrompt();
      stick();
    }

    function refreshPrompt() {
      promptEl.textContent = promptOf(s);
      lineEl.hidden = s.busy;
    }

    function sync() {
      var v = input.value;
      var pos = input.selectionStart == null ? v.length : input.selectionStart;
      bEl.textContent = v.slice(0, pos);
      curEl.textContent = v.charAt(pos) || "\u00a0";
      aEl.textContent = v.slice(pos + 1);
    }

    var view = {
      append: function (lines) {
        var frag = document.createDocumentFragment();
        lines.forEach(function (l) {
          lastDiv = lineDiv(l);
          frag.appendChild(lastDiv);
        });
        outEl.appendChild(frag);
        while (outEl.childNodes.length > MAX_LINES) outEl.removeChild(outEl.firstChild);
        refreshPrompt();
        stick();
      },
      updateLast: function (l) {
        if (lastDiv) lastDiv.textContent = l.t || "\u00a0";
        stick();
      },
      setBusy: function () {
        refreshPrompt();
        stick();
      },
      redraw: redraw,
      focus: function () {
        try {
          input.focus({ preventScroll: true });
        } catch (e) {
          input.focus();
        }
      }
    };
    s.view = view;
    redraw();
    sync();

    function run() {
      var v = input.value;
      input.value = "";
      sync();
      if (s.mode !== "boot" || v) {
        out(s, promptOf(s) + v, "cmd");
      }
      if (v.trim()) {
        s.history.push(v);
        if (s.history.length > 60) s.history.shift();
      }
      s.hIdx = -1;
      if (s.kind === "pc") pcRun(s, v);
      else iosRun(s, v);
      refreshPrompt();
      stick();
      if (s.kind !== "pc") renderPanelHeader();
    }

    input.addEventListener("keydown", function (e) {
      if ((e.ctrlKey && (e.key === "c" || e.key === "C")) || (e.ctrlKey && e.shiftKey && e.key === "^")) {
        if (s.busy) {
          s.abort = true;
          e.preventDefault();
          return;
        }
        if (input.value) {
          out(s, promptOf(s) + input.value + "^C", "cmd");
          input.value = "";
          sync();
          e.preventDefault();
        }
        return;
      }
      if (e.ctrlKey && (e.key === "z" || e.key === "Z") && s.kind !== "pc") {
        e.preventDefault();
        if (s.mode === "config" || s.mode === "if") {
          out(s, promptOf(s) + "^Z", "cmd");
          endConfig(s);
          refreshPrompt();
        }
        return;
      }
      if (s.busy) {
        e.preventDefault();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        run();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!s.history.length) return;
        s.hIdx = s.hIdx < 0 ? s.history.length - 1 : Math.max(0, s.hIdx - 1);
        input.value = s.history[s.hIdx];
        input.setSelectionRange(input.value.length, input.value.length);
        sync();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (s.hIdx < 0) return;
        s.hIdx += 1;
        if (s.hIdx >= s.history.length) {
          s.hIdx = -1;
          input.value = "";
        } else input.value = s.history[s.hIdx];
        sync();
      } else if (e.key === "Tab") {
        e.preventDefault();
        if (s.mode === "boot") return;
        input.value = completeLine(s, input.value);
        sync();
      }
    });
    ["input", "keyup", "click", "select", "focus"].forEach(function (ev) {
      input.addEventListener(ev, function () {
        setTimeout(sync, 0);
      });
    });
    input.addEventListener("focus", function () {
      root.classList.add("is-focus");
    });
    input.addEventListener("blur", function () {
      root.classList.remove("is-focus");
    });
    scroll.addEventListener("mouseup", function () {
      var sel = window.getSelection && window.getSelection();
      if (sel && String(sel).length) return;
      view.focus();
    });
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-term]");
      if (!b) return;
      if (b.getAttribute("data-term") === "clear") {
        s.lines.length = 0;
        redraw();
      } else {
        var text = s.lines.map(function (l) { return l.t; }).join("\n");
        copyText(text, "Console copied");
      }
      view.focus();
    });
    return view;
  }

  function copyText(text, msg) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast(msg || "Copied");
      } catch (e) {
        toast("Copy failed", "err");
      }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(msg || "Copied"); }, fallback);
    } else fallback();
  }

  /* =====================================================================
     SVG: device icons + topology
     ===================================================================== */

  function svgDefs() {
    return (
      "<defs>" +
      '<linearGradient id="nlg-rt-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8cc0ec"/><stop offset="1" stop-color="#3f7fc0"/></linearGradient>' +
      '<linearGradient id="nlg-rt-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1a4d82"/><stop offset=".45" stop-color="#2d6cae"/><stop offset="1" stop-color="#123a63"/></linearGradient>' +
      '<linearGradient id="nlg-sw-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#86bbe8"/><stop offset="1" stop-color="#4c88c4"/></linearGradient>' +
      '<linearGradient id="nlg-sw-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6aa8"/><stop offset="1" stop-color="#1b4676"/></linearGradient>' +
      '<linearGradient id="nlg-pc-case" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f5f7"/><stop offset="1" stop-color="#b9c0c8"/></linearGradient>' +
      '<linearGradient id="nlg-pc-screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f5fb8"/><stop offset=".6" stop-color="#4f9be6"/><stop offset="1" stop-color="#9fd2ff"/></linearGradient>' +
      '<linearGradient id="nlg-tower" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d9dde2"/><stop offset="1" stop-color="#9ea6af"/></linearGradient>' +
      '<filter id="nlf-shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="2.2" stdDeviation="1.6" flood-color="#000" flood-opacity=".28"/></filter>' +
      '<pattern id="nlp-grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="rgba(0,0,0,.045)" stroke-width="1"/></pattern>' +
      '<symbol id="nl-ico-router" viewBox="-33 -24 66 48" overflow="visible">' +
      '<ellipse cx="0" cy="11" rx="31" ry="10.5" fill="rgba(0,0,0,.18)"/>' +
      '<path d="M-30 -5V8A30 10 0 0 0 30 8V-5Z" fill="url(#nlg-rt-side)" stroke="#0d3156" stroke-width="1"/>' +
      '<ellipse cx="0" cy="-5" rx="30" ry="10" fill="url(#nlg-rt-top)" stroke="#0d3156" stroke-width="1"/>' +
      '<ellipse cx="0" cy="-5.6" rx="27" ry="8.2" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".8"/>' +
      '<g transform="translate(0 -5) scale(1 .37)" fill="#fff" stroke="#0d3156" stroke-width="1.1" stroke-linejoin="round">' +
      '<path d="M-23 -17L-12 -6L-9.5 -13L-4 -4L-13 -9.5L-6 -12Z"/>' +
      '<path d="M23 17L12 6L9.5 13L4 4L13 9.5L6 12Z"/>' +
      '<path d="M5 -5L16 -16L9 -18.5L22 -22L18.5 -9L16 -16Z" transform="translate(-1 1)"/>' +
      '<path d="M-5 5L-16 16L-9 18.5L-22 22L-18.5 9L-16 16Z" transform="translate(1 -1)"/>' +
      "</g>" +
      "</symbol>" +
      '<symbol id="nl-ico-switch" viewBox="-38 -22 76 44" overflow="visible">' +
      '<path d="M-34 15H25L35 4" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M-24 -16H35L25 -4H-34Z" fill="url(#nlg-sw-top)" stroke="#0e325a" stroke-width="1"/>' +
      '<path d="M-34 -4H25V13H-34Z" fill="url(#nlg-sw-front)" stroke="#0e325a" stroke-width="1"/>' +
      '<path d="M25 -4L35 -16V1L25 13Z" fill="#163c66" stroke="#0e325a" stroke-width="1"/>' +
      '<g fill="#fff" stroke="#0e325a" stroke-width=".7" stroke-linejoin="round">' +
      '<path d="M-20 -12.6H-4V-14.4L1 -11.8L-5.5 -9.4V-11H-21Z"/>' +
      '<path d="M22 -12.6H6.5L7.2 -14.4L1.5 -11.8L5.2 -9.4L5.8 -11H21Z" transform="translate(4 0)"/>' +
      '<path d="M-22 -7.4H-6L-6.6 -9.2L-1 -6.6L-8 -4.2L-7.3 -5.8H-23Z" transform="translate(2 0)"/>' +
      '<path d="M18 -7.4H3L3.7 -9.2L-2 -6.6L2.3 -4.2L2.8 -5.8H17Z" transform="translate(6 0)"/>' +
      "</g>" +
      '<g fill="#0c2747">' +
      '<rect x="-29" y="1" width="3" height="2.6" rx=".4"/><rect x="-25" y="1" width="3" height="2.6" rx=".4"/><rect x="-21" y="1" width="3" height="2.6" rx=".4"/><rect x="-17" y="1" width="3" height="2.6" rx=".4"/><rect x="-13" y="1" width="3" height="2.6" rx=".4"/><rect x="-9" y="1" width="3" height="2.6" rx=".4"/>' +
      '<rect x="-29" y="5.4" width="3" height="2.6" rx=".4"/><rect x="-25" y="5.4" width="3" height="2.6" rx=".4"/><rect x="-21" y="5.4" width="3" height="2.6" rx=".4"/><rect x="-17" y="5.4" width="3" height="2.6" rx=".4"/><rect x="-13" y="5.4" width="3" height="2.6" rx=".4"/><rect x="-9" y="5.4" width="3" height="2.6" rx=".4"/>' +
      '<rect x="12" y="2" width="4" height="4.6" rx=".5"/><rect x="17.5" y="2" width="4" height="4.6" rx=".5"/>' +
      "</g>" +
      '<circle cx="-31" cy="9.8" r="1" fill="#7dff9a"/>' +
      "</symbol>" +
      '<symbol id="nl-ico-pc" viewBox="-28 -26 56 52" overflow="visible">' +
      '<ellipse cx="0" cy="21.5" rx="24" ry="3.4" fill="rgba(0,0,0,.16)"/>' +
      '<rect x="7" y="-17" width="15" height="33" rx="1.6" fill="url(#nlg-tower)" stroke="#6c747d" stroke-width="1"/>' +
      '<rect x="9.4" y="-13.5" width="10.2" height="2.4" rx=".6" fill="#7d858e"/><rect x="9.4" y="-9.4" width="10.2" height="2.4" rx=".6" fill="#7d858e"/>' +
      '<circle cx="14.5" cy="10" r="1.5" fill="#3ad35a" stroke="#2a7d3c" stroke-width=".5"/>' +
      '<rect x="-23" y="-20" width="31" height="25" rx="2.2" fill="url(#nlg-pc-case)" stroke="#6c747d" stroke-width="1"/>' +
      '<rect x="-20.4" y="-17.4" width="25.8" height="19" rx="1" fill="url(#nlg-pc-screen)" stroke="#20406a" stroke-width=".6"/>' +
      '<path d="M-20.4 -17.4H-3L-20.4 -2Z" fill="rgba(255,255,255,.18)"/>' +
      '<rect x="-10" y="5" width="6" height="5" fill="#a9b0b8" stroke="#6c747d" stroke-width=".6"/>' +
      '<rect x="-16" y="9.6" width="18" height="3" rx="1.3" fill="#c7cdd3" stroke="#6c747d" stroke-width=".7"/>' +
      '<path d="M-24 15H4L1.6 19.5H-26.4Z" fill="#cfd4d9" stroke="#6c747d" stroke-width=".7" stroke-linejoin="round"/>' +
      '<path d="M-22 16.6H1.6M-23.2 18H.6" stroke="#9aa1a9" stroke-width=".6"/>' +
      "</symbol>" +
      '<symbol id="nl-ico-envelope" viewBox="-10 -7 20 14" overflow="visible">' +
      '<rect x="-9" y="-6" width="18" height="12" rx="1.4" stroke="#1d1d1d" stroke-width="1.1"/>' +
      '<path d="M-9 -5.4L0 1.4L9 -5.4" fill="none" stroke="#1d1d1d" stroke-width="1.1" stroke-linejoin="round"/>' +
      "</symbol>" +
      "</defs>"
    );
  }

  var ICON = { router: "nl-ico-router", "switch": "nl-ico-switch", pc: "nl-ico-pc" };
  var ICON_SIZE = { router: [66, 48], "switch": [76, 44], pc: [56, 52] };
  var LIGHT_R = { router: 38, "switch": 40, pc: 32 };

  function posOf(id, pos) {
    return (pos || app.pos)[id];
  }

  function linkGeom(net, l, pos) {
    var A = posOf(l.a[0], pos);
    var B = posOf(l.b[0], pos);
    var dx = B.x - A.x;
    var dy = B.y - A.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var u = { x: dx / len, y: dy / len };
    var n = { x: u.y, y: -u.x };
    if (n.y > 0 || (Math.abs(n.y) < 0.01 && n.x < 0)) n = { x: -n.x, y: -n.y };
    var pts;
    if (l.type === "serial") {
      var mx = (A.x + B.x) / 2;
      var my = (A.y + B.y) / 2;
      pts = [
        [A.x, A.y],
        [mx - u.x * 15, my - u.y * 15],
        [mx - u.x * 3 + n.x * 11, my - u.y * 3 + n.y * 11],
        [mx + u.x * 3 - n.x * 11, my + u.y * 3 - n.y * 11],
        [mx + u.x * 15, my + u.y * 15],
        [B.x, B.y]
      ];
    } else {
      pts = [[A.x, A.y], [B.x, B.y]];
    }
    return { A: A, B: B, u: u, n: n, len: len, pts: pts };
  }

  function lightColor(net, id, port) {
    var st = portStatus(net, id, port);
    if (st.protocol !== "up") return "down";
    var until = app.amber[id + "|" + port];
    if (until && until > Date.now()) return "amber";
    return "up";
  }

  function topologyMarkup(net, pos, opts) {
    opts = opts || {};
    var linksSvg = "";
    var lightsSvg = "";
    var labelsSvg = "";
    net.links.forEach(function (l) {
      var g = linkGeom(net, l, pos);
      var ptsStr = g.pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
      linksSvg += '<polyline class="nl-link nl-link--' + l.type + '" data-link="' + l.id + '" points="' + ptsStr + '"/>';
      [["a", 1], ["b", -1]].forEach(function (side) {
        var end = l[side[0]];
        var id = end[0];
        var port = end[1];
        var dev = D(net, id);
        var c = side[0] === "a" ? g.A : g.B;
        var dir = side[1];
        var r = LIGHT_R[dev.kind];
        var lx = c.x + g.u.x * r * dir;
        var ly = c.y + g.u.y * r * dir;
        var col = opts.preview ? "up" : lightColor(net, id, port);
        lightsSvg += '<rect class="nl-light is-' + col + '" x="' + (lx - 3.6).toFixed(1) + '" y="' + (ly - 3.6).toFixed(1) + '" width="7.2" height="7.2" rx="1"/>';
        if (opts.preview || !app.showPortLabels) return;
        var dist = dev.kind === "pc" ? 50 : 60;
        var px = c.x + g.u.x * dist * dir;
        var py = c.y + g.u.y * dist * dir;
        var off = 11;
        var lx2 = px + g.n.x * off;
        var ly2 = py + g.n.y * off + 4;
        var anchor = g.n.x > 0.35 ? "start" : g.n.x < -0.35 ? "end" : "middle";
        var label = shortPort(port);
        var dce = l.type === "serial" && l.dce === id;
        labelsSvg += '<text class="nl-port-label" x="' + lx2.toFixed(1) + '" y="' + ly2.toFixed(1) + '" text-anchor="' + anchor + '">' + esc(label) + "</text>";
        if (dce) labelsSvg += '<text class="nl-port-label nl-port-label--dce" x="' + lx2.toFixed(1) + '" y="' + (ly2 + 12).toFixed(1) + '" text-anchor="' + anchor + '">DCE</text>';
        if (dev.kind === "router") {
          var ip = ifaceIp(net, id, port);
          var host = ip ? "." + ip.split(".")[3] : "";
          if (host) {
            var hx = px - g.n.x * off;
            var hy = py - g.n.y * off + 4;
            var hanchor = g.n.x > 0.35 ? "end" : g.n.x < -0.35 ? "start" : "middle";
            labelsSvg += '<text class="nl-host-label" x="' + hx.toFixed(1) + '" y="' + hy.toFixed(1) + '" text-anchor="' + hanchor + '">' + esc(host) + "</text>";
          }
        }
      });
    });

    var notesSvg = "";
    (opts.preview ? LAYOUT : app.layout || LAYOUT).notes.forEach(function (n) {
      notesSvg += '<text class="nl-note' + (n.strong ? " nl-note--strong" : "") + '" x="' + n.x + '" y="' + n.y + '" text-anchor="' + (n.anchor || "middle") + '">' + esc(n.text) + "</text>";
    });

    var devsSvg = "";
    Object.keys(net.devices).forEach(function (id) {
      var d = D(net, id);
      var p = posOf(id, pos);
      var sz = ICON_SIZE[d.kind];
      var sel = !opts.preview && app.selected === id;
      var side = hasDownlink(net, id, pos);
      var labelX = side ? sz[0] / 2 + 10 : 0;
      var labelY = side ? -2 : sz[1] / 2 + 13;
      var anchor = side ? "start" : "middle";
      var hit = side
        ? [-sz[0] / 2 - 8, -sz[1] / 2 - 8, sz[0] + 90, sz[1] + 16]
        : [-sz[0] / 2 - 8, -sz[1] / 2 - 8, sz[0] + 16, sz[1] + 44];
      devsSvg +=
        '<g class="nl-dev nl-dev--' + d.kind + (sel ? " is-selected" : "") + '" data-dev="' + id + '" transform="translate(' + p.x + " " + p.y + ')"' +
        (opts.preview ? "" : ' tabindex="0" role="button" aria-label="' + esc(d.name + ", " + modelName(d) + ". Open device") + '"') + ">" +
        '<rect class="nl-dev__hit" x="' + hit[0] + '" y="' + hit[1] + '" width="' + hit[2] + '" height="' + hit[3] + '" rx="8"/>' +
        '<rect class="nl-dev__sel" x="' + (-sz[0] / 2 - 6) + '" y="' + (-sz[1] / 2 - 6) + '" width="' + (sz[0] + 12) + '" height="' + (sz[1] + 12) + '" rx="6"/>' +
        '<g class="nl-dev__icon"><use href="#' + ICON[d.kind] + '" x="' + -sz[0] / 2 + '" y="' + -sz[1] / 2 + '" width="' + sz[0] + '" height="' + sz[1] + '"/></g>' +
        '<text class="nl-dev__model" x="' + labelX + '" y="' + labelY + '" text-anchor="' + anchor + '">' + esc(d.model) + "</text>" +
        '<text class="nl-dev__name" x="' + labelX + '" y="' + (labelY + 14) + '" text-anchor="' + anchor + '">' + esc(d.name) + "</text>" +
        "</g>";
    });

    return (
      '<rect class="nl-bg" x="-2000" y="-2000" width="5000" height="5000" fill="url(#nlp-grid)"/>' +
      '<g class="nl-g-notes">' + notesSvg + "</g>" +
      '<g class="nl-g-links">' + linksSvg + "</g>" +
      '<g class="nl-g-lights">' + lightsSvg + "</g>" +
      '<g class="nl-g-labels">' + labelsSvg + "</g>" +
      '<g class="nl-g-devs">' + devsSvg + "</g>"
    );
  }

  function hasDownlink(net, id, pos) {
    var me = posOf(id, pos);
    return net.links.some(function (l) {
      var other = l.a[0] === id ? l.b[0] : l.b[0] === id ? l.a[0] : null;
      if (!other) return false;
      var o = posOf(other, pos);
      var dy = o.y - me.y;
      return dy > 0 && Math.abs(o.x - me.x) < dy * 0.45;
    });
  }

  function modelName(d) {
    return d.kind === "router" ? "Cisco 1841 router" : d.kind === "switch" ? "Cisco 2960-24TT switch" : "PC-PT workstation";
  }

  /* =====================================================================
     Lobby
     ===================================================================== */

  function difficultyPips(n) {
    var h = '<span class="nl-pips" aria-label="Difficulty ' + n + ' of 3">';
    for (var i = 1; i <= 3; i++) h += '<i class="' + (i <= n ? "is-on" : "") + '"></i>';
    return h + "</span>";
  }

  function objectiveHtml(o) {
    return '<span class="nl-obj"><b>' + esc(o.from) + '</b><svg viewBox="0 0 24 12" aria-hidden="true"><path d="M1 6h20M16 1l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><b>' + esc(o.to) + "</b><em>" + esc(o.toIp) + "</em></span>";
  }

  function taskSentence(o) {
    return "Make " + o.from + " able to ping " + o.to + " at " + o.toIp + ".";
  }

  function showLobby() {
    stopLab();
    app.mode = "lobby";
    document.body.classList.remove("nl-body--lab");
    var sel = NL.selectChallenge();
    var ch = sel.challenge;
    var rec = store.days[sel.dayKey];
    if (rec && rec.id !== ch.id) rec = null;
    var solved = rec && rec.status === "solved";
    var started = rec && !solved;
    var st = store.stats;
    var streak = currentStreak();
    var preview = NL.buildChallenge(ch, sel.seed).state;
    var primaryLabel = solved ? "Review today's lab" : started ? "Continue ticket" : "Start today's ticket";
    var num = ("000" + sel.number).slice(-3);

    var practiceItems = NL.BANK.map(function (c, i) {
      return (
        '<button type="button" class="nl-scn" data-practice="' + c.id + '" aria-label="SCN-' + ("0" + (i + 1)).slice(-2) + " " + esc(c.title) + ", " + esc(c.objective.from) + " to " + esc(c.objective.to) + '">' +
        '<span class="nl-scn__n">SCN-' + ("0" + (i + 1)).slice(-2) + "</span>" +
        '<span class="nl-scn__title">' + esc(c.title) + "</span>" +
        '<span class="nl-scn__cat">' + esc(c.category) + "</span>" +
        '<span class="nl-scn__meta">' + objectiveHtml(c.objective) + difficultyPips(c.difficulty) + "</span>" +
        "</button>"
      );
    }).join("");

    app.root.innerHTML =
      '<section class="nl-lobby">' +
      '<div class="bb-wrap nl-lobby__grid">' +
      '<div class="nl-lobby__copy bb-enter">' +
      '<p class="bb-eyebrow">// NET LAB &middot; DAILY TICKET #' + num + "</p>" +
      '<h1 class="bb-title">Why can\'t <em>' + esc(ch.objective.from) + "</em> talk to <em>" + esc(ch.objective.to) + "</em>?</h1>" +
      '<p class="bb-lede">One broken network a day. Open the devices, read the configs, find the fault, and prove the fix with a real ping.</p>' +
      '<article class="nl-ticket" aria-label="Today\'s ticket">' +
      '<header class="nl-ticket__head"><span class="nl-ticket__id">INC-NL' + num + '</span><span class="nl-ticket__pri">P2</span><span class="nl-ticket__state' + (solved ? " is-solved" : "") + '">' + (solved ? "RESOLVED" : started ? "IN PROGRESS" : "OPEN") + "</span></header>" +
      '<p class="nl-ticket__brief">' + esc(ch.brief) + "</p>" +
      '<footer class="nl-ticket__foot"><span class="nl-ticket__label">Verify</span>' + objectiveHtml(ch.objective) + difficultyPips(ch.difficulty) + "</footer>" +
      "</article>" +
      (solved
        ? '<div class="nl-solved-strip"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2"/></svg><span>Solved in <b>' + fmtShort(rec.elapsedMs) + "</b> with " + rec.hints + " hint" + (rec.hints === 1 ? "" : "s") + (rec.revealed ? " (assisted)" : "") + '</span><button type="button" class="nl-link-btn" data-act="share-daily">Copy result</button></div>'
        : "") +
      '<div class="nl-lobby__actions">' +
      '<button type="button" class="bb-btn bb-btn--primary" data-act="start-daily">' + primaryLabel + ' <span class="bb-arrow" aria-hidden="true">&rarr;</span></button>' +
      '<button type="button" class="bb-btn bb-btn--ghost" data-act="practice-random">Practice a random fault</button>' +
      "</div>" +
      '<dl class="nl-stats">' +
      "<div><dt>Streak</dt><dd>" + streak + "</dd></div>" +
      "<div><dt>Best streak</dt><dd>" + (st.best || 0) + "</dd></div>" +
      "<div><dt>Solved</dt><dd>" + (st.solved || 0) + "</dd></div>" +
      "<div><dt>Best time</dt><dd>" + (st.bestMs ? fmtShort(st.bestMs) : "--:--") + "</dd></div>" +
      "</dl>" +
      '<p class="nl-next">Next ticket in <span data-countdown>' + fmtClock(NL.msUntilNextDay()) + "</span> &middot; resets 00:00 UTC</p>" +
      "</div>" +
      '<div class="nl-lobby__preview bb-enter bb-enter--delay-1" aria-hidden="true">' +
      '<div class="nl-monitor">' +
      '<div class="nl-monitor__bar"><span class="nl-dots"><i></i><i></i><i></i></span><span>Logical &middot; [Root]</span><span class="nl-monitor__live"><i></i>REALTIME</span></div>' +
      '<svg class="nl-monitor__svg" viewBox="-10 0 1020 580" preserveAspectRatio="xMidYMid meet">' + svgDefs() + topologyMarkup(preview, LAYOUT.devices, { preview: true }) + "</svg>" +
      '<div class="nl-monitor__scan"></div>' +
      "</div>" +
      "</div>" +
      "</div>" +
      '<div class="bb-wrap">' +
      '<div class="nl-how">' +
      '<div class="nl-how__step"><span>01</span><h3>Read the ticket</h3><p>Every day at 00:00 UTC a fresh fault is seeded into the same three-router WAN. Same network for everyone, one root cause.</p></div>' +
      '<div class="nl-how__step"><span>02</span><h3>Inspect like an engineer</h3><p>Click devices to open their Config, CLI, or Desktop. Real <code>show</code> output, real routing tables, real interface states.</p></div>' +
      '<div class="nl-how__step"><span>03</span><h3>Prove the fix</h3><p>Pings run through a hop-by-hop simulation: ARP, gateways, routes, TTL, and the return path. No win button.</p></div>' +
      "</div>" +
      '<section class="nl-practice" aria-labelledby="nl-practice-h">' +
      '<div class="nl-practice__head"><p class="bb-eyebrow" id="nl-practice-h">// PRACTICE BANK</p><p class="nl-practice__sub">Replay any scenario. Practice runs never touch your daily streak.</p></div>' +
      '<div class="nl-scn-grid">' + practiceItems + "</div>" +
      "</section>" +
      "</div>" +
      "</section>";

    app.root.querySelector('[data-act="start-daily"]').addEventListener("click", startDaily);
    app.root.querySelector('[data-act="practice-random"]').addEventListener("click", function () {
      startPractice(null);
    });
    var shareBtn = app.root.querySelector('[data-act="share-daily"]');
    if (shareBtn) shareBtn.addEventListener("click", function () {
      copyText(shareText(sel, rec, ch), "Result copied");
    });
    app.root.querySelectorAll("[data-practice]").forEach(function (b) {
      b.addEventListener("click", function () {
        startPractice(b.getAttribute("data-practice"));
      });
    });
    var cd = app.root.querySelector("[data-countdown]");
    clearInterval(app.lobbyTimer);
    app.lobbyTimer = setInterval(function () {
      var ms = NL.msUntilNextDay();
      cd.textContent = fmtClock(ms);
      if (ms < 1000) setTimeout(showLobby, 1200);
    }, 1000);
    window.scrollTo(0, 0);
  }

  function shareText(sel, rec, ch) {
    var num = ("000" + sel.number).slice(-3);
    var bar = "";
    for (var i = 0; i < 3; i++) bar += i < rec.hints ? "[?]" : "[#]";
    return [
      "BLACKBAT NET LAB #" + num,
      ch.objective.from + " -> " + ch.objective.to + " :: RESTORED" + (rec.revealed ? " (assisted)" : ""),
      "time " + fmtShort(rec.elapsedMs) + " | pings " + rec.pings + " | checks " + rec.checks + " | hints " + rec.hints + "/2",
      bar + " difficulty " + ch.difficulty + "/3",
      "https://blackbatterminal.com/netlab.html"
    ].join("\n");
  }

  /* =====================================================================
     Starting a lab
     ===================================================================== */

  function newRecord(ch, sel, built) {
    return {
      id: ch.id,
      n: sel ? sel.number : 0,
      status: "playing",
      revealed: false,
      hints: 0,
      checks: 0,
      pings: 0,
      cmds: 0,
      elapsedMs: 0,
      params: built.params,
      net: built.state,
      solvedAt: null
    };
  }

  function startDaily() {
    var sel = NL.selectChallenge();
    var ch = sel.challenge;
    var rec = store.days[sel.dayKey];
    if (!rec || rec.id !== ch.id || !rec.net) {
      rec = newRecord(ch, sel, NL.buildChallenge(ch, sel.seed));
      store.days[sel.dayKey] = rec;
      store.stats.played = (store.stats.played || 0) + 1;
      pruneDays();
      saveStore();
    }
    app.play = { kind: "daily", challenge: ch, seed: sel.seed, sel: sel, record: rec };
    app.net = rec.net;
    enterLab();
  }

  function pruneDays() {
    var keys = Object.keys(store.days).sort();
    while (keys.length > 60) {
      var k = keys.shift();
      if (store.days[k]) delete store.days[k].net;
      if (keys.length > 365) delete store.days[k];
    }
  }

  function startPractice(id) {
    var bank = NL.BANK;
    var ch = id ? NL.getChallenge(id) : bank[Math.floor(Math.random() * bank.length)];
    var seed = (Math.random() * 4294967295) >>> 0;
    var built = NL.buildChallenge(ch, seed);
    app.play = { kind: "practice", challenge: ch, seed: seed, sel: null, record: newRecord(ch, null, built) };
    app.net = built.state;
    enterLab();
  }

  function resetLab() {
    var p = app.play;
    var built = NL.buildChallenge(p.challenge, p.seed);
    app.net = built.state;
    p.record.net = built.state;
    p.record.params = built.params;
    app.sessions = {};
    app.arp = {};
    app.panel = null;
    app.selected = null;
    bootAmber();
    saveStore();
    closePanel();
    renderCanvas();
    logEvent("Lab reset to the ticket's starting state", "cfg");
    toast("Lab reset");
  }

  function bootAmber() {
    app.amber = {};
    var until = Date.now() + 2800;
    Object.keys(app.net.devices).forEach(function (id) {
      if (D(app.net, id).kind !== "switch") return;
      allPorts(app.net, id).forEach(function (p) {
        if (portOper(app.net, id, p)) app.amber[id + "|" + p] = until;
      });
    });
    scheduleAmberRefresh();
  }

  var amberTimer = 0;
  function scheduleAmberRefresh() {
    clearTimeout(amberTimer);
    var now = Date.now();
    var next = Infinity;
    Object.keys(app.amber).forEach(function (k) {
      if (app.amber[k] > now) next = Math.min(next, app.amber[k]);
      else delete app.amber[k];
    });
    if (next < Infinity) {
      amberTimer = setTimeout(function () {
        if (app.mode === "lab") renderCanvas();
        scheduleAmberRefresh();
      }, next - now + 30);
    }
  }

  /* =====================================================================
     Lab shell
     ===================================================================== */

  var ICONS_UI = {
    check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    bolt: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 2L4 11h5l-1 7 7-9h-5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    bulb: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 14h6M8 17h4M10 2.5a5 5 0 0 0-3 9c.6.5 1 1.1 1 1.9h4c0-.8.4-1.4 1-1.9a5 5 0 0 0-3-9z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    eye: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1.5 10S4.5 4 10 4s8.5 6 8.5 6-3 6-8.5 6S1.5 10 1.5 10z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    reset: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4v4h4M4.6 8A6 6 0 1 1 4 11" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
    plus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke="currentColor" stroke-width="1.6"/></svg>',
    minus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" stroke="currentColor" stroke-width="1.6"/></svg>',
    fit: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
    tag: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3h7l7 7-7 7-7-7z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="7" cy="7" r="1.3" fill="currentColor"/></svg>',
    note: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h8l2.5 2.5V17a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V3A.5.5 0 0 1 5 2.5z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7 8h6M7 11h6M7 14h4" stroke="currentColor" stroke-width="1.3"/></svg>',
    back: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.6"/></svg>'
  };

  function enterLab() {
    stopLab();
    app.mode = "lab";
    document.body.classList.add("nl-body--lab");
    app.layout = LAYOUT;
    app.pos = clone(LAYOUT.devices);
    app.sessions = {};
    app.arp = {};
    app.events = [];
    app.checks = [];
    app.panel = null;
    app.selected = null;
    var p = app.play;
    var ch = p.challenge;
    var num = p.kind === "daily" ? "#" + ("000" + p.sel.number).slice(-3) : "PRACTICE";

    app.root.innerHTML =
      '<section class="nl-lab" aria-label="Net Lab workspace">' +
      '<header class="nl-top">' +
      '<button type="button" class="nl-top__back" data-act="lobby" aria-label="Back to Net Lab lobby">' + ICONS_UI.back + "<span>Lobby</span></button>" +
      '<div class="nl-top__title"><span class="nl-top__tag">NET LAB</span><span class="nl-top__num">' + num + '</span><span class="nl-top__obj">' + objectiveHtml(ch.objective) + "</span></div>" +
      '<div class="nl-top__right"><span class="nl-top__timer" aria-label="Elapsed time"><i></i><span data-timer>' + fmtShort(p.record.elapsedMs) + "</span></span></div>" +
      "</header>" +
      '<div class="nl-main">' +
      '<div class="nl-stage">' +
      '<div class="nl-ws-bar">' +
      '<div class="nl-ws-tabs"><span class="nl-ws-tab is-on">Logical</span><span class="nl-ws-crumb">[Root]</span></div>' +
      '<div class="nl-ws-tools">' +
      '<button type="button" class="nl-tool" data-act="labels" aria-pressed="true" title="Toggle port labels">' + ICONS_UI.tag + "</button>" +
      '<button type="button" class="nl-tool" data-act="notes" aria-pressed="false" title="Lab notepad">' + ICONS_UI.note + "</button>" +
      '<span class="nl-tool-sep"></span>' +
      '<button type="button" class="nl-tool" data-act="zoom-out" title="Zoom out">' + ICONS_UI.minus + "</button>" +
      '<span class="nl-zoom" data-zoom>100%</span>' +
      '<button type="button" class="nl-tool" data-act="zoom-in" title="Zoom in">' + ICONS_UI.plus + "</button>" +
      '<button type="button" class="nl-tool" data-act="zoom-fit" title="Fit to window">' + ICONS_UI.fit + "</button>" +
      "</div>" +
      "</div>" +
      '<div class="nl-canvas">' +
      '<svg class="nl-svg" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" role="application" aria-label="Network topology. Select a device to open it.">' + svgDefs() + '<g class="nl-g-world"></g><g class="nl-g-pdu"></g></svg>' +
      '<div class="nl-tip" role="tooltip" hidden></div>' +
      '<p class="nl-canvas__hint">Click a device to open it &middot; drag to pan &middot; scroll or pinch to zoom</p>' +
      '<div class="nl-pad" hidden>' +
      '<header class="nl-pad__bar"><span class="nl-pad__title">Lab notes</span><button type="button" class="nl-pad__btn" data-pad="min" aria-label="Minimize notepad" title="Minimize">–</button><button type="button" class="nl-pad__btn" data-pad="close" aria-label="Close notepad" title="Close">' + ICONS_UI.close + "</button></header>" +
      '<textarea class="nl-pad__body" spellcheck="true" placeholder="Scratch IPs, routes, ping results…"></textarea>' +
      '<footer class="nl-pad__foot"><span data-pad-status>Autosaved</span></footer>' +
      "</div>" +
      "</div>" +
      '<footer class="nl-status">' +
      '<span class="nl-status__time">Time: <b data-stime>' + labTime() + "</b></span>" +
      '<span class="nl-status__mode"><i></i>Realtime</span>' +
      '<span class="nl-status__sel" data-ssel>No selection</span>' +
      '<span class="nl-status__xy" data-sxy>x: &ndash; y: &ndash;</span>' +
      "</footer>" +
      '<div class="nl-win-layer"></div>' +
      '<div class="nl-toast" role="status" aria-live="polite"></div>' +
      "</div>" +
      '<aside class="nl-dock" aria-label="Mission"></aside>' +
      "</div>" +
      '<div class="nl-modal-layer"></div>' +
      "</section>";

    var R = app.root;
    app.els = {
      svg: $(".nl-svg", R),
      world: $(".nl-g-world", R),
      pdu: $(".nl-g-pdu", R),
      canvas: $(".nl-canvas", R),
      tip: $(".nl-tip", R),
      dock: $(".nl-dock", R),
      winLayer: $(".nl-win-layer", R),
      modal: $(".nl-modal-layer", R),
      toast: $(".nl-toast", R),
      timer: $("[data-timer]", R),
      stime: $("[data-stime]", R),
      ssel: $("[data-ssel]", R),
      sxy: $("[data-sxy]", R),
      zoom: $("[data-zoom]", R),
      stage: $(".nl-stage", R),
      pad: $(".nl-pad", R),
      padBody: $(".nl-pad__body", R),
      padStatus: $("[data-pad-status]", R),
      notesBtn: $('.nl-tool[data-act="notes"]', R)
    };

    bindTopbar();
    bindCanvas();
    bindNotepad();
    bootAmber();
    fitView();
    renderCanvas();
    renderDock();
    logEvent(p.kind === "daily" ? "Ticket " + num + " opened. Devices booted." : "Practice lab loaded. Devices booted.", "info");
    startTimer();
    measureHeader();
    window.scrollTo(0, 0);
  }

  function stopLab() {
    clearInterval(app.timer);
    clearInterval(app.lobbyTimer);
    cancelAnim();
    app.timer = null;
    if (app.play && app.mode === "lab") saveStore();
  }

  function measureHeader() {
    var h = document.querySelector(".bb-header");
    if (h) document.documentElement.style.setProperty("--nl-header-h", h.offsetHeight + "px");
  }

  function startTimer() {
    app.lastTick = Date.now();
    app.saveAt = Date.now();
    clearInterval(app.timer);
    app.timer = setInterval(function () {
      var now = Date.now();
      var dt = now - app.lastTick;
      app.lastTick = now;
      var rec = app.play.record;
      if (rec.status !== "solved" && !document.hidden && dt < 5000) rec.elapsedMs += dt;
      if (app.els.timer) app.els.timer.textContent = fmtShort(rec.elapsedMs);
      if (app.els.stime) app.els.stime.textContent = labTime();
      if (now - app.saveAt > 5000) {
        app.saveAt = now;
        saveStore();
      }
    }, 1000);
  }

  function bindTopbar() {
    app.root.querySelector(".nl-top").addEventListener("click", function (e) {
      if (e.target.closest('[data-act="lobby"]')) showLobby();
    });
    app.root.querySelector(".nl-ws-tools").addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]");
      if (!b) return;
      var act = b.getAttribute("data-act");
      if (act === "zoom-in") zoomBy(0.8);
      else if (act === "zoom-out") zoomBy(1.25);
      else if (act === "zoom-fit") {
        fitView();
        applyView();
      } else if (act === "labels") {
        app.showPortLabels = !app.showPortLabels;
        b.setAttribute("aria-pressed", app.showPortLabels ? "true" : "false");
        renderCanvas();
      } else if (act === "notes") {
        toggleNotepad();
      }
    });
  }

  /* ---------- Floating lab notepad ---------- */

  var padSaveTimer = 0;

  function noteKey() {
    if (!app.play) return "scratch";
    if (app.play.kind === "daily" && app.play.sel) return "day:" + app.play.sel.key;
    return "practice:" + (app.play.challenge && app.play.challenge.id ? app.play.challenge.id : "random");
  }

  function bindNotepad() {
    var pad = app.els.pad;
    var body = app.els.padBody;
    if (!pad || !body) return;
    body.value = store.notes[noteKey()] || "";
    pad.addEventListener("pointerdown", function (e) {
      var btn = e.target.closest("[data-pad]");
      if (btn) return;
      var bar = e.target.closest(".nl-pad__bar");
      if (!bar || e.pointerType === "touch" && window.innerWidth <= 760) return;
      if (pad.classList.contains("is-min")) return;
      var drag = { id: e.pointerId, x: e.clientX, y: e.clientY, l: pad.offsetLeft, t: pad.offsetTop };
      bar.setPointerCapture(e.pointerId);
      pad.classList.add("is-dragging");
      function move(ev) {
        if (ev.pointerId !== drag.id) return;
        var canvas = app.els.canvas.getBoundingClientRect();
        var l = Math.min(Math.max(8, drag.l + ev.clientX - drag.x), canvas.width - 80);
        var t = Math.min(Math.max(8, drag.t + ev.clientY - drag.y), canvas.height - 40);
        pad.style.left = l + "px";
        pad.style.top = t + "px";
        pad.style.right = "auto";
        pad.style.bottom = "auto";
      }
      function up(ev) {
        if (ev.pointerId !== drag.id) return;
        bar.releasePointerCapture(ev.pointerId);
        pad.classList.remove("is-dragging");
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", up);
        bar.removeEventListener("pointercancel", up);
      }
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", up);
      bar.addEventListener("pointercancel", up);
    });
    pad.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-pad]");
      if (!btn) return;
      var a = btn.getAttribute("data-pad");
      if (a === "close") setNotepadOpen(false);
      else if (a === "min") {
        pad.classList.toggle("is-min");
        btn.textContent = pad.classList.contains("is-min") ? "+" : "–";
        btn.setAttribute("aria-label", pad.classList.contains("is-min") ? "Expand notepad" : "Minimize notepad");
      }
    });
    body.addEventListener("input", function () {
      if (app.els.padStatus) app.els.padStatus.textContent = "Saving…";
      clearTimeout(padSaveTimer);
      padSaveTimer = setTimeout(saveNotes, 280);
    });
  }

  function saveNotes() {
    if (!app.els.padBody) return;
    store.notes[noteKey()] = app.els.padBody.value;
    saveStore();
    if (app.els.padStatus) app.els.padStatus.textContent = "Autosaved";
  }

  function setNotepadOpen(open) {
    var pad = app.els.pad;
    var btn = app.els.notesBtn;
    if (!pad) return;
    pad.hidden = !open;
    pad.classList.toggle("is-open", open);
    if (btn) btn.setAttribute("aria-pressed", open ? "true" : "false");
    if (open) {
      pad.classList.remove("is-min");
      var minBtn = pad.querySelector('[data-pad="min"]');
      if (minBtn) {
        minBtn.textContent = "–";
        minBtn.setAttribute("aria-label", "Minimize notepad");
      }
      if (!pad.style.left && !pad.style.top) {
        pad.style.left = "16px";
        pad.style.top = "16px";
        pad.style.right = "auto";
        pad.style.bottom = "auto";
      }
      setTimeout(function () {
        if (app.els.padBody) app.els.padBody.focus();
      }, 40);
    } else {
      saveNotes();
    }
  }

  function toggleNotepad() {
    setNotepadOpen(!!(app.els.pad && app.els.pad.hidden));
  }

  /* ---------- Canvas: render, pan, zoom, select ---------- */

  function renderCanvas() {
    if (app.mode !== "lab" || !app.els.world) return;
    app.els.world.innerHTML = topologyMarkup(app.net, app.pos, {});
    applyView();
    if (app.els.ssel) {
      var d = app.selected && D(app.net, app.selected);
      app.els.ssel.textContent = d ? d.name + " \u00b7 " + d.model : "No selection";
    }
    if (app.hoverDev) showTip(app.hoverDev);
  }

  function stageSize() {
    var r = app.els.canvas.getBoundingClientRect();
    return { w: Math.max(r.width, 10), h: Math.max(r.height, 10), left: r.left, top: r.top };
  }

  function pickLayout() {
    var s = stageSize();
    var want = s.w < 640 && s.h > s.w * 1.05 ? NL.LAYOUT_PORTRAIT : LAYOUT;
    if (app.layout === want) return false;
    app.layout = want;
    app.pos = clone(want.devices);
    return true;
  }

  function fitView() {
    pickLayout();
    var L = app.layout || LAYOUT;
    var s = stageSize();
    var pad = L === LAYOUT ? 30 : 14;
    var bw = L.world.w + pad * 2;
    var bh = L.world.h - 10 + pad * 2;
    var aspect = s.h / s.w;
    var w = bw;
    var h = bw * aspect;
    if (h < bh) {
      h = bh;
      w = bh / aspect;
    }
    app.view = { x: L.world.w / 2 - w / 2, y: (L.world.h - 10) / 2 - h / 2, w: w, h: h, fitW: w };
  }

  function applyView() {
    var v = app.view;
    app.els.svg.setAttribute("viewBox", v.x.toFixed(2) + " " + v.y.toFixed(2) + " " + v.w.toFixed(2) + " " + v.h.toFixed(2));
    if (app.els.zoom) app.els.zoom.textContent = Math.round(((v.fitW || v.w) / v.w) * 100) + "%";
  }

  function toWorld(cx, cy) {
    var s = stageSize();
    return { x: app.view.x + ((cx - s.left) / s.w) * app.view.w, y: app.view.y + ((cy - s.top) / s.h) * app.view.h };
  }

  function zoomAt(factor, cx, cy) {
    var s = stageSize();
    var v = app.view;
    var p = toWorld(cx, cy);
    var nw = Math.min(Math.max(v.w * factor, (v.fitW || v.w) / 3.2), (v.fitW || v.w) * 2.2);
    var nh = nw * (s.h / s.w);
    v.x = p.x - ((cx - s.left) / s.w) * nw;
    v.y = p.y - ((cy - s.top) / s.h) * nh;
    v.w = nw;
    v.h = nh;
    applyView();
  }

  function zoomBy(f) {
    var s = stageSize();
    zoomAt(f, s.left + s.w / 2, s.top + s.h / 2);
  }

  function bindCanvas() {
    var svg = app.els.svg;
    var pointers = {};
    var drag = null;
    var pinch = null;

    svg.addEventListener("wheel", function (e) {
      e.preventDefault();
      zoomAt(e.deltaY > 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
    }, { passive: false });

    svg.addEventListener("pointerdown", function (e) {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 2) {
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
        drag = null;
        return;
      }
      var devEl = e.target.closest(".nl-dev");
      drag = {
        id: e.pointerId,
        dev: devEl ? devEl.getAttribute("data-dev") : null,
        sx: e.clientX,
        sy: e.clientY,
        moved: false,
        view: { x: app.view.x, y: app.view.y },
        start: devEl ? clone(app.pos[devEl.getAttribute("data-dev")]) : null
      };
      try {
        svg.setPointerCapture(e.pointerId);
      } catch (err) {
        /* capture unsupported */
      }
    });

    svg.addEventListener("pointermove", function (e) {
      var w = toWorld(e.clientX, e.clientY);
      if (app.els.sxy) app.els.sxy.textContent = "x: " + Math.round(w.x) + " y: " + Math.round(w.y);
      if (pointers[e.pointerId]) pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (pinch && ids.length === 2) {
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        var dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist > 0 && pinch.dist > 0) zoomAt(pinch.dist / dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch.dist = dist;
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      var dx = e.clientX - drag.sx;
      var dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      var s = stageSize();
      var k = app.view.w / s.w;
      if (drag.dev) {
        app.pos[drag.dev] = { x: drag.start.x + dx * k, y: drag.start.y + dy * k };
        hideTip();
        renderCanvas();
        svg.classList.add("is-dragging-dev");
      } else {
        app.view.x = drag.view.x - dx * k;
        app.view.y = drag.view.y - dy * k;
        applyView();
        svg.classList.add("is-panning");
      }
    });

    function end(e) {
      delete pointers[e.pointerId];
      if (Object.keys(pointers).length < 2) pinch = null;
      if (!drag || drag.id !== e.pointerId) return;
      var d = drag;
      drag = null;
      svg.classList.remove("is-panning", "is-dragging-dev");
      if (e.type === "pointercancel" || d.moved) return;
      if (d.dev) openPanel(d.dev);
      else if (app.selected) {
        app.selected = null;
        renderCanvas();
      }
    }
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);

    svg.addEventListener("pointerover", function (e) {
      if (e.pointerType !== "mouse") return;
      var el = e.target.closest(".nl-dev");
      if (el) showTip(el.getAttribute("data-dev"));
    });
    svg.addEventListener("pointerout", function (e) {
      var el = e.target.closest(".nl-dev");
      if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) hideTip();
    });
    svg.addEventListener("pointerleave", function () {
      if (app.els.sxy) app.els.sxy.innerHTML = "x: &ndash; y: &ndash;";
    });
    svg.addEventListener("keydown", function (e) {
      var el = e.target.closest && e.target.closest(".nl-dev");
      if (el && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        openPanel(el.getAttribute("data-dev"));
      }
    });

    var ro = window.ResizeObserver ? new ResizeObserver(function () {
      if (app.mode !== "lab") return;
      var s = stageSize();
      var v = app.view;
      var cx = v.x + v.w / 2;
      var cy = v.y + v.h / 2;
      var ratio = (v.fitW || v.w) / v.w;
      if (pickLayout()) {
        fitView();
        renderCanvas();
        applyView();
        return;
      }
      fitView();
      var nv = app.view;
      var w = nv.w / ratio;
      var h = w * (s.h / s.w);
      app.view = { x: cx - w / 2, y: cy - h / 2, w: w, h: h, fitW: nv.w };
      applyView();
    }) : null;
    if (ro) ro.observe(app.els.canvas);
    else window.addEventListener("resize", function () {
      if (app.mode === "lab") {
        var changed = pickLayout();
        fitView();
        if (changed) renderCanvas();
        applyView();
      }
    });
  }

  function showTip(id) {
    if (app.panel) return;
    app.hoverDev = id;
    var tip = app.els.tip;
    var d = D(app.net, id);
    var rows = allPorts(app.net, id)
      .filter(function (p) { return d.kind !== "switch" || linkAt(app.net, id, p); })
      .map(function (p) {
        var st = portStatus(app.net, id, p);
        var link = st.protocol === "up" ? "Up" : "Down";
        var ip = d.kind === "pc" ? (isIp(d.nic.ip) ? d.nic.ip + "/" + prefixOf(d.nic.mask) : "<not set>") : d.kind === "router" ? (isIp(d.interfaces[p].ip) ? d.interfaces[p].ip + "/" + prefixOf(d.interfaces[p].mask) : "<not set>") : "--";
        return "<tr><td>" + esc(p) + '</td><td class="' + (link === "Up" ? "is-up" : "is-down") + '">' + link + "</td><td>" + esc(ip) + "</td><td>" + esc(macOf(app.net, id, p)) + "</td></tr>";
      }).join("");
    var extra = d.kind === "pc" ? '<p class="nl-tip__gw">Gateway: ' + esc(d.gateway || "<not set>") + "</p>" : "";
    tip.innerHTML = '<p class="nl-tip__h"><b>' + esc(d.name) + "</b> " + esc(modelName(d)) + '</p><table><thead><tr><th>Port</th><th>Link</th><th>IP Address</th><th>MAC Address</th></tr></thead><tbody>' + rows + "</tbody></table>" + extra;
    tip.hidden = false;
    var p = app.pos[id];
    var s = stageSize();
    var x = ((p.x - app.view.x) / app.view.w) * s.w;
    var y = ((p.y - app.view.y) / app.view.h) * s.h;
    var tw = tip.offsetWidth;
    var th = tip.offsetHeight;
    var left = x + 40;
    if (left + tw > s.w - 8) left = x - tw - 40;
    var top = Math.min(Math.max(8, y - th / 2), s.h - th - 8);
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = top + "px";
  }

  function hideTip() {
    app.hoverDev = null;
    if (app.els.tip) {
      app.els.tip.hidden = true;
      app.els.tip.innerHTML = "";
    }
  }

  /* ---------- PDU animation ---------- */

  var animState = { raf: 0, token: 0 };

  function cancelAnim() {
    animState.token++;
    cancelAnimationFrame(animState.raf);
    if (app.els.pdu) app.els.pdu.innerHTML = "";
  }

  function seqFrom(hops, start) {
    var seq = [start];
    hops.forEach(function (h) {
      h.path.slice(1).forEach(function (id) {
        seq.push(id);
      });
    });
    return seq;
  }

  function legPoints(a, b) {
    for (var i = 0; i < app.net.links.length; i++) {
      var l = app.net.links[i];
      var match = (l.a[0] === a && l.b[0] === b) || (l.a[0] === b && l.b[0] === a);
      if (!match) continue;
      var pts = linkGeom(app.net, l, app.pos).pts.slice();
      if (l.a[0] !== a) pts.reverse();
      return pts;
    }
    return [[app.pos[a].x, app.pos[a].y], [app.pos[b].x, app.pos[b].y]];
  }

  function animateProbe(srcId, res) {
    if (app.mode !== "lab" || !app.els.pdu) return;
    cancelAnim();
    var token = animState.token;
    var legs = [];
    var fwdSeq = seqFrom(res.fwd.hops, srcId);
    var marks = [];
    pushLegs(legs, fwdSeq, "req");
    if (res.kind === "reply" && res.back) {
      pushLegs(legs, seqFrom(res.back.hops, res.fwd.at), "rep");
      marks.push({ at: srcId, kind: "ok" });
    } else if ((res.kind === "unreach" || res.kind === "ttl") && res.back) {
      marks.push({ at: res.fwd.at, kind: "warn", inline: true });
      pushLegs(legs, seqFrom(res.back.hops, res.fwd.at), "err");
    } else if (res.leg === "return" && res.back) {
      pushLegs(legs, seqFrom(res.back.hops, res.fwd.at), "rep");
      marks.push({ at: res.failAt, kind: "fail" });
    } else {
      marks.push({ at: res.failAt || res.fwd.at || srcId, kind: "fail" });
    }
    if (REDUCED) {
      marks.forEach(function (m) { dropMark(m.at, m.kind); });
      return;
    }
    var env = document.createElementNS(SVGNS, "g");
    env.setAttribute("class", "nl-env");
    env.innerHTML = '<use href="#nl-ico-envelope" x="-10" y="-7" width="20" height="14"/>';
    app.els.pdu.appendChild(env);
    var li = 0;
    var t0 = 0;
    function frame(ts) {
      if (token !== animState.token) return;
      if (li >= legs.length) {
        env.remove();
        marks.forEach(function (m) {
          if (!m.inline) dropMark(m.at, m.kind);
        });
        return;
      }
      var leg = legs[li];
      if (leg.mark) {
        dropMark(leg.mark.at, leg.mark.kind);
        li++;
        t0 = 0;
        animState.raf = requestAnimationFrame(frame);
        return;
      }
      if (!t0) t0 = ts;
      var k = Math.min(1, (ts - t0) / leg.dur);
      var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      var p = along(leg.pts, e);
      env.setAttribute("transform", "translate(" + p.x.toFixed(1) + " " + (p.y - 14).toFixed(1) + ")");
      env.setAttribute("data-kind", leg.kind);
      if (k >= 1) {
        li++;
        t0 = 0;
      }
      animState.raf = requestAnimationFrame(frame);
    }
    var inlineMark = marks.filter(function (m) { return m.inline; })[0];
    if (inlineMark) {
      var fwdCount = Math.max(0, fwdSeq.length - 1);
      legs.splice(fwdCount, 0, { mark: inlineMark });
    }
    animState.raf = requestAnimationFrame(frame);
  }

  function pushLegs(legs, seq, kind) {
    for (var i = 0; i < seq.length - 1; i++) {
      var pts = legPoints(seq[i], seq[i + 1]);
      var serial = pts.length > 2;
      legs.push({ pts: pts, kind: kind, dur: serial ? 520 : 340 });
    }
  }

  function along(pts, t) {
    var lens = [];
    var total = 0;
    for (var i = 1; i < pts.length; i++) {
      var l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      lens.push(l);
      total += l;
    }
    var d = t * total;
    for (var j = 0; j < lens.length; j++) {
      if (d <= lens[j] || j === lens.length - 1) {
        var r = lens[j] ? Math.min(1, d / lens[j]) : 1;
        return { x: pts[j][0] + (pts[j + 1][0] - pts[j][0]) * r, y: pts[j][1] + (pts[j + 1][1] - pts[j][1]) * r };
      }
      d -= lens[j];
    }
    return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] };
  }

  function dropMark(id, kind) {
    if (!app.els.pdu || !app.pos[id]) return;
    var p = app.pos[id];
    var g = document.createElementNS(SVGNS, "g");
    g.setAttribute("class", "nl-mark nl-mark--" + kind);
    g.setAttribute("transform", "translate(" + p.x + " " + (p.y - 34) + ")");
    var glyph = kind === "ok" ? '<path d="M-5 0l3.5 3.5L5.5-4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'
      : kind === "warn" ? '<path d="M0-5v5.5M0 4.2v.2" stroke="#1d1d1d" stroke-width="2.2" stroke-linecap="round"/>'
      : '<path d="M-4-4l8 8M4-4l-8 8" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>';
    g.innerHTML = '<g class="nl-mark__in"><circle r="10"/>' + glyph + "</g>";
    app.els.pdu.appendChild(g);
    setTimeout(function () {
      g.classList.add("is-out");
    }, 1500);
    setTimeout(function () {
      g.remove();
    }, 2000);
  }

  /* =====================================================================
     Device window (inspector)
     ===================================================================== */

  function tabsFor(d) {
    return d.kind === "pc" ? ["physical", "config", "desktop"] : ["physical", "config", "cli"];
  }

  var TAB_LABEL = { physical: "Physical", config: "Config", cli: "CLI", desktop: "Desktop" };

  function openPanel(id, tab) {
    var d = D(app.net, id);
    var tabs = tabsFor(d);
    var t = tab || app.lastTab[id] || (d.kind === "pc" ? "desktop" : "cli");
    if (tabs.indexOf(t) < 0) t = tabs[1];
    var keepWin = app.panel && app.els.win;
    app.panel = { dev: id, tab: t, sec: null, app: d.kind === "pc" ? "home" : null };
    app.selected = id;
    hideTip();
    renderCanvas();
    if (!keepWin) buildWindow();
    else app.els.win.classList.remove("is-peek");
    renderPanelHeader();
    renderPanelTabs();
    renderPanelBody();
  }

  function closePanel() {
    if (app.panel) {
      var s = app.sessions[app.panel.dev];
      if (s) s.view = null;
    }
    app.panel = null;
    if (app.els.win) {
      var w = app.els.win;
      app.els.win = null;
      w.classList.add("is-closing");
      setTimeout(function () {
        w.remove();
      }, REDUCED ? 0 : 160);
    }
  }

  function buildWindow() {
    var layer = app.els.winLayer;
    var win = document.createElement("div");
    win.className = "nl-win";
    win.setAttribute("role", "dialog");
    win.innerHTML =
      '<div class="nl-win__grab" aria-hidden="true"></div>' +
      '<header class="nl-win__bar">' +
      '<span class="nl-win__ico"></span>' +
      '<span class="nl-win__title"></span>' +
      '<span class="nl-win__sub"></span>' +
      '<span class="nl-win__state"></span>' +
      '<button type="button" class="nl-win__btn" data-win="close" aria-label="Close device window">' + ICONS_UI.close + "</button>" +
      "</header>" +
      '<nav class="nl-win__tabs" role="tablist"></nav>' +
      '<div class="nl-win__body"></div>';
    layer.appendChild(win);
    app.els.win = win;
    var stage = app.els.stage.getBoundingClientRect();
    var w = Math.min(640, stage.width - 32);
    var h = Math.min(520, stage.height - 40);
    win.style.width = w + "px";
    win.style.height = h + "px";
    var devEl = app.panel && $('.nl-dev[data-dev="' + app.panel.dev + '"]', app.els.stage);
    var devBox = devEl && devEl.getBoundingClientRect();
    var onRight = devBox && devBox.left + devBox.width / 2 - stage.left > stage.width / 2;
    win.style.left = (onRight ? 18 : Math.max(12, stage.width - w - 18)) + "px";
    win.style.top = "50px";

    win.addEventListener("click", onWinClick);
    win.addEventListener("submit", onWinSubmit);
    win.addEventListener("change", onWinChange);
    win.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !e.target.classList.contains("nl-term__input")) closePanel();
    });

    var bar = $(".nl-win__bar", win);
    var dragS = null;
    bar.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button") || window.innerWidth <= 760) return;
      dragS = { x: e.clientX, y: e.clientY, l: win.offsetLeft, t: win.offsetTop, id: e.pointerId };
      bar.setPointerCapture(e.pointerId);
      win.classList.add("is-dragging");
    });
    bar.addEventListener("pointermove", function (e) {
      if (!dragS || dragS.id !== e.pointerId) return;
      var st = app.els.stage.getBoundingClientRect();
      var l = Math.min(Math.max(-win.offsetWidth + 120, dragS.l + e.clientX - dragS.x), st.width - 120);
      var t = Math.min(Math.max(0, dragS.t + e.clientY - dragS.y), st.height - 40);
      win.style.left = l + "px";
      win.style.top = t + "px";
    });
    function stop() {
      dragS = null;
      win.classList.remove("is-dragging");
    }
    bar.addEventListener("pointerup", stop);
    bar.addEventListener("pointercancel", stop);
    var grab = $(".nl-win__grab", win);
    grab.setAttribute("aria-hidden", "false");
    grab.setAttribute("role", "button");
    grab.setAttribute("aria-label", "Collapse or expand device window");
    grab.addEventListener("click", function () {
      win.classList.toggle("is-peek");
    });
    bar.addEventListener("click", function (e) {
      if (win.classList.contains("is-peek") && !e.target.closest("button")) win.classList.remove("is-peek");
    });
  }

  function renderPanelHeader() {
    if (!app.panel || !app.els.win) return;
    var d = D(app.net, app.panel.dev);
    var win = app.els.win;
    win.setAttribute("aria-label", d.name + " device window");
    win.setAttribute("data-kind", d.kind);
    $(".nl-win__ico", win).innerHTML = '<svg viewBox="0 0 ' + ICON_SIZE[d.kind][0] + " " + ICON_SIZE[d.kind][1] + '"><use href="#' + ICON[d.kind] + '" width="' + ICON_SIZE[d.kind][0] + '" height="' + ICON_SIZE[d.kind][1] + '"/></svg>';
    $(".nl-win__title", win).textContent = d.name;
    $(".nl-win__sub", win).textContent = d.kind === "pc" ? "PC-PT" : d.kind === "router" ? "Cisco 1841 \u00b7 hostname " + d.hostname : "Catalyst 2960-24TT \u00b7 hostname " + d.hostname;
    var up = allPorts(app.net, d.id).filter(function (p) { return portOper(app.net, d.id, p); }).length;
    var total = d.kind === "switch" ? net_linkedPorts(d.id) : allPorts(app.net, d.id).length;
    $(".nl-win__state", win).innerHTML = '<i class="' + (up ? "is-up" : "is-down") + '"></i>' + up + "/" + total + " up";
  }

  function net_linkedPorts(id) {
    return allPorts(app.net, id).filter(function (p) { return linkAt(app.net, id, p); }).length;
  }

  function renderPanelTabs() {
    if (!app.panel || !app.els.win) return;
    var d = D(app.net, app.panel.dev);
    $(".nl-win__tabs", app.els.win).innerHTML = tabsFor(d).map(function (t) {
      var on = t === app.panel.tab;
      return '<button type="button" role="tab" class="nl-win__tab' + (on ? " is-on" : "") + '" aria-selected="' + on + '" data-tab="' + t + '">' + TAB_LABEL[t] + "</button>";
    }).join("");
  }

  function renderPanelBody() {
    if (!app.panel || !app.els.win) return;
    var p = app.panel;
    var d = D(app.net, p.dev);
    var body = $(".nl-win__body", app.els.win);
    var prev = app.sessions[p.dev];
    if (prev) prev.view = null;
    body.className = "nl-win__body nl-win__body--" + p.tab;
    if (p.tab === "cli") {
      var s = session(p.dev);
      body.innerHTML = '<div class="nl-cli-host"></div>';
      var v = mountTerminal($(".nl-cli-host", body), s);
      if (window.innerWidth > 760) setTimeout(v.focus, 30);
    } else if (p.tab === "config") {
      body.innerHTML = configHtml(d);
    } else if (p.tab === "physical") {
      body.innerHTML = physicalHtml(d);
    } else if (p.tab === "desktop") {
      body.innerHTML = desktopHtml(d);
      if (p.app === "cmd") {
        var ps = session(p.dev);
        var pv = mountTerminal($(".nl-cli-host", body), ps);
        if (window.innerWidth > 760) setTimeout(pv.focus, 30);
      }
    }
  }

  function refreshPanelForms() {
    if (!app.panel || !app.els.win) return;
    renderPanelHeader();
    if (app.panel.tab === "config" || app.panel.tab === "physical" || (app.panel.tab === "desktop" && app.panel.app === "ipcfg")) {
      var active = document.activeElement;
      var field = active && active.getAttribute && active.getAttribute("name");
      var form = active && active.form && active.form.getAttribute("data-form");
      renderPanelBody();
      if (field && form) {
        var el = app.els.win.querySelector('[data-form="' + form + '"] [name="' + field + '"]');
        if (el) el.focus();
      }
    }
  }

  /* ---------- Config tab ---------- */

  function cfgNav(d, sec) {
    var groups = [];
    if (d.kind === "router") {
      groups.push(["GLOBAL", [["settings", "Settings"]]]);
      groups.push(["ROUTING", [["static", "Static"]]]);
      groups.push(["INTERFACE", Object.keys(d.interfaces).map(function (p) { return ["if:" + p, p]; })]);
    } else if (d.kind === "switch") {
      groups.push(["GLOBAL", [["settings", "Settings"]]]);
      groups.push(["INTERFACE", allPorts(app.net, d.id).map(function (p) { return ["if:" + p, p]; })]);
    } else {
      groups.push(["GLOBAL", [["settings", "Settings"]]]);
      groups.push(["INTERFACE", [["if:" + d.nic.name, d.nic.name]]]);
    }
    return groups.map(function (g) {
      return '<p class="nl-cfg__grp">' + g[0] + "</p>" + g[1].map(function (it) {
        var port = it[0].indexOf("if:") === 0 ? it[0].slice(3) : null;
        var dot = "";
        if (port) {
          var st = portStatus(app.net, d.id, port);
          dot = '<i class="nl-dot ' + (st.protocol === "up" ? "is-up" : st.status === "administratively down" ? "is-off" : "is-down") + '"></i>';
        }
        return '<button type="button" class="nl-cfg__item' + (it[0] === sec ? " is-on" : "") + '" data-sec="' + esc(it[0]) + '">' + dot + esc(it[1]) + "</button>";
      }).join("");
    }).join("");
  }

  function defaultSection(d) {
    if (d.kind === "router") return "if:FastEthernet0/0";
    if (d.kind === "switch") return "if:FastEthernet0/2";
    return "if:" + d.nic.name;
  }

  function configHtml(d) {
    var p = app.panel;
    if (!p.sec) p.sec = defaultSection(d);
    var pane;
    if (p.sec === "settings") pane = d.kind === "pc" ? pcSettingsPane(d) : hostSettingsPane(d);
    else if (p.sec === "static") pane = staticPane(d);
    else {
      var port = p.sec.slice(3);
      pane = d.kind === "router" ? routerIfPane(d, port) : d.kind === "switch" ? switchIfPane(d, port) : pcIfPane(d);
    }
    var ios = d.kind === "pc" ? "" : '<div class="nl-ios"><p class="nl-ios__h">Equivalent IOS Commands</p><pre class="nl-ios__log">' + esc(session(d.id).iosLog.slice(-14).join("\n")) + "</pre></div>";
    return '<div class="nl-cfg"><nav class="nl-cfg__nav" aria-label="Configuration sections">' + cfgNav(d, p.sec) + '</nav><section class="nl-cfg__pane">' + pane + "</section></div>" + ios;
  }

  function field(label, name, value, opts) {
    opts = opts || {};
    return '<label class="nl-field"><span class="nl-field__l">' + esc(label) + '</span><input class="nl-input" name="' + name + '" value="' + esc(value || "") + '" ' + (opts.ro ? "readonly " : "") + 'placeholder="' + esc(opts.ph || "") + '" autocomplete="off" spellcheck="false" inputmode="' + (opts.text ? "text" : "decimal") + '"/></label>';
  }

  function roField(label, value) {
    return '<div class="nl-field"><span class="nl-field__l">' + esc(label) + '</span><span class="nl-ro">' + esc(value) + "</span></div>";
  }

  function toggle(label, on, attrs) {
    return '<label class="nl-field nl-field--toggle"><span class="nl-field__l">' + esc(label) + '</span><span class="nl-switch"><input type="checkbox" ' + attrs + (on ? " checked" : "") + '/><span class="nl-switch__track"><span class="nl-switch__thumb"></span></span><span class="nl-switch__txt">' + (on ? "On" : "Off") + "</span></span></label>";
  }

  function statusChip(st) {
    var cls = st.protocol === "up" ? "is-up" : st.status === "administratively down" ? "is-off" : "is-down";
    return '<span class="nl-chip ' + cls + '">' + esc(st.status) + " / " + esc(st.protocol) + "</span>";
  }

  function peerText(id, port) {
    var la = linkAt(app.net, id, port);
    if (!la) return "Not connected";
    var pd = D(app.net, la.peer[0]);
    return (la.link.type === "serial" ? "Serial DCE/DTE cable" : "Copper straight-through") + " \u2192 " + pd.name + " " + la.peer[1];
  }

  function routerIfPane(d, port) {
    var i = d.interfaces[port];
    var st = portStatus(app.net, d.id, port);
    var serial = /^Serial/.test(port);
    var la = linkAt(app.net, d.id, port);
    var clock = "";
    if (serial) {
      if (la && la.link.dce === d.id) {
        var rates = ["", "9600", "56000", "64000", "128000", "250000", "500000", "1000000", "2000000"];
        clock = '<label class="nl-field"><span class="nl-field__l">Clock Rate</span><select class="nl-input" data-act="r-clock" data-port="' + esc(port) + '">' + rates.map(function (r) {
          var sel = String(i.clockRate || "") === r;
          return '<option value="' + r + '"' + (sel ? " selected" : "") + ">" + (r ? r : "Not Set") + "</option>";
        }).join("") + "</select></label>";
      } else {
        clock = roField("Clock Rate", la ? "DTE end \u00b7 clock supplied by peer" : "No cable");
      }
    }
    return (
      '<div class="nl-pane-h"><h3>' + esc(port) + "</h3>" + statusChip(st) + "</div>" +
      toggle("Port Status", !i.shutdown, 'data-act="port-toggle" data-port="' + esc(port) + '"') +
      roField(serial ? "Bandwidth" : "Bandwidth / Duplex", serial ? "1544 Kbps \u00b7 HDLC" : "100 Mbps \u00b7 Auto") +
      clock +
      (serial ? "" : roField("MAC Address", macOf(app.net, d.id, port))) +
      roField("Link", peerText(d.id, port)) +
      '<form class="nl-form" data-form="r-ip" data-port="' + esc(port) + '">' +
      '<p class="nl-form__h">IP Configuration</p>' +
      field("IPv4 Address", "ip", i.ip, { ph: "unassigned" }) +
      field("Subnet Mask", "mask", i.mask, { ph: "255.255.255.0" }) +
      '<div class="nl-form__row"><p class="nl-form__err" data-err></p><button type="submit" class="nl-btn">Apply</button></div>' +
      "</form>"
    );
  }

  function staticPane(d) {
    var rows = d.routes.map(function (r, idx) {
      return '<li class="nl-route"><code>' + esc(r.network) + "/" + prefixOf(r.mask) + "</code><span>via " + esc(r.nextHop || r.iface) + (r.iface && r.nextHop ? " (" + esc(shortPort(r.iface)) + ")" : "") + '</span><button type="button" class="nl-mini-btn nl-mini-btn--danger" data-act="r-route-del" data-idx="' + idx + '">Remove</button></li>';
    }).join("");
    return (
      '<div class="nl-pane-h"><h3>Static Routes</h3></div>' +
      '<form class="nl-form" data-form="r-route">' +
      field("Network", "net", "", { ph: "192.168.3.0" }) +
      field("Mask", "mask", "", { ph: "255.255.255.0" }) +
      field("Next Hop", "nh", "", { ph: "192.168.2.2" }) +
      '<div class="nl-form__row"><p class="nl-form__err" data-err></p><button type="submit" class="nl-btn">Add</button></div>' +
      "</form>" +
      '<p class="nl-form__h">Network Address</p>' +
      '<ul class="nl-routes">' + (rows || '<li class="nl-route nl-route--empty">No static routes configured</li>') + "</ul>"
    );
  }

  function hostSettingsPane(d) {
    return (
      '<div class="nl-pane-h"><h3>Global Settings</h3></div>' +
      roField("Display Name", d.name) +
      '<form class="nl-form" data-form="hostname">' +
      field("Hostname", "hostname", d.hostname, { text: true }) +
      '<div class="nl-form__row"><p class="nl-form__err" data-err></p><button type="submit" class="nl-btn">Apply</button></div>' +
      "</form>" +
      roField("Model", d.kind === "router" ? "Cisco 1841 \u00b7 IOS 12.4(15)T1" : "WS-C2960-24TT \u00b7 IOS 12.2(25)FX") +
      roField("Startup Config", session(d.id).saved ? "Saved" : "Not saved (write memory to save)")
    );
  }

  function switchIfPane(d, port) {
    var st = portStatus(app.net, d.id, port);
    return (
      '<div class="nl-pane-h"><h3>' + esc(port) + "</h3>" + statusChip(st) + "</div>" +
      toggle("Port Status", !d.ports[port].shutdown, 'data-act="port-toggle" data-port="' + esc(port) + '"') +
      roField("Bandwidth", /^Gig/.test(port) ? "1000 Mbps \u00b7 Auto" : "100 Mbps \u00b7 Auto") +
      roField("Duplex", "Auto") +
      roField("Access VLAN", "1 (default)") +
      roField("MAC Address", macOf(app.net, d.id, port)) +
      roField("Link", peerText(d.id, port))
    );
  }

  function pcSettingsPane(d) {
    return (
      '<div class="nl-pane-h"><h3>Global Settings</h3></div>' +
      roField("Display Name", d.name) +
      '<form class="nl-form" data-form="pc-global">' +
      '<p class="nl-form__h">Gateway / DNS IPv4</p>' +
      field("Default Gateway", "gw", d.gateway, { ph: "0.0.0.0" }) +
      field("DNS Server", "dns", d.dns, { ph: "0.0.0.0" }) +
      '<div class="nl-form__row"><p class="nl-form__err" data-err></p><button type="submit" class="nl-btn">Apply</button></div>' +
      "</form>"
    );
  }

  function pcIfPane(d) {
    var st = portStatus(app.net, d.id, d.nic.name);
    return (
      '<div class="nl-pane-h"><h3>' + esc(d.nic.name) + "</h3>" + statusChip(st) + "</div>" +
      toggle("Port Status", d.nic.up !== false, 'data-act="port-toggle" data-port="' + esc(d.nic.name) + '"') +
      roField("Bandwidth", "100 Mbps \u00b7 Auto") +
      roField("MAC Address", d.nic.mac) +
      roField("Link", peerText(d.id, d.nic.name)) +
      '<form class="nl-form" data-form="pc-ip">' +
      '<p class="nl-form__h">IP Configuration</p>' +
      field("IPv4 Address", "ip", d.nic.ip, { ph: "0.0.0.0" }) +
      field("Subnet Mask", "mask", d.nic.mask, { ph: "255.255.255.0" }) +
      '<div class="nl-form__row"><p class="nl-form__err" data-err></p><button type="submit" class="nl-btn">Apply</button></div>' +
      "</form>"
    );
  }

  /* ---------- Desktop tab (PC) ---------- */

  function desktopHtml(d) {
    var p = app.panel;
    if (p.app === "cmd") {
      return '<div class="nl-app"><div class="nl-app__bar"><span>Command Prompt</span><button type="button" class="nl-app__x" data-act="desk-home" aria-label="Close Command Prompt">' + ICONS_UI.close + '</button></div><div class="nl-cli-host nl-cli-host--pc"></div></div>';
    }
    if (p.app === "ipcfg") {
      return (
        '<div class="nl-app nl-app--light"><div class="nl-app__bar"><span>IP Configuration</span><button type="button" class="nl-app__x" data-act="desk-home" aria-label="Close IP Configuration">' + ICONS_UI.close + "</button></div>" +
        '<div class="nl-app__body">' +
        '<p class="nl-form__h">Interface &nbsp;<b>FastEthernet0</b></p>' +
        '<div class="nl-radio-row" role="radiogroup" aria-label="Addressing mode">' +
        '<label class="nl-radio"><input type="radio" name="nl-ipmode" value="dhcp" data-act="pc-mode"' + (d.dhcp ? " checked" : "") + "/><span>DHCP</span></label>" +
        '<label class="nl-radio"><input type="radio" name="nl-ipmode" value="static" data-act="pc-mode"' + (!d.dhcp ? " checked" : "") + "/><span>Static</span></label>" +
        "</div>" +
        (d.dhcp ? '<p class="nl-app__warn">DHCP request failed. APIPA is being used.</p>' : "") +
        '<form class="nl-form" data-form="pc-all">' +
        field("IPv4 Address", "ip", d.nic.ip, { ph: "0.0.0.0" }) +
        field("Subnet Mask", "mask", d.nic.mask, { ph: "255.255.255.0" }) +
        field("Default Gateway", "gw", d.gateway, { ph: "0.0.0.0" }) +
        field("DNS Server", "dns", d.dns, { ph: "0.0.0.0" }) +
        '<div class="nl-form__row"><p class="nl-form__err" data-err></p><button type="submit" class="nl-btn">Apply</button></div>' +
        "</form></div></div>"
      );
    }
    return (
      '<div class="nl-desk">' +
      '<button type="button" class="nl-desk__app" data-act="desk-open" data-app="ipcfg"><span class="nl-desk__ico nl-desk__ico--ip"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="9" width="38" height="26" rx="3" fill="#e9eef4" stroke="#4a5866" stroke-width="2"/><rect x="9" y="13" width="30" height="18" fill="#1f6fd1"/><text x="24" y="26" text-anchor="middle" font-size="9" font-family="Arial" font-weight="700" fill="#fff">IP</text><path d="M18 40h12M24 35v5" stroke="#4a5866" stroke-width="2"/></svg></span><span>IP Configuration</span></button>' +
      '<button type="button" class="nl-desk__app" data-act="desk-open" data-app="cmd"><span class="nl-desk__ico nl-desk__ico--cmd"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="8" width="38" height="32" rx="3" fill="#0b0d0b" stroke="#4a5866" stroke-width="2"/><rect x="5" y="8" width="38" height="6" rx="3" fill="#2b333b"/><path d="M11 21l5 4-5 4" fill="none" stroke="#00e846" stroke-width="2.2"/><path d="M19 30h9" stroke="#00e846" stroke-width="2.2"/></svg></span><span>Command Prompt</span></button>' +
      "</div>"
    );
  }

  /* ---------- Physical tab ---------- */

  function ledClass(id, port) {
    var c = lightColor(app.net, id, port);
    var st = portStatus(app.net, id, port);
    if (st.status === "administratively down" || !linkAt(app.net, id, port)) return "off";
    return c;
  }

  function physicalHtml(d) {
    var svg;
    var rows;
    if (d.kind === "router") {
      var fe = ["FastEthernet0/0", "FastEthernet0/1"];
      var se = ["Serial0/0/0", "Serial0/0/1"];
      svg =
        '<svg viewBox="0 0 520 150" class="nl-phys__svg" role="img" aria-label="Cisco 1841 rear panel">' +
        '<rect x="6" y="18" width="508" height="114" rx="6" fill="#4b5157" stroke="#2a2e32" stroke-width="2"/>' +
        '<rect x="14" y="26" width="492" height="98" rx="3" fill="#5c636a"/>' +
        '<text x="22" y="44" class="nl-phys__t">CISCO 1841</text>' +
        '<rect x="24" y="64" width="34" height="40" rx="3" fill="#2a2e32"/><circle cx="41" cy="84" r="9" fill="#141618" stroke="#888" /><text x="41" y="116" text-anchor="middle" class="nl-phys__s">POWER</text>' +
        fe.map(function (p, i) {
          var x = 88 + i * 64;
          return '<rect x="' + x + '" y="62" width="44" height="34" rx="2" fill="#1b1e21" stroke="#9aa1a8"/><rect x="' + (x + 10) + '" y="70" width="24" height="18" fill="#0d0f10"/>' +
            '<rect class="nl-led is-' + ledClass(d.id, p) + '" x="' + (x + 4) + '" y="64" width="6" height="4"/>' +
            '<text x="' + (x + 22) + '" y="112" text-anchor="middle" class="nl-phys__s">FE 0/' + i + "</text>";
        }).join("") +
        '<rect x="236" y="52" width="250" height="62" rx="3" fill="#3f454b" stroke="#2a2e32"/>' +
        '<text x="246" y="66" class="nl-phys__s">WIC-2T</text>' +
        se.map(function (p, i) {
          var x = 256 + i * 116;
          return '<path d="M' + x + " 74h84l-6 26h-72z" + '" fill="#1b1e21" stroke="#9aa1a8"/>' +
            '<rect class="nl-led is-' + ledClass(d.id, p) + '" x="' + (x + 88) + '" y="78" width="6" height="4"/>' +
            '<text x="' + (x + 42) + '" y="110" text-anchor="middle" class="nl-phys__s">S0/0/' + i + "</text>";
        }).join("") +
        "</svg>";
      rows = fe.concat(se);
    } else if (d.kind === "switch") {
      var ports = allPorts(app.net, d.id);
      var cells = "";
      for (var i = 0; i < 24; i++) {
        var col = Math.floor(i / 2);
        var row = i % 2;
        var x = 60 + col * 30 + Math.floor(col / 6) * 10;
        var y = 54 + row * 34;
        var p2 = ports[i];
        cells += '<rect x="' + x + '" y="' + y + '" width="24" height="22" rx="2" fill="#1b1e21" stroke="#9aa1a8"/><rect class="nl-led is-' + ledClass(d.id, p2) + '" x="' + (x + 9) + '" y="' + (y - 6) + '" width="6" height="3.5"/>';
      }
      svg =
        '<svg viewBox="0 0 520 140" class="nl-phys__svg" role="img" aria-label="Catalyst 2960-24TT front panel">' +
        '<rect x="6" y="20" width="508" height="100" rx="5" fill="#2f5f93" stroke="#1d3d63" stroke-width="2"/>' +
        '<rect x="12" y="26" width="496" height="88" rx="3" fill="#3a6ea6"/>' +
        '<text x="20" y="44" class="nl-phys__t">Catalyst 2960</text>' +
        cells +
        '<rect x="452" y="58" width="24" height="22" rx="2" fill="#1b1e21" stroke="#9aa1a8"/><rect x="452" y="88" width="24" height="22" rx="2" fill="#1b1e21" stroke="#9aa1a8"/>' +
        '<text x="482" y="74" class="nl-phys__s">G0/1</text><text x="482" y="104" class="nl-phys__s">G0/2</text>' +
        "</svg>";
      rows = ports.filter(function (p) { return linkAt(app.net, d.id, p); });
    } else {
      svg =
        '<svg viewBox="0 0 520 150" class="nl-phys__svg" role="img" aria-label="PC rear panel">' +
        '<rect x="150" y="10" width="220" height="132" rx="6" fill="#d7dbe0" stroke="#7d858e" stroke-width="2"/>' +
        '<rect x="166" y="24" width="188" height="30" rx="2" fill="#c3c8ce"/><text x="174" y="44" class="nl-phys__t nl-phys__t--dark">PT-HOST-NM-1CFE</text>' +
        '<rect x="234" y="76" width="52" height="40" rx="2" fill="#1b1e21" stroke="#5a626b"/><rect x="246" y="84" width="28" height="22" fill="#0d0f10"/>' +
        '<rect class="nl-led is-' + ledClass(d.id, d.nic.name) + '" x="238" y="78" width="7" height="4"/>' +
        '<text x="260" y="132" text-anchor="middle" class="nl-phys__s nl-phys__s--dark">FastEthernet0</text>' +
        "</svg>";
      rows = [d.nic.name];
    }
    var table = rows.map(function (p) {
      var st = portStatus(app.net, d.id, p);
      return "<tr><td>" + esc(p) + "</td><td>" + statusChip(st) + "</td><td>" + esc(peerText(d.id, p)) + "</td></tr>";
    }).join("");
    return '<div class="nl-phys"><div class="nl-phys__chassis">' + svg + '</div><table class="nl-phys__table"><thead><tr><th>Port</th><th>Status</th><th>Connection</th></tr></thead><tbody>' + table + "</tbody></table></div>";
  }

  /* ---------- Window events ---------- */

  function onWinClick(e) {
    var t = e.target;
    if (t.closest('[data-win="close"]')) return closePanel();
    var tab = t.closest("[data-tab]");
    if (tab) {
      app.panel.tab = tab.getAttribute("data-tab");
      app.lastTab[app.panel.dev] = app.panel.tab;
      renderPanelTabs();
      renderPanelBody();
      return;
    }
    var sec = t.closest("[data-sec]");
    if (sec) {
      app.panel.sec = sec.getAttribute("data-sec");
      renderPanelBody();
      return;
    }
    var act = t.closest("[data-act]");
    if (!act) return;
    var a = act.getAttribute("data-act");
    var id = app.panel.dev;
    if (a === "desk-open") {
      app.panel.app = act.getAttribute("data-app");
      renderPanelBody();
    } else if (a === "desk-home") {
      app.panel.app = "home";
      renderPanelBody();
    } else if (a === "r-route-del") {
      var idx = +act.getAttribute("data-idx");
      var r = D(app.net, id).routes[idx];
      if (!r) return;
      var res = Cfg.removeRouteAt(id, idx);
      if (!res.error) {
        recordIOS(id, [D(app.net, id).hostname + "(config)#no ip route " + r.network + " " + r.mask + " " + (r.nextHop || r.iface)]);
        toast("Route removed");
      }
      refreshPanelForms();
    }
  }

  function onWinChange(e) {
    var t = e.target;
    var a = t.getAttribute("data-act");
    if (!a || !app.panel) return;
    var id = app.panel.dev;
    var d = D(app.net, id);
    var hn = d.hostname;
    if (a === "port-toggle") {
      var port = t.getAttribute("data-port");
      Cfg.shutdown(id, port, !t.checked);
      if (d.kind !== "pc") recordIOS(id, [hn + "(config)#interface " + port, hn + "(config-if)#" + (t.checked ? "no shutdown" : "shutdown")]);
      refreshPanelForms();
    } else if (a === "r-clock") {
      var p2 = t.getAttribute("data-port");
      var rate = t.value ? +t.value : null;
      var res = Cfg.clockRate(id, p2, rate);
      if (!res.error) recordIOS(id, [hn + "(config)#interface " + p2, hn + "(config-if)#" + (rate ? "clock rate " + rate : "no clock rate")]);
      refreshPanelForms();
    } else if (a === "pc-mode") {
      if (t.value === "dhcp") {
        Cfg.pcDhcp(id);
        toast("DHCP failed: no server on this LAN", "warn");
      } else {
        D(app.net, id).dhcp = false;
        saveStore();
      }
      refreshPanelForms();
    }
  }

  function formErr(form, msg) {
    var el = form.querySelector("[data-err]");
    if (el) el.textContent = msg || "";
    form.classList.toggle("has-err", !!msg);
    if (msg) {
      form.classList.remove("is-shake");
      void form.offsetWidth;
      form.classList.add("is-shake");
    }
  }

  function onWinSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var kind = form.getAttribute("data-form");
    var id = app.panel.dev;
    var d = D(app.net, id);
    var hn = d.hostname;
    var v = function (n) {
      var el = form.querySelector('[name="' + n + '"]');
      return el ? el.value.trim() : "";
    };
    var res;
    if (kind === "r-ip") {
      var port = form.getAttribute("data-port");
      var ip = v("ip");
      var mask = v("mask");
      if (!ip && !mask) {
        res = Cfg.clearIfaceIp(id, port);
        recordIOS(id, [hn + "(config)#interface " + port, hn + "(config-if)#no ip address"]);
      } else {
        if (!isIp(ip)) return formErr(form, "Invalid IPv4 address.");
        if (!isMask(mask)) return formErr(form, "Invalid subnet mask.");
        res = Cfg.ifaceIp(id, port, ip, mask);
        if (res.error) return formErr(form, res.error.replace(/^%\s*/, ""));
        recordIOS(id, [hn + "(config)#interface " + port, hn + "(config-if)#ip address " + ip + " " + mask]);
      }
      toast(port + " updated");
    } else if (kind === "r-route") {
      var net = v("net");
      var m = v("mask");
      var nh = v("nh");
      if (!isIp(net)) return formErr(form, "Invalid network address.");
      if (!isMask(m)) return formErr(form, "Invalid mask.");
      if (!isIp(nh)) return formErr(form, "Invalid next hop.");
      res = Cfg.addRoute(id, net, m, nh, "");
      if (res.error) return formErr(form, res.error.replace(/^%\s*/, ""));
      recordIOS(id, [hn + "(config)#ip route " + net + " " + m + " " + nh]);
      toast("Route added");
    } else if (kind === "hostname") {
      res = Cfg.hostname(id, v("hostname"));
      if (res.error) return formErr(form, res.error.replace(/^%\s*/, ""));
      recordIOS(id, [hn + "(config)#hostname " + v("hostname")]);
      toast("Hostname set");
    } else if (kind === "pc-global") {
      res = Cfg.pcGateway(id, v("gw"));
      if (res.error) return formErr(form, res.error);
      res = Cfg.pcDns(id, v("dns"));
      if (res.error) return formErr(form, res.error);
      toast("Gateway / DNS applied");
    } else if (kind === "pc-ip" || kind === "pc-all") {
      res = Cfg.pcAddress(id, v("ip"), v("mask"));
      if (res.error) return formErr(form, res.error);
      if (kind === "pc-all") {
        res = Cfg.pcGateway(id, v("gw"));
        if (res.error) return formErr(form, res.error);
        res = Cfg.pcDns(id, v("dns"));
        if (res.error) return formErr(form, res.error);
      }
      toast("IP configuration applied");
    }
    formErr(form, "");
    refreshPanelForms();
  }

  /* =====================================================================
     Mission dock
     ===================================================================== */

  function renderDock() {
    var p = app.play;
    var ch = p.challenge;
    var rec = p.record;
    var solved = rec.status === "solved";
    var hintsHtml = ch.hints.slice(0, rec.hints).map(function (h, i) {
      return '<li><span>HINT ' + (i + 1) + "</span>" + esc(h) + "</li>";
    }).join("");
    var revealHtml = rec.revealed || solved ? explainHtml() : "";
    var addr = NL.ADDRESSING.map(function (r) {
      return "<tr><td>" + esc(r.device) + "</td><td>" + esc(r.iface) + "</td><td>" + esc(r.ip) + "</td><td>" + esc(r.mask) + "</td><td>" + esc(r.gw) + "</td></tr>";
    }).join("");
    var num = p.kind === "daily" ? ("000" + p.sel.number).slice(-3) : "PRC";

    app.els.dock.innerHTML =
      '<div class="nl-dock__chrome"><span>Service ticket</span><span class="nl-dock__chrome-id">INC-NL' + num + "</span></div>" +
      '<div class="nl-dock__scroll">' +
      '<section class="nl-card nl-card--mission">' +
      '<header class="nl-card__head">' +
      '<span class="nl-ticket__state' + (solved ? " is-solved" : "") + '">' + (solved ? "RESOLVED" : "OPEN") + "</span>" +
      '<span class="nl-card__pri">P2</span>' +
      '<span class="nl-card__cat">' + esc(ch.category) + "</span>" +
      "</header>" +
      '<p class="nl-card__subject"><span>Subject</span><strong>' + esc(ch.title) + "</strong></p>" +
      '<div class="nl-card__block">' +
      '<p class="nl-card__label">Reported issue</p>' +
      '<p class="nl-card__brief">' + esc(ch.brief) + "</p>" +
      "</div>" +
      '<div class="nl-card__task">' +
      '<p class="nl-card__label">Your task</p>' +
      '<p class="nl-card__goal">' + esc(taskSentence(ch.objective)) + "</p>" +
      '<div class="nl-card__obj">' + objectiveHtml(ch.objective) + "</div>" +
      "</div>" +
      "</section>" +
      '<div class="nl-actions">' +
      '<button type="button" class="nl-act nl-act--primary" data-act="check">' + ICONS_UI.bolt + "<span>Check connectivity</span></button>" +
      '<button type="button" class="nl-act" data-act="hint"' + (rec.hints >= ch.hints.length ? " disabled" : "") + ">" + ICONS_UI.bulb + "<span>" + (rec.hints >= ch.hints.length ? "No hints left" : "Hint " + (rec.hints + 1) + "/" + ch.hints.length) + "</span></button>" +
      '<button type="button" class="nl-act nl-act--warn" data-act="reveal"' + (rec.revealed || solved ? " disabled" : "") + ">" + ICONS_UI.eye + "<span>" + (rec.revealed || solved ? "Answer shown" : "Reveal") + "</span></button>" +
      '<button type="button" class="nl-act nl-act--ghost" data-act="reset">' + ICONS_UI.reset + "<span>Reset</span></button>" +
      "</div>" +
      (hintsHtml ? '<ol class="nl-hints">' + hintsHtml + "</ol>" : "") +
      revealHtml +
      '<details class="nl-card nl-card--fold"><summary>Addressing table</summary><div class="nl-addr-wrap"><table class="nl-addr"><thead><tr><th>Device</th><th>Intf</th><th>IP Address</th><th>Mask</th><th>Gateway</th></tr></thead><tbody>' + addr + "</tbody></table></div></details>" +
      '<details class="nl-card nl-card--fold"><summary>PDU results</summary><div class="nl-pdu-wrap"><table class="nl-pdu-table"><colgroup><col style="width:38px"><col style="width:66px"><col style="width:58px"><col><col style="width:62px"></colgroup><thead><tr><th>Fire</th><th>Status</th><th>Source</th><th>Dest</th><th>Time</th></tr></thead><tbody data-pdus></tbody></table></div></details>' +
      "</div>";

    app.els.dock.onclick = onDockClick;
    renderPdus();
  }

  function explainHtml() {
    var p = app.play;
    var ch = p.challenge;
    var params = p.record.params || {};
    var fix = NL.textOf(ch.fix, params);
    return (
      '<section class="nl-card nl-card--explain">' +
      '<p class="nl-card__label">Fix</p>' +
      '<pre class="nl-fix">' + esc(fix.join("\n")) + "</pre>" +
      '<details class="nl-explain-more"><summary>Why it broke</summary><p>' + esc(NL.textOf(ch.explanation, params)) + "</p></details>" +
      "</section>"
    );
  }

  function renderDockStats() {
    /* Dock no longer shows a live stats strip; celebration modal still reports totals. */
  }

  function renderPdus() {
    var el = app.els.dock && app.els.dock.querySelector("[data-pdus]");
    if (!el) return;
    var table = el.closest("table");
    if (table) table.classList.toggle("is-empty", !app.checks.length);
    if (!app.checks.length) {
      el.innerHTML = '<tr class="is-empty"><td colspan="5"><div class="nl-pdu-empty"><span>No checks yet. Run Check connectivity or ping a PC.</span></div></td></tr>';
      return;
    }
    el.innerHTML = app.checks.map(function (c) {
      return '<tr class="' + (c.ok ? "is-ok" : "is-fail") + '"><td><i class="nl-fire"></i></td><td>' + (c.ok ? "Success" : "Failed") + "</td><td>" + esc(c.from) + '</td><td title="' + esc(c.to) + '">' + esc(String(c.to).replace(/\s*\(.*\)$/, "")) + "</td><td>" + esc(c.t) + "</td></tr>" + (c.note ? '<tr class="nl-pdu-note ' + (c.ok ? "is-ok" : "is-fail") + '"><td colspan="5">' + esc(c.note) + "</td></tr>" : "");
    }).join("");
  }

  function renderEvents() {
    var el = app.els.dock && app.els.dock.querySelector("[data-events]");
    if (!el) return;
    el.innerHTML = app.events.map(function (e) {
      return '<li class="is-' + e.kind + '"><time>' + esc(e.t) + "</time><span>" + esc(e.text) + "</span></li>";
    }).join("");
  }

  var revealArm = 0;
  function onDockClick(e) {
    var b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    var a = b.getAttribute("data-act");
    var rec = app.play.record;
    if (a === "check") runCheck();
    else if (a === "hint") {
      if (rec.hints < app.play.challenge.hints.length) {
        rec.hints++;
        saveStore();
        logEvent("Hint " + rec.hints + " revealed", "info");
        renderDock();
      }
    } else if (a === "reveal") {
      if (!revealArm) {
        revealArm = setTimeout(function () {
          revealArm = 0;
          var btn = app.els.dock && app.els.dock.querySelector('[data-act="reveal"] span');
          if (btn) btn.textContent = "Reveal answer";
          b.classList.remove("is-armed");
        }, 3500);
        b.classList.add("is-armed");
        b.querySelector("span").textContent = "Tap to confirm";
        return;
      }
      clearTimeout(revealArm);
      revealArm = 0;
      rec.revealed = true;
      saveStore();
      logEvent("Root cause revealed. Solving now counts as assisted.", "warn");
      renderDock();
    } else if (a === "reset") {
      resetLab();
      renderDock();
    } else if (a === "share") {
      copyText(currentShare(), "Result copied");
    }
  }

  function runCheck() {
    var p = app.play;
    var o = p.challenge.objective;
    p.record.checks++;
    var r = reachable(app.net, o.from, o.to, o.toIp);
    var note;
    var res = r.res;
    if (r.ok) note = "Echo reply received from " + o.toIp + " (TTL " + res.ttl + ").";
    else if (res.kind === "unreach") note = "Destination host unreachable, reported by " + res.from + ".";
    else if (res.kind === "ttl") note = "TTL expired in transit, reported by " + res.from + ".";
    else if (res.kind === "nosrc") note = o.from + " has no usable IP address.";
    else if (res.kind === "nogw") note = o.from + " has no default gateway.";
    else if (res.kind === "reply") note = o.toIp + " answered, but it isn't " + o.to + ".";
    else note = "Request timed out.";
    app.checks.unshift({ ok: r.ok, from: o.from, to: o.to + " (" + o.toIp + ")", t: labTime(), note: note });
    if (app.checks.length > 6) app.checks.length = 6;
    animateProbe(o.from, res);
    renderPdus();
    renderDockStats();
    saveStore();
    logEvent("Check " + o.from + " \u2192 " + o.to + ": " + (r.ok ? "successful" : "failed"), r.ok ? "up" : "down");
    if (r.ok) setTimeout(function () { solve("check"); }, REDUCED ? 0 : 1400);
  }

  function onPcPingSuccess(srcId, target) {
    if (!app.play || app.play.record.status === "solved") return;
    var o = app.play.challenge.objective;
    var forward = srcId === o.from && target === o.toIp;
    var fromIp = D(app.net, o.from).nic.ip;
    var reverse = srcId === o.to && target === fromIp;
    if (!forward && !reverse) return;
    var r = reachable(app.net, o.from, o.to, o.toIp);
    if (r.ok) solve("ping");
  }

  function solve(via) {
    var p = app.play;
    var rec = p.record;
    if (rec.status === "solved") return;
    rec.status = "solved";
    rec.solvedAt = Date.now();
    if (p.kind === "daily") {
      var st = store.stats;
      var today = p.sel.dayKey;
      if (st.lastSolved !== today) {
        st.streak = st.lastSolved === NL.previousDayKey(today) ? (st.streak || 0) + 1 : 1;
        st.lastSolved = today;
        st.best = Math.max(st.best || 0, st.streak);
        st.solved = (st.solved || 0) + 1;
        if (!rec.revealed && (!st.bestMs || rec.elapsedMs < st.bestMs)) st.bestMs = rec.elapsedMs;
      }
    }
    saveStore();
    logEvent("Connectivity restored via " + (via === "ping" ? "ping" : "connectivity check") + ". Ticket resolved.", "up");
    renderDock();
    showCelebration(true);
  }

  function currentShare() {
    var p = app.play;
    if (p.kind === "daily") return shareText(p.sel, p.record, p.challenge);
    var r = p.record;
    return [
      "BLACKBAT NET LAB // PRACTICE",
      p.challenge.objective.from + " -> " + p.challenge.objective.to + " :: RESTORED" + (r.revealed ? " (assisted)" : ""),
      "time " + fmtShort(r.elapsedMs) + " | pings " + r.pings + " | checks " + r.checks + " | hints " + r.hints + "/2",
      "https://blackbatterminal.com/netlab.html"
    ].join("\n");
  }

  function showCelebration(fresh) {
    var p = app.play;
    var ch = p.challenge;
    var rec = p.record;
    var params = rec.params || {};
    var fix = NL.textOf(ch.fix, params);
    var layer = app.els.modal;
    var nextIn = p.kind === "daily" ? '<p class="nl-cele__next">Next ticket in <span data-cele-cd>' + fmtClock(NL.msUntilNextDay()) + "</span></p>" : "";
    layer.innerHTML =
      '<div class="nl-cele' + (fresh ? " is-fresh" : "") + '" role="dialog" aria-modal="true" aria-labelledby="nl-cele-h">' +
      '<div class="nl-cele__card">' +
      '<div class="nl-cele__badge"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" stroke-width="2" class="nl-cele__ring"/><path d="M19 33l9 9 17-19" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" class="nl-cele__tick"/></svg></div>' +
      '<p class="bb-eyebrow">// CONNECTIVITY RESTORED' + (rec.revealed ? " &middot; ASSISTED" : "") + "</p>" +
      '<h2 id="nl-cele-h">' + esc(ch.objective.from) + " <span>&rarr;</span> " + esc(ch.objective.to) + " is back.</h2>" +
      '<dl class="nl-cele__stats"><div><dt>Time</dt><dd>' + fmtShort(rec.elapsedMs) + "</dd></div><div><dt>Pings</dt><dd>" + rec.pings + "</dd></div><div><dt>Checks</dt><dd>" + rec.checks + "</dd></div><div><dt>Hints</dt><dd>" + rec.hints + "/" + ch.hints.length + "</dd></div></dl>" +
      '<div class="nl-cele__cause"><p class="nl-card__label">Root cause &middot; ' + esc(ch.title) + "</p><p>" + esc(NL.textOf(ch.explanation, params)) + '</p><pre class="nl-fix">' + esc(fix.join("\n")) + "</pre></div>" +
      '<div class="nl-cele__actions">' +
      '<button type="button" class="bb-btn bb-btn--primary" data-cele="share">Copy result</button>' +
      '<button type="button" class="bb-btn bb-btn--ghost" data-cele="close">Back to lab</button>' +
      '<button type="button" class="bb-btn bb-btn--ghost" data-cele="practice">Practice another</button>' +
      "</div>" +
      nextIn +
      "</div></div>";
    var cele = $(".nl-cele", layer);
    cele.addEventListener("click", function (e) {
      var b = e.target.closest("[data-cele]");
      if (!b) {
        if (e.target === cele) layer.innerHTML = "";
        return;
      }
      var a = b.getAttribute("data-cele");
      if (a === "share") {
        if (navigator.share && window.innerWidth <= 760) {
          navigator.share({ text: currentShare() }).catch(function () {});
        } else copyText(currentShare(), "Result copied");
      } else if (a === "close") layer.innerHTML = "";
      else if (a === "practice") startPractice(null);
    });
    cele.addEventListener("keydown", function (e) {
      if (e.key === "Escape") layer.innerHTML = "";
    });
    var first = cele.querySelector('[data-cele="share"]');
    if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 60);
    var cd = cele.querySelector("[data-cele-cd]");
    if (cd) {
      var iv = setInterval(function () {
        if (!document.body.contains(cd)) return clearInterval(iv);
        cd.textContent = fmtClock(NL.msUntilNextDay());
      }, 1000);
    }
    if (fresh) {
      var o = ch.objective;
      var r = reachable(app.net, o.from, o.to, o.toIp);
      if (r.ok) animateProbe(o.from, r.res);
    }
  }

  /* =====================================================================
     Boot
     ===================================================================== */

  function mount() {
    app.root = document.getElementById("netlab-app");
    if (!app.root) return;
    measureHeader();
    window.addEventListener("resize", measureHeader);
    document.addEventListener("visibilitychange", function () {
      if (app.mode === "lab") {
        app.lastTick = Date.now();
        saveStore();
      }
    });
    window.addEventListener("pagehide", function () {
      if (app.mode === "lab") saveStore();
    });
    var hash = (location.hash || "").replace("#", "");
    if (hash === "practice") startPractice(null);
    else showLobby();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
