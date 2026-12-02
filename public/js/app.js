(function (global) {
  const api = global.spApi;
  const ui = global.spUi;
  const charts = global.spCharts;
  const { esc, icon } = ui;

  const COLOR_PRESETS = [
    '#3B5BDB', '#12B886', '#7950F2', '#F59F00',
    '#E03131', '#15AABF', '#E64980', '#40C057',
  ];

  const PRIORITY_LABELS = {
    low: 'Низкий',
    medium: 'Средний',
    high: 'Высокий',
  };

  const REPEAT_LABELS = {
    weekly: 'Каждую неделю',
    even_week: 'По чётным неделям',
    odd_week: 'По нечётным неделям',
  };

  const WALLPAPERS = [
    { id: 'aurora', label: 'Аврора' },
    { id: 'ocean', label: 'Океан' },
    { id: 'sunset', label: 'Закат' },
    { id: 'minimal', label: 'Минимал' },
  ];

  const state = {
    user: null,
    settings: { theme: 'system', defaultRemindMin: 60, notifyEnabled: true },
    wallpaper: ui.getWallpaper(),
    route: 'today',
    subjects: [],
    categories: [],
    tasks: [],
    todaySchedule: null,
    weekSchedule: null,
    stats: null,
    notifications: [],
    notifOpen: false,
    loading: false,
    authMode: 'login',
    selectedDate: ui.toDateKey(new Date()),
    taskFilter: { status: 'all', subjectId: 'all', categoryId: 'all', search: '' },
    statsPeriod: 'week',
    statsCustomFrom: '',
    statsCustomTo: '',
    sse: null,
    pomodoro: { seconds: 25 * 60, running: false, timer: null },
  };

  function getAppEl() {
    return document.getElementById('app');
  }

  function formatMinutesClock(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function startSse() {
    if (state.sse) {
      state.sse.close();
      state.sse = null;
    }
    const token = api.getToken();
    if (!token || typeof EventSource === 'undefined') return;
    const es = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('reminder', (e) => {
      try {
        const notif = JSON.parse(e.data);
        state.notifications.unshift(notif);
        ui.toast(`🔔 ${notif.title} — ${notif.body}`, 'info', { duration: 6000 });
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(notif.title, { body: notif.body });
        }
        updateNotificationBadge();
      } catch {
        // ignore
      }
    });
    state.sse = es;
  }

  function stopSse() {
    if (state.sse) {
      state.sse.close();
      state.sse = null;
    }
  }

  function updateNotificationBadge() {
    const unread = state.notifications.filter((n) => !n.isRead).length;
    const badge = document.getElementById('sp-notif-badge');
    if (badge) {
      badge.textContent = unread > 9 ? '9+' : String(unread);
      badge.style.display = unread > 0 ? 'grid' : 'none';
    }
  }

  async function bootstrap() {
    ui.applyTheme(api.getCache('settings')?.theme || 'system');
    ui.applyWallpaper(state.wallpaper);

    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if ((state.settings?.theme || 'system') === 'system') {
          ui.applyTheme('system');
        }
      });
    }

    global.addEventListener('sp:unauthorized', () => {
      stopSse();
      state.user = null;
      render();
    });

    const token = api.getToken();
    if (!token) {
      render();
      return;
    }

    const cachedUser = api.getCache('user');
    if (cachedUser) {
      state.user = cachedUser;
      state.settings = api.getCache('settings', state.settings);
      state.subjects = api.getCache('subjects', []);
      state.categories = api.getCache('categories', []);
      state.tasks = api.getCache('tasks', []);
      ui.applyTheme(state.settings.theme);
      render();
    }

    try {
      const me = await api.me();
      state.user = me.user;
      state.settings = me.settings;
      ui.applyTheme(state.settings.theme);
      await loadAllData();
      startSse();
      render();
    } catch {
      api.setToken(null);
      state.user = null;
      render();
    }
  }

  async function loadAllData() {
    state.loading = true;
    const todayStr = ui.toDateKey(new Date());
    const [subjects, categories, tasks, todaySchedule, weekSchedule, notifications] = await Promise.all([
      api.getSubjects(),
      api.getCategories(),
      api.getTasks(),
      api.getWeekSchedule(todayStr),
      api.getWeekSchedule(state.selectedDate),
      api.getNotifications(),
    ]);
    state.subjects = subjects;
    state.categories = categories;
    state.tasks = tasks;
    state.todaySchedule = todaySchedule;
    state.weekSchedule = weekSchedule;
    state.notifications = notifications;
    state.loading = false;

    api.setCache('user', state.user);
    api.setCache('settings', state.settings);
    api.setCache('subjects', subjects);
    api.setCache('categories', categories);
    api.setCache('tasks', tasks);
  }

  async function loadStats() {
    const now = new Date();
    let from;
    let to;
    if (state.statsPeriod === 'week') {
      const day = now.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
      const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
      from = ui.toDateKey(mon);
      to = ui.toDateKey(sun);
    } else if (state.statsPeriod === 'month') {
      from = ui.toDateKey(new Date(now.getFullYear(), now.getMonth(), 1));
      to = ui.toDateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    } else {
      from = state.statsCustomFrom || ui.toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13));
      to = state.statsCustomTo || ui.toDateKey(now);
    }
    state.stats = await api.getStats(from, to);
  }

  function findScheduleItemById(id) {
    const fromWeek = (state.weekSchedule?.days || []).flatMap((d) => d.classes || []);
    const fromToday = (state.todaySchedule?.days || []).flatMap((d) => d.classes || []);
    return fromWeek.find((c) => c.id === id) || fromToday.find((c) => c.id === id) || null;
  }

  function render() {
    const app = getAppEl();
    if (!state.user) {
      app.innerHTML = renderAuthScreen();
      bindAuthEvents();
      return;
    }

    const unreadCount = state.notifications.filter((n) => !n.isRead).length;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    app.innerHTML = `
      <div class="app-shell">
        <header class="top-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <a href="#today" class="header-brand" data-nav="today">
              <img src="/icon.svg" alt="StudyPlanner" />
              <span>StudyPlanner</span>
            </a>
          </div>

          <div class="header-actions">
            <button type="button" class="icon-btn" id="btn-quick-theme" title="Переключить тему" aria-label="Переключить тему">
              ${isDark ? icon('sun') : icon('moon')}
            </button>

            <div class="notif-wrapper">
              <button type="button" class="icon-btn" id="btn-notif-toggle" title="Уведомления" aria-label="Уведомления">
                ${icon('bell')}
                <span class="notif-badge" id="sp-notif-badge" style="display:${unreadCount > 0 ? 'grid' : 'none'}">${unreadCount > 9 ? '9+' : unreadCount}</span>
              </button>
              ${state.notifOpen ? renderNotifDropdown() : ''}
            </div>

            <button type="button" class="user-pill" data-nav="settings" title="Профиль и настройки">
              <span class="user-avatar">${esc((state.user.name || 'С')[0].toUpperCase())}</span>
              <span class="user-name-label">${esc(state.user.name)}</span>
            </button>
          </div>
        </header>

        <div class="app-body">
          <aside class="sidebar">
            <nav class="nav-list" aria-label="Основная навигация">
              ${renderNavItem('today', 'Главная', 'home')}
              ${renderNavItem('schedule', 'Расписание', 'calendar')}
              ${renderNavItem('tasks', 'Задания', 'tasks')}
              ${renderNavItem('subjects', 'Предметы', 'book')}
              ${renderNavItem('stats', 'Статистика', 'chart')}
              ${renderNavItem('settings', 'Настройки', 'settings')}
            </nav>

            <div class="sidebar-focus-card">
              <div class="focus-timer-title">Фокус-таймер</div>
              <div class="focus-timer-clock" id="sp-pomo-clock">${formatMinutesClock(state.pomodoro.seconds)}</div>
              <div class="focus-timer-actions">
                <button type="button" class="btn btn-primary btn-sm" style="flex:1" id="sp-pomo-toggle">
                  ${state.pomodoro.running ? 'Пауза' : 'Старт'}
                </button>
                <button type="button" class="btn btn-secondary btn-sm" id="sp-pomo-reset">Сброс</button>
              </div>
            </div>
          </aside>

          <main class="main-content">
            <div class="content-container" id="sp-page-content">
              ${renderCurrentPage()}
            </div>
          </main>
        </div>

        <button type="button" class="fab-btn" id="sp-fab-add" aria-label="Создать">${icon('plus')}</button>

        <nav class="bottom-nav" aria-label="Мобильная навигация">
          ${renderBottomNavItem('today', 'Главная', 'home')}
          ${renderBottomNavItem('schedule', 'Расписание', 'calendar')}
          ${renderBottomNavItem('tasks', 'Задания', 'tasks')}
          ${renderBottomNavItem('stats', 'Статистика', 'chart')}
        </nav>
      </div>
    `;

    bindShellEvents();
    bindPageEvents();
  }

  function renderNavItem(route, label, iconName) {
    return `
      <button type="button" class="nav-item ${state.route === route ? 'active' : ''}" data-nav="${route}">
        ${icon(iconName)}
        <span>${esc(label)}</span>
      </button>
    `;
  }

  function renderBottomNavItem(route, label, iconName) {
    return `
      <button type="button" class="bottom-nav-item ${state.route === route ? 'active' : ''}" data-nav="${route}">
        <span class="bottom-nav-pill">${icon(iconName)}</span>
        <span>${esc(label)}</span>
      </button>
    `;
  }

  function renderNotifDropdown() {
    const items = state.notifications.slice(0, 12);
    return `
      <div class="notif-dropdown" id="sp-notif-dropdown">
        <div class="notif-header">
          <span>Уведомления</span>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-notif-read">Прочитать все</button>
        </div>
        <div class="notif-list">
          ${items.length === 0
            ? '<div style="padding:22px;text-align:center;color:var(--muted);font-size:13px;">Пока нет новых напоминаний</div>'
            : items.map((n) => `
              <div class="notif-item ${n.isRead ? '' : 'unread'}">
                <div style="font-weight:700;margin-bottom:2px;">${esc(n.title)}</div>
                <div style="color:var(--muted);font-size:12px;">${esc(n.body)}</div>
              </div>
            `).join('')}
        </div>
      </div>
    `;
  }

  /* ==================== AUTH SCREEN ==================== */
  function renderAuthScreen() {
    const isReg = state.authMode === 'register';
    return `
      <div class="auth-page">
        <div class="auth-shell">
          <div class="auth-hero">
            <div class="auth-brand">
              <div class="auth-brand-icon">
                <img src="/icon.svg" alt="StudyPlanner" width="28" height="28" style="border-radius:7px;" />
              </div>
              <span>StudyPlanner</span>
            </div>

            <div class="auth-hero-copy">
              <h1>Учёба под контролем без стресса и спешки</h1>
              <p>Единое пространство для расписания пар, учебных дедлайнов, умных напоминаний и личной статистики продуктивности.</p>
            </div>

            <div class="auth-feature-pills">
              <span class="auth-feature-pill">Расписание по чётным/нечётным</span>
              <span class="auth-feature-pill">Умные напоминания</span>
              <span class="auth-feature-pill">Аналитика прогресса</span>
              <span class="auth-feature-pill">Тёмная и светлая тема</span>
            </div>
          </div>

          <div class="auth-card">
            <div class="auth-tabs">
              <button type="button" class="auth-tab ${!isReg ? 'active' : ''}" id="tab-login">Вход</button>
              <button type="button" class="auth-tab ${isReg ? 'active' : ''}" id="tab-register">Регистрация</button>
            </div>

            <h2 class="auth-title">${isReg ? 'Создать аккаунт' : 'Добро пожаловать!'}</h2>
            <p class="auth-subtitle">${isReg ? 'Заполните данные, чтобы начать планировать учёбу' : 'Войдите, чтобы открыть своё расписание и задачи'}</p>

            <form id="auth-form" novalidate>
              ${isReg ? `
                <div class="form-group">
                  <label class="form-label" for="auth-name">Имя</label>
                  <input class="form-input" id="auth-name" name="name" type="text" placeholder="Например, Алексей" required />
                  <div class="form-error" data-err="name"></div>
                </div>
              ` : ''}

              <div class="form-group">
                <label class="form-label" for="auth-email">E-mail</label>
                <input class="form-input" id="auth-email" name="email" type="email" placeholder="student@mail.ru" required />
                <div class="form-error" data-err="email"></div>
              </div>

              <div class="form-group">
                <label class="form-label" for="auth-password">Пароль</label>
                <div class="input-wrap">
                  <input class="form-input" id="auth-password" name="password" type="password" placeholder="${isReg ? 'Минимум 8 символов' : 'Введите пароль'}" required style="padding-right:44px;" />
                  <button type="button" class="pass-toggle" id="btn-toggle-pass" aria-label="Показать пароль">${icon('eye')}</button>
                </div>
                <div class="form-error" data-err="password"></div>
              </div>

              <div id="auth-general-err" class="form-error" style="margin-bottom:12px;"></div>

              <button type="submit" class="btn btn-primary btn-lg btn-block" id="auth-submit">
                ${isReg ? 'Зарегистрироваться' : 'Войти'}
              </button>
            </form>

            ${!isReg ? `
              <div style="text-align:center;margin-top:12px;">
                <button type="button" class="btn btn-ghost btn-sm" id="btn-forgot-pass" style="color:var(--muted);">Забыли пароль?</button>
              </div>
            ` : ''}

            <div class="auth-divider">или попробуйте сразу</div>

            <button type="button" class="btn btn-secondary btn-block" id="btn-demo-login">
              Демо-вход с готовым расписанием
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function bindAuthEvents() {
    document.getElementById('tab-login').onclick = () => { state.authMode = 'login'; render(); };
    document.getElementById('tab-register').onclick = () => { state.authMode = 'register'; render(); };

    const passInput = document.getElementById('auth-password');
    document.getElementById('btn-toggle-pass').onclick = () => {
      passInput.type = passInput.type === 'password' ? 'text' : 'password';
    };

    const forgotBtn = document.getElementById('btn-forgot-pass');
    if (forgotBtn) {
      forgotBtn.onclick = () => {
        ui.openModal({
          title: 'Восстановление доступа',
          bodyHtml: `
            <p style="margin-top:0;color:var(--text-secondary);">Для локальной версии StudyPlanner вы можете:</p>
            <ul style="padding-left:18px;color:var(--text-secondary);line-height:1.7;">
              <li>Воспользоваться кнопкой <b>«Демо-вход»</b> для мгновенного доступа к готовому профилю;</li>
              <li>Зарегистрировать новый аккаунт на другой e-mail;</li>
              <li>Сменить пароль внутри приложения в разделе <b>Настройки</b>.</li>
            </ul>
          `,
          footerHtml: '<button type="button" class="btn btn-primary" id="fp-ok">Понятно</button>',
          onMount: ({ close }) => {
            document.getElementById('fp-ok').onclick = close;
          },
        });
      };
    }

    document.getElementById('btn-demo-login').onclick = async () => {
      try {
        const res = await api.loginDemo();
        api.setToken(res.token);
        state.user = res.user;
        state.settings = res.settings;
        ui.applyTheme(state.settings.theme);
        await loadAllData();
        startSse();
        render();
        ui.toast('Добро пожаловать в демо-профиль!', 'success');
      } catch (err) {
        ui.toast(err.message, 'error');
      }
    };

    document.getElementById('auth-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.target;
      form.querySelectorAll('.form-error').forEach((el) => (el.textContent = ''));
      form.querySelectorAll('.form-input').forEach((el) => el.classList.remove('is-error'));

      const payload = {
        email: form.email.value,
        password: form.password.value,
      };
      if (state.authMode === 'register') {
        payload.name = form.name.value;
      }

      const submitBtn = document.getElementById('auth-submit');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Подождите...';

      try {
        const res = state.authMode === 'register' ? await api.register(payload) : await api.login(payload);
        api.setToken(res.token);
        state.user = res.user;
        state.settings = res.settings;
        ui.applyTheme(state.settings.theme);
        await loadAllData();
        startSse();
        render();
        ui.toast(state.authMode === 'register' ? 'Аккаунт успешно создан!' : 'С возвращением!', 'success');
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = state.authMode === 'register' ? 'Зарегистрироваться' : 'Войти';
        if (err.field) {
          const errEl = form.querySelector(`[data-err="${err.field}"]`);
          const inpEl = form.querySelector(`[name="${err.field}"]`);
          if (errEl) errEl.textContent = err.message;
          if (inpEl) inpEl.classList.add('is-error');
        } else {
          document.getElementById('auth-general-err').textContent = err.message;
        }
      }
    };
  }

  /* ==================== PAGE ROUTER ==================== */
  function renderCurrentPage() {
    switch (state.route) {
      case 'today': return renderTodayPage();
      case 'schedule': return renderSchedulePage();
      case 'tasks': return renderTasksPage();
      case 'subjects': return renderSubjectsPage();
      case 'stats': return renderStatsPage();
      case 'settings': return renderSettingsPage();
      default: return renderTodayPage();
    }
  }

  /* ==================== 1. TODAY PAGE ==================== */
  function renderTodayPage() {
    const now = new Date();
    const hour = now.getHours();
    const greeting = hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
    const todayKey = ui.toDateKey(now);
    const formattedDate = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });

    const todayWeek = state.todaySchedule || state.weekSchedule;
    const todayDayObj = todayWeek?.days?.find((d) => d.date === todayKey);
    const parityLabel = (todayWeek?.weekParity || todayDayObj?.weekParity) === 'even_week'
      ? 'Чётная неделя'
      : 'Нечётная неделя';

    const weekDaysSet = new Set((todayWeek?.days || []).map((d) => d.date));
    const weekTasks = state.tasks.filter((t) => weekDaysSet.has(ui.toDateKey(t.deadline)));
    const weekDone = weekTasks.filter((t) => t.status === 'done').length;
    const weekTotal = weekTasks.length;
    const weekPct = weekTotal > 0 ? Math.round((weekDone / weekTotal) * 100) : 0;

    const todayClasses = todayDayObj?.classes || [];
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const activeTasks = state.tasks
      .filter((t) => t.status !== 'done')
      .sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
    const todayOrUrgentTasks = activeTasks.slice(0, 6);

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">${esc(greeting)}, ${esc(state.user.name.split(' ')[0])}!</h1>
          <p class="page-subtitle" style="text-transform:capitalize;">${esc(formattedDate)} · <span style="color:var(--primary);font-weight:600;">${parityLabel}</span></p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-secondary" id="btn-today-add-class">${icon('calendar')} + Занятие</button>
          <button type="button" class="btn btn-primary" id="btn-today-add-task">${icon('plus')} Новое задание</button>
        </div>
      </div>

      <div class="hero-progress-card">
        <div>
          <div style="font-size:13px;font-weight:600;color:var(--muted);">Выполнено за текущую неделю</div>
          <div style="display:flex;align-items:baseline;gap:12px;margin-top:4px;">
            <span class="hero-stat-value">${weekDone} из ${weekTotal}</span>
            <span class="badge badge-low">${weekPct}% выполнено</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${weekPct}%"></div>
          </div>
        </div>
        <div class="kpi-strip">
          <div class="kpi-mini">
            <div class="kpi-mini-num" style="color:var(--primary);">${todayClasses.length}</div>
            <div class="kpi-mini-label">Пар сегодня</div>
          </div>
          <div class="kpi-mini">
            <div class="kpi-mini-num" style="color:var(--warning);">${activeTasks.length}</div>
            <div class="kpi-mini-label">Активных</div>
          </div>
          <div class="kpi-mini">
            <div class="kpi-mini-num" style="color:var(--danger);">${activeTasks.filter((t) => t.status === 'overdue').length}</div>
            <div class="kpi-mini-label">Просрочено</div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <section class="card">
          <div class="card-title">
            <span>Ближайшие занятия</span>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="schedule">Все расписание →</button>
          </div>
          ${todayClasses.length === 0
            ? `<div class="empty-state" style="padding:24px;">
                <div class="empty-title">Сегодня занятий нет</div>
                <div class="empty-text">Добавьте пары или переключитесь на расписание всей недели.</div>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-empty-add-class">Добавить занятие</button>
              </div>`
            : `<div style="display:flex;flex-direction:column;gap:10px;">
                ${todayClasses.map((c) => {
                  const [sh, sm] = c.startTime.split(':').map(Number);
                  const [eh, em] = c.endTime.split(':').map(Number);
                  const isLive = nowMin >= sh * 60 + sm && nowMin <= eh * 60 + em;
                  return `
                    <div class="schedule-item-card ${isLive ? 'is-live' : ''}" data-edit-sched="${c.id}" style="cursor:pointer;">
                      <div class="sched-time-col">
                        <div class="sched-time-start">${esc(c.startTime)}</div>
                        <div class="sched-time-end">${esc(c.endTime)}</div>
                      </div>
                      <div class="sched-info-col" style="--subject-color:${esc(c.subject?.color || '#3B5BDB')}">
                        <div class="sched-subject-name">
                          ${esc(c.subject?.title || 'Предмет')}
                          ${isLive ? '<span class="badge badge-low" style="margin-left:6px;">Сейчас</span>' : ''}
                        </div>
                        <div class="sched-sub">${esc(c.room || 'Без аудитории')}${c.subject?.teacher ? ' · ' + esc(c.subject.teacher) : ''}</div>
                      </div>
                      <span class="badge badge-category">${c.durationMin} мин</span>
                    </div>
                  `;
                }).join('')}
              </div>`
          }
        </section>

        <section class="card">
          <div class="card-title">
            <span>Ближайшие задания</span>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="tasks">Все задания →</button>
          </div>
          ${todayOrUrgentTasks.length === 0
            ? `<div class="empty-state" style="padding:24px;">
                <div class="empty-title">Все задания выполнены!</div>
                <div class="empty-text">Нажмите «+ Новое задание», чтобы запланировать следующее.</div>
                <button type="button" class="btn btn-primary btn-sm" id="btn-empty-add-task">Создать задание</button>
              </div>`
            : `<div class="task-list">${todayOrUrgentTasks.map(renderTaskCard).join('')}</div>`
          }
        </section>
      </div>
    `;
  }

  /* ==================== 2. SCHEDULE PAGE ==================== */
  function renderSchedulePage() {
    const days = state.weekSchedule?.days || [];
    const todayKey = ui.toDateKey(new Date());
    const selectedDay = days.find((d) => d.date === state.selectedDate) || days[0];
    const parityText = state.weekSchedule?.weekParity === 'even_week' ? 'Чётная неделя' : 'Нечётная неделя';

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Расписание</h1>
          <p class="page-subtitle">${esc(state.weekSchedule?.weekStart || '')} — ${esc(state.weekSchedule?.weekEnd || '')} · <b>${parityText}</b></p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-week-prev">← Пред.</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-week-today">Сегодня</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-week-next">След. →</button>
          <button type="button" class="btn btn-primary" id="btn-sched-add">${icon('plus')} Занятие</button>
        </div>
      </div>

      <!-- Mobile / Day View -->
      <div class="sched-mobile-wrap">
        <div class="day-strip">
          ${days.map((d, idx) => {
            const dt = new Date(d.date + 'T00:00:00');
            const active = selectedDay && d.date === selectedDay.date;
            return `
              <button type="button" class="day-pill ${d.date === todayKey ? 'is-today' : ''} ${active ? 'active' : ''}" data-pick-day="${d.date}">
                <span class="day-pill-name">${ui.DAY_NAMES_SHORT[idx]}</span>
                <span class="day-pill-num">${dt.getDate()}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${selectedDay ? `
          <div class="card" style="margin-bottom:18px;">
            <div class="card-title">
              <span>${ui.DAY_NAMES_FULL[(selectedDay.dayOfWeek || 1) - 1]} (${selectedDay.date})</span>
              <span class="badge badge-category">${selectedDay.classes.length} зан.</span>
            </div>
            ${selectedDay.classes.length === 0
              ? '<div style="color:var(--muted);font-size:13.5px;padding:10px 0;">На этот день занятий не запланировано.</div>'
              : `<div style="display:flex;flex-direction:column;gap:10px;">
                  ${selectedDay.classes.map((c) => `
                    <div class="schedule-item-card">
                      <div class="sched-time-col">
                        <div class="sched-time-start">${esc(c.startTime)}</div>
                        <div class="sched-time-end">${esc(c.endTime)}</div>
                      </div>
                      <div class="sched-info-col" style="--subject-color:${esc(c.subject?.color || '#3B5BDB')}">
                        <div class="sched-subject-name">${esc(c.subject?.title || 'Предмет')}</div>
                        <div class="sched-sub">${esc(c.room || 'Аудитория не указана')} · ${esc(REPEAT_LABELS[c.repeatType] || '')}</div>
                      </div>
                      <div class="task-actions">
                        <button type="button" class="task-mini-btn" data-edit-sched="${c.id}" title="Редактировать">${icon('edit')}</button>
                        <button type="button" class="task-mini-btn delete" data-del-sched="${c.id}" title="Удалить">${icon('trash')}</button>
                      </div>
                    </div>
                  `).join('')}
                </div>`
            }
            ${selectedDay.tasks?.length ? `
              <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);">
                <div style="font-size:13px;font-weight:700;color:var(--muted);margin-bottom:8px;">Дедлайны в этот день:</div>
                <div class="task-list">${selectedDay.tasks.map(renderTaskCard).join('')}</div>
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>

      <!-- Desktop Weekly Grid -->
      <div class="card sched-desktop-wrap">
        <div class="card-title">
          <span>Сетка на неделю</span>
          <span style="font-size:12.5px;color:var(--muted);font-weight:500;">Нажмите на занятие, чтобы изменить, или на «+» в колонке дня</span>
        </div>
        <div class="week-grid">
          ${days.map((d, idx) => {
            const dt = new Date(d.date + 'T00:00:00');
            return `
              <div class="week-col">
                <div class="week-col-header ${d.date === todayKey ? 'is-today' : ''}">
                  <span>${ui.DAY_NAMES_SHORT[idx]} ${dt.getDate()}</span>
                  <button type="button" class="task-mini-btn" style="width:24px;height:24px;color:inherit;" data-add-sched-dow="${d.dayOfWeek}" title="Добавить пару в ${ui.DAY_NAMES_SHORT[idx]}">+</button>
                </div>
                <div class="week-col-body">
                  ${d.classes.length === 0
                    ? '<div style="font-size:12px;color:var(--muted);text-align:center;margin-top:20px;">Нет пар</div>'
                    : d.classes.map((c) => `
                        <div class="week-class-block" style="--subject-color:${esc(c.subject?.color || '#3B5BDB')}" data-edit-sched="${c.id}">
                          <div class="week-class-time">${esc(c.startTime)}–${esc(c.endTime)}</div>
                          <div class="week-class-title">${esc(c.subject?.title || 'Предмет')}</div>
                          <div class="week-class-room">${esc(c.room || '—')}</div>
                        </div>
                      `).join('')
                  }
                  ${d.tasks?.map((t) => `
                    <div style="margin-top:4px;padding:6px 8px;border-radius:8px;background:var(--bg-subtle);border-left:3px solid ${esc(t.subject?.color || '#E03131')};font-size:11.5px;cursor:pointer;" data-edit-task="${t.id}">
                      <b>Дедлайн:</b> ${esc(t.title)}
                    </div>
                  `).join('') || ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  /* ==================== 3. TASKS PAGE ==================== */
  function getFilteredTasks() {
    const { status, subjectId, categoryId, search } = state.taskFilter;
    return state.tasks.filter((t) => {
      if (status === 'active' && t.status === 'done') return false;
      if (status === 'done' && t.status !== 'done') return false;
      if (status === 'overdue' && t.status !== 'overdue') return false;
      if (subjectId !== 'all' && t.subjectId !== subjectId) return false;
      if (categoryId !== 'all' && t.categoryId !== categoryId) return false;
      if (search) {
        const q = search.toLowerCase();
        const hit = t.title.toLowerCase().includes(q) || (t.description && t.description.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }

  function renderTaskCard(t) {
    const isDone = t.status === 'done';
    const isOverdue = t.status === 'overdue';
    const prioClass = t.priority === 'high' ? 'badge-high' : t.priority === 'low' ? 'badge-low' : 'badge-medium';
    const prioText = PRIORITY_LABELS[t.priority] || 'Средний';
    const remCount = (t.reminders || []).filter((r) => !r.isSent).length;

    return `
      <div class="task-card ${isDone ? 'is-done' : ''}" style="--subject-color:${esc(t.subject?.color || '#3B5BDB')}">
        <div class="task-color-bar"></div>
        <button type="button" class="task-check ${isDone ? 'checked' : ''}" data-toggle-task="${t.id}" aria-label="Отметить выполнение">
          ${isDone ? icon('check') : ''}
        </button>
        <div class="task-body" data-edit-task="${t.id}">
          <div class="task-top">
            <h4 class="task-title">${esc(t.title)}</h4>
            <div style="display:flex;gap:6px;flex-shrink:0;">
              ${isOverdue ? '<span class="badge badge-overdue">Просрочено</span>' : ''}
              <span class="badge ${prioClass}">${prioText}</span>
            </div>
          </div>
          <div class="task-meta">
            <span>${icon('clock')} ${esc(ui.formatDeadline(t.deadline))}</span>
            <span>·</span>
            <span style="display:inline-flex;align-items:center;gap:5px;">
              <span class="task-subject-dot" style="background:${esc(t.subject?.color || '#3B5BDB')}"></span>
              ${esc(t.subject?.title || 'Предмет')}
            </span>
            ${t.category ? `<span class="badge badge-category">${esc(t.category.name)}</span>` : ''}
            ${remCount > 0 ? `<span title="Активных напоминаний: ${remCount}">🔔 ${remCount}</span>` : ''}
          </div>
        </div>
        <div class="task-actions">
          <button type="button" class="task-mini-btn" data-edit-task="${t.id}" title="Редактировать">${icon('edit')}</button>
          <button type="button" class="task-mini-btn delete" data-del-task="${t.id}" title="Удалить">${icon('trash')}</button>
        </div>
      </div>
    `;
  }

  function renderTasksListHtml(filtered) {
    if (filtered.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-icon">${icon('tasks')}</div>
          <div class="empty-title">Заданий по выбранным фильтрам нет</div>
          <div class="empty-text">Нажмите «+ Новое задание», чтобы добавить первое!</div>
          <button type="button" class="btn btn-primary" id="btn-tasks-empty-add">Добавить задание</button>
        </div>
      `;
    }
    return `<div class="task-list task-grid">${filtered.map(renderTaskCard).join('')}</div>`;
  }

  function renderTasksPage() {
    const filtered = getFilteredTasks();
    const { status, subjectId, categoryId, search } = state.taskFilter;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Учебные задания</h1>
          <p class="page-subtitle">Всего: ${state.tasks.length} · Активных: ${state.tasks.filter((t) => t.status !== 'done').length}</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-primary" id="btn-tasks-add">${icon('plus')} Новое задание</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="chips-row">
          <button type="button" class="chip ${status === 'all' ? 'active' : ''}" data-status-chip="all">Все</button>
          <button type="button" class="chip ${status === 'active' ? 'active' : ''}" data-status-chip="active">Активные</button>
          <button type="button" class="chip ${status === 'done' ? 'active' : ''}" data-status-chip="done">Готово</button>
          <button type="button" class="chip ${status === 'overdue' ? 'active' : ''}" data-status-chip="overdue">Просрочено</button>
        </div>
      </div>

      <div class="form-row form-row-2" style="margin-bottom:18px;">
        <input type="search" class="form-input" id="task-search-input" placeholder="Поиск по названию или описанию..." value="${esc(search)}" />
        <div class="form-row form-row-2" style="gap:10px;">
          <select class="form-select" id="task-subject-filter">
            <option value="all">Все предметы</option>
            ${state.subjects.map((s) => `<option value="${esc(s.id)}" ${subjectId === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
          </select>
          <select class="form-select" id="task-category-filter">
            <option value="all">Все категории</option>
            ${state.categories.map((c) => `<option value="${esc(c.id)}" ${categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div id="tasks-list-container">
        ${renderTasksListHtml(filtered)}
      </div>
    `;
  }

  /* ==================== 4. SUBJECTS & CATEGORIES PAGE ==================== */
  function renderSubjectsPage() {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Предметы и категории</h1>
          <p class="page-subtitle">Цветовая маркировка помогает ориентироваться в расписании и задачах</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-secondary" id="btn-cat-add">${icon('plus')} Категория</button>
          <button type="button" class="btn btn-primary" id="btn-subj-add">${icon('plus')} Предмет</button>
        </div>
      </div>

      <h3 style="margin:0 0 12px;font-size:16px;">Учебные предметы (${state.subjects.length})</h3>
      ${state.subjects.length === 0
        ? `<div class="empty-state" style="margin-bottom:24px;">
            <div class="empty-icon">${icon('book')}</div>
            <div class="empty-title">Предметов пока нет</div>
            <div class="empty-text">Добавьте дисциплины, чтобы создавать расписание и задания.</div>
            <button type="button" class="btn btn-primary" id="btn-subj-empty-add">Добавить предмет</button>
          </div>`
        : `<div class="grid-3" style="margin-bottom:28px;">
            ${state.subjects.map((s) => {
              const activeCnt = state.tasks.filter((t) => t.subjectId === s.id && t.status !== 'done').length;
              return `
                <div class="subject-card" style="--subject-color:${esc(s.color)}">
                  <div class="subject-card-top"></div>
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-top:4px;">
                    <div>
                      <div style="font-weight:700;font-size:16px;">${esc(s.title)}</div>
                      <div style="color:var(--muted);font-size:13px;margin-top:2px;">${esc(s.teacher || 'Преподаватель не указан')}</div>
                    </div>
                    <div class="task-actions">
                      <button type="button" class="task-mini-btn" data-edit-subj="${s.id}" title="Изменить">${icon('edit')}</button>
                      <button type="button" class="task-mini-btn delete" data-del-subj="${s.id}" title="Удалить">${icon('trash')}</button>
                    </div>
                  </div>
                  <div style="margin-top:14px;display:flex;gap:8px;">
                    <span class="badge badge-category">Активных заданий: ${activeCnt}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>`
      }

      <h3 style="margin:0 0 12px;font-size:16px;">Категории заданий (${state.categories.length})</h3>
      <div class="card">
        <div style="display:flex;flex-wrap:wrap;gap:10px;">
          ${state.categories.map((c) => `
            <div style="display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border-radius:999px;background:var(--bg-subtle);border:1px solid var(--border);">
              <span class="task-subject-dot" style="background:${esc(c.color)};width:10px;height:10px;"></span>
              <span style="font-weight:600;font-size:13.5px;">${esc(c.name)}</span>
              <button type="button" class="task-mini-btn" style="width:24px;height:24px;" data-edit-cat="${c.id}" title="Изменить">${icon('edit')}</button>
              <button type="button" class="task-mini-btn delete" style="width:24px;height:24px;" data-del-cat="${c.id}" title="Удалить">${icon('close')}</button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  /* ==================== 5. STATISTICS PAGE ==================== */
  function renderStatsPage() {
    const st = state.stats || {
      periodFrom: '',
      periodTo: '',
      totalTasks: 0,
      completedTasks: 0,
      overdueTasks: 0,
      inProgressTasks: 0,
      completionRate: 0,
      completedByDay: [],
      bySubject: [],
    };

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Статистика</h1>
          <p class="page-subtitle">Период: ${esc(st.periodFrom)} — ${esc(st.periodTo)}</p>
        </div>
        <div class="chips-row">
          <button type="button" class="chip ${state.statsPeriod === 'week' ? 'active' : ''}" data-stats-period="week">Неделя</button>
          <button type="button" class="chip ${state.statsPeriod === 'month' ? 'active' : ''}" data-stats-period="month">Месяц</button>
          <button type="button" class="chip ${state.statsPeriod === 'custom' ? 'active' : ''}" data-stats-period="custom">Свой период</button>
        </div>
      </div>

      ${state.statsPeriod === 'custom' ? `
        <div class="card" style="margin-bottom:16px;">
          <div class="form-row form-row-2" style="align-items:end;">
            <div>
              <label class="form-label">С даты</label>
              <input type="date" class="form-input" id="stats-from" value="${esc(state.statsCustomFrom || st.periodFrom)}" />
            </div>
            <div style="display:flex;gap:10px;align-items:end;">
              <div style="flex:1;">
                <label class="form-label">По дату</label>
                <input type="date" class="form-input" id="stats-to" value="${esc(state.statsCustomTo || st.periodTo)}" />
              </div>
              <button type="button" class="btn btn-primary" id="btn-stats-apply">Показать</button>
            </div>
          </div>
        </div>
      ` : ''}

      <div class="stats-kpi-grid">
        <div class="stat-box">
          <div class="stat-box-num" style="color:var(--primary);">${st.totalTasks}</div>
          <div class="stat-box-label">Всего заданий</div>
        </div>
        <div class="stat-box">
          <div class="stat-box-num" style="color:var(--success);">${st.completedTasks}</div>
          <div class="stat-box-label">Выполнено</div>
        </div>
        <div class="stat-box">
          <div class="stat-box-num" style="color:var(--warning);">${st.inProgressTasks}</div>
          <div class="stat-box-label">В работе</div>
        </div>
        <div class="stat-box">
          <div class="stat-box-num" style="color:var(--danger);">${st.overdueTasks}</div>
          <div class="stat-box-label">Просрочено</div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <div class="card-title"><span>Выполнено по дням</span></div>
          ${charts.renderCompletedBarChart(st.completedByDay)}
        </div>
        <div class="card">
          <div class="card-title"><span>Общая продуктивность</span></div>
          ${charts.renderProductivityRing(st.completionRate)}
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>Прогресс по предметам</span></div>
        ${charts.renderSubjectBreakdown(st.bySubject)}
      </div>
    `;
  }

  /* ==================== 6. SETTINGS PAGE ==================== */
  function renderSettingsPage() {
    const s = state.settings;
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Настройки</h1>
          <p class="page-subtitle">Персональный профиль, фон, оформление и уведомления</p>
        </div>
        <button type="button" class="btn btn-danger-soft" id="btn-logout">Выйти из аккаунта</button>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-title"><span>Профиль пользователя</span></div>
          <form id="form-profile">
            <div class="form-group">
              <label class="form-label">E-mail</label>
              <input class="form-input" type="email" value="${esc(state.user.email)}" disabled style="opacity:0.75;" />
            </div>
            <div class="form-group">
              <label class="form-label">Отображаемое имя</label>
              <input class="form-input" name="name" type="text" value="${esc(state.user.name)}" required />
            </div>
            <button type="submit" class="btn btn-primary">Сохранить профиль</button>
          </form>

          <hr style="border:none;border-top:1px solid var(--border);margin:20px 0;" />

          <div class="card-title"><span>Смена пароля</span></div>
          <form id="form-password">
            <div class="form-group">
              <label class="form-label">Текущий пароль</label>
              <input class="form-input" name="oldPassword" type="password" required />
            </div>
            <div class="form-group">
              <label class="form-label">Новый пароль (мин. 8 символов)</label>
              <input class="form-input" name="newPassword" type="password" minlength="8" required />
            </div>
            <button type="submit" class="btn btn-secondary">Обновить пароль</button>
          </form>
        </div>

        <div class="card">
          <div class="card-title"><span>Оформление и фон</span></div>
          <form id="form-settings">
            <div class="form-group">
              <label class="form-label">Тема оформления</label>
              <div class="segmented" id="theme-segmented">
                <button type="button" class="seg-btn ${s.theme === 'light' ? 'active-primary' : ''}" data-theme-pick="light">Светлая</button>
                <button type="button" class="seg-btn ${s.theme === 'dark' ? 'active-primary' : ''}" data-theme-pick="dark">Тёмная</button>
                <button type="button" class="seg-btn ${s.theme === 'system' ? 'active-primary' : ''}" data-theme-pick="system">Система</button>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Фон приложения</label>
              <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;">
                ${WALLPAPERS.map((wp) => `
                  <button type="button" class="seg-btn ${state.wallpaper === wp.id ? 'active-primary' : ''}" data-wp-pick="${wp.id}">${esc(wp.label)}</button>
                `).join('')}
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Напоминать по умолчанию до срока</label>
              <select class="form-select" name="defaultRemindMin">
                ${[
                  [15, 'За 15 минут'],
                  [30, 'За 30 минут'],
                  [60, 'За 1 час'],
                  [180, 'За 3 часа'],
                  [1440, 'За 1 день'],
                ].map(([val, label]) => `<option value="${val}" ${Number(s.defaultRemindMin) === val ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
            </div>

            <div class="form-group" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:10px;background:var(--bg-subtle);">
              <div>
                <div style="font-weight:600;font-size:14px;">Уведомления включены</div>
                <div style="font-size:12px;color:var(--muted);">Показывать напоминания о дедлайнах</div>
              </div>
              <input type="checkbox" name="notifyEnabled" ${s.notifyEnabled ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--primary);" />
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:10px;">
              <button type="submit" class="btn btn-primary">Сохранить настройки</button>
              <button type="button" class="btn btn-secondary" id="btn-enable-browser-push">Разрешить push в браузере</button>
            </div>
          </form>

          <hr style="border:none;border-top:1px solid var(--border);margin:20px 0;" />
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="font-weight:700;font-size:14px;">Предметы и категории</div>
              <div style="font-size:12.5px;color:var(--muted);">Управление дисциплинами и тегами</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-nav="subjects">Открыть →</button>
          </div>
        </div>
      </div>
    `;
  }

  /* ==================== MODALS ==================== */
  function renderSubjectPickerBlock(selectedSubjectId, createInlineByDefault) {
    return `
      <div class="form-group" id="inline-subj-block">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <label class="form-label" style="margin:0;">Предмет</label>
          ${state.subjects.length > 0 ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-toggle-new-subj" style="min-height:28px;padding:0 8px;font-size:12px;">${createInlineByDefault ? 'Выбрать из списка' : '+ Новый предмет'}</button>` : ''}
        </div>
        <div id="subj-select-wrap" style="display:${createInlineByDefault ? 'none' : 'block'};">
          <select class="form-select" name="subjectId">
            ${state.subjects.map((s) => `<option value="${esc(s.id)}" ${selectedSubjectId === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
          </select>
        </div>
        <div id="subj-new-wrap" style="display:${createInlineByDefault ? 'block' : 'none'};padding:10px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);">
          <input class="form-input" name="newSubjectTitle" placeholder="Название нового предмета (например, Математика)" style="margin-bottom:8px;" />
          <div class="color-swatches" id="inline-subj-swatches">
            ${COLOR_PRESETS.map((c, idx) => `<button type="button" class="color-swatch ${idx === 0 ? 'active' : ''}" style="background:${c};width:24px;height:24px;" data-inline-color="${c}"></button>`).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function wireInlineSubjectPicker(initialCreating) {
    let creatingNew = initialCreating;
    let inlineColor = COLOR_PRESETS[0];
    const toggleBtn = document.getElementById('btn-toggle-new-subj');
    const selectWrap = document.getElementById('subj-select-wrap');
    const newWrap = document.getElementById('subj-new-wrap');

    if (toggleBtn) {
      toggleBtn.onclick = () => {
        creatingNew = !creatingNew;
        selectWrap.style.display = creatingNew ? 'none' : 'block';
        newWrap.style.display = creatingNew ? 'block' : 'none';
        toggleBtn.textContent = creatingNew ? 'Выбрать из списка' : '+ Новый предмет';
      };
    }

    document.querySelectorAll('#inline-subj-swatches [data-inline-color]').forEach((btn) => {
      btn.onclick = () => {
        inlineColor = btn.dataset.inlineColor;
        document.querySelectorAll('#inline-subj-swatches [data-inline-color]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      };
    });

    return {
      async resolveSubjectId(form) {
        if (!creatingNew && form.subjectId && form.subjectId.value) {
          return form.subjectId.value;
        }
        const title = String(form.newSubjectTitle?.value || '').trim();
        if (!title) {
          throw new Error('Укажите название предмета');
        }
        const created = await api.createSubject({ title, color: inlineColor });
        return created.id;
      },
    };
  }

  function openTaskModal(existing = null) {
    let selectedPriority = existing ? existing.priority : 'medium';
    const isEdit = Boolean(existing);
    const noSubjects = state.subjects.length === 0;

    ui.openModal({
      title: isEdit ? 'Редактирование задания' : 'Новое задание',
      bodyHtml: `
        <form id="modal-task-form" novalidate>
          <div class="form-group">
            <label class="form-label">Название задания</label>
            <input class="form-input" name="title" value="${esc(existing?.title || '')}" placeholder="Например, Лабораторная №4" required />
            <div class="form-error" data-err="title"></div>
          </div>

          <div class="form-row form-row-2">
            ${renderSubjectPickerBlock(existing?.subjectId, noSubjects)}
            <div class="form-group">
              <label class="form-label">Категория</label>
              <select class="form-select" name="categoryId">
                <option value="">Без категории</option>
                ${state.categories.map((c) => `<option value="${esc(c.id)}" ${existing?.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Срок выполнения</label>
            <input class="form-input" name="deadline" type="datetime-local" value="${ui.toDatetimeLocalValue(existing?.deadline)}" required />
            <div class="form-error" data-err="deadline"></div>
          </div>

          <div class="form-group">
            <label class="form-label">Приоритет</label>
            <div class="segmented" id="task-prio-seg">
              <button type="button" class="seg-btn ${selectedPriority === 'low' ? 'active-low' : ''}" data-prio="low">Низкий</button>
              <button type="button" class="seg-btn ${selectedPriority === 'medium' ? 'active-medium' : ''}" data-prio="medium">Средний</button>
              <button type="button" class="seg-btn ${selectedPriority === 'high' ? 'active-high' : ''}" data-prio="high">Высокий</button>
            </div>
          </div>

          ${!isEdit ? `
            <div class="form-group">
              <label class="form-label">Напоминание</label>
              <select class="form-select" name="remindPreset">
                <option value="default">По умолчанию (за ${state.settings.defaultRemindMin || 60} мин)</option>
                <option value="15">За 15 минут</option>
                <option value="60">За 1 час</option>
                <option value="180">За 3 часа</option>
                <option value="1440">За 1 день</option>
                <option value="none">Без напоминания</option>
              </select>
            </div>
          ` : `
            <div class="form-group">
              <label class="form-label">Напоминания задания</label>
              <div id="edit-task-reminders" style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px;">
                ${(existing.reminders || []).map((r) => `
                  <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:var(--bg-subtle);border-radius:8px;font-size:12.5px;">
                    <span>🔔 ${esc(ui.formatDeadline(r.remindAt))} (${r.channel === 'email' ? 'E-mail' : 'Push'})${r.isSent ? ' · отправлено' : ''}</span>
                    <button type="button" class="task-mini-btn delete" data-del-rem="${r.id}">${icon('close')}</button>
                  </div>
                `).join('') || '<span style="font-size:12.5px;color:var(--muted);">Напоминаний нет</span>'}
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-add-rem-now">+ Добавить напоминание по умолчанию</button>
            </div>
          `}

          <div class="form-group">
            <label class="form-label">Описание</label>
            <textarea class="form-textarea" name="description" placeholder="Подробности, ссылки, страницы учебника...">${esc(existing?.description || '')}</textarea>
          </div>
          <div id="modal-task-err" class="form-error"></div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="mt-cancel">Отмена</button>
        <button type="button" class="btn btn-primary" id="mt-save">Сохранить</button>
      `,
      onMount: ({ close }) => {
        const subjectPicker = wireInlineSubjectPicker(noSubjects);
        document.getElementById('mt-cancel').onclick = close;
        document.querySelectorAll('#task-prio-seg [data-prio]').forEach((btn) => {
          btn.onclick = () => {
            selectedPriority = btn.dataset.prio;
            document.querySelectorAll('#task-prio-seg [data-prio]').forEach((b) => {
              b.className = 'seg-btn';
            });
            btn.classList.add(`active-${selectedPriority}`);
          };
        });

        if (isEdit) {
          document.querySelectorAll('[data-del-rem]').forEach((btn) => {
            btn.onclick = async () => {
              try {
                await api.deleteReminder(btn.dataset.delRem);
                btn.parentElement.remove();
                await loadAllData();
                ui.toast('Напоминание удалено', 'info');
              } catch (err) {
                ui.toast(err.message, 'error');
              }
            };
          });
          const addRemBtn = document.getElementById('btn-add-rem-now');
          if (addRemBtn) {
            addRemBtn.onclick = async () => {
              try {
                await api.addReminder(existing.id, {});
                await loadAllData();
                close();
                openTaskModal(state.tasks.find((t) => t.id === existing.id));
                ui.toast('Напоминание добавлено', 'success');
              } catch (err) {
                ui.toast(err.message, 'error');
              }
            };
          }
        }

        async function handleTaskSave() {
          const f = document.getElementById('modal-task-form');
          const errBox = document.getElementById('modal-task-err');
          errBox.textContent = '';

          try {
            const title = String(f.title.value || '').trim();
            if (!title) throw new Error('Введите название задания');
            if (!f.deadline.value) throw new Error('Укажите дату и время срока выполнения');
            const dlDate = new Date(f.deadline.value);
            if (Number.isNaN(dlDate.getTime())) throw new Error('Некорректный формат срока выполнения');

            const deadlineIso = dlDate.toISOString();
            const subjectId = await subjectPicker.resolveSubjectId(f);

            const body = {
              title,
              subjectId,
              categoryId: f.categoryId.value || null,
              deadline: deadlineIso,
              priority: selectedPriority,
              description: f.description.value,
            };

            if (!isEdit && f.remindPreset) {
              const preset = f.remindPreset.value;
              if (preset === 'none') {
                body.createDefaultReminder = false;
                body.remindAt = null;
              } else if (preset !== 'default') {
                const mins = Number(preset);
                body.remindAt = new Date(dlDate.getTime() - mins * 60000).toISOString();
              }
            }

            if (isEdit) await api.updateTask(existing.id, body);
            else await api.createTask(body);
            await loadAllData();
            close();
            render();
            ui.toast(isEdit ? 'Задание обновлено' : 'Задание создано!', 'success');
          } catch (err) {
            errBox.textContent = err.message;
            errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            ui.toast(err.message, 'error');
          }
        }

        document.getElementById('mt-save').onclick = handleTaskSave;
        document.getElementById('modal-task-form').onsubmit = (e) => {
          e.preventDefault();
          handleTaskSave();
        };
      },
    });
  }

  function openScheduleModal(existing = null, presetDow = null) {
    const isEdit = Boolean(existing);
    const noSubjects = state.subjects.length === 0;
    const defaultDow = existing?.dayOfWeek || presetDow || (() => {
      const d = new Date(state.selectedDate + 'T00:00:00').getDay();
      return d === 0 ? 7 : d;
    })();

    ui.openModal({
      title: isEdit ? 'Редактировать занятие' : 'Добавить занятие в расписание',
      bodyHtml: `
        <form id="modal-sched-form" novalidate>
          ${renderSubjectPickerBlock(existing?.subjectId, noSubjects)}

          <div class="form-row form-row-2">
            <div class="form-group">
              <label class="form-label">День недели</label>
              <select class="form-select" name="dayOfWeek">
                ${ui.DAY_NAMES_FULL.map((name, idx) => `<option value="${idx + 1}" ${defaultDow === idx + 1 ? 'selected' : ''}>${name}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Повторение</label>
              <select class="form-select" name="repeatType">
                <option value="weekly" ${existing?.repeatType === 'weekly' ? 'selected' : ''}>Каждую неделю</option>
                <option value="even_week" ${existing?.repeatType === 'even_week' ? 'selected' : ''}>По чётным неделям</option>
                <option value="odd_week" ${existing?.repeatType === 'odd_week' ? 'selected' : ''}>По нечётным неделям</option>
              </select>
            </div>
          </div>

          <div class="form-row form-row-2">
            <div class="form-group">
              <label class="form-label">Начало</label>
              <input class="form-input" name="startTime" type="time" value="${esc(existing?.startTime || '09:00')}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Окончание</label>
              <input class="form-input" name="endTime" type="time" value="${esc(existing?.endTime || '10:30')}" required />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Аудитория / место</label>
            <input class="form-input" name="room" value="${esc(existing?.room || '')}" placeholder="Например, ауд. 214 или Онлайн" />
          </div>
          <div id="modal-sched-err" class="form-error"></div>
        </form>
      `,
      footerHtml: `
        ${isEdit ? '<button type="button" class="btn btn-danger-soft" id="ms-delete" style="margin-right:auto;">Удалить</button>' : '<button type="button" class="btn btn-secondary" id="ms-save-more" title="Сохранить и сразу добавить следующее">+ Ещё</button>'}
        <button type="button" class="btn btn-secondary" id="ms-cancel">Отмена</button>
        <button type="button" class="btn btn-primary" id="ms-save">Сохранить</button>
      `,
      onMount: ({ close }) => {
        const subjectPicker = wireInlineSubjectPicker(noSubjects);
        document.getElementById('ms-cancel').onclick = close;

        if (isEdit) {
          document.getElementById('ms-delete').onclick = async () => {
            const ok = await ui.confirmModal({
              title: 'Удалить занятие?',
              text: 'Занятие будет удалено из расписания.',
            });
            if (!ok) return;
            try {
              await api.deleteScheduleItem(existing.id);
              await loadAllData();
              close();
              render();
              ui.toast('Занятие удалено', 'info');
            } catch (err) {
              ui.toast(err.message, 'error');
            }
          };
        }

        async function handleScheduleSave(addAnother = false) {
          const f = document.getElementById('modal-sched-form');
          const errBox = document.getElementById('modal-sched-err');
          errBox.textContent = '';

          try {
            const subjectId = await subjectPicker.resolveSubjectId(f);
            const startTime = String(f.startTime.value || '').slice(0, 5);
            const endTime = String(f.endTime.value || '').slice(0, 5);
            if (!startTime || !endTime) {
              throw new Error('Укажите время начала и окончания занятия');
            }

            const body = {
              subjectId,
              dayOfWeek: Number(f.dayOfWeek.value),
              repeatType: f.repeatType.value,
              startTime,
              endTime,
              room: f.room.value,
            };

            if (isEdit) await api.updateScheduleItem(existing.id, body);
            else await api.addScheduleItem(body);

            await loadAllData();
            close();
            render();
            ui.toast(isEdit ? 'Занятие обновлено' : 'Занятие добавлено в расписание!', 'success');
            if (addAnother && !isEdit) {
              openScheduleModal(null, body.dayOfWeek);
            }
          } catch (err) {
            errBox.textContent = err.message;
            errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            ui.toast(err.message, 'error');
          }
        }

        document.getElementById('ms-save').onclick = () => handleScheduleSave(false);
        const moreBtn = document.getElementById('ms-save-more');
        if (moreBtn) moreBtn.onclick = () => handleScheduleSave(true);

        document.getElementById('modal-sched-form').onsubmit = (e) => {
          e.preventDefault();
          handleScheduleSave(false);
        };
      },
    });
  }

  function openSubjectModal(existing = null) {
    let color = existing?.color || COLOR_PRESETS[0];
    const isEdit = Boolean(existing);

    ui.openModal({
      title: isEdit ? 'Редактировать предмет' : 'Новый предмет',
      bodyHtml: `
        <form id="modal-subj-form" novalidate>
          <div class="form-group">
            <label class="form-label">Название предмета</label>
            <input class="form-input" name="title" value="${esc(existing?.title || '')}" placeholder="Например, Математика" required />
          </div>
          <div class="form-group">
            <label class="form-label">Преподаватель</label>
            <input class="form-input" name="teacher" value="${esc(existing?.teacher || '')}" placeholder="ФИО преподавателя (необязательно)" />
          </div>
          <div class="form-group">
            <label class="form-label">Цвет предмета</label>
            <div class="color-swatches" id="subj-swatches">
              ${COLOR_PRESETS.map((c) => `<button type="button" class="color-swatch ${c === color ? 'active' : ''}" style="background:${c}" data-color="${c}"></button>`).join('')}
            </div>
          </div>
          <div id="modal-subj-err" class="form-error"></div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="msub-cancel">Отмена</button>
        <button type="button" class="btn btn-primary" id="msub-save">Сохранить</button>
      `,
      onMount: ({ close }) => {
        document.getElementById('msub-cancel').onclick = close;
        document.querySelectorAll('#subj-swatches [data-color]').forEach((btn) => {
          btn.onclick = () => {
            color = btn.dataset.color;
            document.querySelectorAll('#subj-swatches [data-color]').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
          };
        });

        async function saveSubj() {
          const f = document.getElementById('modal-subj-form');
          const errBox = document.getElementById('modal-subj-err');
          errBox.textContent = '';
          try {
            if (!String(f.title.value || '').trim()) throw new Error('Введите название предмета');
            if (isEdit) await api.updateSubject(existing.id, { title: f.title.value, teacher: f.teacher.value, color });
            else await api.createSubject({ title: f.title.value, teacher: f.teacher.value, color });
            await loadAllData();
            close();
            render();
            ui.toast(isEdit ? 'Предмет обновлён' : 'Предмет добавлен!', 'success');
          } catch (err) {
            errBox.textContent = err.message;
            ui.toast(err.message, 'error');
          }
        }

        document.getElementById('msub-save').onclick = saveSubj;
        document.getElementById('modal-subj-form').onsubmit = (e) => {
          e.preventDefault();
          saveSubj();
        };
      },
    });
  }

  function openCategoryModal(existing = null) {
    let color = existing?.color || COLOR_PRESETS[2];
    const isEdit = Boolean(existing);

    ui.openModal({
      title: isEdit ? 'Редактировать категорию' : 'Новая категория',
      bodyHtml: `
        <form id="modal-cat-form" novalidate>
          <div class="form-group">
            <label class="form-label">Название категории</label>
            <input class="form-input" name="name" value="${esc(existing?.name || '')}" placeholder="Например, Курсовая" required />
          </div>
          <div class="form-group">
            <label class="form-label">Цвет метки</label>
            <div class="color-swatches" id="cat-swatches">
              ${COLOR_PRESETS.map((c) => `<button type="button" class="color-swatch ${c === color ? 'active' : ''}" style="background:${c}" data-color="${c}"></button>`).join('')}
            </div>
          </div>
          <div id="modal-cat-err" class="form-error"></div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="mcat-cancel">Отмена</button>
        <button type="button" class="btn btn-primary" id="mcat-save">Сохранить</button>
      `,
      onMount: ({ close }) => {
        document.getElementById('mcat-cancel').onclick = close;
        document.querySelectorAll('#cat-swatches [data-color]').forEach((btn) => {
          btn.onclick = () => {
            color = btn.dataset.color;
            document.querySelectorAll('#cat-swatches [data-color]').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
          };
        });

        async function saveCat() {
          const f = document.getElementById('modal-cat-form');
          const errBox = document.getElementById('modal-cat-err');
          errBox.textContent = '';
          try {
            if (!String(f.name.value || '').trim()) throw new Error('Введите название категории');
            if (isEdit) await api.updateCategory(existing.id, { name: f.name.value, color });
            else await api.createCategory({ name: f.name.value, color });
            await loadAllData();
            close();
            render();
            ui.toast(isEdit ? 'Категория обновлена' : 'Категория создана!', 'success');
          } catch (err) {
            errBox.textContent = err.message;
            ui.toast(err.message, 'error');
          }
        }

        document.getElementById('mcat-save').onclick = saveCat;
        document.getElementById('modal-cat-form').onsubmit = (e) => {
          e.preventDefault();
          saveCat();
        };
      },
    });
  }

  /* ==================== EVENT BINDINGS ==================== */
  function bindShellEvents() {
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.onclick = async (e) => {
        e.preventDefault();
        state.route = el.dataset.nav;
        state.notifOpen = false;
        if (state.route === 'stats') {
          try { await loadStats(); } catch (err) { ui.toast(err.message, 'error'); }
        }
        render();
      };
    });

    document.getElementById('btn-quick-theme').onclick = async (e) => {
      e.stopPropagation();
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'dark' ? 'light' : 'dark';
      state.settings.theme = next;
      ui.applyTheme(next);
      render();
      try {
        await api.updateSettings({ theme: next });
        api.setCache('settings', state.settings);
      } catch {
        // ignore
      }
    };

    document.getElementById('btn-notif-toggle').onclick = (e) => {
      e.stopPropagation();
      state.notifOpen = !state.notifOpen;
      render();
    };

    const readAllBtn = document.getElementById('btn-notif-read');
    if (readAllBtn) {
      readAllBtn.onclick = async (e) => {
        e.stopPropagation();
        try {
          await api.markNotificationsRead();
          state.notifications.forEach((n) => (n.isRead = true));
          render();
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    }

    document.getElementById('sp-fab-add').onclick = () => {
      if (state.route === 'schedule') openScheduleModal();
      else if (state.route === 'subjects') openSubjectModal();
      else openTaskModal();
    };

    const pomoToggle = document.getElementById('sp-pomo-toggle');
    const pomoReset = document.getElementById('sp-pomo-reset');
    if (pomoToggle) {
      pomoToggle.onclick = () => {
        if (state.pomodoro.running) {
          clearInterval(state.pomodoro.timer);
          state.pomodoro.running = false;
        } else {
          state.pomodoro.running = true;
          state.pomodoro.timer = setInterval(() => {
            if (state.pomodoro.seconds > 0) {
              state.pomodoro.seconds--;
              const clock = document.getElementById('sp-pomo-clock');
              if (clock) clock.textContent = formatMinutesClock(state.pomodoro.seconds);
            } else {
              clearInterval(state.pomodoro.timer);
              state.pomodoro.running = false;
              ui.launchConfetti();
              ui.toast('Фокус-сессия 25 минут завершена! Сделайте перерыв.', 'success', { duration: 6000 });
              render();
            }
          }, 1000);
        }
        render();
      };
    }
    if (pomoReset) {
      pomoReset.onclick = () => {
        clearInterval(state.pomodoro.timer);
        state.pomodoro.running = false;
        state.pomodoro.seconds = 25 * 60;
        render();
      };
    }
  }

  function bindTaskActionHandlers(scopeEl = document) {
    scopeEl.querySelectorAll('[data-toggle-task]').forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const id = btn.dataset.toggleTask;
        const task = state.tasks.find((t) => t.id === id);
        if (!task) return;
        const wasDone = task.status === 'done';
        try {
          if (wasDone) {
            await api.reopenTask(id);
            await loadAllData();
            render();
            ui.toast('Задание возвращено в работу', 'info');
          } else {
            await api.markTaskDone(id);
            await loadAllData();
            ui.launchConfetti();
            render();
            ui.toast(`Выполнено: ${task.title}`, 'success', {
              undoLabel: 'Отменить',
              onUndo: async () => {
                await api.reopenTask(id);
                await loadAllData();
                render();
              },
            });
          }
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    });

    scopeEl.querySelectorAll('[data-edit-task]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        const task = state.tasks.find((t) => t.id === el.dataset.editTask);
        if (task) openTaskModal(task);
      };
    });

    scopeEl.querySelectorAll('[data-del-task]').forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const id = btn.dataset.delTask;
        const ok = await ui.confirmModal({
          title: 'Удалить задание?',
          text: 'Задание и все его напоминания будут удалены безвозвратно.',
        });
        if (!ok) return;
        try {
          await api.deleteTask(id);
          await loadAllData();
          render();
          ui.toast('Задание удалено', 'info');
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    });

    const tEmpty = scopeEl.querySelector('#btn-tasks-empty-add');
    if (tEmpty) tEmpty.onclick = () => openTaskModal();
  }

  function bindPageEvents() {
    bindTaskActionHandlers(document);

    // Today actions
    const b1 = document.getElementById('btn-today-add-task');
    if (b1) b1.onclick = () => openTaskModal();
    const b2 = document.getElementById('btn-today-add-class');
    if (b2) b2.onclick = () => openScheduleModal();
    const b3 = document.getElementById('btn-empty-add-task');
    if (b3) b3.onclick = () => openTaskModal();
    const b4 = document.getElementById('btn-empty-add-class');
    if (b4) b4.onclick = () => openScheduleModal();

    // Schedule actions
    const schedAdd = document.getElementById('btn-sched-add');
    if (schedAdd) schedAdd.onclick = () => openScheduleModal();

    document.querySelectorAll('[data-add-sched-dow]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        openScheduleModal(null, Number(btn.dataset.addSchedDow));
      };
    });

    document.querySelectorAll('[data-pick-day]').forEach((btn) => {
      btn.onclick = () => {
        state.selectedDate = btn.dataset.pickDay;
        render();
      };
    });

    const shiftWeek = async (deltaDays) => {
      try {
        const base = new Date((state.weekSchedule?.weekStart || state.selectedDate) + 'T00:00:00');
        base.setDate(base.getDate() + deltaDays);
        state.selectedDate = ui.toDateKey(base);
        state.weekSchedule = await api.getWeekSchedule(state.selectedDate);
        render();
      } catch (err) {
        ui.toast(err.message, 'error');
      }
    };
    const wPrev = document.getElementById('btn-week-prev');
    if (wPrev) wPrev.onclick = () => shiftWeek(-7);
    const wNext = document.getElementById('btn-week-next');
    if (wNext) wNext.onclick = () => shiftWeek(7);
    const wToday = document.getElementById('btn-week-today');
    if (wToday) wToday.onclick = async () => {
      try {
        state.selectedDate = ui.toDateKey(new Date());
        state.weekSchedule = await api.getWeekSchedule(state.selectedDate);
        render();
      } catch (err) {
        ui.toast(err.message, 'error');
      }
    };

    document.querySelectorAll('[data-edit-sched]').forEach((el) => {
      el.onclick = () => {
        const found = findScheduleItemById(el.dataset.editSched);
        if (found) openScheduleModal(found);
      };
    });

    document.querySelectorAll('[data-del-sched]').forEach((btn) => {
      btn.onclick = async () => {
        const ok = await ui.confirmModal({
          title: 'Удалить занятие?',
          text: 'Занятие будет удалено из расписания.',
        });
        if (!ok) return;
        try {
          await api.deleteScheduleItem(btn.dataset.delSched);
          await loadAllData();
          render();
          ui.toast('Занятие удалено', 'info');
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    });

    // Tasks page filters
    const tAdd = document.getElementById('btn-tasks-add');
    if (tAdd) tAdd.onclick = () => openTaskModal();

    document.querySelectorAll('[data-status-chip]').forEach((btn) => {
      btn.onclick = () => {
        state.taskFilter.status = btn.dataset.statusChip;
        render();
      };
    });

    const searchInput = document.getElementById('task-search-input');
    if (searchInput) {
      searchInput.oninput = (e) => {
        state.taskFilter.search = e.target.value;
        const container = document.getElementById('tasks-list-container');
        if (container) {
          container.innerHTML = renderTasksListHtml(getFilteredTasks());
          bindTaskActionHandlers(container);
        }
      };
    }

    const subjFilter = document.getElementById('task-subject-filter');
    if (subjFilter) {
      subjFilter.onchange = (e) => { state.taskFilter.subjectId = e.target.value; render(); };
    }
    const catFilter = document.getElementById('task-category-filter');
    if (catFilter) {
      catFilter.onchange = (e) => { state.taskFilter.categoryId = e.target.value; render(); };
    }

    // Subjects & Categories
    const sAdd = document.getElementById('btn-subj-add');
    if (sAdd) sAdd.onclick = () => openSubjectModal();
    const sEmptyAdd = document.getElementById('btn-subj-empty-add');
    if (sEmptyAdd) sEmptyAdd.onclick = () => openSubjectModal();
    const cAdd = document.getElementById('btn-cat-add');
    if (cAdd) cAdd.onclick = () => openCategoryModal();

    document.querySelectorAll('[data-edit-subj]').forEach((btn) => {
      btn.onclick = () => {
        const s = state.subjects.find((item) => item.id === btn.dataset.editSubj);
        if (s) openSubjectModal(s);
      };
    });

    document.querySelectorAll('[data-del-subj]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.delSubj;
        try {
          await api.deleteSubject(id, false);
          await loadAllData();
          render();
          ui.toast('Предмет удалён', 'info');
        } catch (err) {
          if (err.status === 409 && err.details?.requiresConfirmation) {
            const ok = await ui.confirmModal({
              title: 'Подтвердите удаление предмета',
              text: `${err.message} Все связанные задания и занятия также будут удалены.`,
            });
            if (!ok) return;
            try {
              await api.deleteSubject(id, true);
              await loadAllData();
              render();
              ui.toast('Предмет и связанные записи удалены', 'info');
            } catch (err2) {
              ui.toast(err2.message, 'error');
            }
          } else {
            ui.toast(err.message, 'error');
          }
        }
      };
    });

    document.querySelectorAll('[data-edit-cat]').forEach((btn) => {
      btn.onclick = () => {
        const c = state.categories.find((item) => item.id === btn.dataset.editCat);
        if (c) openCategoryModal(c);
      };
    });

    document.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.onclick = async () => {
        const ok = await ui.confirmModal({
          title: 'Удалить категорию?',
          text: 'Задания останутся в списке, но у них очистится метка категории.',
        });
        if (!ok) return;
        try {
          await api.deleteCategory(btn.dataset.delCat);
          await loadAllData();
          render();
          ui.toast('Категория удалена', 'info');
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    });

    // Stats period
    document.querySelectorAll('[data-stats-period]').forEach((btn) => {
      btn.onclick = async () => {
        state.statsPeriod = btn.dataset.statsPeriod;
        try {
          await loadStats();
          render();
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    });

    const statsApply = document.getElementById('btn-stats-apply');
    if (statsApply) {
      statsApply.onclick = async () => {
        state.statsCustomFrom = document.getElementById('stats-from').value;
        state.statsCustomTo = document.getElementById('stats-to').value;
        try {
          await loadStats();
          render();
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    }

    // Settings
    const logoutBtn = document.getElementById('btn-logout');
    if (logoutBtn) {
      logoutBtn.onclick = async () => {
        try { await api.logout(); } catch { /* ignore */ }
        stopSse();
        api.setToken(null);
        api.clearCache();
        state.user = null;
        render();
      };
    }

    const profForm = document.getElementById('form-profile');
    if (profForm) {
      profForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const res = await api.updateProfile({ name: e.target.name.value });
          state.user = res.user;
          api.setCache('user', state.user);
          render();
          ui.toast('Профиль обновлён', 'success');
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    }

    const passForm = document.getElementById('form-password');
    if (passForm) {
      passForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api.changePassword({
            oldPassword: e.target.oldPassword.value,
            newPassword: e.target.newPassword.value,
          });
          e.target.reset();
          ui.toast('Пароль успешно изменён', 'success');
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    }

    let pickedTheme = state.settings.theme;
    document.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      btn.onclick = () => {
        pickedTheme = btn.dataset.themePick;
        state.settings.theme = pickedTheme;
        ui.applyTheme(pickedTheme);
        document.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.remove('active-primary'));
        btn.classList.add('active-primary');
      };
    });

    document.querySelectorAll('[data-wp-pick]').forEach((btn) => {
      btn.onclick = () => {
        state.wallpaper = ui.applyWallpaper(btn.dataset.wpPick);
        document.querySelectorAll('[data-wp-pick]').forEach((b) => b.classList.remove('active-primary'));
        btn.classList.add('active-primary');
        ui.toast('Фон обновлён!', 'info');
      };
    });

    const settingsForm = document.getElementById('form-settings');
    if (settingsForm) {
      settingsForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const updated = await api.updateSettings({
            theme: pickedTheme,
            defaultRemindMin: Number(e.target.defaultRemindMin.value),
            notifyEnabled: e.target.notifyEnabled.checked,
          });
          state.settings = updated;
          api.setCache('settings', updated);
          ui.applyTheme(updated.theme);
          ui.toast('Настройки сохранены', 'success');
        } catch (err) {
          ui.toast(err.message, 'error');
        }
      };
    }

    const pushBtn = document.getElementById('btn-enable-browser-push');
    if (pushBtn) {
      pushBtn.onclick = async () => {
        if (!('Notification' in window)) {
          ui.toast('Ваш браузер не поддерживает системные уведомления', 'error');
          return;
        }
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          ui.toast('Уведомления в браузере разрешены!', 'success');
          new Notification('StudyPlanner', { body: 'Уведомления о дедлайнах успешно включены.' });
        } else {
          ui.toast('Доступ к уведомлениям не предоставлен', 'error');
        }
      };
    }
  }

  document.addEventListener('click', () => {
    if (state.notifOpen) {
      state.notifOpen = false;
      render();
    }
  });

  bootstrap();
})(window);
