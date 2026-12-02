const {
  AppError,
  User,
  Settings,
  Subject,
  Category,
  Task,
  ScheduleItem,
  Reminder,
  TaskStatus,
  Priority,
  RepeatType,
  Channel,
  Theme,
} = require('../models/entities');
const { generateId, generateToken, hashPassword } = require('../utils/crypto');
const { addDays, getStartOfWeek } = require('../utils/dateUtils');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEFAULT_CATEGORIES = [
  { name: 'Домашняя работа', color: '#3B5BDB' },
  { name: 'Лабораторная', color: '#12B886' },
  { name: 'Проект', color: '#7950F2' },
  { name: 'Контрольная', color: '#F59F00' },
  { name: 'Экзамен', color: '#E03131' },
];

class AuthService {
  constructor(store) {
    this.store = store;
  }

  _seedDefaultCategories(userId) {
    for (const cat of DEFAULT_CATEGORIES) {
      const entity = new Category({ userId, name: cat.name, color: cat.color });
      this.store.data.categories.push(entity);
    }
  }

  register({ email, password, name }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim();
    const rawPass = String(password || '');

    if (!EMAIL_RE.test(cleanEmail)) {
      throw new AppError('Введите корректный адрес e-mail', 400, 'email');
    }
    if (rawPass.length < 8) {
      throw new AppError('Пароль должен содержать не менее 8 символов', 400, 'password');
    }
    if (!cleanName) {
      throw new AppError('Введите ваше имя', 400, 'name');
    }

    const exists = this.store.data.users.some((u) => u.email === cleanEmail);
    if (exists) {
      throw new AppError('Пользователь с таким e-mail уже зарегистрирован', 409, 'email');
    }

    const user = new User({
      email: cleanEmail,
      passwordHash: hashPassword(rawPass),
      name: cleanName,
    });
    const settings = new Settings({
      userId: user.id,
      theme: Theme.SYSTEM,
      defaultRemindMin: 60,
      notifyEnabled: true,
    });

    this.store.data.users.push(user);
    this.store.data.settings.push(settings);
    this._seedDefaultCategories(user.id);

    const token = generateToken();
    this.store.data.sessions.push({
      token,
      userId: user.id,
      createdAt: new Date().toISOString(),
    });
    this.store.save();

    return {
      user: user.toPublicJSON(),
      settings,
      token,
    };
  }

  login({ email, password }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPass = String(password || '');

    if (!EMAIL_RE.test(cleanEmail)) {
      throw new AppError('Введите корректный e-mail', 400, 'email');
    }
    if (!rawPass) {
      throw new AppError('Введите пароль', 400, 'password');
    }

    const userData = this.store.data.users.find((u) => u.email === cleanEmail);
    if (!userData) {
      throw new AppError('Неверный e-mail или пароль', 401, 'email');
    }

    const user = new User(userData);
    if (!user.checkPassword(rawPass)) {
      throw new AppError('Неверный e-mail или пароль', 401, 'password');
    }

    const token = generateToken();
    this.store.data.sessions.push({
      token,
      userId: user.id,
      createdAt: new Date().toISOString(),
    });
    this.store.save();

    return {
      token,
      user: user.toPublicJSON(),
      settings: this.getSettings(user.id),
    };
  }

  logout(token) {
    const idx = this.store.data.sessions.findIndex((s) => s.token === token);
    if (idx !== -1) {
      this.store.data.sessions.splice(idx, 1);
      this.store.save();
    }
  }

  getCurrentUser(token) {
    if (!token) {
      throw new AppError('Требуется авторизация', 401);
    }
    const session = this.store.data.sessions.find((s) => s.token === token);
    if (!session) {
      throw new AppError('Сессия недействительна или завершена', 401);
    }
    const userData = this.store.data.users.find((u) => u.id === session.userId);
    if (!userData) {
      throw new AppError('Пользователь не найден', 401);
    }
    return new User(userData).toPublicJSON();
  }

  updateProfile(userId, { name }) {
    const idx = this.store.data.users.findIndex((u) => u.id === userId);
    if (idx === -1) throw new AppError('Пользователь не найден', 404);
    const user = new User(this.store.data.users[idx]);
    user.updateProfile(name);
    this.store.data.users[idx] = user;
    this.store.save();
    return user.toPublicJSON();
  }

