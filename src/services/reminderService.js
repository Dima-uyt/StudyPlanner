const { AppError, Reminder, TaskStatus, Channel } = require('../models/entities');
const { generateId } = require('../utils/crypto');

class ReminderService {
  constructor(store, onDeliver = null) {
    this.store = store;
    this.onDeliver = onDeliver;
  }

  createReminder(userId, taskId, { remindAt, channel } = {}) {
    const task = this.store.data.tasks.find((t) => t.id === taskId && t.userId === userId);
    if (!task) throw new AppError('Задание не найдено', 404);

    const deadlineMs = new Date(task.deadline).getTime();
    let targetDate;
    if (remindAt) {
      targetDate = new Date(remindAt);
      if (Number.isNaN(targetDate.getTime())) {
        throw new AppError('Некорректное время напоминания', 400, 'remindAt');
      }
    } else {
      const settings = this.store.data.settings.find((s) => s.userId === userId);
      const offsetMin = settings ? settings.defaultRemindMin : 60;
      targetDate = new Date(deadlineMs - offsetMin * 60 * 1000);
    }

    if (targetDate.getTime() > deadlineMs) {
      throw new AppError('Напоминание не может быть позже срока выполнения задания', 400, 'remindAt');
    }

    const ch = channel || Channel.PUSH;
    if (!Object.values(Channel).includes(ch)) {
      throw new AppError('Некорректный канал уведомлений', 400, 'channel');
    }

    const reminder = new Reminder({
      taskId: task.id,
      remindAt: targetDate.toISOString(),
      channel: ch,
      isSent: false,
    });

    this.store.data.reminders.push(reminder);
    this.store.save();
    return reminder;
  }

  updateReminder(userId, id, { remindAt, channel }) {
    const idx = this.store.data.reminders.findIndex((r) => r.id === id);
    if (idx === -1) throw new AppError('Напоминание не найдено', 404);

    const reminder = new Reminder(this.store.data.reminders[idx]);
    const task = this.store.data.tasks.find((t) => t.id === reminder.taskId && t.userId === userId);
    if (!task) throw new AppError('Доступ запрещён', 403);

    if (remindAt !== undefined) {
      const dt = new Date(remindAt);
      if (Number.isNaN(dt.getTime())) {
        throw new AppError('Некорректное время напоминания', 400, 'remindAt');
      }
      if (dt.getTime() > new Date(task.deadline).getTime()) {
        throw new AppError('Напоминание не может быть позже срока задания', 400, 'remindAt');
      }
      reminder.reschedule(dt.toISOString());
    }
    if (channel !== undefined) {
      if (!Object.values(Channel).includes(channel)) {
        throw new AppError('Некорректный канал', 400, 'channel');
      }
      reminder.channel = channel;
    }

    this.store.data.reminders[idx] = reminder;
    this.store.save();
    return reminder;
  }

  deleteReminder(userId, id) {
    const idx = this.store.data.reminders.findIndex((r) => r.id === id);
    if (idx === -1) throw new AppError('Напоминание не найдено', 404);

    const reminder = this.store.data.reminders[idx];
    const task = this.store.data.tasks.find((t) => t.id === reminder.taskId && t.userId === userId);
    if (!task) throw new AppError('Доступ запрещён', 403);

    this.store.data.reminders.splice(idx, 1);
    this.store.save();
  }

  getReminders(userId, taskId) {
    const task = this.store.data.tasks.find((t) => t.id === taskId && t.userId === userId);
    if (!task) throw new AppError('Задание не найдено', 404);
    return this.store.data.reminders
      .filter((r) => r.taskId === taskId)
      .sort((a, b) => new Date(a.remindAt).getTime() - new Date(b.remindAt).getTime());
  }

  sendDueReminders(now = new Date()) {
    let sentCount = 0;
    let changed = false;

    for (let i = 0; i < this.store.data.reminders.length; i++) {
      const reminder = new Reminder(this.store.data.reminders[i]);
      if (!reminder.isDue(now)) continue;

      const task = this.store.data.tasks.find((t) => t.id === reminder.taskId);
      if (!task || task.status === TaskStatus.DONE) {
        reminder.markSent();
        this.store.data.reminders[i] = reminder;
        changed = true;
        continue;
      }

      const settings = this.store.data.settings.find((s) => s.userId === task.userId);
      const notifyEnabled = settings ? settings.notifyEnabled : true;

      reminder.markSent();
      this.store.data.reminders[i] = reminder;
      changed = true;

      if (notifyEnabled) {
        const subject = this.store.data.subjects.find((s) => s.id === task.subjectId);
        const notification = {
          id: generateId(),
          userId: task.userId,
          taskId: task.id,
          reminderId: reminder.id,
          channel: reminder.channel,
          title: `Напоминание: ${task.title}`,
          body: `${subject ? subject.title + ' · ' : ''}Срок: ${new Date(task.deadline).toLocaleString('ru-RU', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}`,
          createdAt: now.toISOString(),
          isRead: false,
        };
        this.store.data.notifications.unshift(notification);
        if (this.store.data.notifications.length > 200) {
          this.store.data.notifications.length = 200;
        }
        sentCount++;
        if (this.onDeliver) {
          this.onDeliver(notification);
        }
      }
    }

    if (changed) {
      this.store.save();
    }
    return sentCount;
  }

  getNotifications(userId) {
    return this.store.data.notifications.filter((n) => n.userId === userId);
  }

  markNotificationsRead(userId) {
    let changed = false;
    for (const n of this.store.data.notifications) {
      if (n.userId === userId && !n.isRead) {
        n.isRead = true;
        changed = true;
      }
    }
    if (changed) this.store.save();
  }
}

module.exports = { ReminderService };
