/* Blackbat Net Lab: topology baseline, daily challenge bank, UTC-day seeding */
(function (root) {
  "use strict";

  var LAUNCH_UTC = Date.UTC(2026, 11, 1);
  var DAY_MS = 86400000;
  var STORAGE_KEY = "bb-netlab-daily-v1";
  var MASK24 = "255.255.255.0";

  /* ---------- Seeding helpers ---------- */

  function hashString(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(rng, list) {
    return list[Math.floor(rng() * list.length) % list.length];
  }

  function shuffled(list, rng) {
    var out = list.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function utcMidnight(date) {
    var d = date || new Date();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  function dayKey(date) {
    var d = new Date(utcMidnight(date));
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }

  function dayIndex(date) {
    return Math.max(0, Math.floor((utcMidnight(date) - LAUNCH_UTC) / DAY_MS));
  }

  function challengeNumber(date) {
    return dayIndex(date) + 1;
  }

  function msUntilNextDay(date) {
    var now = date ? date.getTime() : Date.now();
    return utcMidnight(new Date(now)) + DAY_MS - now;
  }

  function previousDayKey(key) {
    var parts = key.split("-");
    var t = Date.UTC(+parts[0], +parts[1] - 1, +parts[2]) - DAY_MS;
    return dayKey(new Date(t));
  }

  /* ---------- Topology ---------- */

  function routerIfaces(list) {
    var out = {};
    var names = ["FastEthernet0/0", "FastEthernet0/1", "Serial0/0/0", "Serial0/0/1"];
    names.forEach(function (n) {
      out[n] = { ip: "", mask: "", shutdown: true, clockRate: null, description: "" };
    });
    Object.keys(list).forEach(function (n) {
      var src = list[n];
      Object.keys(src).forEach(function (k) {
        out[n][k] = src[k];
      });
    });
    return out;
  }

  function switchPorts() {
    var out = {};
    for (var i = 1; i <= 24; i++) out["FastEthernet0/" + i] = { shutdown: false };
    out["GigabitEthernet0/1"] = { shutdown: false };
    out["GigabitEthernet0/2"] = { shutdown: false };
    return out;
  }

  function baselineState() {
    return {
      devices: {
        PC1: {
          id: "PC1", kind: "pc", model: "PC-PT", name: "PC1",
          nic: { name: "FastEthernet0", ip: "192.168.1.10", mask: MASK24, up: true, mac: "0001.6421.A801" },
          gateway: "192.168.1.1", dns: "", dhcp: false
        },
        PC2: {
          id: "PC2", kind: "pc", model: "PC-PT", name: "PC2",
          nic: { name: "FastEthernet0", ip: "192.168.3.10", mask: MASK24, up: true, mac: "0030.F2B4.3C02" },
          gateway: "192.168.3.1", dns: "", dhcp: false
        },
        PC3: {
          id: "PC3", kind: "pc", model: "PC-PT", name: "PC3",
          nic: { name: "FastEthernet0", ip: "192.168.5.10", mask: MASK24, up: true, mac: "00D0.97A1.5E03" },
          gateway: "192.168.5.1", dns: "", dhcp: false
        },
        SW1: { id: "SW1", kind: "switch", model: "2960-24TT", name: "SW1", hostname: "SW1", mac: "000A.41C7.1100", ports: switchPorts() },
        SW2: { id: "SW2", kind: "switch", model: "2960-24TT", name: "SW2", hostname: "SW2", mac: "000A.41C7.2200", ports: switchPorts() },
        SW3: { id: "SW3", kind: "switch", model: "2960-24TT", name: "SW3", hostname: "SW3", mac: "000A.41C7.3300", ports: switchPorts() },
        R1: {
          id: "R1", kind: "router", model: "1841", name: "R1", hostname: "R1", macBase: "0060.5C2E.1A",
          interfaces: routerIfaces({
            "FastEthernet0/0": { ip: "192.168.1.1", mask: MASK24, shutdown: false, description: "R1 LAN" },
            "Serial0/0/0": { ip: "192.168.2.1", mask: MASK24, shutdown: false, clockRate: 64000, description: "WAN to R2" }
          }),
          routes: [
            { network: "192.168.3.0", mask: MASK24, nextHop: "192.168.2.2", iface: "" },
            { network: "192.168.4.0", mask: MASK24, nextHop: "192.168.2.2", iface: "" },
            { network: "192.168.5.0", mask: MASK24, nextHop: "192.168.2.2", iface: "" }
          ]
        },
        R2: {
          id: "R2", kind: "router", model: "1841", name: "R2", hostname: "R2", macBase: "00E0.F7B1.2B",
          interfaces: routerIfaces({
            "FastEthernet0/0": { ip: "192.168.3.1", mask: MASK24, shutdown: false, description: "R2 LAN" },
            "Serial0/0/0": { ip: "192.168.2.2", mask: MASK24, shutdown: false, description: "WAN to R1" },
            "Serial0/0/1": { ip: "192.168.4.1", mask: MASK24, shutdown: false, clockRate: 64000, description: "WAN to R3" }
          }),
          routes: [
            { network: "192.168.1.0", mask: MASK24, nextHop: "192.168.2.1", iface: "" },
            { network: "192.168.5.0", mask: MASK24, nextHop: "192.168.4.2", iface: "" }
          ]
        },
        R3: {
          id: "R3", kind: "router", model: "1841", name: "R3", hostname: "R3", macBase: "0002.1782.3C",
          interfaces: routerIfaces({
            "FastEthernet0/0": { ip: "192.168.5.1", mask: MASK24, shutdown: false, description: "R3 LAN" },
            "Serial0/0/0": { ip: "192.168.4.2", mask: MASK24, shutdown: false, description: "WAN to R2" }
          }),
          routes: [
            { network: "192.168.1.0", mask: MASK24, nextHop: "192.168.4.1", iface: "" },
            { network: "192.168.2.0", mask: MASK24, nextHop: "192.168.4.1", iface: "" },
            { network: "192.168.3.0", mask: MASK24, nextHop: "192.168.4.1", iface: "" }
          ]
        }
      },
      links: [
        { id: "L1", type: "ethernet", a: ["PC1", "FastEthernet0"], b: ["SW1", "FastEthernet0/1"] },
        { id: "L2", type: "ethernet", a: ["SW1", "FastEthernet0/2"], b: ["R1", "FastEthernet0/0"] },
        { id: "L3", type: "ethernet", a: ["PC2", "FastEthernet0"], b: ["SW2", "FastEthernet0/1"] },
        { id: "L4", type: "ethernet", a: ["SW2", "FastEthernet0/2"], b: ["R2", "FastEthernet0/0"] },
        { id: "L5", type: "ethernet", a: ["PC3", "FastEthernet0"], b: ["SW3", "FastEthernet0/1"] },
        { id: "L6", type: "ethernet", a: ["SW3", "FastEthernet0/2"], b: ["R3", "FastEthernet0/0"] },
        { id: "L7", type: "serial", a: ["R1", "Serial0/0/0"], b: ["R2", "Serial0/0/0"], dce: "R1" },
        { id: "L8", type: "serial", a: ["R2", "Serial0/0/1"], b: ["R3", "Serial0/0/0"], dce: "R2" }
      ]
    };
  }

  /* Canvas layout in SVG world units (viewBox 0 0 1000 600). */
  var LAYOUT = {
    world: { w: 1000, h: 600 },
    devices: {
      PC2: { x: 330, y: 78 },
      SW2: { x: 500, y: 78 },
      R2: { x: 500, y: 250 },
      PC1: { x: 70, y: 450 },
      SW1: { x: 215, y: 450 },
      R1: { x: 365, y: 450 },
      R3: { x: 640, y: 450 },
      SW3: { x: 790, y: 450 },
      PC3: { x: 930, y: 450 }
    },
    notes: [
      { x: 500, y: 24, text: "R2 LAN", anchor: "middle", strong: true },
      { x: 500, y: 40, text: "192.168.3.0/24", anchor: "middle" },
      { x: 215, y: 530, text: "R1 LAN", anchor: "middle", strong: true },
      { x: 215, y: 546, text: "192.168.1.0/24", anchor: "middle" },
      { x: 790, y: 530, text: "R3 LAN", anchor: "middle", strong: true },
      { x: 790, y: 546, text: "192.168.5.0/24", anchor: "middle" },
      { x: 396, y: 330, text: "192.168.2.0/24", anchor: "end" },
      { x: 606, y: 330, text: "192.168.4.0/24", anchor: "start" }
    ]
  };

  /* Same topology stacked for tall, narrow stages (phones). */
  var LAYOUT_PORTRAIT = {
    world: { w: 600, h: 860 },
    devices: {
      PC2: { x: 150, y: 96 },
      SW2: { x: 300, y: 96 },
      R2: { x: 300, y: 270 },
      R1: { x: 140, y: 450 },
      R3: { x: 460, y: 450 },
      SW1: { x: 140, y: 620 },
      SW3: { x: 460, y: 620 },
      PC1: { x: 140, y: 780 },
      PC3: { x: 460, y: 780 }
    },
    notes: [
      { x: 300, y: 30, text: "R2 LAN", anchor: "middle", strong: true },
      { x: 300, y: 46, text: "192.168.3.0/24", anchor: "middle" },
      { x: 200, y: 668, text: "R1 LAN", anchor: "start", strong: true },
      { x: 200, y: 684, text: "192.168.1.0/24", anchor: "start" },
      { x: 520, y: 668, text: "R3 LAN", anchor: "start", strong: true },
      { x: 520, y: 684, text: "192.168.5.0/24", anchor: "start" },
      { x: 196, y: 334, text: "192.168.2.0/24", anchor: "end" },
      { x: 404, y: 334, text: "192.168.4.0/24", anchor: "start" }
    ]
  };

  /* Documented design, as handed out with a PT lab. */
  var ADDRESSING = [
    { device: "R1", iface: "Fa0/0", ip: "192.168.1.1", mask: MASK24, gw: "N/A" },
    { device: "R1", iface: "S0/0/0", ip: "192.168.2.1", mask: MASK24, gw: "N/A" },
    { device: "R2", iface: "Fa0/0", ip: "192.168.3.1", mask: MASK24, gw: "N/A" },
    { device: "R2", iface: "S0/0/0", ip: "192.168.2.2", mask: MASK24, gw: "N/A" },
    { device: "R2", iface: "S0/0/1", ip: "192.168.4.1", mask: MASK24, gw: "N/A" },
    { device: "R3", iface: "Fa0/0", ip: "192.168.5.1", mask: MASK24, gw: "N/A" },
    { device: "R3", iface: "S0/0/0", ip: "192.168.4.2", mask: MASK24, gw: "N/A" },
    { device: "PC1", iface: "NIC", ip: "192.168.1.10", mask: MASK24, gw: "192.168.1.1" },
    { device: "PC2", iface: "NIC", ip: "192.168.3.10", mask: MASK24, gw: "192.168.3.1" },
    { device: "PC3", iface: "NIC", ip: "192.168.5.10", mask: MASK24, gw: "192.168.5.1" }
  ];

  var PC_IPS = { PC1: "192.168.1.10", PC2: "192.168.3.10", PC3: "192.168.5.10" };

  function objective(from, to) {
    return { from: from, to: to, toIp: PC_IPS[to] };
  }

  /* ---------- Fault helpers ---------- */

  function routeIndex(state, dev, network) {
    var routes = state.devices[dev].routes;
    for (var i = 0; i < routes.length; i++) if (routes[i].network === network) return i;
    return -1;
  }

  function removeRoute(state, dev, network) {
    var i = routeIndex(state, dev, network);
    if (i >= 0) state.devices[dev].routes.splice(i, 1);
  }

  function patchRoute(state, dev, network, patch) {
    var i = routeIndex(state, dev, network);
    if (i < 0) return;
    Object.keys(patch).forEach(function (k) {
      state.devices[dev].routes[i][k] = patch[k];
    });
  }

  function iface(state, dev, name) {
    return state.devices[dev].interfaces[name];
  }

  /* ---------- Challenge bank ---------- */
  /* Text fields may be strings or functions of the params returned by applyFault. */

  var BANK = [
    {
      id: "gw-typo",
      title: "Gateway to nowhere",
      category: "Host addressing",
      difficulty: 1,
      objective: objective("PC1", "PC2"),
      brief: "Finance on the R1 LAN says PC1 can still reach its own router, but every request to the HQ workstation PC2 just hangs. Nothing changed on the routers overnight.",
      hints: [
        "PC1 can talk to things on its own subnet. Which host setting only matters once the destination lives on another network?",
        "Open PC1 > Desktop > Command Prompt and run ipconfig. Compare the Default Gateway with R1's Fa0/0 address in the addressing table."
      ],
      applyFault: function (state, rng) {
        var gw = pick(rng, ["192.168.1.254", "192.168.1.100", "192.168.1.11"]);
        state.devices.PC1.gateway = gw;
        return { gw: gw };
      },
      explanation: function (p) {
        return "PC1's default gateway was " + p.gw + ", an address no device on 192.168.1.0/24 owns. Traffic for other subnets is handed to the gateway, so PC1 kept ARPing for " + p.gw + ", got no reply, and every ping timed out. Local pings to 192.168.1.1 still worked because they never use the gateway.";
      },
      fix: ["PC1 > Config > Gateway: 192.168.1.1", "or: ipconfig 192.168.1.10 255.255.255.0 192.168.1.1"]
    },
    {
      id: "host-wrong-subnet",
      title: "Off-net addressing",
      category: "Host addressing",
      difficulty: 1,
      objective: objective("PC1", "PC2"),
      brief: "A contractor re-imaged the HQ workstation PC2 yesterday. Since then nobody on the R1 LAN can reach it at its documented address, 192.168.3.10.",
      hints: [
        "Start at the far end. Does PC2 actually hold the address the documentation says it should?",
        "Run ipconfig on PC2. Its address has to sit inside R2's Fa0/0 subnet, 192.168.3.0/24."
      ],
      applyFault: function (state, rng) {
        var ip = pick(rng, ["192.168.30.10", "192.168.33.10", "192.168.13.10"]);
        state.devices.PC2.nic.ip = ip;
        return { ip: ip };
      },
      explanation: function (p) {
        return "PC2 was configured as " + p.ip + " instead of 192.168.3.10. R2 delivers traffic for 192.168.3.10 onto its LAN, but nobody answers ARP for that address, so pings time out. PC2 is also stranded itself: its gateway 192.168.3.1 is not inside its own subnet.";
      },
      fix: ["PC2 > Config > FastEthernet0 > IP Address: 192.168.3.10"]
    },
    {
      id: "host-mask",
      title: "Mask of confusion",
      category: "Host addressing",
      difficulty: 2,
      objective: objective("PC1", "PC2"),
      brief: "PC1 cannot ping the HQ workstation PC2. The HQ user insists PC2 is fine: it can ping its own gateway, 192.168.3.1, all day long.",
      hints: [
        "A ping needs a reply. PC2 reaching its gateway does not prove PC2 will use that gateway for every destination.",
        "Check PC2's subnet mask. With the wrong mask, PC2 thinks 192.168.1.10 is on its own LAN and never sends the reply to R2."
      ],
      applyFault: function (state, rng) {
        var mask = pick(rng, ["255.255.0.0", "255.0.0.0"]);
        state.devices.PC2.nic.mask = mask;
        return { mask: mask };
      },
      explanation: function (p) {
        return "PC2's mask was " + p.mask + ". The echo request from PC1 arrived fine, but when PC2 built the reply it decided 192.168.1.10 was on its own segment, ARPed for it directly, and never handed the packet to R2. Restoring /24 (255.255.255.0) sends off-subnet replies to the gateway.";
      },
      fix: ["PC2 > Config > FastEthernet0 > Subnet Mask: 255.255.255.0"]
    },
    {
      id: "lan-shutdown",
      title: "Dark gateway",
      category: "Router interfaces",
      difficulty: 1,
      objective: objective("PC1", "PC2"),
      brief: "After a maintenance window on R2, the HQ LAN is unreachable. PC1 gets refused when it pings PC2, and the HQ user says even the gateway 192.168.3.1 is gone.",
      hints: [
        "If PC2 can't reach its own gateway, look at the gateway itself before chasing routes.",
        "On R2 run show ip interface brief. An interface left administratively down needs a no shutdown."
      ],
      applyFault: function (state) {
        iface(state, "R2", "FastEthernet0/0").shutdown = true;
        return {};
      },
      explanation: function () {
        return "R2's FastEthernet0/0 was administratively shut down. With the LAN interface down, R2 dropped its connected route for 192.168.3.0/24, so traffic for PC2 had nowhere to go and PC2 had no gateway.";
      },
      fix: ["R2(config)# interface fa0/0", "R2(config-if)# no shutdown"]
    },
    {
      id: "lan-no-ip",
      title: "Unnumbered LAN",
      category: "Router interfaces",
      difficulty: 2,
      objective: objective("PC3", "PC1"),
      brief: "The branch on R3 can't reach the R1 LAN. Someone was cleaning up R1's config remotely and logged off in a hurry. PC1 now can't even ping its own gateway.",
      hints: [
        "PC1's gateway is 192.168.1.1. Which device should own that address, and does it?",
        "On R1, show ip interface brief: FastEthernet0/0 is up, but look at its IP-Address column."
      ],
      applyFault: function (state) {
        var f = iface(state, "R1", "FastEthernet0/0");
        f.ip = "";
        f.mask = "";
        return {};
      },
      explanation: function () {
        return "R1's FastEthernet0/0 had its IP address removed. The port stayed up/up, but without an address R1 had no connected route for 192.168.1.0/24 and nothing answered ARP for 192.168.1.1. Traffic from PC3 died at R1 and PC1 had no working gateway.";
      },
      fix: ["R1(config)# interface fa0/0", "R1(config-if)# ip address 192.168.1.1 255.255.255.0"]
    },
    {
      id: "missing-forward-route",
      title: "No way to HQ",
      category: "Static routing",
      difficulty: 1,
      objective: objective("PC1", "PC2"),
      brief: "Finance gets an instant error when pinging the HQ workstation PC2. It's not timing out, it's being refused somewhere close.",
      hints: [
        "An instant Destination host unreachable means a router replied. Which address is it coming from?",
        "Run show ip route on R1. Is there an entry that covers 192.168.3.0/24?"
      ],
      applyFault: function (state) {
        removeRoute(state, "R1", "192.168.3.0");
        return {};
      },
      explanation: function () {
        return "R1 was missing its static route to 192.168.3.0/24. With no matching entry and no default route, R1 answered PC1 with ICMP Destination host unreachable from 192.168.1.1.";
      },
      fix: ["R1(config)# ip route 192.168.3.0 255.255.255.0 192.168.2.2"]
    },
    {
      id: "missing-return-route",
      title: "One-way street",
      category: "Static routing",
      difficulty: 2,
      objective: objective("PC1", "PC2"),
      brief: "PC1 can't ping PC2. R1's routing table looks perfect and the WAN link is up/up. The ops lead swears the packets are getting there.",
      hints: [
        "Maybe they are getting there. A ping is a round trip: what does the reply need?",
        "Check show ip route on R2. Does R2 know how to reach 192.168.1.0/24?"
      ],
      applyFault: function (state) {
        removeRoute(state, "R2", "192.168.1.0");
        return {};
      },
      explanation: function () {
        return "R2 had no route back to 192.168.1.0/24. Echo requests reached PC2, but the replies died at R2, so PC1 only saw timeouts. Routing is per-direction: every router on the return path needs a route too.";
      },
      fix: ["R2(config)# ip route 192.168.1.0 255.255.255.0 192.168.2.1"]
    },
    {
      id: "routing-loop",
      title: "Ping-pong",
      category: "Static routing",
      difficulty: 3,
      objective: objective("PC1", "PC3"),
      brief: "PC1 can't reach the R3 branch workstation PC3. The error isn't a timeout and it isn't unreachable. Something about TTL.",
      hints: [
        "TTL expired means the packet kept being forwarded until its hop budget ran out. Run tracert 192.168.5.10 from PC1.",
        "Compare R1's and R2's routes for 192.168.5.0/24. Where does each router send that traffic next?"
      ],
      applyFault: function (state) {
        patchRoute(state, "R2", "192.168.5.0", { nextHop: "192.168.2.1" });
        return {};
      },
      explanation: function () {
        return "R2's route to 192.168.5.0/24 pointed back at R1 (192.168.2.1) instead of forward to R3 (192.168.4.2). R1 sent the packet to R2, R2 bounced it back, and it looped until TTL hit zero.";
      },
      fix: [
        "R2(config)# no ip route 192.168.5.0 255.255.255.0 192.168.2.1",
        "R2(config)# ip route 192.168.5.0 255.255.255.0 192.168.4.2"
      ]
    },
    {
      id: "serial-ip-typo",
      title: "Crossed wires",
      category: "WAN addressing",
      difficulty: 2,
      objective: objective("PC1", "PC2"),
      brief: "A new engineer re-addressed the R1 to R2 WAN link. The serial interfaces show up/up on both ends, but PC1 still can't get a reply from PC2.",
      hints: [
        "Up/up only proves layer 1 and 2. Do both ends of the 192.168.2.0/24 link actually share that subnet?",
        "Run show ip interface brief on R2, then show ip route. A static route is only installed if its next hop is reachable."
      ],
      applyFault: function (state, rng) {
        var ip = pick(rng, ["192.168.20.2", "192.168.12.2", "192.168.22.2"]);
        iface(state, "R2", "Serial0/0/0").ip = ip;
        return { ip: ip };
      },
      explanation: function (p) {
        return "R2's Serial0/0/0 was addressed " + p.ip + " instead of 192.168.2.2. The serial link stayed up/up, so R1 could still push packets to R2, but R2 no longer had 192.168.2.0/24 as a connected network. Its route to 192.168.1.0/24 via 192.168.2.1 became unresolvable and was pulled from the table, so replies to PC1 were dropped.";
      },
      fix: ["R2(config)# interface s0/0/0", "R2(config-if)# ip address 192.168.2.2 255.255.255.0"]
    },
    {
      id: "clock-rate",
      title: "Silent DCE",
      category: "WAN layer 2",
      difficulty: 2,
      objective: objective("PC1", "PC2"),
      brief: "R1 was swapped for a spare 1841 overnight and the startup-config was restored from backup. The WAN to R2 shows up, but the line protocol refuses to come up.",
      hints: [
        "Status up and protocol down on a serial link is a layer 2 problem. Which end of the cable is DCE?",
        "Run show controllers serial 0/0/0 on R1. The DCE end must supply clocking."
      ],
      applyFault: function (state) {
        iface(state, "R1", "Serial0/0/0").clockRate = null;
        return {};
      },
      explanation: function () {
        return "R1 Serial0/0/0 is the DCE end of the R1 to R2 cable but had no clock rate. Without clocking the line protocol stayed down on both routers, 192.168.2.0/24 vanished from the tables, and every static route that used it became unresolvable.";
      },
      fix: ["R1(config)# interface s0/0/0", "R1(config-if)# clock rate 64000"]
    },
    {
      id: "wan-shutdown",
      title: "Branch blackout",
      category: "Router interfaces",
      difficulty: 1,
      objective: objective("PC1", "PC3"),
      brief: "The R3 branch has dropped off the network. PC1 gets refused instantly when it tries to reach PC3, and the HQ router reports its link toward R3 is down.",
      hints: [
        "R2 says its link toward R3 is down. Is that a cable problem, or did one end get turned off?",
        "On R3 run show ip interface brief. Look for administratively down on the WAN interface."
      ],
      applyFault: function (state) {
        iface(state, "R3", "Serial0/0/0").shutdown = true;
        return {};
      },
      explanation: function () {
        return "R3's Serial0/0/0 was administratively shut down. That took the R2 to R3 link down, so R2 lost 192.168.4.0/24, its route to 192.168.5.0/24 became unresolvable, and R2 answered PC1 with Destination host unreachable.";
      },
      fix: ["R3(config)# interface s0/0/0", "R3(config-if)# no shutdown"]
    },
    {
      id: "switch-uplink",
      title: "Port in the dark",
      category: "Switching",
      difficulty: 2,
      objective: objective("PC3", "PC2"),
      brief: "PC3 can't reach PC2. On R2, FastEthernet0/0 shows down/down, but nobody shut it down and the cable has been checked twice.",
      hints: [
        "Down/down without administratively means the router sees no link. What is on the other end of that cable?",
        "Open SW2 and run show ip interface brief or check its Config ports. Which port faces R2?"
      ],
      applyFault: function (state) {
        state.devices.SW2.ports["FastEthernet0/2"].shutdown = true;
        return {};
      },
      explanation: function () {
        return "SW2's FastEthernet0/2, the uplink to R2, was administratively shut down. The router port lost carrier and went down/down, taking out 192.168.3.0/24 and PC2's gateway with it.";
      },
      fix: ["SW2(config)# interface fa0/2", "SW2(config-if)# no shutdown"]
    },
    {
      id: "route-typo",
      title: "Fat-fingered network",
      category: "Static routing",
      difficulty: 2,
      objective: objective("PC1", "PC3"),
      brief: "PC1 gets Destination host unreachable when pinging PC3, but this time the reply isn't coming from its own gateway.",
      hints: [
        "Note which router sends the unreachable. That router is the one without a matching route.",
        "On R2, show ip route. Compare every static route's network with the addressing table."
      ],
      applyFault: function (state, rng) {
        var net = pick(rng, ["192.168.50.0", "192.168.6.0", "192.168.15.0"]);
        patchRoute(state, "R2", "192.168.5.0", { network: net });
        return { net: net };
      },
      explanation: function (p) {
        return "R2's static route was typed as " + p.net + "/24 instead of 192.168.5.0/24. R2 had no match for 192.168.5.10, so it returned Destination host unreachable from 192.168.2.2.";
      },
      fix: function (p) {
        return [
          "R2(config)# no ip route " + p.net + " 255.255.255.0 192.168.4.2",
          "R2(config)# ip route 192.168.5.0 255.255.255.0 192.168.4.2"
        ];
      }
    },
    {
      id: "gw-wrong-side",
      title: "Gateway on the wrong side",
      category: "Host addressing",
      difficulty: 1,
      objective: objective("PC3", "PC1"),
      brief: "The branch tech copied the gateway for PC3 off a diagram of R3. PC3 can't reach anything outside its own LAN, including PC1 at 192.168.1.10.",
      hints: [
        "A default gateway has to be reachable directly, which means it must be on the host's own subnet.",
        "Run ipconfig on PC3. Is that gateway R3's LAN interface, or one of its WAN addresses?"
      ],
      applyFault: function (state) {
        state.devices.PC3.gateway = "192.168.4.2";
        return {};
      },
      explanation: function () {
        return "PC3's gateway was set to 192.168.4.2, R3's serial address. A host can only ARP for a gateway on its own subnet, so PC3 had no usable next hop for anything off 192.168.5.0/24. The correct gateway is R3 Fa0/0, 192.168.5.1.";
      },
      fix: ["PC3 > Config > Gateway: 192.168.5.1"]
    }
  ];

  function textOf(value, params) {
    return typeof value === "function" ? value(params || {}) : value;
  }

  function getChallenge(id) {
    for (var i = 0; i < BANK.length; i++) if (BANK[i].id === id) return BANK[i];
    return null;
  }

  /* Each cycle through the bank uses its own seeded order so adjacent days
     never follow a predictable sequence, and every fault appears once per cycle. */
  function selectChallenge(date) {
    var idx = dayIndex(date);
    var n = BANK.length;
    var cycle = Math.floor(idx / n);
    var order = shuffled(BANK.map(function (_, i) { return i; }), mulberry32(hashString("netlab-cycle-" + cycle)));
    var key = dayKey(date);
    return {
      challenge: BANK[order[idx % n]],
      seed: hashString("netlab-day-" + key),
      dayKey: key,
      number: idx + 1
    };
  }

  function buildChallenge(challenge, seed) {
    var state = baselineState();
    var params = challenge.applyFault(state, mulberry32(seed >>> 0)) || {};
    return { state: state, params: params };
  }

  root.BBNetLab = root.BBNetLab || {};
  var api = root.BBNetLab;
  api.STORAGE_KEY = STORAGE_KEY;
  api.LAUNCH_UTC = LAUNCH_UTC;
  api.BANK = BANK;
  api.LAYOUT = LAYOUT;
  api.LAYOUT_PORTRAIT = LAYOUT_PORTRAIT;
  api.ADDRESSING = ADDRESSING;
  api.baselineState = baselineState;
  api.buildChallenge = buildChallenge;
  api.selectChallenge = selectChallenge;
  api.getChallenge = getChallenge;
  api.textOf = textOf;
  api.dayKey = dayKey;
  api.dayIndex = dayIndex;
  api.previousDayKey = previousDayKey;
  api.challengeNumber = challengeNumber;
  api.msUntilNextDay = msUntilNextDay;
  api.hashString = hashString;
  api.mulberry32 = mulberry32;
})(typeof window !== "undefined" ? window : globalThis);
