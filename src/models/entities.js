const { generateId, hashPassword, verifyPassword } = require('../utils/crypto');
const { parseTimeToMinutes } = require('../utils/dateUtils');

const TaskStatus = Object.freeze({
  NEW: 'new',
  IN_PROGRESS: 'in_progress',
  DONE: 'done',
  OVERDUE: 'overdue',
});

const Priority = Object.freeze({
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
});

const RepeatType = Object.freeze({
  WEEKLY: 'weekly',
  EVEN_WEEK: 'even_week',
  ODD_WEEK: 'odd_week',
});

const Channel = Object.freeze({
  PUSH: 'push',
  EMAIL: 'email',
});

const Theme = Object.freeze({
  LIGHT: 'light',
  DARK: 'dark',
  SYSTEM: 'system',
});

class AppError extends Error {
  constructor(message, statusCode = 400, field = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.field = field;
  }
}

class User {
  constructor(data) {
    this.id = data.id || generateId();
    this.email = String(data.email || '').trim().toLowerCase();
    this.passwordHash = data.passwordHash || '';
    this.name = String(data.name || '').trim();
    this.createdAt = data.createdAt || new Date().toISOString();
  }

  checkPassword(password) {
    return verifyPassword(String(password || ''), this.passwordHash);
  }

  changePassword(oldPassword, newPassword) {
    if (!this.checkPassword(oldPassword)) {
      throw new AppError('Неверный текущий пароль', 400, 'oldPassword');
    }
    if (!newPassword || String(newPassword).length < 8) {
      throw new AppError('Новый пароль должен содержать не менее 8 символов', 400, 'newPassword');
    }
    this.passwordHash = hashPassword(String(newPassword));
  }

  updateProfile(name) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw new AppError('Имя не может быть пустым', 400, 'name');
    }
    this.name = cleanName;
  }

  toPublicJSON() {
    return {
      id: this.id,
      email: this.email,
      name: this.name,
      createdAt: this.createdAt,
    };
  }
}

class Settings {
  constructor(data) {
    this.id = data.id || generateId();
    this.userId = data.userId;
    this.theme = Object.values(Theme).includes(data.theme) ? data.theme : Theme.SYSTEM;
    this.defaultRemindMin = Number.isFinite(Number(data.defaultRemindMin))
      ? Math.max(1, Math.round(Number(data.defaultRemindMin)))
      : 60;
    this.notifyEnabled = data.notifyEnabled !== undefined ? Boolean(data.notifyEnabled) : true;
  }

  update({ theme, defaultRemindMin, notifyEnabled }) {
    if (theme !== undefined) {
      if (!Object.values(Theme).includes(theme)) {
        throw new AppError('Некорректная тема оформления', 400, 'theme');
      }
      this.theme = theme;
    }
    if (defaultRemindMin !== undefined) {
      const mins = Number(defaultRemindMin);
      if (!Number.isFinite(mins) || mins < 1 || mins > 10080) {
        throw new AppError('Время напоминания должно быть от 1 минуты до 7 дней', 400, 'defaultRemindMin');
      }
      this.defaultRemindMin = Math.round(mins);
    }
    if (notifyEnabled !== undefined) {
      this.notifyEnabled = Boolean(notifyEnabled);
    }
  }
}

class Subject {
  constructor(data) {
    this.id = data.id || generateId();
    this.userId = data.userId;
    this.title = String(data.title || '').trim();
    this.teacher = data.teacher ? String(data.teacher).trim() : '';
    this.color = data.color || '#3B5BDB';
  }

  update({ title, teacher, color }) {
    if (title !== undefined) {
      const clean = String(title).trim();
      if (!clean) throw new AppError('Название предмета не может быть пустым', 400, 'title');
      this.title = clean;
    }
    if (teacher !== undefined) {
      this.teacher = String(teacher || '').trim();
    }
    if (color !== undefined) {
      if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
        throw new AppError('Цвет должен быть в формате HEX (#RRGGBB)', 400, 'color');
      }
      this.color = color;
    }
  }

  hasActiveTasks(tasks) {
    return tasks.some((t) => t.subjectId === this.id && t.status !== TaskStatus.DONE);
  }
}

class Category {
  constructor(data) {
    this.id = data.id || generateId();
    this.userId = data.userId;
    this.name = String(data.name || '').trim();
    this.color = data.color || '#3B5BDB';
  }

  update({ name, color }) {
    if (name !== undefined) {
      const clean = String(name).trim();
      if (!clean) throw new AppError('Название категории не может быть пустым', 400, 'name');
      this.name = clean;
    }
    if (color !== undefined) {
      if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
        throw new AppError('Цвет должен быть в формате HEX (#RRGGBB)', 400, 'color');
      }
      this.color = color;
    }
  }
}

class Task {
  constructor(data) {
    this.id = data.id || generateId();
    this.userId = data.userId;
    this.subjectId = data.subjectId;
    this.categoryId = data.categoryId || null;
    this.title = String(data.title || '').trim();
    this.description = data.description ? String(data.description).trim() : '';
    this.deadline = data.deadline;
    this.priority = Object.values(Priority).includes(data.priority) ? data.priority : Priority.MEDIUM;
    this.status = Object.values(TaskStatus).includes(data.status) ? data.status : TaskStatus.NEW;
    this.completedAt = data.completedAt || null;
  }