  changePassword(userId, { oldPassword, newPassword }) {
    const idx = this.store.data.users.findIndex((u) => u.id === userId);
    if (idx === -1) throw new AppError('Пользователь не найден', 404);
    const user = new User(this.store.data.users[idx]);
    user.changePassword(oldPassword, newPassword);
    this.store.data.users[idx] = user;
    this.store.save();
  }

  getSettings(userId) {
    let s = this.store.data.settings.find((item) => item.userId === userId);
    if (!s) {
      s = new Settings({ userId });
      this.store.data.settings.push(s);
      this.store.save();
    }
    return s;
  }

  updateSettings(userId, payload) {
    let idx = this.store.data.settings.findIndex((item) => item.userId === userId);
    let settings;
    if (idx === -1) {
      settings = new Settings({ userId });
      settings.update(payload);
      this.store.data.settings.push(settings);
    } else {
      settings = new Settings(this.store.data.settings[idx]);
      settings.update(payload);
      this.store.data.settings[idx] = settings;
    }
    this.store.save();
    return settings;
  }

  loginDemo() {
    const demoEmail = 'student@studyplanner.ru';
    let userData = this.store.data.users.find((u) => u.email === demoEmail);

    if (!userData) {
      const user = new User({
        email: demoEmail,
        passwordHash: hashPassword('StudyPass2026!'),
        name: 'Алексей (ИСиП 24-01)',
      });
      const settings = new Settings({
        userId: user.id,
        theme: Theme.SYSTEM,
        defaultRemindMin: 60,
        notifyEnabled: true,
      });
      this.store.data.users.push(user);
      this.store.data.settings.push(settings);
      this._seedDefaultCategories(user.id);
      this._seedDemoWorkspace(user.id);
      userData = user;
    }

    const token = generateToken();
    this.store.data.sessions.push({
      token,
      userId: userData.id,
      createdAt: new Date().toISOString(),
    });
    this.store.save();

    return {
      token,
      user: new User(userData).toPublicJSON(),
      settings: this.getSettings(userData.id),
    };
  }

