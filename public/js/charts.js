(function (global) {
  const { esc, DAY_NAMES_SHORT } = global.spUi;

  function renderCompletedBarChart(items) {
    if (!items || items.length === 0) {
      return '<div style="padding:24px;text-align:center;color:var(--muted)">Нет данных за выбранный период</div>';
    }

    const displayItems = items.slice(-14);
    const maxVal = Math.max(3, ...displayItems.map((i) => i.count));
    const width = Math.max(340, displayItems.length * 44);
    const height = 190;
    const padBottom = 34;
    const padTop = 22;
    const chartH = height - padBottom - padTop;

    const bars = displayItems
      .map((item, idx) => {
        const d = new Date(item.date + 'T00:00:00');
        const dow = d.getDay() === 0 ? 6 : d.getDay() - 1;
        const label = displayItems.length <= 7
          ? DAY_NAMES_SHORT[dow]
          : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
        const barH = Math.max(item.count > 0 ? 12 : 4, Math.round((item.count / maxVal) * chartH));
        const colW = width / displayItems.length;
        const barW = Math.min(30, colW * 0.56);
        const x = idx * colW + (colW - barW) / 2;
        const y = padTop + chartH - barH;
        const isZero = item.count === 0;
        const fill = isZero ? 'var(--border-strong)' : 'url(#spBarGrad)';

        return `
          <g>
            <title>${esc(item.date)}: выполнено ${item.count}</title>
            <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH}" rx="7" fill="${fill}" />
            ${item.count > 0 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--text)">${item.count}</text>` : ''}
            <text x="${(x + barW / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--muted)">${esc(label)}</text>
          </g>
        `;
      })
      .join('');

    return `
      <div class="chart-wrap">
        <svg viewBox="0 0 ${width} ${height}" width="100%" style="min-width:${Math.min(width, 320)}px;max-height:220px;display:block;">
          <defs>
            <linearGradient id="spBarGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#3B5BDB"/>
              <stop offset="100%" stop-color="#748FFC"/>
            </linearGradient>
          </defs>
          <line x1="0" y1="${padTop + chartH}" x2="${width}" y2="${padTop + chartH}" stroke="var(--border)" stroke-width="1" />
          ${bars}
        </svg>
      </div>
    `;
  }

  function renderProductivityRing(rate) {
    const r = 46;
    const c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(100, Number(rate) || 0));
    const offset = c - (clamped / 100) * c;

    return `
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
        <svg width="116" height="116" viewBox="0 0 116 116" style="flex-shrink:0;">
          <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--border)" stroke-width="11" />
          <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--success)" stroke-width="11"
            stroke-linecap="round"
            stroke-dasharray="${c.toFixed(1)}"
            stroke-dashoffset="${offset.toFixed(1)}"
            transform="rotate(-90 58 58)"
            style="transition: stroke-dashoffset 0.6s ease;" />
          <text x="58" y="63" text-anchor="middle" font-size="22" font-weight="800" fill="var(--text)">${clamped}%</text>
        </svg>
        <div style="flex:1;min-width:160px;">
          <div style="font-weight:700;font-size:16px;margin-bottom:4px;">Продуктивность периода</div>
          <div style="color:var(--muted);font-size:13px;margin-bottom:10px;">
            ${clamped >= 75 ? 'Отличный темп! Вы уверенно справляетесь с учебным планом.' :
              clamped >= 40 ? 'Хороший прогресс. Закройте ближайшие дедлайны, чтобы повысить результат.' :
              'Самое время отметить выполненные задания или распределить нагрузку.'}
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${clamped}%"></div>
          </div>
        </div>
      </div>
    `;
  }

  function renderSubjectBreakdown(bySubject) {
    if (!bySubject || bySubject.length === 0) {
      return '<div style="color:var(--muted);font-size:13.5px;">Добавьте предметы и задания, чтобы видеть разбивку.</div>';
    }
    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${bySubject
          .map(
            (s) => `
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:13.5px;">
              <span style="display:flex;align-items:center;gap:8px;font-weight:600;">
                <span class="task-subject-dot" style="background:${esc(s.color)};width:10px;height:10px;"></span>
                ${esc(s.title)}
              </span>
              <span style="color:var(--muted);font-weight:600;">${s.completed} из ${s.total} (${s.rate}%)</span>
            </div>
            <div class="progress-track" style="margin-top:0;height:8px;">
              <div class="progress-fill" style="width:${s.rate}%;background:${esc(s.color)};"></div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  global.spCharts = {
    renderCompletedBarChart,
    renderProductivityRing,
    renderSubjectBreakdown,
  };
})(window);
