const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(rootDir, 'public', 'css', 'styles.css'), 'utf8');
const uiJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'ui.js'), 'utf8');
const chartsJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'charts.js'), 'utf8');
const appJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'app.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(rootDir, 'public', 'icon.svg'), 'utf8');
const iconDataUri = 'data:image/svg+xml;utf8,' + encodeURIComponent(iconSvg.trim());

// Replace external /icon.svg references and remove EventSource SSE dependency for file:// standalone mode
const standaloneAppJs = appJs
  .replaceAll('src="/icon.svg"', `src="${iconDataUri}"`)
  .replace(
    `    const token = api.getToken();
    if (!token || typeof EventSource === 'undefined') return;
    const es = new EventSource(\`/api/notifications/stream?token=\${encodeURIComponent(token)}\`);`,
    `    if (global.spStandalonePollTimer) clearInterval(global.spStandalonePollTimer);
    global.spStandalonePollTimer = setInterval(async () => {
      if (!api.getToken()) return;
      try {
        const beforeCount = state.notifications.length;
        const list = await api.getNotifications();
        if (list.length > beforeCount) {
          const newest = list[0];
          state.notifications = list;
          ui.toast('🔔 ' + newest.title + ' — ' + newest.body, 'info', { duration: 6000 });
          updateNotificationBadge();
        }
      } catch {}
    }, 15000);
    return;
    const token = api.getToken();
    if (!token || typeof EventSource === 'undefined') return;
    const es = new EventSource(\`/api/notifications/stream?token=\${encodeURIComponent(token)}\`);`
  );

