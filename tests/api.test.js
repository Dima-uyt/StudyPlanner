const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStudyPlannerApp } = require('../server');

describe('StudyPlanner REST API & Services', () => {
  let tmpDir;
  let dbPath;
  let app;
  let baseUrl;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-test-'));
    dbPath = path.join(tmpDir, 'test.db.json');
    app = createStudyPlannerApp({ dbPath });
    await new Promise((resolve) => {
      app.server.listen(0, '127.0.0.1', () => {
        const addr = app.server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    app.scheduler.stop();
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function api(method, urlPath, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  let userToken;
  let subjectId;
  let categoryId;
  let taskId;

  test('1. Регистрация, валидация пароля и вход в аккаунт', async () => {
    // Короткий пароль отклоняется
    const badPass = await api('POST', '/api/auth/register', {
      email: 'ivan@edu.ru',
      password: '123',
      name: 'Иван',
    });
    assert.equal(badPass.status, 400);

    // Успешная регистрация
    const reg = await api('POST', '/api/auth/register', {
      email: 'ivan@edu.ru',
      password: 'Password123',
      name: 'Иван Петров',
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.email, 'ivan@edu.ru');
    assert.equal(reg.data.user.passwordHash, undefined);

    // Дублирующий email отклоняется
    const dup = await api('POST', '/api/auth/register', {
      email: 'ivan@edu.ru',
      password: 'Password123',
      name: 'Дубль',
    });
    assert.equal(dup.status, 409);

    // Вход
    const login = await api('POST', '/api/auth/login', {
      email: 'ivan@edu.ru',
      password: 'Password123',
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);
    userToken = login.data.token;
  });

  test('2. Управление предметами, категориями и защита изоляции данных', async () => {
    const subj = await api('POST', '/api/subjects', {
      title: 'Алгоритмы и структуры данных',
      teacher: 'Сидоров И.А.',
      color: '#3B5BDB',
    }, userToken);
    assert.equal(subj.status, 201);
    subjectId = subj.data.id;

    const cats = await api('GET', '/api/categories', undefined, userToken);
    assert.equal(cats.status, 200);
    assert.ok(cats.data.length >= 5);
    categoryId = cats.data[0].id;

    // Неавторизованный доступ запрещён
    const unauth = await api('GET', '/api/subjects');
    assert.equal(unauth.status, 401);
  });

  test('3. Создание, редактирование, выполнение и удаление задания', async () => {
    // Срок в прошлом отклоняется
    const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
    const pastRes = await api('POST', '/api/tasks', {
      title: 'Просроченное при создании',
      subjectId,
      deadline: pastIso,
    }, userToken);
    assert.equal(pastRes.status, 400);

    // Успешное создание
    const futureIso = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    const created = await api('POST', '/api/tasks', {
      title: 'Лабораторная работа №1',
      subjectId,
      categoryId,
      deadline: futureIso,
      priority: 'high',
      description: 'Реализовать сортировку слиянием',
    }, userToken);
    assert.equal(created.status, 201);
    assert.equal(created.data.status, 'new');
    assert.equal(created.data.reminders.length, 1);
    taskId = created.data.id;

    // Редактирование
    const updated = await api('PUT', `/api/tasks/${taskId}`, {
      title: 'Лабораторная работа №1 (обновл.)',
      priority: 'medium',
    }, userToken);
    assert.equal(updated.status, 200);
    assert.equal(updated.data.title, 'Лабораторная работа №1 (обновл.)');

    // Отметка о выполнении и возврат в работу
    const done = await api('POST', `/api/tasks/${taskId}/done`, {}, userToken);
    assert.equal(done.status, 200);
    assert.equal(done.data.status, 'done');
    assert.ok(done.data.completedAt);

    const reopened = await api('POST', `/api/tasks/${taskId}/reopen`, {}, userToken);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.data.status, 'in_progress');
    assert.equal(reopened.data.completedAt, null);

    // Повторно отмечаем выполненным для статистики
    await api('POST', `/api/tasks/${taskId}/done`, {}, userToken);
  });

  test('4. Расписание занятий: валидация времени и пересечений', async () => {
    // Некорректное время (конец <= начало)
    const badTime = await api('POST', '/api/schedule', {
      subjectId,
      dayOfWeek: 1,
      startTime: '11:00',
      endTime: '10:30',
      room: 'ауд. 101',
      repeatType: 'weekly',
    }, userToken);
    assert.equal(badTime.status, 400);

    // Успешное добавление
    const item1 = await api('POST', '/api/schedule', {
      subjectId,
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '10:30',
      room: 'ауд. 214',
      repeatType: 'weekly',
    }, userToken);
    assert.equal(item1.status, 201);

    // Пересечение по времени отклоняется
    const overlap = await api('POST', '/api/schedule', {
      subjectId,
      dayOfWeek: 1,
      startTime: '10:00',
      endTime: '11:30',
      room: 'ауд. 215',
      repeatType: 'weekly',
    }, userToken);
    assert.equal(overlap.status, 409);

    const week = await api('GET', '/api/schedule', undefined, userToken);
    assert.equal(week.status, 200);
    assert.equal(week.data.days.length, 7);
    assert.equal(week.data.days[0].classes.length, 1);
  });

  test('5. Напоминания и статистика продуктивности', async () => {
    // Создаём активное задание с напоминанием в прошлом (но до дедлайна)
    const futureDl = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
    const t2 = await api('POST', '/api/tasks', {
      title: 'Подготовка к коллоквиуму',
      subjectId,
      deadline: futureDl,
      priority: 'high',
      remindAt: new Date(Date.now() - 1000).toISOString(),
    }, userToken);
    assert.equal(t2.status, 201);

    // Напоминание позже дедлайна запрещено
    const badRem = await api('POST', `/api/tasks/${t2.data.id}/reminders`, {
      remindAt: new Date(Date.now() + 10 * 3600 * 1000).toISOString(),
    }, userToken);
    assert.equal(badRem.status, 400);

    // Запрашиваем уведомления — срабатывает sendDueReminders
    const notifs = await api('GET', '/api/notifications', undefined, userToken);
    assert.equal(notifs.status, 200);
    assert.ok(notifs.data.length >= 1);

    // Статистика
    const stats = await api('GET', '/api/stats', undefined, userToken);
    assert.equal(stats.status, 200);
    assert.equal(stats.data.totalTasks, 2);
    assert.equal(stats.data.completedTasks, 1);
    assert.equal(stats.data.completionRate, 50);

    // Удаление задания
    const del = await api('DELETE', `/api/tasks/${t2.data.id}`, undefined, userToken);
    assert.equal(del.status, 200);
  });

  test('6. Сохранение данных после перезапуска и повторного входа', async () => {
    const secondInstance = createStudyPlannerApp({ dbPath });
    const login2 = secondInstance.services.authService.login({
      email: 'ivan@edu.ru',
      password: 'Password123',
    });
    const tasks = secondInstance.services.taskService.getTasks(login2.user.id);
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].title, 'Лабораторная работа №1 (обновл.)');
  });

  test('7. Удаление предмета с привязанными записями требует подтверждения', async () => {
    const needConfirm = await api('DELETE', `/api/subjects/${subjectId}`, undefined, userToken);
    assert.equal(needConfirm.status, 409);
    assert.equal(needConfirm.data.details.requiresConfirmation, true);

    const confirmed = await api('DELETE', `/api/subjects/${subjectId}?confirm=true`, undefined, userToken);
    assert.equal(confirmed.status, 200);
  });
});
