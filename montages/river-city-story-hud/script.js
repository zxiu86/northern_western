(function () {
  const DURATION_SEC = 49.5;
  const stageEl = document.getElementById('rc-stage');
  const chapterEl = document.getElementById('rc-chapter-label');
  const metricPillEl = document.getElementById('rc-metric-pill');
  const metricTextEl = document.getElementById('rc-metric-text');
  const captionEl = document.getElementById('rc-caption-text');
  const progressFillEl = document.getElementById('rc-progress-fill');
  const choicesRowEl = document.getElementById('rc-choices-row');
  const choice1El = document.getElementById('rc-choice-1');
  const choice2El = document.getElementById('rc-choice-2');
  const choice3El = document.getElementById('rc-choice-3');

  const BEATS = [
    {
      start: 0.0,
      chapter: 'مدينة النهر · حيوية كاملة',
      metric: '',
      caption: 'هاي المدينة اللي تشوفها',
      tone: 'neutral',
    },
    {
      start: 2.2,
      chapter: 'تحذير قادم',
      metric: 'بعد ٧ أيام',
      caption: 'بعد سبع أيام راح تختفي',
      tone: 'threat',
    },
    {
      start: 4.71,
      chapter: 'تهديد المملكة المجهولة',
      metric: '٧ أيام للمحو',
      caption: 'مو لأنها ضعيفة، لأن مملكة مجهولة قررت تمحيها من الوجود',
      tone: 'threat',
    },
    {
      start: 10.31,
      chapter: 'مدينة فارغة',
      metric: '٠ سكان',
      caption: 'بس للأسف، المدينة فارغة، ما بيها ولا واحد',
      tone: 'threat',
    },
    {
      start: 14.61,
      chapter: 'على ضفة النهر',
      metric: 'بيت واحد صامد',
      caption: 'بس بيها بيت واحد، ينتظر صاحبه',
      tone: 'warm',
    },
    {
      start: 17.54,
      chapter: 'البيت رقم ١',
      metric: 'رقم ١',
      caption: 'هذا البيت رقم واحد',
      tone: 'warm',
    },
    {
      start: 19.83,
      chapter: 'أول ساكن في المدينة',
      metric: 'اكتب اسمك في التعليقات',
      caption: 'إذا علقت باسمك هسه، راح ينكتب اسمك على بابه، وتصير أول ساكن بيها',
      tone: 'warm',
    },
    {
      start: 25.52,
      chapter: 'الحي الأول على النهر',
      metric: 'أول ١٠ بيوت',
      caption: 'وأول عشر بيوت، راح يصيرون أول حي بالمدينة، وأقرب بيوت للنهر',
      tone: 'growth',
    },
    {
      start: 30.75,
      chapter: 'مشكلة الإمداد والجسر',
      metric: 'بعد ٤ أيام · الأكل متوقف',
      caption: 'بس أكو مشكلة: بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل',
      tone: 'threat',
    },
    {
      start: 37.0,
      chapter: 'خطة الغد',
      metric: 'تابع حتى لا يروح بيتك',
      caption: 'باجر راح أراويكم شنو راح نسوي · تابع، حتى لا يروح بيتك لغيرك',
      tone: 'warm',
    },
    {
      start: 42.27,
      chapter: 'قرار اليوم الثاني',
      metric: 'اختر بالتعليقات',
      caption: 'شنو نبني باليوم الثاني؟',
      tone: 'growth',
    },
  ];

  let lastBeatIndex = -1;

  function updateChoiceChip(el, shown, focused) {
    if (!el) return;
    if (shown) {
      el.classList.add('shown');
    } else {
      el.classList.remove('shown');
    }
    if (focused) {
      el.classList.add('focused');
    } else {
      el.classList.remove('focused');
    }
  }

  function renderFrame() {
    const t = Math.max(0, Math.min(DURATION_SEC, performance.now() / 1000));

    let beatIndex = 0;
    for (let i = BEATS.length - 1; i >= 0; i--) {
      if (t >= BEATS[i].start) {
        beatIndex = i;
        break;
      }
    }

    if (beatIndex !== lastBeatIndex) {
      lastBeatIndex = beatIndex;
      const beat = BEATS[beatIndex];
      if (stageEl) stageEl.setAttribute('data-tone', beat.tone);
      if (chapterEl) chapterEl.textContent = beat.chapter;
      if (captionEl) captionEl.textContent = beat.caption;
      if (metricPillEl && metricTextEl) {
        if (beat.metric) {
          metricTextEl.textContent = beat.metric;
          metricPillEl.classList.add('visible');
        } else {
          metricTextEl.textContent = '';
          metricPillEl.classList.remove('visible');
        }
      }
    }

    if (progressFillEl) {
      const pct = Math.max(0, Math.min(100, (t / DURATION_SEC) * 100));
      progressFillEl.style.width = pct.toFixed(2) + '%';
    }

    if (choicesRowEl) {
      const showChoices = t >= 42.27;
      if (showChoices) {
        choicesRowEl.classList.add('visible');
        updateChoiceChip(choice1El, t >= 43.75, t >= 43.75 && t < 45.18);
        updateChoiceChip(choice2El, t >= 45.18, t >= 45.18 && t < 46.88);
        updateChoiceChip(choice3El, t >= 46.88, t >= 46.88);
      } else {
        choicesRowEl.classList.remove('visible');
        updateChoiceChip(choice1El, false, false);
        updateChoiceChip(choice2El, false, false);
        updateChoiceChip(choice3El, false, false);
      }
    }

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
})();
