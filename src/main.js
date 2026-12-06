(function () {
  const { TIERS, ALL_GOALS } = window.BILLIARDS_DATA;
  const Table2DView = window.Table2DView;

  let activeGoalIdx = 0; // 0..71

  // DOM
  const sidebarList = document.getElementById('sidebarList');
  const tierBanner = document.getElementById('tierBanner');
  const goalCard = document.getElementById('goalCard');
  const goalDiagramImg = document.getElementById('goalDiagramImg');

  const tableTitle = document.getElementById('tableTitle');
  const table2DCanvas = document.getElementById('table2DCanvas');
  const play2DBtn = document.getElementById('play2DBtn');
  const reset2DBtn = document.getElementById('reset2DBtn');
  const hitDot = document.getElementById('hitDot');
  const specHitPoint = document.getElementById('specHitPoint');
  const specCutAngle = document.getElementById('specCutAngle');
  const specPower = document.getElementById('specPower');
  const powerDots = document.getElementById('powerDots');

  // 2D Table Diagram View
  const table2D = new Table2DView(table2DCanvas, (info) => {
    specHitPoint.textContent = info.hitPointText;
    specCutAngle.textContent = info.cutAngleText;
    specPower.textContent = info.powerText;

    const leftPct = 50 + info.spinX * 32;
    const topPct = 50 - info.spinY * 32;
    hitDot.style.left = `${leftPct}%`;
    hitDot.style.top = `${topPct}%`;

    powerDots.innerHTML = Array.from({ length: 10 }, (_, i) =>
      `<span class="p-seg ${i < info.powerLevel ? 'on' : ''}"></span>`
    ).join('');
  });

  function renderSidebar() {
    const curGoal = ALL_GOALS[activeGoalIdx];
    sidebarList.innerHTML = '';

    TIERS.forEach((tier) => {
      const group = document.createElement('div');
      group.className = 'tier-group';

      const head = document.createElement('div');
      head.className = `tier-group-head ${tier.id === curGoal.tierId ? 'active-tier' : ''}`;
      head.innerHTML = `<strong>${tier.code}</strong><span>${tier.range}</span>`;
      group.appendChild(head);

      const items = document.createElement('div');
      items.className = 'goal-nav-items';

      tier.goals.forEach((g) => {
        const idx = ALL_GOALS.findIndex((x) => x.num === g.num);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `goal-nav-btn ${idx === activeGoalIdx ? 'active' : ''}`;
        btn.dataset.goalIdx = String(idx);
        btn.innerHTML = `<span class="nav-num">${g.num}</span><span class="nav-title">${g.title}</span>`;
        btn.addEventListener('click', () => selectGoal(idx));
        items.appendChild(btn);
      });

      group.appendChild(items);
      sidebarList.appendChild(group);
    });

    const activeBtn = sidebarList.querySelector('.goal-nav-btn.active');
    if (activeBtn) {
      activeBtn.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderActiveGoal() {
    const g = ALL_GOALS[activeGoalIdx];
    const hasPrev = activeGoalIdx > 0;
    const hasNext = activeGoalIdx < ALL_GOALS.length - 1;
    const nextGoal = hasNext ? ALL_GOALS[activeGoalIdx + 1] : null;
    const isTierUpgrade = nextGoal && nextGoal.tierId !== g.tierId;

    tierBanner.innerHTML = `
      <div class="tier-banner-top">
        <strong>${g.tierCode}</strong>
        <span>${g.tierRange} · ${g.tierSubtitle}</span>
      </div>
      <div class="tier-milestone">${g.tierMilestone}</div>
    `;

    goalCard.innerHTML = `
      <div class="focus-meta">
        <div class="meta-left">
          <span class="focus-num">第 ${g.num} / ${ALL_GOALS.length} 关</span>
          <span class="cat-badge cat-${g.cat === '准度杆法' ? 'tech' : g.cat === '王牌阵型' ? 'drill' : 'exam'}">${g.cat}</span>
        </div>
        <span class="tag">${g.tierCode}</span>
      </div>
      <h2 class="focus-title">${g.title}</h2>

      <div class="step-box">
        <div class="step-item">
          <div class="step-label">① 怎么摆球</div>
          <div class="step-text">${g.setup}</div>
        </div>
        <div class="step-item">
          <div class="step-label">② 怎么练习</div>
          <div class="step-text">${g.action}</div>
        </div>
        <div class="step-item step-pass">
          <div class="step-label">③ 过关标准（达到了就升下一关）</div>
          <div class="step-text">${g.pass}</div>
        </div>
        <div class="step-item step-tip">
          <div class="step-label">不顺手就看这句</div>
          <div class="step-text">${g.tip}</div>
        </div>
      </div>

      <div class="nav-footer">
        <button type="button" id="prevGoalBtn" class="btn-secondary" ${hasPrev ? '' : 'disabled'}>← 上一关</button>
        <button type="button" id="nextGoalBtn" class="btn-primary" ${hasNext ? '' : 'disabled'}>
          ${
            !hasNext
              ? '已是第 72 关（12 档终极通关）'
              : isTierUpgrade
                ? `晋级 ${nextGoal.tierShort} · 第 ${nextGoal.num} 关 →`
                : `达标了，去第 ${nextGoal.num} 关 →`
          }
        </button>
      </div>
    `;

    document.getElementById('prevGoalBtn').addEventListener('click', () => {
      if (hasPrev) selectGoal(activeGoalIdx - 1);
    });
    document.getElementById('nextGoalBtn').addEventListener('click', () => {
      if (hasNext) selectGoal(activeGoalIdx + 1);
    });

    goalDiagramImg.src = g.diagram;
    tableTitle.textContent = `第 ${g.num} 关 2D 摆球与路线图 · ${g.title}`;
    table2D.loadPreset(g.preset);
  }

  function selectGoal(idx) {
    activeGoalIdx = idx;
    renderSidebar();
    renderActiveGoal();
  }

  play2DBtn.addEventListener('click', () => table2D.play());
  reset2DBtn.addEventListener('click', () => table2D.reset());

  // Start at Tier 1, Goal 1
  selectGoal(0);
})();
