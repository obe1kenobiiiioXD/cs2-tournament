(() => {
  'use strict';
  function resultFor(t, matches, teamId) {
    if (!teamId || !['ongoing', 'finished'].includes(t.stage)) return null;
    const plays = m => m.team_a === teamId || m.team_b === teamId;
    const playoff = matches.filter(m => m.bracket !== 'group');
    if (playoff.some(m => plays(m) && m.status !== 'finished')) return null;
    const loss = playoff.find(m => plays(m) && m.status === 'finished' && !m.is_bye &&
      m.team_a && m.team_b && (m.winner_id === m.team_a || m.winner_id === m.team_b) &&
      m.winner_id !== teamId && !m.loser_match_id);
    if (loss) return { key: 'match-' + loss.id };

    if (t.format !== 'groups' || !playoff.length || playoff.some(plays)) return null;
    const groups = matches.filter(m => m.bracket === 'group');
    if (!groups.some(plays) || groups.some(m => m.status !== 'finished')) return null;
    return { key: 'group' };
  }

  const glyphs = {
    A: [' ## ', '#  #', '####', '#  #', '#  #'],
    E: ['####', '#   ', '### ', '#   ', '####'],
    G: [' ## ', '#   ', '# ##', '#  #', ' ###'],
    L: ['#   ', '#   ', '#   ', '#   ', '####'],
    M: ['#   #', '## ##', '# # #', '#   #', '#   #'],
    O: [' ## ', '#  #', '#  #', '#  #', ' ## '],
    R: ['### ', '#  #', '### ', '# # ', '#  #'],
    S: [' ###', '#   ', ' ## ', '   #', '### '],
    T: ['#####', '  #  ', '  #  ', '  #  ', '  #  '],
    U: ['#  #', '#  #', '#  #', '#  #', ' ## '],
    V: ['#   #', '#   #', ' # # ', ' # # ', '  #  '],
    Y: ['#   #', ' # # ', '  #  ', '  #  ', '  #  '],
    ' ': ['  ', '  ', '  ', '  ', '  '],
  };
  const lettering = phrase => Array.from({ length: 5 }, (_, row) =>
    Array.from(phrase, letter => glyphs[letter][row]).join(' ')).join('\n');

  const face = [
    '                 .:;=+++=;:.                 ',
    '            .:;=+**########**+=;:.           ',
    '         .:=+*##**++==-=++**###*+=:.        ',
    '       .:+*##+=:.             .:=##*+:.     ',
    '      .+*#*=.   .:;==;:.        .:=##*:.    ',
    '      :*#*:.   .+##**##+.   .:+#*;.:##;    ',
    '     .*##:     :#*. .*#;    :#*..#;.+#*.   ',
    '     :*##:    . :+**+;:     :+##+:. =#*:   ',
    '     :*##;    :             .::     +#*:   ',
    '     .*##*:.       .::;:.         .+#*:.   ',
    '      .+###*=.       :=.        .=##+:    ',
    '        :*###*:.    .----.   .:*###*:     ',
    '          :+###*=.        .=*###*+:       ',
    '        .:===+***+===--===+***+===:.      ',
    '     .:+*##*++==:.........:==++*##*+:.   ',
    '   .:;=++**#########***#########**++=;:. ',
  ];
  function portrait(open) {
    if (!open) return face.join('\n');
    const lines = [...face];
    lines.splice(10, 3,
      '      .+###*=.    .:+####+:.    .=##+:    ',
      '        :*###*:.  :## . ##:  .:*###*:     ',
      '          :+###*=. :+####+: =*###*+:       ');
    return lines.join('\n');
  }
  const revolver = [
    '             __..---=======================--.. ',
    "       __..-'     [ = = = ]                    |",
    "  _..-'    .------[=======]===================='",
    " /       .-'           .-'",
    '|       /      .---.  /',
    '|       |     (     )/',
    "| ::.   |      '---'",
    '| ::::  |',
    '| ::::: |',
    "'-------'",
  ].join('\n');
  const muzzle = [
    '          .--================--.',
    "       .-' .----------------. '-.",
    '      /   /   .----------.   \\   \\',
    '     |   |   /  .------.  \\   |   |',
    '     |   |  |  | ###### |  |  |   |',
    '     |   |  |  | ###### |  |  |   |',
    "      \\   \\  '.  ------  .'  /   /",
    "       '-._ '------------' _.-'",
    "           '=============='",
    '              | :::::: |',
    '              |________|',
  ].join('\n');
  const spark = '       .  |  .\n        \\ | /\n    ------*------\n        / | \\\n       .  |  .';

  function synth(context) {
    function tone({ start = 0, duration, from, to, volume, type = 'square' }) {
      const now = context.currentTime + start;
      const osc = context.createOscillator(), gain = context.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, now);
      osc.frequency.exponentialRampToValueAtTime(to, now + duration);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + .018);
      gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
      osc.connect(gain).connect(context.destination);
      osc.start(now);
      osc.stop(now + duration);
    }
    return {
      voice: n => tone({ duration: .15, from: 82 + n % 3 * 28, to: 55 + n % 4 * 13, volume: .028 }),
      shot: () => {
        const duration = .20;
        const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3;
        const node = context.createBufferSource(), gain = context.createGain();
        gain.gain.value = .055;
        node.buffer = buffer;
        node.connect(gain).connect(context.destination);
        node.start();
        tone({ duration: .21, from: 95, to: 38, volume: .04, type: 'triangle' });
      },
      laugh: () => {
        [245, 220, 204, 198, 167].forEach((from, i) => {
          tone({ start: i * .15, duration: .17, from, to: from * .64, volume: .025 });
          tone({ start: i * .15 + .014, duration: .15, from: from * .52, to: from * .39, volume: .016, type: 'triangle' });
        });
      },
    };
  }

  const seen = new Set();
  let active;
  function show({ profileId, tournamentId, outcome, replay = false }) {
    const key = 'organizm-elimination:' + profileId + ':' + tournamentId + ':' + outcome.key;
    if (active?.key === key) return;
    if (!replay) {
      if (seen.has(key)) return;
      try { if (localStorage.getItem(key)) return; } catch {}
    }
    active?.dismiss();

    const dialog = document.createElement('dialog');
    dialog.className = 'elimination';
    dialog.setAttribute('aria-labelledby', 'elimination-title');
    dialog.innerHTML = '<header class="elimination-head"><h2 id="elimination-title">Вы выбыли из турнира</h2>'
      + '<button type="button" class="btn ghost sm" data-close autofocus>Закрыть</button></header>'
      + '<div class="elimination-stage" aria-hidden="true"><pre data-art></pre><pre data-caption></pre></div>'
      + '<div class="elimination-controls"><button type="button" class="btn sm" data-sound>С начала со звуком</button>'
      + '<button type="button" class="btn ghost sm" data-skip>Пропустить</button></div>';
    const stage = dialog.querySelector('.elimination-stage');
    const art = dialog.querySelector('[data-art]');
    const caption = dialog.querySelector('[data-caption]');
    const sound = dialog.querySelector('[data-sound]');
    const skip = dialog.querySelector('[data-skip]');
    const timers = new Set();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const opener = document.activeElement;
    let context = null, fx = null;

    function clear() {
      for (const id of timers) clearTimeout(id);
      timers.clear();
    }
    function later(fn, ms) { timers.add(setTimeout(fn, ms)); }
    function draw(phase, graphic, text = '') {
      stage.dataset.phase = phase;
      art.hidden = !graphic;
      art.textContent = graphic;
      caption.hidden = !text;
      caption.textContent = text ? lettering(text) : '';
    }
    function end(withLaugh) {
      clear();
      draw('over', '', 'GAME OVER');
      if (document.activeElement === skip) dialog.querySelector('[data-close]').focus();
      skip.hidden = true;
      if (withLaugh) fx?.laugh();
    }
    function play() {
      clear();
      if (reduced) { end(Boolean(fx)); return; }
      skip.hidden = false;
      const lost = 'YOU LOST';
      draw('face', portrait(false), lost);
      for (let i = 0; i < 10; i++) {
        later(() => {
          const open = i % 2 === 0;
          draw('face', portrait(open), lost);
          if (open) fx?.voice(i);
        }, 330 + i * 145);
      }
      later(() => draw('side', revolver), 2080);
      later(() => draw('front', muzzle), 2930);
      later(() => { draw('shot', spark); fx?.shot(); }, 3630);
      later(() => end(true), 3900);
    }

    if (reduced) sound.textContent = 'Проиграть звук';
    sound.addEventListener('click', async () => {
      const Audio = window.AudioContext || window.webkitAudioContext;
      sound.disabled = true;
      if (!Audio) { sound.textContent = 'Звук недоступен'; return; }
      try {
        context = new Audio();
        await context.resume();
        if (!dialog.open) return;
        fx = synth(context);
        play();
      } catch {
        sound.textContent = 'Звук недоступен';
      }
    });
    skip.addEventListener('click', () => end(false));
    function dismiss() {
      if (!dialog.isConnected) return;
      clear();
      if (context && context.state !== 'closed') context.close().catch(() => {});
      if (dialog.open) dialog.close();
      dialog.remove();
      if (active?.dialog === dialog) {
        active = undefined;
        if (opener?.isConnected) opener.focus({ preventScroll: true });
      }
    }
    dialog.querySelector('[data-close]').addEventListener('click', dismiss);
    dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
    document.body.append(dialog);
    active = { key, dialog, dismiss };
    dialog.showModal();
    seen.add(key);
    try { localStorage.setItem(key, '1'); } catch {}
    play();
  }

  window.OrganizmElimination = {
    resultFor,
    show,
    close() { active?.dismiss(); },
  };
})();