  update({ title, description, subjectId, categoryId, priority, status }) {
    if (title !== undefined) {
      const clean = String(title).trim();
      if (!clean) throw new AppError('Название задания не может быть пустым', 400, 'title');
      this.title = clean;
    }
    if (description !== undefined) {
      this.description = String(description || '').trim();
    }
    if (subjectId !== undefined) {
      this.subjectId = subjectId;
    }
    if (categoryId !== undefined) {
      this.categoryId = categoryId || null;
    }
    if (priority !== undefined) {
      if (!Object.values(Priority).includes(priority)) {
        throw new AppError('Некорректный приоритет', 400, 'priority');
      }
      this.priority = priority;
    }
    if (status !== undefined && Object.values(TaskStatus).includes(status)) {
      if (status === TaskStatus.DONE) {
        this.markDone();
      } else {
        this.status = status;
        this.completedAt = null;
      }
    }
  }

  changeDeadline(newDeadline) {
    const dt = new Date(newDeadline);
    if (Number.isNaN(dt.getTime())) {
      throw new AppError('Некорректная дата срока выполнения', 400, 'deadline');
    }
    this.deadline = dt.toISOString();
    if (dt.getTime() > Date.now() && this.status === TaskStatus.OVERDUE) {
      this.status = TaskStatus.IN_PROGRESS;
    }
  }

  markDone() {
    this.status = TaskStatus.DONE;
    this.completedAt = new Date().toISOString();
  }

  reopen(now = new Date()) {
    this.completedAt = null;
    const dl = new Date(this.deadline);
    this.status = dl.getTime() < now.getTime() ? TaskStatus.OVERDUE : TaskStatus.IN_PROGRESS;
  }

  isOverdue(now = new Date()) {
    if (this.status === TaskStatus.DONE) return false;
    const dl = new Date(this.deadline);
    return !Number.isNaN(dl.getTime()) && dl.getTime() < now.getTime();
  }
}

class ScheduleItem {
  constructor(data) {
    this.id = data.id || generateId();
    this.userId = data.userId;
    this.subjectId = data.subjectId;
    this.dayOfWeek = Number(data.dayOfWeek);
    this.startTime = data.startTime;
    this.endTime = data.endTime;
    this.room = data.room ? String(data.room).trim() : '';
    this.repeatType = Object.values(RepeatType).includes(data.repeatType)
      ? data.repeatType
      : RepeatType.WEEKLY;
  }

  update({ subjectId, dayOfWeek, startTime, endTime, room, repeatType }) {
    if (subjectId !== undefined) this.subjectId = subjectId;
    if (dayOfWeek !== undefined) {
      const dow = Number(dayOfWeek);
      if (!Number.isInteger(dow) || dow < 1 || dow > 7) {
        throw new AppError('День недели должен быть от 1 до 7', 400, 'dayOfWeek');
      }
      this.dayOfWeek = dow;
    }
    if (startTime !== undefined) this.startTime = startTime;
    if (endTime !== undefined) this.endTime = endTime;
    if (room !== undefined) this.room = String(room || '').trim();
    if (repeatType !== undefined) {
      if (!Object.values(RepeatType).includes(repeatType)) {
        throw new AppError('Некорректный тип повторения', 400, 'repeatType');
      }
      this.repeatType = repeatType;
    }
    if (this.getDuration() <= 0) {
      throw new AppError('Время окончания должно быть позже времени начала', 400, 'endTime');
    }
  }

  getDuration() {
    const start = parseTimeToMinutes(this.startTime);
    const end = parseTimeToMinutes(this.endTime);
    if (Number.isNaN(start) || Number.isNaN(end)) return -1;
    return end - start;
  }

  overlapsWith(other) {
    if (this.dayOfWeek !== other.dayOfWeek) return false;
    const repeatsConflict =
      this.repeatType === RepeatType.WEEKLY ||
      other.repeatType === RepeatType.WEEKLY ||
      this.repeatType === other.repeatType;
    if (!repeatsConflict) return false;
    const s1 = parseTimeToMinutes(this.startTime);
    const e1 = parseTimeToMinutes(this.endTime);
    const s2 = parseTimeToMinutes(other.startTime);
    const e2 = parseTimeToMinutes(other.endTime);
    return s1 < e2 && s2 < e1;
  }
}

class Reminder {
  constructor(data) {
    this.id = data.id || generateId();
    this.taskId = data.taskId;
    this.remindAt = data.remindAt;
    this.channel = Object.values(Channel).includes(data.channel) ? data.channel : Channel.PUSH;
    this.isSent = Boolean(data.isSent);
  }

  isDue(now = new Date()) {
    if (this.isSent) return false;
    const dt = new Date(this.remindAt);
    return !Number.isNaN(dt.getTime()) && dt.getTime() <= now.getTime();
  }

  markSent() {
    this.isSent = true;
  }

  reschedule(newTime) {
    const dt = new Date(newTime);
    if (Number.isNaN(dt.getTime())) {
      throw new AppError('Некорректное время напоминания', 400, 'remindAt');
    }
    this.remindAt = dt.toISOString();
    this.isSent = false;
  }
}

module.exports = {
  TaskStatus,
  Priority,
  RepeatType,
  Channel,
  Theme,
  AppError,
  User,
  Settings,
  Subject,
  Category,
  Task,
  ScheduleItem,
  Reminder,
};
