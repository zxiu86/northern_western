(function () {
  const northAmountEl = document.getElementById('north-amount');
  const southAmountEl = document.getElementById('south-amount');
  const northBarEl = document.getElementById('north-bar');
  const southBarEl = document.getElementById('south-bar');
  const actLabelEl = document.getElementById('act-label');
  const captionEl = document.getElementById('story-caption');
  const boostChipEl = document.getElementById('boost-chip');

  function clamp01(value) {
    return Math.max(0, Math.min(1, value));
  }

  function easeOutCubic(t) {
    const x = clamp01(t);
    return 1 - Math.pow(1 - x, 3);
  }

  function formatUsd(value) {
    return '$' + Math.round(value).toLocaleString('en-US');
  }

  function renderFrame() {
    // Ordinary performance.now() seamlessly locks to animation timeline t in both live & offline export
    const t = performance.now() / 1000;

    const northIntro = easeOutCubic((t - 0.6) / 3.4);
    const boostWave = easeOutCubic((t - 11.4) / 2.2);
    const southIntro = easeOutCubic((t - 5.2) / 3.0);

    const northTotal = 150000 * northIntro + 25000 * boostWave;
    const southTotal = 120000 * southIntro;

    if (northAmountEl) northAmountEl.textContent = formatUsd(northTotal);
    if (southAmountEl) southAmountEl.textContent = formatUsd(southTotal);

    if (northBarEl) {
      northBarEl.style.width = ((northTotal / 180000) * 100).toFixed(1) + '%';
    }
    if (southBarEl) {
      southBarEl.style.width = ((southTotal / 180000) * 100).toFixed(1) + '%';
    }

    if (boostChipEl) {
      if (t >= 11.2) {
        boostChipEl.classList.add('visible');
      } else {
        boostChipEl.classList.remove('visible');
      }
    }

    let actText = 'الفصل الأول · انطلاقة الشمال';
    let captionHtml = 'ميزانية الشمال التأسيسية: <span dir="ltr" style="unicode-bidi:isolate">$150,000</span>';
    if (t >= 16.5) {
      actText = 'الفصل الرابع · نمو المشروع والأرباح';
      captionHtml = 'تحول رأس المال إلى أرباح ومؤشرات نمو صاعدة';
    } else if (t >= 10.6) {
      actText = 'الفصل الثالث · تفاعل المستثمرين';
      captionHtml = 'تعليق داعم يرفع ميزانية الشمال إلى <span dir="ltr" style="unicode-bidi:isolate">$175,000</span>';
    } else if (t >= 5.0) {
      actText = 'الفصل الثاني · مقارنة الجنوب';
      captionHtml = 'ميزانية الجنوب عند <span dir="ltr" style="unicode-bidi:isolate">$120,000</span> مع فارق تمويلي واضح';
    }

    if (actLabelEl && actLabelEl.textContent !== actText) {
      actLabelEl.textContent = actText;
    }
    if (captionEl && captionEl.dataset.actCaption !== actText) {
      captionEl.dataset.actCaption = actText;
      captionEl.innerHTML = captionHtml;
    }

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
})();
