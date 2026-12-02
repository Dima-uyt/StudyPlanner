const { AppError, Subject, Category } = require('../models/entities');

class SubjectService {
  constructor(store) {
    this.store = store;
  }

  getSubjects(userId) {
    return this.store.data.subjects.filter((s) => s.userId === userId);
  }

  createSubject(userId, { title, teacher, color }) {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      throw new AppError('Название предмета обязательно', 400, 'title');
    }
    const cleanColor = color || '#3B5BDB';
    if (!/^#[0-9A-Fa-f]{6}$/.test(cleanColor)) {
      throw new AppError('Цвет должен быть в формате HEX (#RRGGBB)', 400, 'color');
    }

    const subject = new Subject({
      userId,
      title: cleanTitle,
      teacher: teacher || '',
      color: cleanColor,
    });
    this.store.data.subjects.push(subject);
    this.store.save();
    return subject;
  }

  updateSubject(userId, id, payload) {
    const idx = this.store.data.subjects.findIndex((s) => s.id === id && s.userId === userId);
    if (idx === -1) throw new AppError('Предмет не найден', 404);

    const subject = new Subject(this.store.data.subjects[idx]);
    subject.update(payload);
    this.store.data.subjects[idx] = subject;
    this.store.save();
    return subject;
  }

  deleteSubject(userId, id, confirm = false) {
    const idx = this.store.data.subjects.findIndex((s) => s.id === id && s.userId === userId);
    if (idx === -1) throw new AppError('Предмет не найден', 404);

    const linkedTasks = this.store.data.tasks.filter((t) => t.userId === userId && t.subjectId === id);
    const linkedSchedule = this.store.data.scheduleItems.filter((s) => s.userId === userId && s.subjectId === id);

    if ((linkedTasks.length > 0 || linkedSchedule.length > 0) && !confirm) {
      const err = new AppError(
        `К предмету привязано заданий: ${linkedTasks.length}, занятий: ${linkedSchedule.length}. Подтвердите удаление.`,
        409
      );
      err.details = {
        requiresConfirmation: true,
        taskCount: linkedTasks.length,
        scheduleCount: linkedSchedule.length,
      };
      throw err;
    }

    const removedTaskIds = new Set(linkedTasks.map((t) => t.id));
    this.store.data.reminders = this.store.data.reminders.filter((r) => !removedTaskIds.has(r.taskId));
    this.store.data.tasks = this.store.data.tasks.filter((t) => !(t.userId === userId && t.subjectId === id));
    this.store.data.scheduleItems = this.store.data.scheduleItems.filter(
      (s) => !(s.userId === userId && s.subjectId === id)
    );
    this.store.data.subjects.splice(idx, 1);
    this.store.save();
  }

  getCategories(userId) {
    return this.store.data.categories.filter((c) => c.userId === userId);
  }

  createCategory(userId, { name, color }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw new AppError('Название категории обязательно', 400, 'name');
    }
    const cleanColor = color || '#3B5BDB';
    if (!/^#[0-9A-Fa-f]{6}$/.test(cleanColor)) {
      throw new AppError('Цвет должен быть в формате HEX (#RRGGBB)', 400, 'color');
    }

    const category = new Category({
      userId,
      name: cleanName,
      color: cleanColor,
    });
    this.store.data.categories.push(category);
    this.store.save();
    return category;
  }

  updateCategory(userId, id, payload) {
    const idx = this.store.data.categories.findIndex((c) => c.id === id && c.userId === userId);
    if (idx === -1) throw new AppError('Категория не найдена', 404);

    const category = new Category(this.store.data.categories[idx]);
    category.update(payload);
    this.store.data.categories[idx] = category;
    this.store.save();
    return category;
  }

  deleteCategory(userId, id) {
    const idx = this.store.data.categories.findIndex((c) => c.id === id && c.userId === userId);
    if (idx === -1) throw new AppError('Категория не найдена', 404);

    for (const task of this.store.data.tasks) {
      if (task.userId === userId && task.categoryId === id) {
        task.categoryId = null;
      }
    }
    this.store.data.categories.splice(idx, 1);
    this.store.save();
  }
}

module.exports = { SubjectService };
