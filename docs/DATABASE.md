# Описание структуры базы данных StudyPlanner

Данные хранятся в персистентном JSON-хранилище (`data/studyplanner.db.json`) с атомарной перезаписью (через временный файл `.tmp`) и разделением по идентификатору владельца (`userId`).

## Сущности и поля

### 1. `User` — Пользователь
| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID (PK) | Уникальный идентификатор пользователя |
| `email` | string (unique) | Адрес электронной почты (логин) |
| `passwordHash` | string | Соль и хэш пароля (`scrypt`) |
| `name` | string | Отображаемое имя |
| `createdAt` | ISO DateTime | Дата и время регистрации |

### 2. `Settings` — Настройки (1 : 1 к User)
| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID (PK) | Идентификатор настроек |
| `userId` | UUID (FK → User) | Владелец настроек |
| `theme` | `light \| dark \| system` | Выбранная тема оформления |
| `defaultRemindMin` | integer | За сколько минут до срока напоминать по умолчанию |
| `notifyEnabled` | boolean | Включены ли уведомления |

### 3. `Subject` — Учебный предмет (1 : N от User)
| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID (PK) | Идентификатор предмета |
| `userId` | UUID (FK → User) | Владелец |
| `title` | string | Название предмета |
| `teacher` | string | Преподаватель (необязательно) |
| `color` | string (HEX) | Цвет предмета для карточек |

### 4. `Category` — Категория заданий (1 : N от User)
| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID (PK) | Идентификатор категории |
| `userId` | UUID (FK → User) | Владелец |
| `name` | string | Название категории |
| `color` | string (HEX) | Цвет метки |

### 5. `Task` — Учебное задание (1 : N от User, Subject, Category)
| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID (PK) | Идентификатор задания |
| `userId` | UUID (FK → User) | Владелец |
| `subjectId` | UUID (FK → Subject) | Предмет |
| `categoryId` | UUID \| null (FK → Category) | Категория |
| `title` | string | Краткое название |
| `description` | string | Описание |
| `deadline` | ISO DateTime | Срок выполнения |
| `priority` | `low \| medium \| high` | Приоритет |
| `status` | `new \| in_progress \| done \| overdue` | Статус |
| `completedAt` | ISO DateTime \| null | Время завершения |

### 6. `ScheduleItem` — Занятие в расписании (1 : N от User, Subject)
| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID (PK) | Идентификатор занятия |
| `userId` | UUID (FK → User) | Владелец |
| `subjectId` | UUID (FK → Subject) | Предмет |
| `dayOfWeek` | integer (1–7) | День недели (1 — понедельник) |
| `startTime` | string (`HH:MM`) | Время начала |
| `endTime` | string (`HH:MM`) | Время окончания |
| `room` | string | Аудитория |
| `repeatType` | `weekly \| even_week \| odd_week` | Тип повторения |

### 7. `Reminder` — Напоминание (1 : N от Task)
| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID (PK) | Идентификатор напоминания |
| `taskId` | UUID (FK → Task) | Связанное задание |
| `remindAt` | ISO DateTime | Время отправки |
| `channel` | `push \| email` | Канал доставки |
| `isSent` | boolean | Флаг отправки |
