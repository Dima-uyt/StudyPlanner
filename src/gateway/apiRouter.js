const { AppError } = require('../models/entities');

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new AppError('Слишком большой размер запроса', 413));
        req.destroy();
        return;
      }
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new AppError('Некорректный формат JSON', 400));
      }
    });
    req.on('error', () => reject(new AppError('Ошибка чтения запроса', 400)));
  });
}

function sendJson(res, statusCode, payload) {
  const json = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(json);
}

function extractToken(req, urlObj) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const queryToken = urlObj.searchParams.get('token');
  if (queryToken) return queryToken.trim();
  return null;
}

function createApiRouter(services, scheduler) {
  const {
    authService,
    subjectService,
    taskService,
    scheduleService,
    reminderService,
    statisticsService,
  } = services;

  return async function handleApi(req, res, urlObj) {
    const method = req.method.toUpperCase();
    const pathname = urlObj.pathname;

    try {
      // Health check
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
      }

      // Public auth routes
      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody(req);
        const result = authService.register(body);
        return sendJson(res, 201, result);
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const result = authService.login(body);
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && pathname === '/api/auth/demo') {
        const result = authService.loginDemo();
        return sendJson(res, 200, result);
      }

      // Authenticated routes
      const token = extractToken(req, urlObj);
      const user = authService.getCurrentUser(token);

      if (method === 'POST' && pathname === '/api/auth/logout') {
        authService.logout(token);
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        return sendJson(res, 200, {
          user,
          settings: authService.getSettings(user.id),
        });
      }

      if (method === 'PUT' && pathname === '/api/auth/profile') {
        const body = await readJsonBody(req);
        const updated = authService.updateProfile(user.id, body);
        return sendJson(res, 200, { user: updated });
      }

      if (method === 'POST' && pathname === '/api/auth/change-password') {
        const body = await readJsonBody(req);
        authService.changePassword(user.id, body);
        return sendJson(res, 200, { ok: true });
      }

      // Settings
      if (pathname === '/api/settings') {
        if (method === 'GET') {
          return sendJson(res, 200, authService.getSettings(user.id));
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, authService.updateSettings(user.id, body));
        }
      }

      // Subjects
      if (pathname === '/api/subjects') {
        if (method === 'GET') {
          return sendJson(res, 200, subjectService.getSubjects(user.id));
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 201, subjectService.createSubject(user.id, body));
        }
      }

      const subjectMatch = /^\/api\/subjects\/([^/]+)$/.exec(pathname);
      if (subjectMatch) {
        const id = decodeURIComponent(subjectMatch[1]);
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, subjectService.updateSubject(user.id, id, body));
        }
        if (method === 'DELETE') {
          const confirm = urlObj.searchParams.get('confirm') === 'true';
          subjectService.deleteSubject(user.id, id, confirm);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Categories
      if (pathname === '/api/categories') {
        if (method === 'GET') {
          return sendJson(res, 200, subjectService.getCategories(user.id));
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 201, subjectService.createCategory(user.id, body));
        }
      }

      const catMatch = /^\/api\/categories\/([^/]+)$/.exec(pathname);
      if (catMatch) {
        const id = decodeURIComponent(catMatch[1]);
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, subjectService.updateCategory(user.id, id, body));
        }
        if (method === 'DELETE') {
          subjectService.deleteCategory(user.id, id);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Tasks
      if (pathname === '/api/tasks') {
        if (method === 'GET') {
          const filter = {
            status: urlObj.searchParams.get('status') || undefined,
            subjectId: urlObj.searchParams.get('subjectId') || undefined,
            categoryId: urlObj.searchParams.get('categoryId') || undefined,
            priority: urlObj.searchParams.get('priority') || undefined,
            from: urlObj.searchParams.get('from') || undefined,
            to: urlObj.searchParams.get('to') || undefined,
            search: urlObj.searchParams.get('search') || undefined,
          };
          return sendJson(res, 200, taskService.getTasks(user.id, filter));
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 201, taskService.createTask(user.id, body));
        }
      }

      const taskActionMatch = /^\/api\/tasks\/([^/]+)\/(done|reopen|reminders)$/.exec(pathname);
      if (taskActionMatch) {
        const id = decodeURIComponent(taskActionMatch[1]);
        const action = taskActionMatch[2];
        if (action === 'done' && method === 'POST') {
          return sendJson(res, 200, taskService.markDone(user.id, id));
        }
        if (action === 'reopen' && method === 'POST') {
          return sendJson(res, 200, taskService.reopenTask(user.id, id));
        }
        if (action === 'reminders') {
          if (method === 'GET') {
            return sendJson(res, 200, reminderService.getReminders(user.id, id));
          }
          if (method === 'POST') {
            const body = await readJsonBody(req);
            return sendJson(res, 201, reminderService.createReminder(user.id, id, body));
          }
        }
      }

      const taskMatch = /^\/api\/tasks\/([^/]+)$/.exec(pathname);
      if (taskMatch) {
        const id = decodeURIComponent(taskMatch[1]);
        if (method === 'GET') {
          return sendJson(res, 200, taskService.getTask(user.id, id));
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, taskService.updateTask(user.id, id, body));
        }
        if (method === 'DELETE') {
          taskService.deleteTask(user.id, id);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Reminders
      const remMatch = /^\/api\/reminders\/([^/]+)$/.exec(pathname);
      if (remMatch) {
        const id = decodeURIComponent(remMatch[1]);
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, reminderService.updateReminder(user.id, id, body));
        }
        if (method === 'DELETE') {
          reminderService.deleteReminder(user.id, id);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Schedule
      if (pathname === '/api/schedule') {
        if (method === 'GET') {
          const date = urlObj.searchParams.get('date');
          const week = urlObj.searchParams.get('week');
          if (date) {
            return sendJson(res, 200, scheduleService.getDaySchedule(user.id, date));
          }
          return sendJson(res, 200, scheduleService.getWeekSchedule(user.id, week));
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 201, scheduleService.addScheduleItem(user.id, body));
        }
      }

      const schedMatch = /^\/api\/schedule\/([^/]+)$/.exec(pathname);
      if (schedMatch) {
        const id = decodeURIComponent(schedMatch[1]);
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, scheduleService.updateScheduleItem(user.id, id, body));
        }
        if (method === 'DELETE') {
          scheduleService.deleteScheduleItem(user.id, id);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Statistics
      if (method === 'GET' && pathname === '/api/stats') {
        const from = urlObj.searchParams.get('from') || undefined;
        const to = urlObj.searchParams.get('to') || undefined;
        return sendJson(res, 200, statisticsService.getSummary(user.id, from, to));
      }

      // Notifications & SSE stream
      if (pathname === '/api/notifications') {
        if (method === 'GET') {
          reminderService.sendDueReminders();
          return sendJson(res, 200, reminderService.getNotifications(user.id));
        }
        if (method === 'POST') {
          reminderService.markNotificationsRead(user.id);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (method === 'GET' && pathname === '/api/notifications/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
        scheduler.addClient(user.id, res);
        req.on('close', () => {
          scheduler.removeClient(user.id, res);
        });
        return;
      }

      return sendJson(res, 404, { error: 'Маршрут API не найден' });
    } catch (err) {
      if (err instanceof AppError) {
        return sendJson(res, err.statusCode, {
          error: err.message,
          field: err.field || null,
          ...(err.details ? { details: err.details } : {}),
        });
      }
      console.error('[API Error]', err);
      return sendJson(res, 500, { error: 'Внутренняя ошибка сервера' });
    }
  };
}

module.exports = { createApiRouter };
