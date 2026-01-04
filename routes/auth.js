const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { body, validationResult } = require('express-validator');

// Регистрация (создание первого админа)
router.post('/register',
  [
    body('username').trim().isLength({ min: 3 }).withMessage('Имя пользователя должно содержать минимум 3 символа'),
    body('password').isLength({ min: 6 }).withMessage('Пароль должен содержать минимум 6 символов')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { username, password, email } = req.body;
      
      // Проверяем, существует ли уже пользователь
      const existingUser = await User.findOne({ username });
      if (existingUser) {
        return res.status(400).json({ error: 'Пользователь уже существует' });
      }

      // Если это первый пользователь или admin@school.com, автоматически подтверждаем
      const userCount = await User.countDocuments();
      const isFirstUser = userCount === 0;
      const isMainAdmin = email === 'admin@school.com';

      // Маппинг ролей
      const roleLabels = {
        'admin': 'Администратор',
        'editor': 'Редактор',
        'teacher': 'Учитель',
        'press': 'Школьная пресса',
        'student': 'Ученик',
        'other': 'Другое'
      };

      const userRole = req.body.role || 'other';
      const roleLabel = roleLabels[userRole] || 'Другое';

      const user = new User({ 
        username, 
        password, 
        email: email || username + '@school.ru',
        role: userRole,
        roleLabel: roleLabel,
        isApproved: isFirstUser || isMainAdmin
      });
      await user.save();

      const token = jwt.sign(
        { userId: user._id },
        process.env.JWT_SECRET || 'your-secret-key',
        { expiresIn: '24h' }
      );

      // Сохраняем токен в куки
      res.cookie('token', token, {
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000, // 24 часа
        sameSite: 'lax'
      });

      res.status(201).json({ 
        token, 
        user: { 
          id: user._id, 
          username: user.username, 
          email: user.email,
          role: user.role,
          roleLabel: user.roleLabel,
          isApproved: user.isApproved
        } 
      });
    } catch (error) {
      res.status(500).json({ error: 'Ошибка регистрации' });
    }
  }
);

// Выход
router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ message: 'Выход выполнен' });
});

// Получить список пользователей (только для главного админа)
router.get('/users', require('../middleware/auth'), async (req, res) => {
  try {
    // Проверяем, что это главный админ
    if (req.user.email !== 'admin@school.com') {
      return res.status(403).json({ error: 'Доступ запрещен. Только главный администратор может управлять пользователями.' });
    }

    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json(users);
  } catch (error) {
    console.error('Ошибка загрузки пользователей:', error);
    res.status(500).json({ error: 'Ошибка загрузки пользователей' });
  }
});

// Подтвердить аккаунт пользователя
router.post('/users/:id/approve', require('../middleware/auth'), async (req, res) => {
  try {
    // Проверяем, что это главный админ
    if (req.user.email !== 'admin@school.com') {
      return res.status(403).json({ error: 'Доступ запрещен. Только главный администратор может подтверждать аккаунты.' });
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { isApproved: true },
      { new: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    res.json({ message: 'Аккаунт подтвержден', user });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка подтверждения аккаунта' });
  }
});

// Отклонить/заблокировать аккаунт
router.post('/users/:id/reject', require('../middleware/auth'), async (req, res) => {
  try {
    // Проверяем, что это главный админ
    if (req.user.email !== 'admin@school.com') {
      return res.status(403).json({ error: 'Доступ запрещен' });
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { isApproved: false },
      { new: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    res.json({ message: 'Аккаунт отклонен', user });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка отклонения аккаунта' });
  }
});

// Изменить роль пользователя
router.put('/users/:id/role', require('../middleware/auth'), async (req, res) => {
  try {
    // Проверяем, что это главный админ
    if (req.user.email !== 'admin@school.com') {
      return res.status(403).json({ error: 'Доступ запрещен' });
    }

    const { role } = req.body;
    const roleLabels = {
      'admin': 'Администратор',
      'editor': 'Редактор',
      'teacher': 'Учитель',
      'press': 'Школьная пресса',
      'student': 'Ученик',
      'other': 'Другое'
    };

    if (!roleLabels[role]) {
      return res.status(400).json({ error: 'Неверная роль' });
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { role, roleLabel: roleLabels[role] },
      { new: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    res.json({ message: 'Роль изменена', user });
  } catch (error) {
    console.error('Ошибка изменения роли:', error);
    res.status(500).json({ error: 'Ошибка изменения роли' });
  }
});

// Вход
router.post('/login',
  [
    body('username').trim().notEmpty().withMessage('Введите имя пользователя'),
    body('password').notEmpty().withMessage('Введите пароль')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { username, password } = req.body;
      
      const user = await User.findOne({ username });
      if (!user) {
        return res.status(401).json({ error: 'Неверное имя пользователя или пароль' });
      }

      const isMatch = await user.comparePassword(password);
      if (!isMatch) {
        return res.status(401).json({ error: 'Неверное имя пользователя или пароль' });
      }

      // Проверяем, подтвержден ли аккаунт
      if (!user.isApproved) {
        return res.status(403).json({ error: 'Ваш аккаунт ожидает подтверждения администратором' });
      }

      const token = jwt.sign(
        { userId: user._id },
        process.env.JWT_SECRET || 'your-secret-key',
        { expiresIn: '24h' }
      );

      // Сохраняем токен в куки
      res.cookie('token', token, {
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000, // 24 часа
        sameSite: 'lax'
      });

      res.json({ 
        token, 
        user: { 
          id: user._id, 
          username: user.username, 
          email: user.email,
          role: user.role,
          roleLabel: user.roleLabel,
          isApproved: user.isApproved
        } 
      });
    } catch (error) {
      res.status(500).json({ error: 'Ошибка входа' });
    }
  }
);

module.exports = router;

