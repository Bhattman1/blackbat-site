"""Builds the beginner-app article cluster from the site's own page template.

Run from the repo root:  python3 tools/articles.py
Each article reuses the header, footer and styles of an existing guide page,
so the new pages look and link exactly like the rest of the site.
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = (ROOT / "is-cybersecurity-hard-to-learn.html").read_text()
SITE = "https://blackbatterminal.com"
TODAY = "2026-12-18"
TODAY_LONG = "18 December 2026"
APP_STORE = "https://apps.apple.com/app/blackbat/id6788403863"
PLAY = "https://play.google.com/store/apps/details?id=com.milindbhatt.blackbat"
PILLAR = "best-app-to-learn-cybersecurity.html"

# The cluster, in the order the "More" links list them.
CLUSTER = [
    (PILLAR, "Best beginner app to learn cybersecurity"),
    ("free-apps-to-learn-cybersecurity.html", "Free apps to learn cybersecurity"),
    ("learn-cybersecurity-on-your-phone.html", "Learn cybersecurity on your phone"),
    ("best-security-plus-study-apps.html", "Best Security+ study apps"),
    ("tryhackme-vs-hack-the-box.html", "TryHackMe vs Hack The Box"),
]


def esc(s):
    return html.escape(s, quote=True)


def strip_tags(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s))


def faq_html(faqs):
    return "\n".join(
        f'        <div class="faq"><h3>{esc(q)}</h3>\n          <p>{a}</p></div>' for q, a in faqs
    )


def more_links(slug):
    old = re.search(r'<p class="seo-links">(.*?)</p>', TEMPLATE, re.S).group(1)
    links = re.findall(r'<a href="([^"]+)"[^>]*>([^<]+)</a>', old)
    have = {h for h, _ in links}
    for h, t in CLUSTER:
        if h not in have:
            links.append((h, t))
    out = []
    for h, t in links:
        cur = ' aria-current="page"' if h == slug else ""
        out.append(f'          <a href="{h}"{cur}>{t}</a>')
    return '<p class="seo-links">\n' + "\n".join(out) + "\n        </p>"


def build(a):
    slug, title, desc = a["slug"], a["title"], a["description"]
    url = f"{SITE}/{slug}"
    graph = [
        {
            "@type": "Article",
            "headline": a["h1"],
            "description": desc,
            "url": url,
            "author": {"@id": f"{SITE}/#organization"},
            "publisher": {"@id": f"{SITE}/#organization"},
            "datePublished": a.get("published", TODAY),
            "dateModified": TODAY,
            "inLanguage": "en",
            "image": f"{SITE}/assets/og-image.png",
        },
        {
            "@type": "FAQPage",
            "mainEntity": [
                {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(ans)}}
                for q, ans in a["faqs"]
            ],
        },
    ]
    if a.get("itemlist"):
        graph.append({
            "@type": "ItemList",
            "name": a["itemlist_name"],
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "name": n} for i, n in enumerate(a["itemlist"])
            ],
        })
    crumbs = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Blackbat", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": a["h1"], "item": url},
        ],
    }
    head = f"""<title>{esc(title)}</title>
  <meta name="description" content="{esc(desc)}" />
  <link rel="canonical" href="{url}" />
  <link rel="icon" type="image/png" href="assets/favicon.png" />
  <meta property="og:title" content="{esc(title)}" />
  <meta property="og:description" content="{esc(desc)}" />
  <meta property="og:url" content="{url}" />
  <meta property="og:site_name" content="Blackbat Terminal" />
  <meta property="og:image" content="{SITE}/assets/og-image.png" />
  <meta property="og:type" content="article" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{esc(title)}" />
  <meta name="twitter:description" content="{esc(desc)}" />
  <meta name="twitter:image" content="{SITE}/assets/og-image.png" />"""
    page = TEMPLATE
    page = re.sub(r"<title>.*?<meta name=\"twitter:image\"[^>]*/>", lambda m: head, page, count=1, flags=re.S)
    ld = (
        '<script type="application/ld+json">\n'
        + json.dumps({"@context": "https://schema.org", "@graph": graph}, indent=2, ensure_ascii=False)
        + "\n  </script>\n  <script type=\"application/ld+json\">\n"
        + json.dumps(crumbs, indent=2, ensure_ascii=False)
        + "\n  </script>"
    )
    page = re.sub(r'<script type="application/ld\+json">.*</script>(?=\s*<style>)', lambda m: ld, page, count=1, flags=re.S)
    extra_css = """
    .seo-table { width: 100%; border-collapse: collapse; margin: 0 0 1.5rem; font-size: .9rem; }
    .seo-table th, .seo-table td { text-align: left; vertical-align: top; padding: .55rem .6rem; border-bottom: 1px solid rgba(255,255,255,.12); }
    .seo-table th { color: #00ff41; font-weight: 700; }
    .seo-scroll { overflow-x: auto; }
    .seo-note { opacity: .7; font-size: .85rem; }
    .bb-doc > p:not(.section-label):not(.seo-meta) + p:not(.section-label), .step p + p { margin-top: .9rem; }
  </style>"""
    page = page.replace("\n  </style>", extra_css, 1)
    main = f"""<main class="bb-main" id="main">
      <div class="bb-wrap bb-doc">
        <p class="bb-eyebrow">// {a['eyebrow']}</p>
        <h1>{esc(a['h1'])}</h1>
        <p class="lede">{a['lede']}</p>
        <p class="seo-meta">Updated {TODAY_LONG} · Blackbat</p>
{a['body']}
        <p class="section-label">// FAQ</p>
{faq_html(a['faqs'])}
        <div class="contact-pane">
          <div class="label">PRACTISE EVERY DAY</div>
          <p class="note">Blackbat turns this into five-minute daily drills on your phone, with streaks, explanations and review of the ones you miss.</p>
          <p class="seo-stores">
            <a href="{APP_STORE}" aria-label="Download Blackbat on the App Store"><img src="assets/Download From App Store.png" alt="" width="150" height="50" /></a>
            <a href="{PLAY}" aria-label="Get Blackbat on Google Play"><img src="assets/Get It On Playstore.png" alt="" width="150" height="58" /></a>
          </p>
        </div>
        <p class="section-label">// MORE</p>
        {more_links(slug)}
      </div>
    </main>"""
    page = re.sub(r"<main .*?</main>", lambda m: main, page, count=1, flags=re.S)
    (ROOT / slug).write_text(page)
    words = len(strip_tags(a["body"] + " ".join(q + " " + x for q, x in a["faqs"])).split())
    print(f"{slug}: {words} words")


def step(h2, inner):
    return f'        <div class="step"><h2>{h2}</h2>\n{inner}\n        </div>'


def p(*paras):
    return "\n".join(f"          <p>{x}</p>" for x in paras)


def label(t):
    return f'        <p class="section-label">// {t}</p>'


def table(head, rows):
    th = "".join(f"<th>{h}</th>" for h in head)
    trs = "\n".join("            <tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows)
    return f'        <div class="seo-scroll"><table class="seo-table">\n            <tr>{th}</tr>\n{trs}\n        </table></div>'


L = {  # internal links used in the copy
    "pillar": f'<a href="{PILLAR}">best beginner app to learn cybersecurity</a>',
    "free": '<a href="free-apps-to-learn-cybersecurity.html">free apps to learn cybersecurity</a>',
    "phone": '<a href="learn-cybersecurity-on-your-phone.html">learning cybersecurity on your phone</a>',
    "secplus_apps": '<a href="best-security-plus-study-apps.html">best Security+ study apps</a>',
    "thm_htb": '<a href="tryhackme-vs-hack-the-box.html">TryHackMe vs Hack The Box</a>',
    "zero": '<a href="learn-cybersecurity-from-zero.html">how to learn cybersecurity from zero</a>',
    "glossary": '<a href="cybersecurity-glossary.html">plain-English cybersecurity glossary</a>',
    "secplus_plan": '<a href="security-plus-study-plan.html">8-week Security+ study plan</a>',
    "secplus_q": '<a href="security-plus-practice-questions.html">free Security+ practice questions</a>',
    "roadmap": '<a href="roadmap.html">12-week roadmap</a>',
    "duo": '<a href="cybersecurity-app-like-duolingo.html">Duolingo-style app for cybersecurity</a>',
    "ways": '<a href="best-ways-to-learn-cybersecurity.html">best ways to learn cybersecurity</a>',
    "soc": '<a href="soc-analyst-roadmap.html">SOC analyst roadmap</a>',
    "noexp": '<a href="how-to-get-into-cybersecurity-with-no-experience.html">getting into cybersecurity with no experience</a>',
    "vs": '<a href="security-plus-vs-network-plus.html">Security+ vs Network+</a>',
}
DISCLAIM = '        <p class="seo-note">We make Blackbat, so weigh what we say about it accordingly. All other product names are trademarks of their owners, and Blackbat isn\'t affiliated with them. Details checked December 2026; prices and plans change, so check each one before you subscribe.</p>'

# ---------------------------------------------------------------- pillar
PILLAR_BODY = "\n".join([
    label("THE_SHORT_ANSWER"),
    p("If you're a complete beginner, the best app to start with is one that assumes you know nothing, explains every term, and makes it easy to practise a little every day. On a phone, that's a daily-practice app such as Blackbat. Once the basics make sense, add a hands-on lab platform such as TryHackMe on a computer.",
      "No single app does everything well. The beginners who stick with it usually combine two: a phone app for the habit and the concepts, and a lab platform for practical skills."),
    label("AT_A_GLANCE"),
    table(["App", "Where", "Best for", "Beginner-friendly?", "Cost"], [
        ["Blackbat", "iPhone and Android", "Complete beginners building a daily habit", "Yes: starts from zero", "Free to download; full access with Pro"],
        ["TryHackMe", "Browser", "Guided hands-on labs", "Yes, with the Pre Security path", "Free rooms, plus a subscription"],
        ["Hack The Box Academy", "Browser", "Deeper practical modules", "After the basics", "Free and paid tiers"],
        ["Google Cybersecurity Certificate", "Coursera (browser and app)", "A structured video course", "Yes", "Coursera subscription; financial aid available"],
        ["Pocket Prep", "iPhone and Android", "Certification question banks", "For exam prep", "Some free questions, plus paid upgrades"],
        ["Professor Messer", "Website and YouTube", "Free CompTIA video courses", "Yes", "Free videos; paid extras"],
        ["LetsDefend", "Browser and app", "SOC analyst practice", "After the basics", "Free and paid tiers"],
        ["picoCTF", "Browser", "Beginner capture-the-flag puzzles", "Yes", "Free"],
    ]),
    label("WHAT_MAKES_A_GOOD_BEGINNER_APP"),
    step("Five things to look for", p(
        "<strong>1. It starts from zero.</strong> Good beginner apps teach what a network, an IP address and a port are before they mention firewalls or exploits. If the first lesson assumes you know Linux, it isn't a beginner app.",
        "<strong>2. It explains every term.</strong> Most early confusion is vocabulary: SIEM, MFA, XSS, CVE. Look for explanations on every answer and a glossary you can check.",
        "<strong>3. It makes daily practice easy.</strong> Short, regular sessions beat long, irregular ones. Streaks, reminders and five-minute lessons matter more than they sound, because the hardest part of self-study is coming back tomorrow.",
        "<strong>4. It brings back what you got wrong.</strong> Spaced review of missed questions is how the facts stick. Apps that only move forward make you feel productive and forget.",
        "<strong>5. It leads somewhere.</strong> A clear path towards a certification such as CompTIA Security+ or ISC2 Certified in Cybersecurity, or towards a role such as SOC analyst, keeps you from drifting.")),
    label("THE_APPS"),
    step("1. Blackbat: best for complete beginners on a phone", p(
        "<strong>Where:</strong> iPhone and Android. <strong>Cost:</strong> free to download; full access with Pro.",
        "Blackbat is built like a language app for security. Lessons take about five minutes and use interactive questions: build a real terminal command from tokens, sort devices into the right network, pick the suspicious lines out of a log, spot the clues in a phishing email. Every answer is explained, the ones you miss come back later, and a glossary covers every term. Streaks and levels keep the habit going, and certification practice covers Security+, Network+, A+, CCNA, ISC2 CC and AWS Cloud Practitioner.",
        "<strong>Not for:</strong> real hands-on tool work. You can't run Nmap or Wireshark in a phone app, so pair it with a lab platform once you're ready.",
        f"More on how it teaches: a {L['duo']}.")),
    step("2. TryHackMe: best for guided hands-on labs", p(
        "<strong>Where:</strong> browser, best on a laptop. <strong>Cost:</strong> free rooms, plus a paid subscription.",
        "TryHackMe teaches with short, guided rooms that give you a machine to practise on in the browser. The Pre Security path is the gentlest start on any lab platform: networking, the web and Linux basics before any hacking. Later paths cover both attacking (penetration testing) and defending (SOC work).",
        f"<strong>Not for:</strong> studying on the bus. It works best with a keyboard and a bigger screen. How it compares with Hack The Box: {L['thm_htb']}.")),
    step("3. Hack The Box Academy: best for going deeper", p(
        "<strong>Where:</strong> browser. <strong>Cost:</strong> free and paid tiers.",
        "Hack The Box Academy has detailed, text-based modules with labs, from fundamentals up to advanced offensive and defensive topics. It's more thorough than most beginner tools, and the main Hack The Box labs are where many people go to test themselves on full machines.",
        "<strong>Not for:</strong> day one. Most beginners find it steep until they know basic networking and Linux.")),
    step("4. Google Cybersecurity Certificate: best structured video course", p(
        "<strong>Where:</strong> Coursera, in a browser or the Coursera app. <strong>Cost:</strong> Coursera subscription, with financial aid available.",
        "A beginner course from Google covering security basics, networks, Linux, SQL, Python and SIEM tools, aimed at entry-level analyst roles. It's long and well organised, which suits people who like a course with a start and an end.",
        "<strong>Not for:</strong> quick daily practice. It's video-led, so pair it with something that tests you.")),
    step("5. Pocket Prep: best for certification question banks", p(
        "<strong>Where:</strong> iPhone and Android. <strong>Cost:</strong> some free questions, plus paid upgrades.",
        "Large banks of practice questions for many IT certifications, including CompTIA exams, with explanations. Useful in the last weeks before an exam.",
        f"<strong>Not for:</strong> learning from zero. It tests what you know rather than teaching it. See the {L['secplus_apps']}.")),
    step("6. Professor Messer: best free theory for CompTIA", p(
        "<strong>Where:</strong> website and YouTube. <strong>Cost:</strong> free videos; paid notes and practice exams.",
        "Complete free video courses for Security+, Network+ and A+, organised exactly by exam objective. Many people pass Security+ with these videos plus a practice app.",
        "<strong>Not for:</strong> practice. Watching isn't the same as remembering, so test yourself as you go.")),
    step("7. LetsDefend: best for blue-team practice", p(
        "<strong>Where:</strong> browser, plus a mobile app. <strong>Cost:</strong> free and paid tiers.",
        f"Defensive training built around a simulated security operations centre: you investigate alerts like a SOC analyst. Great once the basics are in place, especially if you're following a {L['soc']}.")),
    step("8. picoCTF: best free puzzles", p(
        "<strong>Where:</strong> browser. <strong>Cost:</strong> free.",
        "Beginner-friendly capture-the-flag challenges from Carnegie Mellon University, with a learning area alongside. A fun way to get your first wins on the command line, in cryptography and in web security.")),
    label("THE_BEST_COMBINATIONS"),
    step("Which app to use, depending on you", p(
        "<strong>Starting from zero, mostly on your phone:</strong> Blackbat every day for five to ten minutes, plus TryHackMe's Pre Security path on a laptop once or twice a week.",
        f"<strong>Studying for Security+:</strong> Professor Messer's free videos for the theory, a question app for daily practice, and our {L['secplus_plan']}.",
        f"<strong>Want to be a SOC analyst:</strong> fundamentals first (Blackbat or the Google certificate), then TryHackMe's defensive paths and LetsDefend. Follow the {L['soc']}.",
        "<strong>Want to hack (legally):</strong> fundamentals, then TryHackMe, then Hack The Box. picoCTF is a free side quest.",
        f"<strong>Spending nothing:</strong> see the {L['free']}, which separates what's truly free from free trials.")),
    label("A_SAMPLE_BEGINNER_WEEK"),
    table(["Day", "Phone (5-10 min)", "Computer (optional)"], [
        ["Mon", "One lesson and review", ""],
        ["Tue", "One lesson and review", "TryHackMe room, 45 min"],
        ["Wed", "One lesson and review", ""],
        ["Thu", "One lesson and review", ""],
        ["Fri", "One lesson and review", ""],
        ["Sat", "Catch up on missed questions", "TryHackMe room or picoCTF, 1 hour"],
        ["Sun", "One lesson", ""],
    ]),
    p("That's under two hours on the phone and about two hours on a computer each week, which is enough to learn the fundamentals in a couple of months. The daily part is what makes it stick."),
    label("HOW_WE_COMPARED"),
    p("We looked at what each app teaches, where it runs, what it costs and how much it assumes you already know, and we tried each one as a beginner would. We make Blackbat, so we've tried to be fair: it's the best fit for complete beginners who want to learn on their phone, and it isn't a replacement for hands-on labs."),
    DISCLAIM,
])

PILLAR_FAQS = [
    ("What is the best app to learn cybersecurity for beginners?",
     "For complete beginners, the best app is one that starts from zero, explains every term and makes daily practice easy. On a phone, a daily-practice app such as Blackbat fits that best. For hands-on skills, add TryHackMe on a computer once the basics make sense."),
    ("What is the best free app to learn cybersecurity?",
     f"Truly free options include Professor Messer's videos, picoCTF and OverTheWire, and TryHackMe and Hack The Box Academy have free content. Many phone apps are free to download but charge for full access. Our guide to {L['free']} separates the two."),
    ("Can I learn cybersecurity on my phone?",
     f"You can learn the concepts, the vocabulary and exam questions on your phone, and a phone is the easiest place to practise every day. Hands-on work with real tools needs a computer. More in our guide to {L['phone']}."),
    ("Is TryHackMe good for complete beginners?",
     f"Yes, especially its Pre Security path, which teaches networking, the web and Linux before any hacking. It works best on a laptop. See {L['thm_htb']}."),
    ("Which app is best for CompTIA Security+?",
     f"Use free videos such as Professor Messer for the theory and a practice-question app for daily revision. Blackbat and Pocket Prep both offer Security+ practice. See the {L['secplus_apps']}."),
    ("How long does it take to learn cybersecurity with an app?",
     "With five to ten minutes a day plus a couple of longer sessions a week, most beginners learn the fundamentals in two to three months and can be ready for an entry-level certification in three to six."),
    ("Do I need to know coding to start?",
     "No. Beginner apps start with networks, devices and common attacks. Coding helps later, especially for penetration testing and security engineering."),
]

ARTICLES = [
    dict(
        slug=PILLAR, published="2026-12-03",
        title="Best App to Learn Cybersecurity for Beginners (2026, Honest Comparison) | Blackbat",
        description="The best apps to learn cybersecurity as a complete beginner in 2026: Blackbat, TryHackMe, Hack The Box Academy, Google's certificate, Pocket Prep and free options, compared honestly.",
        h1="The best app to learn cybersecurity for beginners (2026)",
        eyebrow="BEST_BEGINNER_APP",
        lede="An honest comparison of cybersecurity learning apps for complete beginners: what each one is best at, who it isn't for, what it costs and how to combine them.",
        body=PILLAR_BODY, faqs=PILLAR_FAQS,
        itemlist=["Blackbat", "TryHackMe", "Hack The Box Academy", "Google Cybersecurity Certificate", "Pocket Prep", "Professor Messer", "LetsDefend", "picoCTF"],
        itemlist_name="Best apps to learn cybersecurity for beginners",
    ),
    # ------------------------------------------------------------ free apps
    dict(
        slug="free-apps-to-learn-cybersecurity.html",
        title="Free Apps to Learn Cybersecurity in 2026 (What's Actually Free) | Blackbat",
        description="The best free apps and sites to learn cybersecurity in 2026, and which 'free' apps only let you start. Truly free options, freemium apps and how to learn for nothing.",
        h1="Free apps to learn cybersecurity (what's actually free)",
        eyebrow="FREE_APPS",
        lede="Lots of cybersecurity apps say free. Some are free all the way through; many are free to download and charge for the rest. Here's which is which, and how to learn the fundamentals without paying anything.",
        body="\n".join([
            label("THE_SHORT_ANSWER"),
            p("You can learn the fundamentals of cybersecurity for free. The best completely free resources are Professor Messer's CompTIA videos, picoCTF, OverTheWire and the free rooms on TryHackMe. Most phone apps, including Blackbat, are free to download but need a subscription for full access, so check before you build a habit on one."),
            label("TRULY_FREE"),
            table(["Resource", "What you get", "Where"], [
                ["Professor Messer", "Full video courses for Security+, Network+ and A+", "Website and YouTube"],
                ["picoCTF", "Beginner capture-the-flag challenges and a learning area", "Browser"],
                ["OverTheWire: Bandit", "Linux command-line wargame, level by level", "Terminal (SSH)"],
                ["TryHackMe free rooms", "Many guided rooms, including beginner ones", "Browser"],
                ["Hack The Box Academy free modules", "Fundamentals modules", "Browser"],
                ["Cisco Networking Academy", "Free introductory security and networking courses", "Browser"],
                ["Blackbat's free guides", f"A {L['glossary']}, {L['secplus_q']} and a {L['roadmap']}", "This website"],
            ]),
            step("How to use the free ones together", p(
                "<strong>Weeks 1-4:</strong> learn how networks work. Professor Messer's Network+ videos on the OSI model, IP addressing and ports are a strong free start.",
                "<strong>Weeks 5-8:</strong> learn the Linux command line with OverTheWire Bandit, a level a day.",
                "<strong>Weeks 9-12:</strong> security concepts with Professor Messer's Security+ course, and your first capture-the-flag wins on picoCTF.",
                f"Our free {L['roadmap']} lays out a full week-by-week version.")),
            label("FREE_TO_START"),
            p("These are free to download or start, with paid plans for full access. That's not a bad thing: a paid app can be worth it if it keeps you practising. Just know what you're getting."),
            table(["App", "Free part", "Paid part"], [
                ["Blackbat", "Free to download", "Full access with Pro"],
                ["TryHackMe", "Many free rooms", "Subscription for all rooms and paths"],
                ["Hack The Box Academy", "Free tier modules", "Paid tiers for more modules"],
                ["Pocket Prep", "Some free questions", "Full question banks"],
                ["LetsDefend", "Free tier", "Paid tiers"],
                ["Coursera (Google Cybersecurity Certificate)", "Financial aid available", "Subscription"],
            ]),
            label("IS_A_PAID_APP_WORTH_IT"),
            step("When paying makes sense", p(
                "Free resources have everything you need, but they're scattered, and the hardest part of self-study isn't finding material. It's coming back every day. If you've started and stopped with free videos before, a structured app with short daily lessons and reminders can be the difference.",
                "When it isn't worth it: if you're consistent already, or if you only need practice questions in the last weeks before an exam.",
                f"For a full side-by-side, including paid options, see the {L['pillar']}.")),
            label("WATCH_OUT_FOR"),
            p("<strong>Apps with very few ratings.</strong> Many new cybersecurity apps on the stores have a handful of reviews. They might be fine, but check what's inside before relying on them.",
              "<strong>Free trials that auto-renew.</strong> Note the renewal date when you start one.",
              "<strong>\"Learn hacking\" apps that skip the basics.</strong> Tool lists without networking and operating-system foundations won't get you far."),
            DISCLAIM,
        ]),
        faqs=[
            ("Is there a completely free app to learn cybersecurity?",
             "Completely free resources include Professor Messer's videos, picoCTF and OverTheWire. Most dedicated phone apps are free to download with a paid plan for full access."),
            ("Can I learn cybersecurity for free?",
             f"Yes. Free videos, capture-the-flag challenges and free lab rooms cover the fundamentals. What's harder to get for free is structure and a daily habit. Our free {L['roadmap']} helps with the structure."),
            ("Is TryHackMe free?",
             "TryHackMe has many free rooms, including beginner content. A subscription unlocks the rest of the rooms and paths."),
            ("Is Blackbat free?",
             "Blackbat is free to download on iPhone and Android, with full access on a Pro subscription. The guides, glossary and practice questions on this website are free."),
            ("What's the best free way to study for Security+?",
             f"Professor Messer's free Security+ course for the theory, plus free practice questions such as our {L['secplus_q']}."),
        ],
    ),
    # ------------------------------------------------------------ phone
    dict(
        slug="learn-cybersecurity-on-your-phone.html",
        title="Can You Learn Cybersecurity on Your Phone? What Works and What Doesn't | Blackbat",
        description="Can you learn cybersecurity on your phone? What a phone is good for, what needs a computer, the best apps to use and a simple plan that combines both.",
        h1="Can you learn cybersecurity on your phone?",
        eyebrow="PHONE_LEARNING",
        lede="Yes, more than you'd expect, but not everything. Here's what a phone is great for, what still needs a computer, and how to combine them.",
        body="\n".join([
            label("THE_SHORT_ANSWER"),
            p("You can learn a large part of cybersecurity on your phone: the concepts, the vocabulary, how attacks work, and certification exam questions. A phone is also the easiest place to practise every day, which is what makes it stick. What a phone can't do well is hands-on work with real tools, the command line and labs. For that you'll want a computer a couple of times a week."),
            label("WHAT_A_PHONE_IS_GOOD_FOR"),
            step("Things you can learn well on a phone", p(
                "<strong>Fundamentals.</strong> What a network is, IP addresses, ports, DNS, how the web works, how passwords get cracked.",
                "<strong>Vocabulary.</strong> The acronyms that make security feel hard at first: SIEM, MFA, XSS, CVE and hundreds more.",
                "<strong>Recognising attacks.</strong> Spotting phishing clues, suspicious log lines and social engineering.",
                "<strong>Reading commands.</strong> Understanding what a Linux or Nmap command does, even before you run it.",
                "<strong>Exam practice.</strong> Security+, Network+ and other certification questions are ideal for short sessions.")),
            step("Things that need a computer", p(
                "<strong>Running real tools</strong> such as Nmap, Wireshark, Burp Suite or a SIEM.",
                "<strong>Hands-on labs</strong> on TryHackMe, Hack The Box or a home lab with virtual machines.",
                "<strong>Typing a lot of commands</strong> in a real terminal, and writing scripts.")),
            label("WHY_THE_PHONE_HELPS"),
            p("The hardest part of teaching yourself isn't the material. It's consistency. Most people who give up don't quit because it's too hard; they miss a few days and never come back. A phone is always with you, so five minutes on the bus or before bed becomes a daily habit, and spaced practice like that is how facts move into long-term memory."),
            label("BEST_PHONE_APPS"),
            table(["App", "Best for"], [
                ["Blackbat", "Learning from zero in five-minute lessons, with interactive questions and cert practice"],
                ["Pocket Prep", "Certification question banks before an exam"],
                ["Coursera app", "Watching courses such as the Google Cybersecurity Certificate on the go"],
                ["YouTube (Professor Messer)", "Free CompTIA theory videos"],
                ["LetsDefend app", "Defensive, SOC-style learning"],
            ]),
            p(f"Compared in detail, with the lab platforms too: the {L['pillar']}."),
            label("A_PHONE_FIRST_PLAN"),
            step("Phone every day, computer twice a week", p(
                "<strong>Every day, 5-10 minutes on your phone:</strong> one lesson plus a review of what you missed.",
                "<strong>Twice a week, 45-60 minutes on a computer:</strong> a guided lab room on TryHackMe, or a level of OverTheWire Bandit.",
                "<strong>Once a month:</strong> check where you are against a goal, such as a certification syllabus or a role roadmap.",
                f"After two to three months you'll know the fundamentals. If you want a full plan, start with {L['zero']}.")),
            label("NO_COMPUTER"),
            p("If you don't have a computer yet, you can still go a long way: learn the fundamentals and prepare for an entry-level certification such as ISC2 Certified in Cybersecurity or CompTIA Security+ entirely on your phone. When you're ready for hands-on work, a cheap second-hand laptop or a library computer is enough for browser-based labs."),
        ]),
        faqs=[
            ("Can I learn cybersecurity on my phone?",
             "Yes. You can learn the concepts, vocabulary and exam questions on a phone, and it's the easiest place to practise daily. Hands-on labs and real tools need a computer."),
            ("Can I learn ethical hacking on my phone?",
             "You can learn how attacks work and what the tools do. Actually practising hacking safely needs a computer with a lab platform such as TryHackMe or Hack The Box."),
            ("What is the best app to learn cybersecurity on a phone?",
             f"For beginners, an app that starts from zero, explains every term and keeps you practising daily. Blackbat was built for that. See the {L['pillar']}."),
            ("Can I pass Security+ studying on my phone?",
             f"Many people do most of their Security+ study on a phone: videos for theory and an app for practice questions. Use a computer for a few full-length timed practice exams before the real one. See our {L['secplus_plan']}."),
            ("How much time a day do I need?",
             "Five to ten minutes a day on the phone, plus one or two longer sessions a week, is enough to make steady progress."),
        ],
    ),
    # ------------------------------------------------------------ Security+
    dict(
        slug="best-security-plus-study-apps.html",
        title="Best Security+ Study Apps (SY0-701) for 2026 | Blackbat",
        description="The best apps and resources to study for CompTIA Security+ SY0-701: free videos, practice-question apps and labs, and how to combine them into a plan that works.",
        h1="The best Security+ study apps (SY0-701)",
        eyebrow="SECURITY_PLUS_APPS",
        lede="What to use for the theory, what to use for practice questions, and how to combine them for CompTIA Security+ SY0-701.",
        body="\n".join([
            label("THE_SHORT_ANSWER"),
            p("Most people who pass Security+ use two things: a video course for the theory and a practice-question app for daily revision. The most popular free theory source is Professor Messer. For practice, pick an app that explains every answer and brings back the ones you miss. A few weeks of timed practice exams at the end makes the real exam feel familiar."),
            label("ABOUT_THE_EXAM"),
            p("CompTIA Security+ SY0-701 has up to 90 questions in 90 minutes, mixing multiple choice with performance-based questions, and you need 750 on a scale of 100 to 900 to pass. The exam objectives are split into five domains: general security concepts; threats, vulnerabilities and mitigations; security architecture; security operations; and security program management and oversight."),
            label("THE_APPS"),
            table(["Resource", "Type", "Best for", "Cost"], [
                ["Professor Messer", "Video course", "Free theory, mapped to every objective", "Free; paid notes and exams"],
                ["Blackbat", "Phone app", "Daily practice from zero, with explanations and review", "Free to download; full access with Pro"],
                ["Pocket Prep", "Phone app", "A large question bank", "Some free; paid upgrades"],
                ["Jason Dion (Udemy)", "Practice exams", "Full-length timed exams near the end", "Paid"],
                ["CompTIA CertMaster", "Official tools", "The official learning and practice products", "Paid"],
                ["TryHackMe", "Labs", "Hands-on practice for the practical questions", "Free rooms; subscription"],
            ]),
            step("Blackbat", p(
                f"Short daily Security+ practice with interactive question types, explanations on every answer and spaced review. Good from day one, because it doesn't assume you already know the vocabulary. Try a sample of the questions free: {L['secplus_q']}.")),
            step("Professor Messer", p(
                "Free video courses that follow the SY0-701 objectives in order. Watch one or two short videos a day rather than a marathon at the weekend.")),
            step("Pocket Prep", p(
                "A big bank of practice questions with explanations. Most useful in the second half of your study, once you've seen the theory.")),
            step("Full-length practice exams", p(
                "In the last two to three weeks, take timed, full-length practice exams on a computer to build stamina and find weak domains. Dion's exams on Udemy and CompTIA's official CertMaster Practice are common choices.")),
            label("AN_8_WEEK_PLAN"),
            table(["Weeks", "Theory", "Practice"], [
                ["1-2", "General security concepts", "Daily questions on what you've covered"],
                ["3-4", "Threats, vulnerabilities and mitigations", "Daily questions, plus review of misses"],
                ["5", "Security architecture", "Daily questions"],
                ["6", "Security operations", "Daily questions, a TryHackMe room or two"],
                ["7", "Program management and oversight", "First full practice exam"],
                ["8", "Revise weak domains", "Two more full practice exams"],
            ]),
            p(f"The detailed version is our {L['secplus_plan']}. Not sure Security+ is the right first exam? Read {L['vs']}."),
            label("TIPS"),
            p("<strong>Learn the acronyms early.</strong> The SY0-701 objectives include a long acronym list. Our " + L['glossary'] + " covers the common ones.",
              "<strong>Don't memorise answers.</strong> Exam questions are worded differently from practice ones. Make sure you can explain why each wrong option is wrong.",
              "<strong>Practise the performance-based questions.</strong> They often come first in the exam. Many people flag them and return at the end."),
            DISCLAIM,
        ]),
        faqs=[
            ("What is the best app for Security+?",
             "There's no single best one. Pair free videos such as Professor Messer with a practice-question app that explains every answer. Blackbat and Pocket Prep both offer Security+ practice on your phone."),
            ("Can I pass Security+ with just an app?",
             "Some people do, but most combine an app with a video course and a few full-length practice exams. The app keeps you practising daily; the videos fill in the theory."),
            ("How long should I study for Security+?",
             f"Most beginners need about two to three months at an hour a day; people with IT experience often need four to eight weeks. See our {L['secplus_plan']}."),
            ("Is Professor Messer enough for Security+?",
             "His videos cover every objective, which makes them a strong base. Add practice questions and timed practice exams, because recognising material is different from answering under time pressure."),
            ("Are there free Security+ practice questions?",
             f"Yes: {L['secplus_q']}, with explanations, plus Professor Messer's free pop quizzes."),
        ],
    ),
    # ------------------------------------------------------------ THM vs HTB
    dict(
        slug="tryhackme-vs-hack-the-box.html",
        title="TryHackMe vs Hack The Box: Which Is Better for Beginners? | Blackbat",
        description="TryHackMe vs Hack The Box for beginners: how they teach, how hard they are, what they cost and which to start with, plus what to learn before either.",
        h1="TryHackMe vs Hack The Box: which is better for beginners?",
        eyebrow="THM_VS_HTB",
        lede="Two of the best-known hands-on platforms, built for different stages. Here's how they differ and which one to start with.",
        body="\n".join([
            label("THE_SHORT_ANSWER"),
            p("For most complete beginners, start with TryHackMe. Its guided rooms hold your hand through each step, and the Pre Security path teaches networking and Linux before any hacking. Move to Hack The Box, or use Hack The Box Academy alongside, once you're comfortable working things out with less guidance."),
            label("SIDE_BY_SIDE"),
            table(["", "TryHackMe", "Hack The Box"], [
                ["Teaching style", "Guided rooms with questions at each step", "Academy: detailed text modules. Labs: machines to break with little guidance"],
                ["Starting point", "Pre Security: no experience needed", "Academy fundamentals; the main labs assume basics"],
                ["Difficulty curve", "Gentle", "Steeper"],
                ["Where it runs", "Browser, with an in-browser attack machine", "Browser, or VPN from your own machine"],
                ["Blue team (defence)", "SOC and defensive paths", "Defensive modules and labs"],
                ["Red team (attack)", "Penetration testing paths", "Its main strength"],
                ["Cost", "Free rooms, plus a subscription", "Free and paid tiers"],
                ["Certifications", "Its own entry-level certifications", "Its own practical certifications, such as CPTS"],
            ]),
            label("TRYHACKME"),
            step("Why beginners like it", p(
                "Each room explains a topic, then asks you to do something with it, one question at a time, so you always know what to try next. You can do most of it from the browser without setting anything up. The learning paths give a clear order, from Pre Security through to offensive and defensive tracks.",
                "<strong>Downsides:</strong> the guidance that helps beginners can become a crutch. At some point you need practice where nobody tells you the next step.")),
            label("HACK_THE_BOX"),
            step("Why people move to it", p(
                "Hack The Box is best known for its labs: retired and active machines you have to break into with little guidance, which is much closer to real work. Hack The Box Academy adds thorough, text-based modules that many people rate as some of the best written material available.",
                "<strong>Downsides:</strong> it's easy to hit a wall as a beginner and lose motivation. Academy fundamentals help, but most people find it hard without basic networking and Linux.")),
            label("WHICH_TO_CHOOSE"),
            p("<strong>Brand new to IT:</strong> TryHackMe, Pre Security path first.",
              "<strong>Some IT background, want depth:</strong> Hack The Box Academy, plus TryHackMe for variety.",
              "<strong>Aiming for penetration testing:</strong> TryHackMe to start, then Hack The Box labs and Academy as you improve.",
              f"<strong>Aiming for a SOC analyst role:</strong> TryHackMe's defensive paths are a good fit; see our {L['soc']}.",
              "Plenty of people use both: TryHackMe for structure, Hack The Box for challenge."),
            label("BEFORE_EITHER"),
            step("What to learn first", p(
                "Both platforms are much easier once you know the basics: how networks and IP addresses work, what ports are, and enough of the Linux command line to move around and read files. Without that, beginners tend to follow instructions without understanding them.",
                f"A phone app is a good way to get those basics in a few minutes a day before you sit down at a computer. See the {L['pillar']}, and our guide to {L['zero']}.")),
            DISCLAIM,
        ]),
        faqs=[
            ("Is TryHackMe or Hack The Box better for beginners?",
             "TryHackMe is usually better for complete beginners, because its rooms are guided step by step and its Pre Security path teaches the basics first. Hack The Box suits people who already know some networking and Linux."),
            ("Is Hack The Box too hard for beginners?",
             "The main labs are hard without some background. Hack The Box Academy's fundamentals modules are more approachable, but most beginners start more comfortably on TryHackMe."),
            ("Should I use TryHackMe and Hack The Box at the same time?",
             "You can. Many people use TryHackMe for guided learning and Hack The Box for harder practice once they've done the basics."),
            ("Are TryHackMe and Hack The Box free?",
             "Both have free content and paid plans. TryHackMe has many free rooms; Hack The Box has free Academy modules and free lab access with limits."),
            ("What should I learn before TryHackMe?",
             f"Nothing is strictly required for the Pre Security path, but knowing basic networking terms helps a lot. A {L['glossary']} and a few minutes a day on a beginner app make the first rooms much easier."),
        ],
    ),
]

if __name__ == "__main__":
    for a in ARTICLES:
        build(a)