const localApiJs = `(function (global) {
  const DB_KEY = 'studyplanner_standalone_db_v1';
  const TOKEN_KEY = 'sp_standalone_token';
  const CACHE_KEY = 'sp_standalone_cache_v1';
  const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;

  function uid() {
    if (global.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
  }

  function hashSimple(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0xdeadbeef;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ ch, 2654435761);
    }
    return (h1 >>> 0).toString(16) + ':' + (h2 >>> 0).toString(16);
  }

  function makeErr(msg, status = 400, field = null, details = null) {
    const err = new Error(msg);
    err.status = status;
    err.field = field;
    err.details = details;
    return err;
  }

  function loadDb() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        return Object.assign(
          { users: [], sessions: [], settings: [], subjects: [], categories: [], tasks: [], scheduleItems: [], reminders: [], notifications: [] },
          JSON.parse(raw)
        );
      }
    } catch {}
    return { users: [], sessions: [], settings: [], subjects: [], categories: [], tasks: [], scheduleItems: [], reminders: [], notifications: [] };
  }

  function saveDb(db) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  function toDateOnly(d) {
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return null;
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }

  function parseLocalDate(str) {
    if (!str) return new Date();
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(str)) {
      const [y, m, d] = str.split('-').map(Number);
      return new Date(y, m - 1, d, 0, 0, 0, 0);
    }
    return new Date(str);
  }

  function addDays(d, days) {
    const dt = d instanceof Date ? new Date(d) : new Date(d);
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + days, dt.getHours(), dt.getMinutes(), dt.getSeconds());
  }

  function getStartOfWeek(d) {
    const dt = d instanceof Date ? new Date(d) : new Date(d);
    const day = dt.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diff, 0, 0, 0, 0);
  }

  function getIsoWeekNumber(d) {
    const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    return Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  }

  function getWeekParity(d) {
    return getIsoWeekNumber(d) % 2 === 0 ? 'even_week' : 'odd_week';
  }

  function parseTimeMin(str) {
    const m = /^([01]?\\d|2[0-3]):([0-5]\\d)(?::[0-5]\\d)?$/.exec(String(str || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  }

  function normTime(str) {
    const mins = parseTimeMin(str);
    if (Number.isNaN(mins)) return String(str || '');
    return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  }

  function seedCategories(db, userId) {
    [
      { name: 'Домашняя работа', color: '#3B5BDB' },
      { name: 'Лабораторная', color: '#12B886' },
      { name: 'Проект', color: '#7950F2' },
      { name: 'Контрольная', color: '#F59F00' },
      { name: 'Экзамен', color: '#E03131' },
    ].forEach((c) => db.categories.push({ id: uid(), userId, name: c.name, color: c.color }));
  }

  function updateOverdue(db) {
    const now = Date.now();
    let changed = false;
    for (const t of db.tasks) {
      if (t.status !== 'done' && new Date(t.deadline).getTime() < now && t.status !== 'overdue') {
        t.status = 'overdue';
        changed = true;
      }
    }
    if (changed) saveDb(db);
  }

  function sendDueReminders(db) {
    const now = Date.now();
    let changed = false;
    for (const r of db.reminders) {
      if (r.isSent) continue;
      if (new Date(r.remindAt).getTime() > now) continue;
      const task = db.tasks.find((t) => t.id === r.taskId);
      r.isSent = true;
      changed = true;
      if (!task || task.status === 'done') continue;
      const settings = db.settings.find((s) => s.userId === task.userId);
      if (settings && settings.notifyEnabled === false) continue;
      const sub = db.subjects.find((s) => s.id === task.subjectId);
      db.notifications.unshift({
        id: uid(),
        userId: task.userId,
        taskId: task.id,
        reminderId: r.id,
        channel: r.channel,
        title: 'Напоминание: ' + task.title,
        body: (sub ? sub.title + ' · ' : '') + 'Срок: ' + new Date(task.deadline).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
        createdAt: new Date().toISOString(),
        isRead: false,
      });
    }
    if (changed) saveDb(db);
  }

  function enrichTask(db, t) {
    return {
      ...t,
      subject: db.subjects.find((s) => s.id === t.subjectId) || null,
      category: t.categoryId ? db.categories.find((c) => c.id === t.categoryId) || null : null,
      reminders: db.reminders.filter((r) => r.taskId === t.id),
    };
  }

  class LocalApiClient {
    getToken() { return localStorage.getItem(TOKEN_KEY); }
    setToken(t) { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); }
    getCache(k, fb = null) {
      try { const p = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); return k in p ? p[k] : fb; } catch { return fb; }
    }
    setCache(k, v) {
      try { const p = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); p[k] = v; localStorage.setItem(CACHE_KEY, JSON.stringify(p)); } catch {}
    }
    clearCache() { localStorage.removeItem(CACHE_KEY); }

    _auth(db) {
      const token = this.getToken();
      const s = db.sessions.find((item) => item.token === token);
      if (!s) throw makeErr('Требуется авторизация', 401);
      const u = db.users.find((item) => item.id === s.userId);
      if (!u) throw makeErr('Пользователь не найден', 401);
      return u;
    }

    async register({ email, password, name }) {
      const db = loadDb();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = String(name || '').trim();
      const rawPass = String(password || '');
      if (!EMAIL_RE.test(cleanEmail)) throw makeErr('Введите корректный адрес e-mail', 400, 'email');
      if (rawPass.length < 8) throw makeErr('Пароль должен содержать не менее 8 символов', 400, 'password');
      if (!cleanName) throw makeErr('Введите ваше имя', 400, 'name');
      if (db.users.some((u) => u.email === cleanEmail)) throw makeErr('Пользователь с таким e-mail уже зарегистрирован', 409, 'email');

      const user = { id: uid(), email: cleanEmail, passwordHash: hashSimple(rawPass), name: cleanName, createdAt: new Date().toISOString() };
      const settings = { id: uid(), userId: user.id, theme: 'system', defaultRemindMin: 60, notifyEnabled: true };
      db.users.push(user);
      db.settings.push(settings);
      seedCategories(db, user.id);
      const token = uid();
      db.sessions.push({ token, userId: user.id });
      saveDb(db);
      return { user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt }, settings, token };
    }

    async login({ email, password }) {
      const db = loadDb();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPass = String(password || '');
      if (!EMAIL_RE.test(cleanEmail)) throw makeErr('Введите корректный e-mail', 400, 'email');
      if (!rawPass) throw makeErr('Введите пароль', 400, 'password');
      const user = db.users.find((u) => u.email === cleanEmail);
      if (!user || user.passwordHash !== hashSimple(rawPass)) throw makeErr('Неверный e-mail или пароль', 401, 'email');
      const token = uid();
      db.sessions.push({ token, userId: user.id });
      saveDb(db);
      const settings = db.settings.find((s) => s.userId === user.id) || { userId: user.id, theme: 'system', defaultRemindMin: 60, notifyEnabled: true };
      return { token, user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt }, settings };
    }

    async loginDemo() {
      const db = loadDb();
      const demoEmail = 'student@studyplanner.ru';
      let user = db.users.find((u) => u.email === demoEmail);
      if (!user) {
        user = { id: uid(), email: demoEmail, passwordHash: hashSimple('StudyPass2026!'), name: 'Алексей (ИСиП 24-01)', createdAt: new Date().toISOString() };
        db.users.push(user);
        db.settings.push({ id: uid(), userId: user.id, theme: 'system', defaultRemindMin: 60, notifyEnabled: true });
        seedCategories(db, user.id);
        const cats = db.categories.filter((c) => c.userId === user.id);
        const catId = (n) => (cats.find((c) => c.name === n) || cats[0])?.id || null;
        const subjects = [
          { id: uid(), userId: user.id, title: 'Высшая математика', teacher: 'Смирнова Е.В.', color: '#3B5BDB' },
          { id: uid(), userId: user.id, title: 'Базы данных', teacher: 'Козлов А.И.', color: '#12B886' },
          { id: uid(), userId: user.id, title: 'Веб-разработка', teacher: 'Новиков Д.С.', color: '#7950F2' },
          { id: uid(), userId: user.id, title: 'История России', teacher: 'Волкова О.П.', color: '#F59F00' },
          { id: uid(), userId: user.id, title: 'Английский язык', teacher: 'Петрова М.А.', color: '#E03131' },
        ];
        db.subjects.push(...subjects);
        const now = new Date();
        const ws = getStartOfWeek(now);
        const isoT = (off, h, m = 0) => { const d = addDays(now, off); d.setHours(h, m, 0, 0); return d.toISOString(); };
        const isoW = (idx, h, m = 0) => { const d = addDays(ws, idx); d.setHours(h, m, 0, 0); return d.toISOString(); };
        [
          [0, 1, '09:00', '10:30', 'ауд. 214'], [1, 1, '11:00', '12:30', 'ауд. 305'],
          [2, 2, '10:00', '11:30', 'лаб. 402'], [4, 2, '13:00', '14:30', 'ауд. 108'],
          [0, 3, '09:00', '10:30', 'ауд. 214'], [3, 3, '13:00', '14:30', 'ауд. 115'],
          [1, 4, '11:00', '12:30', 'лаб. 305'], [2, 4, '14:00', '15:30', 'лаб. 402'],
          [3, 5, '09:30', '11:00', 'ауд. 115'], [4, 5, '12:00', '13:30', 'ауд. 108'],
          [2, 6, '10:00', '11:30', 'Онлайн'],
        ].forEach(([si, dow, st, en, rm]) => {
          db.scheduleItems.push({ id: uid(), userId: user.id, subjectId: subjects[si].id, dayOfWeek: dow, startTime: st, endTime: en, room: rm, repeatType: 'weekly' });
        });
        const t1 = { id: uid(), userId: user.id, subjectId: subjects[3].id, categoryId: catId('Проект'), title: 'Реферат по истории: реформы XIX века', description: 'Подготовить 10 страниц и список источников по ГОСТ.', deadline: isoT(0, 19, 0), priority: 'high', status: 'in_progress', completedAt: null };
        db.tasks.push(
          t1,
          { id: uid(), userId: user.id, subjectId: subjects[1].id, categoryId: catId('Лабораторная'), title: 'Лабораторная №4: Нормализация БД', description: 'ER-диаграмма и SQL до 3НФ.', deadline: isoT(1, 18, 0), priority: 'medium', status: 'new', completedAt: null },
          { id: uid(), userId: user.id, subjectId: subjects[2].id, categoryId: catId('Проект'), title: 'Сверстать адаптивную панель задач', description: 'Мобильное меню и тёмная тема.', deadline: isoT(2, 21, 0), priority: 'high', status: 'in_progress', completedAt: null },
          { id: uid(), userId: user.id, subjectId: subjects[0].id, categoryId: catId('Контрольная'), title: 'Подготовка к контрольной по интегралам', description: 'Варианты 1–6 из методички.', deadline: isoT(4, 12, 0), priority: 'high', status: 'new', completedAt: null },
          { id: uid(), userId: user.id, subjectId: subjects[4].id, categoryId: catId('Домашняя работа'), title: 'Эссе на тему Future Tech (250 слов)', description: 'Лексика Unit 5.', deadline: isoT(5, 16, 0), priority: 'low', status: 'new', completedAt: null },
          { id: uid(), userId: user.id, subjectId: subjects[0].id, categoryId: catId('Домашняя работа'), title: 'Решить задачи №12–18 (пределы)', description: '', deadline: isoW(0, 18, 0), priority: 'medium', status: 'done', completedAt: isoW(0, 15, 20) },
          { id: uid(), userId: user.id, subjectId: subjects[1].id, categoryId: catId('Лабораторная'), title: 'Лабораторная №3: Запросы JOIN', description: '', deadline: isoW(1, 20, 0), priority: 'medium', status: 'done', completedAt: isoW(1, 17, 45) },
          { id: uid(), userId: user.id, subjectId: subjects[2].id, categoryId: catId('Домашняя работа'), title: 'Настроить REST API и валидацию', description: '', deadline: isoW(2, 19, 0), priority: 'high', status: 'done', completedAt: isoW(2, 16, 10) },
          { id: uid(), userId: user.id, subjectId: subjects[4].id, categoryId: catId('Домашняя работа'), title: 'Выучить 30 терминов IT-лексики', description: '', deadline: isoW(3, 12, 0), priority: 'low', status: 'done', completedAt: isoW(3, 10, 5) }
        );
        db.reminders.push({ id: uid(), taskId: t1.id, remindAt: new Date(new Date(t1.deadline).getTime() - 3600000).toISOString(), channel: 'push', isSent: false });
      }
      const token = uid();
      db.sessions.push({ token, userId: user.id });
      saveDb(db);
      const settings = db.settings.find((s) => s.userId === user.id);
      return { token, user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt }, settings };
    }

    async logout() {
      const db = loadDb();
      const t = this.getToken();
      db.sessions = db.sessions.filter((s) => s.token !== t);
      saveDb(db);
      return { ok: true };
    }

    async me() {
      const db = loadDb();
      const u = this._auth(db);
      const settings = db.settings.find((s) => s.userId === u.id) || { userId: u.id, theme: 'system', defaultRemindMin: 60, notifyEnabled: true };
      return { user: { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt }, settings };
    }

    async updateProfile({ name }) {
      const db = loadDb();
      const u = this._auth(db);
      const clean = String(name || '').trim();
      if (!clean) throw makeErr('Имя не может быть пустым', 400, 'name');
      u.name = clean;
      saveDb(db);
      return { user: { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt } };
    }

    async changePassword({ oldPassword, newPassword }) {
      const db = loadDb();
      const u = this._auth(db);
      if (u.passwordHash !== hashSimple(String(oldPassword || ''))) throw makeErr('Неверный текущий пароль', 400, 'oldPassword');
      if (!newPassword || String(newPassword).length < 8) throw makeErr('Новый пароль должен содержать не менее 8 символов', 400, 'newPassword');
      u.passwordHash = hashSimple(String(newPassword));
      saveDb(db);
      return { ok: true };
    }

    async getSettings() {
      const db = loadDb();
      const u = this._auth(db);
      return db.settings.find((s) => s.userId === u.id);
    }

    async updateSettings(payload) {
      const db = loadDb();
      const u = this._auth(db);
      let s = db.settings.find((item) => item.userId === u.id);
      if (!s) { s = { id: uid(), userId: u.id, theme: 'system', defaultRemindMin: 60, notifyEnabled: true }; db.settings.push(s); }
      if (payload.theme !== undefined) s.theme = payload.theme;
      if (payload.defaultRemindMin !== undefined) s.defaultRemindMin = Math.max(1, Number(payload.defaultRemindMin));
      if (payload.notifyEnabled !== undefined) s.notifyEnabled = Boolean(payload.notifyEnabled);
      saveDb(db);
      return s;
    }

    async getSubjects() { const db = loadDb(); const u = this._auth(db); return db.subjects.filter((s) => s.userId === u.id); }
    async createSubject({ title, teacher, color }) {
      const db = loadDb(); const u = this._auth(db);
      const clean = String(title || '').trim();
      if (!clean) throw makeErr('Название предмета обязательно', 400, 'title');
      const s = { id: uid(), userId: u.id, title: clean, teacher: String(teacher || '').trim(), color: color || '#3B5BDB' };
      db.subjects.push(s); saveDb(db); return s;
    }
    async updateSubject(id, data) {
      const db = loadDb(); const u = this._auth(db);
      const s = db.subjects.find((item) => item.id === id && item.userId === u.id);
      if (!s) throw makeErr('Предмет не найден', 404);
      if (data.title !== undefined) { const c = String(data.title).trim(); if (!c) throw makeErr('Название обязательно', 400); s.title = c; }
      if (data.teacher !== undefined) s.teacher = String(data.teacher || '').trim();
      if (data.color !== undefined) s.color = data.color;
      saveDb(db); return s;
    }
    async deleteSubject(id, confirm = false) {
      const db = loadDb(); const u = this._auth(db);
      const idx = db.subjects.findIndex((item) => item.id === id && item.userId === u.id);
      if (idx === -1) throw makeErr('Предмет не найден', 404);
      const lt = db.tasks.filter((t) => t.userId === u.id && t.subjectId === id);
      const ls = db.scheduleItems.filter((s) => s.userId === u.id && s.subjectId === id);
      if ((lt.length > 0 || ls.length > 0) && !confirm) {
        throw makeErr('К предмету привязано заданий: ' + lt.length + ', занятий: ' + ls.length + '. Подтвердите удаление.', 409, null, { requiresConfirmation: true, taskCount: lt.length, scheduleCount: ls.length });
      }
      const rIds = new Set(lt.map((t) => t.id));
      db.reminders = db.reminders.filter((r) => !rIds.has(r.taskId));
      db.tasks = db.tasks.filter((t) => !(t.userId === u.id && t.subjectId === id));
      db.scheduleItems = db.scheduleItems.filter((s) => !(s.userId === u.id && s.subjectId === id));
      db.subjects.splice(idx, 1); saveDb(db); return { ok: true };
    }

    async getCategories() { const db = loadDb(); const u = this._auth(db); return db.categories.filter((c) => c.userId === u.id); }
    async createCategory({ name, color }) {
      const db = loadDb(); const u = this._auth(db);
      const clean = String(name || '').trim();
      if (!clean) throw makeErr('Название категории обязательно', 400);
      const c = { id: uid(), userId: u.id, name: clean, color: color || '#3B5BDB' };
      db.categories.push(c); saveDb(db); return c;
    }
    async updateCategory(id, data) {
      const db = loadDb(); const u = this._auth(db);
      const c = db.categories.find((item) => item.id === id && item.userId === u.id);
      if (!c) throw makeErr('Категория не найдена', 404);
      if (data.name !== undefined) c.name = String(data.name).trim();
      if (data.color !== undefined) c.color = data.color;
      saveDb(db); return c;
    }
    async deleteCategory(id) {
      const db = loadDb(); const u = this._auth(db);
      db.categories = db.categories.filter((c) => !(c.id === id && c.userId === u.id));
      db.tasks.forEach((t) => { if (t.userId === u.id && t.categoryId === id) t.categoryId = null; });
      saveDb(db); return { ok: true };
    }

    async getTasks() {
      const db = loadDb(); const u = this._auth(db);
      updateOverdue(db);
      return db.tasks.filter((t) => t.userId === u.id).sort((a, b) => new Date(a.deadline) - new Date(b.deadline)).map((t) => enrichTask(db, t));
    }
    async createTask(data) {
      const db = loadDb(); const u = this._auth(db);
      const title = String(data.title || '').trim();
      if (!title) throw makeErr('Название задания обязательно', 400, 'title');
      const dl = new Date(data.deadline);
      if (Number.isNaN(dl.getTime()) || dl.getTime() <= Date.now()) throw makeErr('Срок нового задания не может быть в прошлом', 400, 'deadline');
      const task = {
        id: uid(), userId: u.id, subjectId: data.subjectId, categoryId: data.categoryId || null,
        title, description: String(data.description || '').trim(), deadline: dl.toISOString(),
        priority: data.priority || 'medium', status: 'new', completedAt: null,
      };
      db.tasks.push(task);
      if (data.createDefaultReminder !== false && data.remindAt !== null) {
        const s = db.settings.find((item) => item.userId === u.id);
        const mins = s ? s.defaultRemindMin : 60;
        const rAt = data.remindAt ? new Date(data.remindAt) : new Date(dl.getTime() - mins * 60000);
        if (rAt.getTime() <= dl.getTime()) {
          db.reminders.push({ id: uid(), taskId: task.id, remindAt: rAt.toISOString(), channel: data.remindChannel || 'push', isSent: false });
        }
      }
      saveDb(db);
      return enrichTask(db, task);
    }
    async updateTask(id, data) {
      const db = loadDb(); const u = this._auth(db);
      const t = db.tasks.find((item) => item.id === id && item.userId === u.id);
      if (!t) throw makeErr('Задание не найдено', 404);
      if (data.title !== undefined) { const c = String(data.title).trim(); if (!c) throw makeErr('Название обязательно', 400); t.title = c; }
      if (data.description !== undefined) t.description = String(data.description || '').trim();
      if (data.subjectId !== undefined) t.subjectId = data.subjectId;
      if (data.categoryId !== undefined) t.categoryId = data.categoryId || null;
      if (data.priority !== undefined) t.priority = data.priority;
      if (data.deadline !== undefined) {
        const dt = new Date(data.deadline);
        if (Number.isNaN(dt.getTime())) throw makeErr('Некорректный срок', 400);
        t.deadline = dt.toISOString();
        if (dt.getTime() > Date.now() && t.status === 'overdue') t.status = 'in_progress';
      }
      saveDb(db); return enrichTask(db, t);
    }
    async deleteTask(id) {
      const db = loadDb(); const u = this._auth(db);
      db.reminders = db.reminders.filter((r) => r.taskId !== id);
      db.tasks = db.tasks.filter((t) => !(t.id === id && t.userId === u.id));
      saveDb(db); return { ok: true };
    }
    async markTaskDone(id) {
      const db = loadDb(); const u = this._auth(db);
      const t = db.tasks.find((item) => item.id === id && item.userId === u.id);
      if (!t) throw makeErr('Задание не найдено', 404);
      t.status = 'done'; t.completedAt = new Date().toISOString();
      saveDb(db); return enrichTask(db, t);
    }
    async reopenTask(id) {
      const db = loadDb(); const u = this._auth(db);
      const t = db.tasks.find((item) => item.id === id && item.userId === u.id);
      if (!t) throw makeErr('Задание не найдено', 404);
      t.completedAt = null;
      t.status = new Date(t.deadline).getTime() < Date.now() ? 'overdue' : 'in_progress';
      saveDb(db); return enrichTask(db, t);
    }
    async addReminder(taskId, data = {}) {
      const db = loadDb(); const u = this._auth(db);
      const t = db.tasks.find((item) => item.id === taskId && item.userId === u.id);
      if (!t) throw makeErr('Задание не найдено', 404);
      const s = db.settings.find((item) => item.userId === u.id);
      const mins = s ? s.defaultRemindMin : 60;
      const dlMs = new Date(t.deadline).getTime();
      const target = data.remindAt ? new Date(data.remindAt) : new Date(dlMs - mins * 60000);
      if (target.getTime() > dlMs) throw makeErr('Напоминание не может быть позже срока задания', 400);
      const rem = { id: uid(), taskId: t.id, remindAt: target.toISOString(), channel: data.channel || 'push', isSent: false };
      db.reminders.push(rem); saveDb(db); return rem;
    }
    async deleteReminder(id) {
      const db = loadDb(); this._auth(db);
      db.reminders = db.reminders.filter((r) => r.id !== id);
      saveDb(db); return { ok: true };
    }

    async getWeekSchedule(weekStartInput) {
      const db = loadDb(); const u = this._auth(db);
      const start = getStartOfWeek(weekStartInput ? parseLocalDate(weekStartInput) : new Date());
      const days = [];
      for (let i = 0; i < 7; i++) {
        const d = addDays(start, i);
        const dow = d.getDay() === 0 ? 7 : d.getDay();
        const parity = getWeekParity(d);
        const dateStr = toDateOnly(d);
        const classes = db.scheduleItems
          .filter((s) => s.userId === u.id && s.dayOfWeek === dow && (s.repeatType === 'weekly' || s.repeatType === parity))
          .sort((a, b) => parseTimeMin(a.startTime) - parseTimeMin(b.startTime))
          .map((s) => ({ ...s, durationMin: parseTimeMin(s.endTime) - parseTimeMin(s.startTime), subject: db.subjects.find((sub) => sub.id === s.subjectId) || null }));
        const tasks = db.tasks
          .filter((t) => t.userId === u.id && toDateOnly(t.deadline) === dateStr)
          .map((t) => enrichTask(db, t));
        days.push({ date: dateStr, dayOfWeek: dow, weekParity: parity, classes, tasks });
      }
      return { weekStart: toDateOnly(start), weekEnd: toDateOnly(addDays(start, 6)), weekParity: getWeekParity(start), days };
    }

    _validateSchedule(db, userId, item, ignoreId = null) {
      const s = parseTimeMin(item.startTime);
      const e = parseTimeMin(item.endTime);
      if (Number.isNaN(s) || Number.isNaN(e) || e <= s) throw makeErr('Время окончания должно быть позже времени начала', 400);
      for (const other of db.scheduleItems.filter((x) => x.userId === userId && x.id !== ignoreId)) {
        if (other.dayOfWeek !== item.dayOfWeek) continue;
        const rep = item.repeatType === 'weekly' || other.repeatType === 'weekly' || item.repeatType === other.repeatType;
        if (!rep) continue;
        const os = parseTimeMin(other.startTime);
        const oe = parseTimeMin(other.endTime);
        if (s < oe && os < e) {
          const sub = db.subjects.find((sb) => sb.id === other.subjectId);
          throw makeErr('Пересечение с занятием «' + (sub ? sub.title : 'Предмет') + '» (' + other.startTime + '–' + other.endTime + ')', 409);
        }
      }
    }

    async addScheduleItem(data) {
      const db = loadDb(); const u = this._auth(db);
      const item = { id: uid(), userId: u.id, subjectId: data.subjectId, dayOfWeek: Number(data.dayOfWeek), startTime: normTime(data.startTime), endTime: normTime(data.endTime), room: String(data.room || '').trim(), repeatType: data.repeatType || 'weekly' };
      this._validateSchedule(db, u.id, item);
      db.scheduleItems.push(item); saveDb(db); return item;
    }
    async updateScheduleItem(id, data) {
      const db = loadDb(); const u = this._auth(db);
      const item = db.scheduleItems.find((x) => x.id === id && x.userId === u.id);
      if (!item) throw makeErr('Занятие не найдено', 404);
      Object.assign(item, { subjectId: data.subjectId ?? item.subjectId, dayOfWeek: Number(data.dayOfWeek ?? item.dayOfWeek), startTime: normTime(data.startTime ?? item.startTime), endTime: normTime(data.endTime ?? item.endTime), room: String(data.room ?? item.room).trim(), repeatType: data.repeatType ?? item.repeatType });
      this._validateSchedule(db, u.id, item, id);
      saveDb(db); return item;
    }
    async deleteScheduleItem(id) {
      const db = loadDb(); const u = this._auth(db);
      db.scheduleItems = db.scheduleItems.filter((x) => !(x.id === id && x.userId === u.id));
      saveDb(db); return { ok: true };
    }

    async getStats(fromInput, toInput) {
      const db = loadDb(); const u = this._auth(db);
      updateOverdue(db);
      const fromDate = fromInput ? parseLocalDate(fromInput) : getStartOfWeek(new Date());
      fromDate.setHours(0, 0, 0, 0);
      const toDate = toInput ? parseLocalDate(toInput) : addDays(fromDate, 6);
      toDate.setHours(23, 59, 59, 999);
      const tasks = db.tasks.filter((t) => {
        if (t.userId !== u.id) return false;
        const dl = new Date(t.deadline).getTime();
        return dl >= fromDate.getTime() && dl <= toDate.getTime();
      });
      const totalTasks = tasks.length;
      const completedTasks = tasks.filter((t) => t.status === 'done').length;
      const overdueTasks = tasks.filter((t) => t.status === 'overdue').length;
      const inProgressTasks = tasks.filter((t) => t.status === 'new' || t.status === 'in_progress').length;
      const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      const dayMap = new Map();
      const daysDiff = Math.min(31, Math.max(1, Math.round((toDate - fromDate) / 86400000) + 1));
      for (let i = 0; i < daysDiff; i++) dayMap.set(toDateOnly(addDays(fromDate, i)), 0);
      db.tasks.filter((t) => t.userId === u.id && t.status === 'done' && t.completedAt).forEach((t) => {
        const k = toDateOnly(t.completedAt);
        if (dayMap.has(k)) dayMap.set(k, dayMap.get(k) + 1);
      });
      const completedByDay = Array.from(dayMap.entries()).map(([date, count]) => ({ date, count }));
      const bySubject = db.subjects.filter((s) => s.userId === u.id).map((s) => {
        const st = tasks.filter((t) => t.subjectId === s.id);
        const comp = st.filter((t) => t.status === 'done').length;
        return { subjectId: s.id, title: s.title, color: s.color, total: st.length, completed: comp, active: st.length - comp, rate: st.length > 0 ? Math.round((comp / st.length) * 100) : 0 };
      });
      return { periodFrom: toDateOnly(fromDate), periodTo: toDateOnly(toDate), totalTasks, completedTasks, overdueTasks, inProgressTasks, completionRate, completedByDay, bySubject };
    }

    async getNotifications() {
      const db = loadDb(); const u = this._auth(db);
      sendDueReminders(db);
      return db.notifications.filter((n) => n.userId === u.id);
    }

    async markNotificationsRead() {
      const db = loadDb(); const u = this._auth(db);
      db.notifications.forEach((n) => { if (n.userId === u.id) n.isRead = true; });
      saveDb(db); return { ok: true };
    }
  }

  global.spApi = new LocalApiClient();
})(window);`;

const standaloneHtml = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#3B5BDB" />
  <title>StudyPlanner — Планировщик учёбы</title>
  <link rel="icon" type="image/svg+xml" href="${iconDataUri}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
${css}
  </style>
</head>
<body>
  <div id="app"></div>
  <div id="toast-container" class="toast-container" aria-live="polite"></div>
  <div id="modal-root"></div>
  <canvas id="confetti-canvas" class="confetti-canvas" aria-hidden="true"></canvas>

  <script>
${localApiJs}
  </script>
  <script>
${uiJs}
  </script>
  <script>
${chartsJs}
  </script>
  <script>
${standaloneAppJs}
  </script>
</body>
</html>
`;

const desktopOut = path.resolve(rootDir, '..', 'StudyPlanner.html');
const repoOut = path.join(rootDir, 'StudyPlanner.html');

fs.writeFileSync(desktopOut, standaloneHtml, 'utf8');
fs.writeFileSync(repoOut, standaloneHtml, 'utf8');

console.log('Standalone StudyPlanner.html written to:');
console.log(' - ' + desktopOut);
console.log(' - ' + repoOut);
