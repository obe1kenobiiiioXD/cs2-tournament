(() => {
  'use strict';

  const steps = [
    { title: 'Добро пожаловать в Organizm', line: 'Я покажу, как найти турнир, зарегистрироваться и следить за матчами.' },
    { title: 'Найди турнир', line: 'Открой каталог «Турниры». Поиск ищет по названию и организатору, а фильтры помогают выбрать статус и формат 1 на 1, 2 на 2 или 5 на 5.' },
    { title: 'Займи своё место', line: 'Войди через Steam и открой турнир с открытой регистрацией. В 1 на 1 подай заявку сам. В командном формате создай команду или вступи в существующую. Если организатор включил чек-ин, подтверди участие перед стартом.' },
    { title: 'Проверь свой матч', line: 'Во вкладке «Матчи» указаны соперник и время. Во вкладке «Сетка» видно, кто проходит дальше. Если в турнире включены пики и баны, капитаны выбирают карты в карточке матча.' },
    { title: 'Сыграй или организуй', line: 'В «Рейтинге» видны результаты игроков, а в профиле — твоя история. Хочешь провести свой турнир? Нажми «Создать турнир» и дождись одобрения модератора.' },
  ];

  const congratulations = [
    'Красиво сыграно. Этот матч твой!',
    'Отличная победа. Забирай эту серию!',
    'Вот это выдержка. Поздравляю!',
    'Уверенный результат. Так держать!',
    'Матч выигран. Сетка запомнит этот счёт.',
    'Отличная работа. Самое время выдохнуть.',
    'Сильная игра от начала до конца.',
    'Уверенный финиш. Поздравляю с победой!',
    'Ты прочитал эту игру. Браво!',
    'Важные раунды остались за тобой.',
    'Сегодня счёт говорит за тебя.',
    'Матч закрыт победой. Красиво!',
    'Есть победа. Сохрани этот настрой!',
    'Отлично получилось. GG!',
    'Вот это темп. Соперник не успел его сбить.',
    'Поздравляю! Ты довёл матч до победного конца.',
    'Собранность окупилась. Хорошая игра!',
    'Ещё одна победа в твоей истории.',
    'GG! Такую игру приятно пересмотреть.',
    'Ты нашёл способ выиграть. Отличная работа!',
    'Вот это результат. Принимай поздравления!',
    'Сильный матч. Ты заслужил эту победу.',
    'Победа зафиксирована. Хорошо сыграно!',
    'Финальные раунды стали твоими. Браво!',
    'Поздравляю. Этот счёт приятно видеть в сетке.',
    'Ты удержал контроль до последнего раунда.',
    'Хорошая игра и отличный результат!',
    'Победа твоя. Увидимся в следующем матче!',
  ];

  const portrait = [
    "                        .:====-===:.",
    "                  .::=+***+++===+++**+=:.",
    "               .-=+*##**+=---::---=**##*+=-.",
    "             .-+*##*+==:.    .      .:==+*##+-.",
    "           .-+*##*=-..      / \\.      ..-=*##*+-.",
    "          :+*##*=:.    /\\  /   \\  /\\.    .:=*##*+:",
    "         :+*##*=:     /  \\/     \\/  \\      :=*##*+:",
    "        .+*##*=:     /   /\\    /\\    \\      :=*##*+.",
    "        :*###=;     /___/  \\  /  \\___ \\     ;=###*:",
    "        =*##*=:    / .,,,   \\/   ,,,. \\     :=*##*=",
    "       .+*##*=;   / :#***#:.  .:#***#: \\    ;=*##*+.",
    "       :*###*=;  /  `##@#'      `#@##'  \\   ;=*###*:",
    "       :*###*=;  |   \\~~/   ..   \\~~/   |   ;=*###*:",
    "       :*###*=;  |  .///.        .///.  |   ;=*###*:",
    "       :*###*=:  |          .           |   :=*###*:",
    "       :*###*=:  \\         .-.          /   :=*###*:",
    "       :*####=:   \\.                   /    :=####*:",
    "      .+*####*=:   `-.               .-'    :=*####*+.",
    "      :*#####*+=:     '-.___---__.-'      :=+*#####*:",
    "     .+*######*+=:.      |     |       .:=+*######*+.",
    "     :###*#*####*+=-. .--'     '--. .-==*####*#*###:",
    "    .+###*=*#######*=:  /\\_/\\_/\\    :=*#######*=*###+.",
    "    :***;  :=*#####*+: /  \\///  \\   :+*#####*=:  ;***:",
    "    .::      .:=++=:._/____\\/____\\_.:=++=:.      ::."
  ];
  function frame(talking, smile) {
    const lines = [...portrait];
    if (talking) lines[15] = "       :*###*=:  \\         (o)          /   :=*###*:";
    else if (smile) lines[15] = "       :*###*=:  \\         \\_/          /   :=*###*:";
    return lines.join('\n');
  }

  function winningMatch(t, matches, teamId) {
    if (!teamId || !['ongoing', 'finished'].includes(t.stage)) return null;
    const wins = matches.filter(m => m.winner_id === teamId && m.status === 'finished' &&
      !m.is_bye && m.team_a && m.team_b && (m.team_a === teamId || m.team_b === teamId));
    return wins.find(m => t.stage === 'finished' && m.bracket !== 'group' && !m.next_match_id)
      || wins.reduce((latest, m) => !latest || (m.updated_at || '') >= (latest.updated_at || '') ? m : latest, null);
  }

  const introKey = 'organizm-guide:intro:1';
  const soundKey = 'organizm-guide:sound';
  const quoteKey = 'organizm-guide:quote';
  const remembered = new Map();
  let active;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function read(key) {
    try { return localStorage.getItem(key) ?? remembered.get(key); }
    catch { return remembered.get(key); }
  }
  function remember(key, value) {
    remembered.set(key, value);
    try { localStorage.setItem(key, value); } catch {}
  }

  function audioTrack(context, winner) {
    const notes = winner ? [392, 523, 659, 784, 1047] : [196, 247, 220, 294, 247];
    notes.forEach((note, i) => {
      const now = context.currentTime + i * (winner ? .102 : .073);
      const duration = winner && i === notes.length - 1 ? .21 : .08;
      const osc = context.createOscillator(), gain = context.createGain();
      osc.type = i % 2 ? 'triangle' : 'square';
      osc.frequency.setValueAtTime(note, now);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(winner ? .034 : .02, now + .014);
      gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
      osc.connect(gain).connect(context.destination);
      osc.start(now);
      osc.stop(now + duration);
    });
  }

  function dialogFor({ lines, winner = false, tournament = null }) {
    const currentModal = document.querySelector('#modal');
    if (document.querySelector('dialog[open]') || (currentModal && !(winner && currentModal.dataset.match))) return false;
    const dialog = document.createElement('dialog');
    dialog.className = 'organizm-guide' + (winner ? ' is-winner' : '');
    dialog.setAttribute('aria-labelledby', 'organizm-guide-title');
    dialog.innerHTML = '<header class="guide-head"><span data-progress></span>'
      + '<button type="button" class="btn ghost sm" data-dismiss>' + (winner ? 'Закрыть' : 'Пропустить') + '</button></header>'
      + '<div class="guide-layout"><div class="guide-picture" aria-hidden="true"><pre data-portrait></pre></div>'
      + '<div class="guide-copy" aria-live="polite" aria-atomic="true">'
      + '<h2 id="organizm-guide-title"></h2><p data-line></p></div></div>'
      + '<footer class="guide-actions"><button type="button" class="btn sm" data-sound aria-pressed="false">Включить звук</button>'
      + '<div><button type="button" class="btn ghost sm" data-prev>Назад</button>'
      + '<button type="button" class="btn pri sm" data-next>Далее</button></div></footer>';
    const get = selector => dialog.querySelector(selector);
    const heading = get('h2'), portraitNode = get('[data-portrait]');
    const sound = get('[data-sound]'), next = get('[data-next]'), prev = get('[data-prev]');
    const opener = document.activeElement;
    let position = 0, mouthTimer = 0, poseTimer = 0, context;
    let soundOn = read(soundKey) === 'on';
    let soundRevision = 0;

    function clearPortrait() {
      clearInterval(mouthTimer);
      clearTimeout(poseTimer);
    }

    async function playSound() {
      const revision = ++soundRevision;
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!soundOn || !Audio) return;
      try {
        context ||= new Audio();
        await context.resume();
        if (dialog.open && soundOn && context.state === 'running' && revision === soundRevision) audioTrack(context, winner);
      } catch {
        if (dialog.open && revision === soundRevision) {
          soundOn = false;
          syncSound();
        }
      }
    }

    function syncSound() {
      sound.textContent = soundOn ? 'Выключить звук' : 'Включить звук';
      sound.setAttribute('aria-pressed', String(soundOn));
    }

    function render(withSound) {
      const line = lines[position];
      heading.textContent = line.title;
      get('[data-line]').textContent = line.line;
      get('[data-progress]').textContent = winner ? tournament : (position + 1) + ' / ' + lines.length;
      prev.hidden = winner || position === 0;
      next.textContent = position === lines.length - 1 ? (winner ? 'Продолжить' : 'Готово') : 'Далее';
      clearPortrait();
      portraitNode.textContent = frame(false, winner);
      if (!reduced()) {
        let open = false;
        mouthTimer = setInterval(() => {
          open = !open;
          portraitNode.textContent = frame(open, winner);
        }, 105);
        poseTimer = setTimeout(() => {
          clearPortrait();
          portraitNode.textContent = frame(false, winner);
        }, 700);
      }
      if (withSound) playSound();
    }

    function dismiss() {
      if (!dialog.isConnected) return;
      clearPortrait();
      if (context && context.state !== 'closed') context.close().catch(() => {});
      dialog.close();
      dialog.remove();
      if (active?.dialog === dialog) {
        active = undefined;
        if (opener?.isConnected) opener.focus({ preventScroll: true });
      }
    }

    sound.addEventListener('click', () => {
      soundOn = !soundOn;
      syncSound();
      remember(soundKey, soundOn ? 'on' : 'off');
      if (soundOn) render(true);
      else if (context?.state === 'running') context.suspend().catch(() => {});
    });
    next.addEventListener('click', () => {
      if (position === lines.length - 1) { dismiss(); return; }
      position++;
      render(true);
    });
    prev.addEventListener('click', () => { if (position > 0) { position--; render(true); if (prev.hidden) next.focus(); } });
    get('[data-dismiss]').addEventListener('click', dismiss);
    dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });

    document.body.append(dialog);
    active = { dialog, dismiss };
    syncSound();
    dialog.showModal();
    render(soundOn && winner);
    next.focus();
    return true;
  }

  function intro(replay = false) {
    if (!replay && read(introKey)) return;
    if (dialogFor({ lines: steps })) remember(introKey, '1');
  }

  function celebrate({ tournament, matches, teamId, profileId }) {
    if (!profileId) return;
    const win = winningMatch(tournament, matches, teamId);
    if (!win) return;
    const key = 'organizm-guide:win:' + profileId + ':' + tournament.id + ':' + win.id;
    if (read(key)) return;
    const rememberedIndex = Number(read(quoteKey));
    const index = Number.isInteger(rememberedIndex) && rememberedIndex >= 0
      ? rememberedIndex % congratulations.length : Math.floor(Math.random() * congratulations.length);
    const champion = tournament.stage === 'finished' && win.bracket !== 'group' && !win.next_match_id;
    const shown = dialogFor({
      winner: true,
      tournament: tournament.title,
      lines: [{ title: champion ? 'Турнир выигран!' : 'Победа в матче!', line: congratulations[index] }],
    });
    if (shown) {
      remember(key, '1');
      remember(quoteKey, String((index + 1) % congratulations.length));
    }
  }

  const reopen = document.querySelector('#guide-reopen');
  if (reopen) {
    reopen.hidden = false;
    reopen.addEventListener('click', () => intro(true));
  }

  window.OrganizmGuide = {
    intro, celebrate, winningMatch,
    close() { active?.dismiss(); },
  };
})();
