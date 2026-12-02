const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DataStore } = require('./src/db/store');
const { AuthService } = require('./src/services/authService');
const { SubjectService } = require('./src/services/subjectService');
const { TaskService } = require('./src/services/taskService');
const { ScheduleService } = require('./src/services/scheduleService');
const { ReminderService } = require('./src/services/reminderService');
const { StatisticsService } = require('./src/services/statisticsService');
const { ReminderScheduler } = require('./src/scheduler/reminderScheduler');
const { createApiRouter } = require('./src/gateway/apiRouter');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
};

function createStudyPlannerApp({ dbPath, publicDir } = {}) {
  const resolvedDbPath = dbPath || path.join(__dirname, 'data', 'studyplanner.db.json');
  const resolvedPublicDir = publicDir || path.join(__dirname, 'public');

  const store = new DataStore(resolvedDbPath);
  const authService = new AuthService(store);
  const subjectService = new SubjectService(store);

  let scheduler = null;
  const reminderService = new ReminderService(store, (notification) => {
    if (scheduler) scheduler.pushNotification(notification);
  });
  const taskService = new TaskService(store, reminderService);
  const scheduleService = new ScheduleService(store);
  const statisticsService = new StatisticsService(store, taskService);

  scheduler = new ReminderScheduler(reminderService, taskService);

  const services = {
    authService,
    subjectService,
    taskService,
    scheduleService,
    reminderService,
    statisticsService,
  };

  const handleApi = createApiRouter(services, scheduler);

  const server = http.createServer((req, res) => {
    const host = req.headers.host || 'localhost';
    const urlObj = new URL(req.url, `http://${host}`);

    if (urlObj.pathname.startsWith('/api/')) {
      handleApi(req, res, urlObj);
      return;
    }

    // Serve static frontend
    let relPath = decodeURIComponent(urlObj.pathname);
    if (relPath === '/') relPath = '/index.html';

    const safePath = path.normalize(path.join(resolvedPublicDir, relPath));
    if (!safePath.startsWith(path.normalize(resolvedPublicDir))) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(safePath, (err, stat) => {
      let targetFile = safePath;
      if (err || !stat.isFile()) {
        // SPA fallback
        targetFile = path.join(resolvedPublicDir, 'index.html');
      }
      const ext = path.extname(targetFile).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      fs.readFile(targetFile, (readErr, data) => {
        if (readErr) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        });
        res.end(data);
      });
    });
  });

  return { server, store, services, scheduler };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3456;
  const { server, scheduler } = createStudyPlannerApp();

  server.listen(PORT, '127.0.0.1', () => {
    scheduler.start(30000);
    console.log(`\n  StudyPlanner запущен!`);
    console.log(`  Адрес: http://localhost:${PORT}\n`);
  });

  process.on('SIGINT', () => {
    scheduler.stop();
    server.close(() => process.exit(0));
  });
}

module.exports = { createStudyPlannerApp };
