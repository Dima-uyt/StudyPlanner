const { AppError, Task, TaskStatus, Priority } = require('../models/entities');

class TaskService {
  constructor(store, reminderService = null) {
    this.store = store;
    this.reminderService = reminderService;
  }

  _enrichTask(task) {
    const subject = this.store.data.subjects.find((s) => s.id === task.subjectId) || null;
    const category = task.categoryId
      ? this.store.data.categories.find((c) => c.id === task.categoryId) || null
      : null;
    const reminders = this.store.data.reminders.filter((r) => r.taskId === task.id);
    return {
      ...task,
      subject,
      category,
      reminders,
    };
  }

  updateOverdueStatuses(now = new Date()) {
    let count = 0;
    let changed = false;
    for (let i = 0; i < this.store.data.tasks.length; i++) {
      const raw = this.store.data.tasks[i];
      const task = new Task(raw);
      if (task.isOverdue(now) && task.status !== TaskStatus.OVERDUE) {
        task.status = TaskStatus.OVERDUE;
        this.store.data.tasks[i] = task;
        count++;
        changed = true;
      }
    }
    if (changed) {
      this.store.save();
    }
    return count;
  }

  createTask(userId, data) {
    const title = String(data.title || '').trim();
    if (!title) {
      throw new AppError('Название задания обязательно', 400, 'title');
    }

    const subject = this.store.data.subjects.find((s) => s.id === data.subjectId && s.userId === userId);
    if (!subject) {
      throw new AppError('Выберите существующий учебный предмет', 400, 'subjectId');
    }

    let categoryId = null;
    if (data.categoryId) {
      const cat = this.store.data.categories.find((c) => c.id === data.categoryId && c.userId === userId);
      if (!cat) {
        throw new AppError('Выбранная категория не найдена', 400, 'categoryId');
      }
      categoryId = cat.id;
    }

    const deadlineDate = new Date(data.deadline);
    if (!data.deadline || Number.isNaN(deadlineDate.getTime())) {
      throw new AppError('Укажите корректный срок выполнения', 400, 'deadline');
    }
    if (deadlineDate.getTime() <= Date.now()) {
      throw new AppError('Срок нового задания не может быть в прошлом', 400, 'deadline');
    }

    const priority = data.priority || Priority.MEDIUM;
    if (!Object.values(Priority).includes(priority)) {
      throw new AppError('Некорректный приоритет задания', 400, 'priority');
    }

    const task = new Task({
      userId,
      subjectId: subject.id,
      categoryId,
      title,
      description: data.description || '',
      deadline: deadlineDate.toISOString(),
      priority,
      status: TaskStatus.NEW,
      completedAt: null,
    });

    this.store.data.tasks.push(task);
    this.store.save();

    if (this.reminderService && data.createDefaultReminder !== false && data.remindAt !== null) {
      try {
        this.reminderService.createReminder(userId, task.id, {
          remindAt: data.remindAt,
          channel: data.remindChannel || 'push',
        });
      } catch (err) {
        // If automatic reminder falls in the past for a near-term task, skip auto-reminder silently unless explicit remindAt was given
        if (data.remindAt) {
          // Rollback task if explicit reminder validation failed
          this.store.data.tasks = this.store.data.tasks.filter((t) => t.id !== task.id);
          this.store.save();
          throw err;
        }
      }
    }

    return this._enrichTask(task);
  }

  updateTask(userId, id, data) {
    const idx = this.store.data.tasks.findIndex((t) => t.id === id && t.userId === userId);
    if (idx === -1) throw new AppError('Задание не найдено', 404);

    const task = new Task(this.store.data.tasks[idx]);

    if (data.subjectId !== undefined) {
      const subject = this.store.data.subjects.find((s) => s.id === data.subjectId && s.userId === userId);
      if (!subject) throw new AppError('Выбранный предмет не найден', 400, 'subjectId');
    }
    if (data.categoryId) {
      const cat = this.store.data.categories.find((c) => c.id === data.categoryId && c.userId === userId);
      if (!cat) throw new AppError('Выбранная категория не найдена', 400, 'categoryId');
    }

    task.update({
      title: data.title,
      description: data.description,
      subjectId: data.subjectId,
      categoryId: data.categoryId,
      priority: data.priority,
      status: data.status,
    });

    if (data.deadline !== undefined) {
      task.changeDeadline(data.deadline);
    }

    this.store.data.tasks[idx] = task;
    this.store.save();
    return this._enrichTask(task);
  }

  deleteTask(userId, id) {
    const idx = this.store.data.tasks.findIndex((t) => t.id === id && t.userId === userId);
    if (idx === -1) throw new AppError('Задание не найдено', 404);

    this.store.data.reminders = this.store.data.reminders.filter((r) => r.taskId !== id);
    this.store.data.tasks.splice(idx, 1);
    this.store.save();
  }

  getTask(userId, id) {
    this.updateOverdueStatuses();
    const task = this.store.data.tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) throw new AppError('Задание не найдено', 404);
    return this._enrichTask(task);
  }

  getTasks(userId, filter = {}) {
    this.updateOverdueStatuses();
    let list = this.store.data.tasks.filter((t) => t.userId === userId);

    if (filter.status && filter.status !== 'all') {
      if (filter.status === 'active') {
        list = list.filter((t) => t.status !== TaskStatus.DONE);
      } else {
        list = list.filter((t) => t.status === filter.status);
      }
    }
    if (filter.subjectId && filter.subjectId !== 'all') {
      list = list.filter((t) => t.subjectId === filter.subjectId);
    }
    if (filter.categoryId && filter.categoryId !== 'all') {
      list = list.filter((t) => t.categoryId === filter.categoryId);
    }
    if (filter.priority && filter.priority !== 'all') {
      list = list.filter((t) => t.priority === filter.priority);
    }
    if (filter.from) {
      const fromTs = new Date(filter.from).getTime();
      if (!Number.isNaN(fromTs)) {
        list = list.filter((t) => new Date(t.deadline).getTime() >= fromTs);
      }
    }
    if (filter.to) {
      const toTs = new Date(filter.to).getTime();
      if (!Number.isNaN(toTs)) {
        list = list.filter((t) => new Date(t.deadline).getTime() <= toTs);
      }
    }
    if (filter.search) {
      const q = String(filter.search).trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.description && t.description.toLowerCase().includes(q))
      );
    }

    list.sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime());
    return list.map((t) => this._enrichTask(t));
  }

  markDone(userId, id) {
    const idx = this.store.data.tasks.findIndex((t) => t.id === id && t.userId === userId);
    if (idx === -1) throw new AppError('Задание не найдено', 404);
    const task = new Task(this.store.data.tasks[idx]);
    task.markDone();
    this.store.data.tasks[idx] = task;
    this.store.save();
    return this._enrichTask(task);
  }

  reopenTask(userId, id) {
    const idx = this.store.data.tasks.findIndex((t) => t.id === id && t.userId === userId);
    if (idx === -1) throw new AppError('Задание не найдено', 404);
    const task = new Task(this.store.data.tasks[idx]);
    task.reopen();
    this.store.data.tasks[idx] = task;
    this.store.save();
    return this._enrichTask(task);
  }
}

module.exports = { TaskService };
