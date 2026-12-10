/*
 * "Try a question": five real beginner questions from the app, one of each
 * question style it offers (picture, sort, match, terminal, multiple choice),
 * drawn like the app's question screen so a visitor sees what Blackbat is
 * actually like before being asked to download it. Renders into #try-quiz.
 * Reports through attribution.js (window.bbTrack), live site only.
 */
(function () {
  var QUESTIONS = [
    {
      id: 'picture-localhost',
      type: 'picture',
      style: 'Tap the right picture',
      prompt: 'A test service runs on 127.0.0.1. Who can reach it?',
      help: 'Tap the picture that fits.',
      options: [
        ['🏢', 'Anyone on the office network'],
        ['📶', 'Anyone on the same Wi-Fi'],
        ['💻', 'Only programs on that same computer'],
        ['🌍', 'Anyone on the internet']
      ],
      answer: 2,
      why: '127.0.0.1 is localhost: the computer talking to itself. Nothing outside that machine can reach it.'
    },
    {
      id: 'sort-private-public',
      type: 'sort',
      style: 'Sort into groups',
      prompt: 'Private or public? Sort each address.',
      help: 'Tap the group each one belongs in.',
      groups: ['Private', 'Public'],
      items: [['192.168.4.17', 0], ['8.8.8.8', 1], ['10.0.0.5', 0], ['93.184.216.34', 1]],
      why: 'Private addresses start 10., 172.16 to 172.31, or 192.168. They’re only used inside home and office networks. Most others, like 8.8.8.8, are public.'
    },
    {
      id: 'match-helpers',
      type: 'match',
      style: 'Match the pairs',
      prompt: 'Match each network helper to its job.',
      help: 'Tap one on the left, then its match on the right.',
      pairs: [
        ['DNS', 'Turns names into IP addresses'],
        ['DHCP', 'Hands out IP settings'],
        ['Firewall', 'Blocks traffic its rules don’t allow'],
        ['VPN', 'Encrypts your traffic in a tunnel']
      ],
      why: 'These four run quietly on almost every network. Knowing which does what is the first step to spotting when one is attacked.'
    },
    {
      id: 'command-ping',
      type: 'command',
      style: 'Run the command',
      prompt: 'Check whether the computer at 10.0.0.5 answers. Use ping.',
      help: 'Type the command, then press Run.',
      accept: /^ping\s+(-[a-z]+\s+\d+\s+)*10\.0\.0\.5$/i,
      hint: 'ping 10.0.0.5',
      output: ['PING 10.0.0.5: 56 data bytes', '64 bytes from 10.0.0.5: icmp_seq=0 ttl=64 time=1.2 ms', '64 bytes from 10.0.0.5: icmp_seq=1 ttl=64 time=1.1 ms'],
      why: 'Ping sends an “are you there?” message and waits for a reply. Many networks block it, so no reply doesn’t always mean the computer is off.'
    },
    {
      id: 'choice-gift-card',
      type: 'choice',
      style: 'Choose the best answer',
      prompt: 'An online survey promises a gift card if you sign in with your work login. The page shows a padlock. What is it?',
      options: ['Safe, because the page shows a padlock', 'Legitimate if HR sent the link', 'Credential harvesting disguised as a reward', 'A normal staff survey'],
      answer: 2,
      why: 'The padlock only means the connection is encrypted, not that the site is honest. Real surveys never ask for your password.'
    }
  ];

  var root = document.getElementById('try-quiz');
  if (!root) return;

  var CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';

  function track(event, props) {
    if (typeof window.bbTrack === 'function') window.bbTrack(event, props || {});
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function shuffled(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  var index = 0;
  var score = 0;
  var streak = 0;
  var started = false;
  var answered = false;
  var state = {};

  function q() { return QUESTIONS[index]; }
  function el(sel) { return root.querySelector(sel); }
  function all(sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }

  /* The footer button: dim and saying what it needs, or bright and ready. */
  function footer(label, ready, tone) {
    var b = el('.tq-cta');
    b.textContent = '[ ' + label + ' ]';
    b.disabled = !ready;
    b.className = 'tq-cta' + (tone === 'wrong' ? ' is-white' : '');
  }

  function frame(body) {
    var cur = q();
    root.innerHTML =
      '<div class="tq-bar">' +
        '<span class="tq-back" aria-hidden="true">&lsaquo;</span>' +
        '<div class="tq-dots" aria-label="Question ' + (index + 1) + ' of ' + QUESTIONS.length + '">' + QUESTIONS.map(function (_, i) {
          return '<span class="' + (i < index ? 'is-done' : i === index ? 'is-current' : '') + '"></span>';
        }).join('') + '</div>' +
        '<span class="tq-streak' + (streak > 0 ? '' : ' is-hidden') + '" aria-hidden="true">🔥' + streak + '</span>' +
      '</div>' +
      '<div class="tq-body">' +
        '<p class="tq-style">' + esc(cur.style) + ' <span class="tq-q" aria-hidden="true">?</span></p>' +
        '<h3 class="tq-prompt" id="tq-prompt" tabindex="-1">' + esc(cur.prompt) + '</h3>' +
        (cur.help ? '<p class="tq-help">' + esc(cur.help) + '</p>' : '') +
        body +
        '<div class="tq-feedback" aria-live="polite"></div>' +
      '</div>' +
      '<div class="tq-foot"><button type="button" class="tq-cta" disabled></button></div>';
  }

  /* ---------- question renderers ---------- */

  var RENDER = {
    choice: function (cur) {
      state = { pick: null };
      frame('<div class="tq-options" role="radiogroup" aria-labelledby="tq-prompt">' + cur.options.map(function (o, i) {
        return '<button type="button" class="tq-glow tq-opt" role="radio" aria-checked="false" data-i="' + i + '"><span>' + esc(o) + '</span></button>';
      }).join('') + '</div>');
      footer('Submit', false);
    },
    picture: function (cur) {
      state = { pick: null };
      frame('<div class="tq-pics" role="radiogroup" aria-labelledby="tq-prompt">' + cur.options.map(function (o, i) {
        return '<button type="button" class="tq-duo tq-opt" role="radio" aria-checked="false" data-i="' + i + '"><span class="tq-emoji" aria-hidden="true">' + o[0] + '</span><span>' + esc(o[1]) + '</span></button>';
      }).join('') + '</div>');
      footer('Pick a picture', false);
    },
    sort: function (cur) {
      state = { order: shuffled(cur.items), at: 0, picks: [], counts: [0, 0] };
      frame(
        '<p class="tq-sort-n"></p>' +
        '<div class="tq-sort-slot"><div class="tq-sort-behind"></div><div class="tq-sort-card"></div></div>' +
        '<div class="tq-bins">' + cur.groups.map(function (g, i) {
          return '<button type="button" class="tq-bin tq-bin--' + i + '" data-g="' + i + '" aria-label="Put it in ' + esc(g) + '">' +
            '<span class="tq-tub"><span class="tq-badge"></span></span><span class="tq-bin-name">' + esc(g) + '</span></button>';
        }).join('') + '</div>' +
        '<ul class="tq-rows"></ul>');
      showSortCard();
    },
    match: function (cur) {
      state = { right: shuffled(cur.pairs.map(function (p, i) { return i; })), selL: null, done: 0, misses: 0 };
      // Row by row, so a left tile and the right tile beside it share a height.
      frame('<div class="tq-match">' + cur.pairs.map(function (p, row) {
        var r = state.right[row];
        return '<button type="button" class="tq-duo tq-tile" data-l="' + row + '">' + esc(p[0]) + '</button>' +
          '<button type="button" class="tq-duo tq-tile" data-r="' + r + '">' + esc(cur.pairs[r][1]) + '</button>';
      }).join('') + '</div>');
      footer(cur.pairs.length + ' pairs left', false);
    },
    command: function () {
      state = {};
      frame(
        '<form class="tq-term" autocomplete="off">' +
          '<div class="tq-term-bar"><i></i><i></i><i></i><span>terminal</span><b class="tq-term-led"></b></div>' +
          '<label class="tq-term-line"><span class="tq-term-ps">you@laptop:~$</span>' +
          '<input class="tq-term-input" type="text" spellcheck="false" autocapitalize="off" autocorrect="off" placeholder="type a command" aria-label="Command" /></label>' +
          '<p class="tq-term-tip">Press go on the keyboard, or Run</p>' +
          '<div class="tq-term-out"></div>' +
        '</form>');
      footer('Type a command', false);
    }
  };

  function renderQuestion() {
    answered = false;
    RENDER[q().type](q());
  }

  /* ---------- interactions ---------- */

  function pickOption(i) {
    if (answered) return;
    state.pick = i;
    all('.tq-opt').forEach(function (b, n) {
      b.classList.toggle('is-sel', n === i);
      b.setAttribute('aria-checked', String(n === i));
    });
    footer('Submit', true);
  }

  function showSortCard() {
    var cur = q();
    el('.tq-sort-n').textContent = (state.at + 1) + ' of ' + cur.items.length;
    var card = el('.tq-sort-card');
    card.classList.remove('is-in');
    card.textContent = state.order[state.at][0];
    void card.offsetWidth;
    card.classList.add('is-in');
    el('.tq-sort-behind').style.visibility = state.at + 1 < cur.items.length ? 'visible' : 'hidden';
    footer((cur.items.length - state.at) + ' left to sort', false);
  }

  function sortPick(g) {
    var cur = q();
    state.picks.push([state.order[state.at], g]);
    state.counts[g] += 1;
    var badge = el('.tq-bin[data-g="' + g + '"] .tq-badge');
    badge.textContent = String(state.counts[g]);
    badge.classList.add('is-on');
    var bin = el('.tq-bin[data-g="' + g + '"]');
    bin.classList.remove('is-gulp'); void bin.offsetWidth; bin.classList.add('is-gulp');
    state.at += 1;
    if (state.at < cur.items.length) { showSortCard(); return; }
    el('.tq-sort-n').textContent = '';
    el('.tq-sort-slot').style.display = 'none';
    footer('Check', true);
  }

  function matchTap(btn) {
    var cur = q();
    if (btn.hasAttribute('data-l')) {
      all('[data-l]').forEach(function (b) { b.classList.remove('is-sel'); });
      btn.classList.add('is-sel');
      state.selL = Number(btn.getAttribute('data-l'));
      return;
    }
    if (state.selL === null) return;
    var r = Number(btn.getAttribute('data-r'));
    var left = el('[data-l="' + state.selL + '"]');
    if (r === state.selL) {
      left.classList.remove('is-sel');
      [left, btn].forEach(function (b) { b.classList.add('is-matched'); b.disabled = true; });
      drawCable(left, btn);
      state.done += 1;
      state.selL = null;
      var leftCount = cur.pairs.length - state.done;
      if (leftCount > 0) footer(leftCount + (leftCount === 1 ? ' pair left' : ' pairs left'), false);
      else {
        // Like the app: every pair matched counts as right; the slips are still named.
        el('.tq-help').textContent = state.misses ? 'All matched · ' + state.misses + ' wrong ' + (state.misses === 1 ? 'try' : 'tries') : 'All matched first time';
        grade(true, '');
      }
    } else {
      state.misses += 1;
      [left, btn].forEach(function (b) { b.classList.add('is-shake'); });
      setTimeout(function () { [left, btn].forEach(function (b) { b.classList.remove('is-shake'); }); }, 400);
    }
  }

  /* The app joins a matched pair with a green cable, right edge to left edge. */
  function drawCable(left, right) {
    var board = el('.tq-match');
    var svg = board.querySelector('svg.tq-cables');
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'tq-cables');
      svg.setAttribute('aria-hidden', 'true');
      board.appendChild(svg);
    }
    var b = board.getBoundingClientRect();
    var l = left.getBoundingClientRect();
    var r = right.getBoundingClientRect();
    var x1 = l.right - b.left, y1 = l.top + l.height / 2 - b.top;
    var x2 = r.left - b.left, y2 = r.top + r.height / 2 - b.top;
    var mid = (x1 + x2) / 2;
    var NS = 'http://www.w3.org/2000/svg';
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M' + x1 + ' ' + y1 + ' C' + mid + ' ' + y1 + ' ' + mid + ' ' + y2 + ' ' + x2 + ' ' + y2);
    path.setAttribute('class', 'tq-cable');
    svg.appendChild(path);
    [[x1, y1], [x2, y2]].forEach(function (pt) {
      var c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', pt[0]); c.setAttribute('cy', pt[1]); c.setAttribute('r', 4);
      c.setAttribute('class', 'tq-plug');
      svg.appendChild(c);
    });
  }

  /* ---------- grading ---------- */

  function grade(right, answerLine) {
    var cur = q();
    answered = true;
    if (right) { score += 1; streak += 1; } else { streak = 0; }
    if (!started) { started = true; track('site_quiz_start'); }
    track('site_quiz_answer', { question: cur.id, type: cur.type, correct: right });

    var s = el('.tq-streak');
    s.textContent = '🔥' + streak;
    s.classList.toggle('is-hidden', streak === 0);
    all('.tq-dots span')[index].className = right ? 'is-right' : 'is-miss';

    el('.tq-feedback').innerHTML =
      '<div class="tq-verdict ' + (right ? 'is-right' : 'is-wrong') + '">' +
        '<div class="tq-verdict-head"><span class="tq-verdict-icon">' + (right ? CHECK : CROSS) + '</span>' +
        '<strong>' + (right ? (streak >= 3 ? 'ON FIRE!' : 'Correct!') : 'Not quite') + '</strong></div>' +
        (answerLine ? '<p class="tq-answer"><b>Answer:</b> ' + answerLine + '</p>' : '') +
        '<p>' + esc(cur.why) + '</p>' +
      '</div>';
    footer(index === QUESTIONS.length - 1 ? 'Finish' : 'Continue', true, right ? 'right' : 'wrong');
  }

  function submit() {
    var cur = q();
    if (cur.type === 'choice' || cur.type === 'picture') {
      if (state.pick === null) return;
      all('.tq-opt').forEach(function (b, n) {
        b.disabled = true;
        b.classList.remove('is-sel');
        if (n === cur.answer) b.classList.add('is-right');
        else if (n === state.pick) b.classList.add('is-wrong');
        else b.classList.add('is-muted');
      });
      var ans = cur.type === 'picture' ? cur.options[cur.answer][1] : cur.options[cur.answer];
      grade(state.pick === cur.answer, state.pick === cur.answer ? '' : esc(ans));
      return;
    }
    if (cur.type === 'sort') {
      all('.tq-bin').forEach(function (b) { b.disabled = true; });
      el('.tq-bins').style.display = 'none';
      var wrong = 0;
      el('.tq-rows').innerHTML = state.picks.map(function (p) {
        var ok = p[0][1] === p[1];
        if (!ok) wrong += 1;
        return '<li class="tq-glow ' + (ok ? 'is-right' : 'is-wrong') + '"><span>' + esc(p[0][0]) + '</span><span class="tq-tags">' +
          '<em class="tq-tag tq-tag--' + p[1] + (ok ? '' : ' is-struck') + '">' + esc(cur.groups[p[1]]) + '</em>' +
          (ok ? '' : '<em class="tq-tag tq-tag--fix">→ ' + esc(cur.groups[p[0][1]]) + '</em>') +
          '</span></li>';
      }).join('');
      grade(wrong === 0, wrong ? wrong + ' in the wrong group' : '');
      return;
    }
    if (cur.type === 'command') {
      var input = el('.tq-term-input');
      var cmd = input.value.trim();
      if (!cmd) { input.focus(); return; }
      var ok = cur.accept.test(cmd);
      input.disabled = true;
      el('.tq-term-tip').remove();
      el('.tq-term-led').classList.add(ok ? 'is-ok' : 'is-bad');
      el('.tq-term-out').innerHTML = ok
        ? cur.output.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '<span class="tq-term-chip">✓ 10.0.0.5 answered</span>'
        : '<div class="tq-term-err">That doesn’t check 10.0.0.5</div>';
      grade(ok, ok ? '' : '<code>' + esc(cur.hint) + '</code>');
    }
  }

  function next() {
    index += 1;
    if (index < QUESTIONS.length) {
      renderQuestion();
      var p = document.getElementById('tq-prompt');
      if (p) p.focus({ preventScroll: true });
      var top = root.getBoundingClientRect().top;
      if (top < 0) root.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else {
      renderDone();
    }
  }

  /* ---------- done ---------- */

  function renderDone() {
    track('site_quiz_done', { score: score, total: QUESTIONS.length });
    var pct = Math.round((score / QUESTIONS.length) * 100);
    var title = score === QUESTIONS.length ? 'Perfect run!' : score >= 3 ? 'Nice work!' : 'Good start';
    var line = score === QUESTIONS.length
      ? 'You’re a natural. Imagine what five minutes a day does.'
      : 'That’s how the app teaches: short questions, then why.';
    root.innerHTML =
      '<div class="tq-done">' +
        '<img class="tq-done-bat" src="assets/bat-happy.png" alt="" />' +
        (score === QUESTIONS.length ? '<span class="tq-perfect">PERFECT</span>' : '') +
        '<span class="tq-done-rule"></span>' +
        '<h3 class="tq-done-title">' + title + '</h3>' +
        '<p class="tq-done-line">' + esc(line) + '</p>' +
        '<div class="tq-stats">' +
          '<div><span class="tq-ring" style="--p:' + pct + '"><b>' + pct + '%</b></span><small>Accuracy</small></div>' +
          '<div><span class="tq-stat tq-stat--xp">' + score + '/' + QUESTIONS.length + '</span><small>Correct</small></div>' +
          '<div><span class="tq-stat tq-stat--q">2,000+</span><small>More in the app</small></div>' +
        '</div>' +
        '<div class="tq-stores">' +
          '<a class="tq-cta" href="https://apps.apple.com/app/blackbat/id6788403863">[ Download on the App Store ]</a>' +
          '<a class="tq-cta is-ghost" href="https://play.google.com/store/apps/details?id=com.milindbhatt.blackbat">[ Get it on Google Play ]</a>' +
        '</div>' +
        '<button type="button" class="tq-again">Try again</button>' +
      '</div>';
    // attribution.js tags store links on load; tag these new ones the same way.
    if (typeof window.bbTagStoreLinks === 'function') window.bbTagStoreLinks(root);
  }

  /* ---------- events ---------- */

  root.addEventListener('click', function (e) {
    var t = e.target;
    var opt = t.closest('.tq-opt');
    if (opt && !opt.disabled) { pickOption(Number(opt.getAttribute('data-i'))); return; }
    var bin = t.closest('.tq-bin');
    if (bin && !bin.disabled) { sortPick(Number(bin.getAttribute('data-g'))); return; }
    var tile = t.closest('.tq-tile');
    if (tile && !tile.disabled) { matchTap(tile); return; }
    var cta = t.closest('button.tq-cta');
    if (cta && !cta.disabled) { if (answered) next(); else submit(); return; }
    if (t.closest('.tq-again')) { index = 0; score = 0; streak = 0; renderQuestion(); }
  });

  root.addEventListener('input', function (e) {
    if (e.target.classList.contains('tq-term-input') && !answered) {
      var has = e.target.value.trim().length > 0;
      footer(has ? 'Run' : 'Type a command', has);
    }
  });

  root.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!answered) submit();
  });

  renderQuestion();
})();