  _seedDemoWorkspace(userId) {
    const categories = this.store.data.categories.filter((c) => c.userId === userId);
    const catByName = (n) => (categories.find((c) => c.name === n) || categories[0])?.id || null;

    const subjects = [
      new Subject({ userId, title: 'Высшая математика', teacher: 'Смирнова Е.В.', color: '#3B5BDB' }),
      new Subject({ userId, title: 'Базы данных', teacher: 'Козлов А.И.', color: '#12B886' }),
      new Subject({ userId, title: 'Веб-разработка', teacher: 'Новиков Д.С.', color: '#7950F2' }),
      new Subject({ userId, title: 'История России', teacher: 'Волкова О.П.', color: '#F59F00' }),
      new Subject({ userId, title: 'Английский язык', teacher: 'Петрова М.А.', color: '#E03131' }),
    ];
    this.store.data.subjects.push(...subjects);

    const now = new Date();
    const weekStart = getStartOfWeek(now);
    const isoToday = (offsetDays, hour, min = 0) => {
      const d = addDays(now, offsetDays);
      d.setHours(hour, min, 0, 0);
      return d.toISOString();
    };
    const isoWeekDay = (dayIdx, hour, min = 0) => {
      const d = addDays(weekStart, dayIdx);
      d.setHours(hour, min, 0, 0);
      return d.toISOString();
    };

    const scheduleSeed = [
      { subjectId: subjects[0].id, dayOfWeek: 1, startTime: '09:00', endTime: '10:30', room: 'ауд. 214', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[1].id, dayOfWeek: 1, startTime: '11:00', endTime: '12:30', room: 'ауд. 305', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[2].id, dayOfWeek: 2, startTime: '10:00', endTime: '11:30', room: 'лаб. 402', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[4].id, dayOfWeek: 2, startTime: '13:00', endTime: '14:30', room: 'ауд. 108', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[0].id, dayOfWeek: 3, startTime: '09:00', endTime: '10:30', room: 'ауд. 214', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[3].id, dayOfWeek: 3, startTime: '13:00', endTime: '14:30', room: 'ауд. 115', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[1].id, dayOfWeek: 4, startTime: '11:00', endTime: '12:30', room: 'лаб. 305', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[2].id, dayOfWeek: 4, startTime: '14:00', endTime: '15:30', room: 'лаб. 402', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[3].id, dayOfWeek: 5, startTime: '09:30', endTime: '11:00', room: 'ауд. 115', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[4].id, dayOfWeek: 5, startTime: '12:00', endTime: '13:30', room: 'ауд. 108', repeatType: RepeatType.WEEKLY },
      { subjectId: subjects[2].id, dayOfWeek: 6, startTime: '10:00', endTime: '11:30', room: 'Онлайн', repeatType: RepeatType.WEEKLY },
    ];
    for (const s of scheduleSeed) {
      this.store.data.scheduleItems.push(new ScheduleItem({ userId, ...s }));
    }

    const demoTasks = [
      new Task({
        userId,
        subjectId: subjects[3].id,
        categoryId: catByName('Проект'),
        title: 'Реферат по истории: реформы XIX века',
        description: 'Подготовить 10 страниц, оформить список источников по ГОСТ.',
        deadline: isoToday(0, 19, 0),
        priority: Priority.HIGH,
        status: TaskStatus.IN_PROGRESS,
      }),
      new Task({
        userId,
        subjectId: subjects[1].id,
        categoryId: catByName('Лабораторная'),
        title: 'Лабораторная №4: Нормализация БД',
        description: 'Построить ER-диаграмму и SQL-скрипт до 3НФ.',
        deadline: isoToday(1, 18, 0),
        priority: Priority.MEDIUM,
        status: TaskStatus.NEW,
      }),
      new Task({
        userId,
        subjectId: subjects[2].id,
        categoryId: catByName('Проект'),
        title: 'Сверстать адаптивную панель задач',
        description: 'Реализовать мобильное меню и тёмную тему.',
        deadline: isoToday(2, 21, 0),
        priority: Priority.HIGH,
        status: TaskStatus.IN_PROGRESS,
      }),
      new Task({
        userId,
        subjectId: subjects[0].id,
        categoryId: catByName('Контрольная'),
        title: 'Подготовка к контрольной по интегралам',
        description: 'Прорешать варианты 1–6 из методички.',
        deadline: isoToday(4, 12, 0),
        priority: Priority.HIGH,
        status: TaskStatus.NEW,
      }),
      new Task({
        userId,
        subjectId: subjects[4].id,
        categoryId: catByName('Домашняя работа'),
        title: 'Эссе на тему Future Tech (250 слов)',
        description: 'Использовать лексику Unit 5 и условные предложения.',
        deadline: isoToday(5, 16, 0),
        priority: Priority.LOW,
        status: TaskStatus.NEW,
      }),
      new Task({
        userId,
        subjectId: subjects[0].id,
        categoryId: catByName('Домашняя работа'),
        title: 'Решить задачи №12–18 (пределы)',
        description: 'Сдать тетрадь на проверку в понедельник.',
        deadline: isoWeekDay(0, 18, 0),
        priority: Priority.MEDIUM,
        status: TaskStatus.DONE,
        completedAt: isoWeekDay(0, 15, 20),
      }),
      new Task({
        userId,
        subjectId: subjects[1].id,
        categoryId: catByName('Лабораторная'),
        title: 'Лабораторная №3: Запросы JOIN',
        description: 'Отчёт в PDF загрузить в электронный журнал.',
        deadline: isoWeekDay(1, 20, 0),
        priority: Priority.MEDIUM,
        status: TaskStatus.DONE,
        completedAt: isoWeekDay(1, 17, 45),
      }),
      new Task({
        userId,
        subjectId: subjects[2].id,
        categoryId: catByName('Домашняя работа'),
        title: 'Настроить REST API и валидацию',
        description: 'Проверить коды ответов 400/401/409.',
        deadline: isoWeekDay(2, 19, 0),
        priority: Priority.HIGH,
        status: TaskStatus.DONE,
        completedAt: isoWeekDay(2, 16, 10),
      }),
      new Task({
        userId,
        subjectId: subjects[4].id,
        categoryId: catByName('Домашняя работа'),
        title: 'Выучить 30 терминов IT-лексики',
        description: 'Повторить карточки перед парой.',
        deadline: isoWeekDay(3, 12, 0),
        priority: Priority.LOW,
        status: TaskStatus.DONE,
        completedAt: isoWeekDay(3, 10, 5),
      }),
    ];

    this.store.data.tasks.push(...demoTasks);

    const firstTask = demoTasks[0];
    const remindTime = new Date(new Date(firstTask.deadline).getTime() - 60 * 60 * 1000);
    this.store.data.reminders.push(
      new Reminder({
        id: generateId(),
        taskId: firstTask.id,
        remindAt: remindTime.toISOString(),
        channel: Channel.PUSH,
        isSent: false,
      })
    );
  }
}

module.exports = { AuthService };
