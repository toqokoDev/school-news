const express = require('express');
const router = express.Router();
const News = require('../models/News');
const auth = require('../middleware/auth');
const upload = require('../middleware/upload');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const fs = require('fs');
const path = require('path');

// Получить все новости (публичные для всех, или все для админа в админ-панели)
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;
    
    // Проверяем, есть ли токен авторизации (для админ-панели)
    const token = req.header('Authorization')?.replace('Bearer ', '') || 
                  req.cookies?.token || 
                  req.query.token;
    
    let query = { isPublished: true };
    
    // Если есть токен, проверяем пользователя
    if (token) {
      try {
        const jwt = require('jsonwebtoken');
        const User = require('../models/User');
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
        const user = await User.findById(decoded.userId);
        
        if (user) {
          // Если это админ (admin@school.com), показываем все новости
          if (user.email === 'admin@school.com') {
            query = {}; // Показываем все новости, включая неопубликованные
          } else {
            // Для обычных пользователей показываем только их новости
            query = { authorId: user._id };
          }
        }
      } catch (error) {
        // Если токен невалидный, показываем только опубликованные новости
        query = { isPublished: true };
      }
    }
    
    const news = await News.find(query)
      .populate('authorId', 'username email') // Загружаем информацию о создателе (username и email)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);
    
    const total = await News.countDocuments(query);
    
    res.json({
      news,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      totalNews: total
    });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка загрузки новостей' });
  }
});

// Получить новость по ID
router.get('/:id', async (req, res) => {
  try {
    const news = await News.findById(req.params.id)
      .populate('authorId', 'username email'); // Загружаем информацию о создателе (username и email)
    
    if (!news) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }
    
    // Увеличиваем счетчик просмотров
    news.views += 1;
    await news.save();
    
    res.json(news);
  } catch (error) {
    res.status(500).json({ error: 'Ошибка загрузки новости' });
  }
});

// Middleware для обработки ошибок multer
const handleMulterError = (err, req, res, next) => {
  console.log('handleMulterError вызван:', err);
  if (err instanceof multer.MulterError) {
    console.log('Multer ошибка:', err.code, err.message);
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Размер файла превышает 5MB' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: 'Превышено максимальное количество файлов (10)' });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Неожиданное поле файла: ' + err.field });
    }
    return res.status(400).json({ error: 'Ошибка загрузки файла: ' + err.message });
  } else if (err) {
    console.log('Другая ошибка:', err.message);
    return res.status(400).json({ error: err.message });
  }
  console.log('Multer успешно обработал файлы, req.files:', req.files ? req.files.length : 'нет');
  next();
};

// Создать новость (только для авторизованных)
router.post('/',
  auth,
  upload.array('images', 10), // До 10 изображений
  handleMulterError,
  [
    body('title').trim().isLength({ min: 3 }).withMessage('Заголовок должен содержать минимум 3 символа'),
    body('content').trim().isLength({ min: 10 }).withMessage('Содержание должно содержать минимум 10 символов'),
    body('shortDescription').trim().isLength({ min: 10 }).withMessage('Краткое описание должно содержать минимум 10 символов')
  ],
  async (req, res) => {
    try {
      // Логируем для отладки
      console.log('POST /api/news - Получен запрос');
      console.log('req.files:', req.files ? req.files.length : 'нет файлов');
      console.log('req.body:', req.body);
      
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        // Удаляем загруженные файлы, если была ошибка валидации
        if (req.files && req.files.length > 0) {
          req.files.forEach(file => {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path);
            }
          });
        }
        return res.status(400).json({ 
          error: 'Ошибка валидации',
          errors: errors.array() 
        });
      }

      // Проверяем, что пользователь авторизован и имеет ID
      if (!req.user || !req.user._id) {
        // Удаляем загруженные файлы, если пользователь не авторизован
        if (req.files && req.files.length > 0) {
          req.files.forEach(file => {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path);
            }
          });
        }
        return res.status(401).json({ error: 'Пользователь не авторизован' });
      }

      // Формируем массив URL изображений
      const imageUrls = [];
      if (req.files && req.files.length > 0) {
        console.log(`Обработка ${req.files.length} файлов`);
        req.files.forEach((file, index) => {
          console.log(`Файл ${index + 1}:`, file.filename, file.size);
          imageUrls.push(`/images/uploads/${file.filename}`);
        });
      } else {
        console.log('Файлы не найдены в req.files');
      }
      
      // Для обратной совместимости сохраняем первое изображение в imageUrl
      const imageUrl = imageUrls.length > 0 ? imageUrls[0] : (req.body.imageUrl || '');

      // Создаем новость с обязательным сохранением ID автора
      const news = new News({
        title: req.body.title,
        content: req.body.content,
        shortDescription: req.body.shortDescription,
        imageUrl: imageUrl,
        imageUrls: imageUrls,
        author: req.body.author || req.user.username || 'Администрация школы',
        authorId: req.user._id, // Обязательно сохраняем ID пользователя, создавшего новость в БД
        category: req.body.category || 'Объявления',
        isPublished: req.body.isPublished !== undefined ? req.body.isPublished : true
      });

      // Сохраняем новость в базу данных
      await news.save();
      
      // Логируем для отладки (можно убрать в продакшене)
      console.log('Новость создана:', {
        id: news._id,
        title: news.title,
        authorId: news.authorId,
        author: news.author,
        imageUrl: news.imageUrl,
        imageUrls: news.imageUrls
      });
      
      // Возвращаем созданную новость с authorId
      res.status(201).json(news);
    } catch (error) {
      // Удаляем загруженные файлы при ошибке
      if (req.files && req.files.length > 0) {
        req.files.forEach(file => {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
          }
        });
      }
      console.error('Ошибка создания новости:', error);
      res.status(500).json({ 
        error: 'Ошибка создания новости',
        message: error.message 
      });
    }
  }
);

// Обновить новость
router.put('/:id', 
  auth,
  upload.array('images', 10), // До 10 изображений
  handleMulterError,
  [
    body('title').optional().trim().isLength({ min: 3 }).withMessage('Заголовок должен содержать минимум 3 символа'),
    body('content').optional().trim().isLength({ min: 10 }).withMessage('Содержание должно содержать минимум 10 символов'),
    body('shortDescription').optional().trim().isLength({ min: 10 }).withMessage('Краткое описание должно содержать минимум 10 символов')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        // Удаляем загруженные файлы, если была ошибка валидации
        if (req.files && req.files.length > 0) {
          req.files.forEach(file => {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path);
            }
          });
        }
        return res.status(400).json({ 
          error: 'Ошибка валидации',
          errors: errors.array() 
        });
      }

      const news = await News.findById(req.params.id);
      
      if (!news) {
        // Удаляем загруженные файлы, если новость не найдена
        if (req.files && req.files.length > 0) {
          req.files.forEach(file => {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path);
            }
          });
        }
        return res.status(404).json({ error: 'Новость не найдена' });
      }

      // Проверяем права доступа: админ может редактировать все, остальные - только свои новости
      if (req.user.email !== 'admin@school.com' && news.authorId.toString() !== req.user._id.toString()) {
        // Удаляем загруженные файлы, если нет прав доступа
        if (req.files && req.files.length > 0) {
          req.files.forEach(file => {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path);
            }
          });
        }
        return res.status(403).json({ error: 'У вас нет прав на редактирование этой новости' });
      }

      // Обрабатываем изображения
      let imageUrls = [];
      
      // Если переданы существующие imageUrls через JSON (при редактировании)
      if (req.body.existingImageUrls) {
        try {
          const existingUrls = typeof req.body.existingImageUrls === 'string' 
            ? JSON.parse(req.body.existingImageUrls) 
            : req.body.existingImageUrls;
          if (Array.isArray(existingUrls)) {
            imageUrls = existingUrls;
          }
        } catch (e) {
          // Если не удалось распарсить, используем текущие изображения новости
          imageUrls = news.imageUrls || [];
        }
      } else {
        // Если не переданы существующие, используем текущие
        imageUrls = news.imageUrls || [];
      }

      // Добавляем новые загруженные файлы
      if (req.files && req.files.length > 0) {
        req.files.forEach(file => {
          imageUrls.push(`/images/uploads/${file.filename}`);
        });
      }

      // Удаляем старые файлы, которые больше не используются
      const oldImageUrls = news.imageUrls || [];
      const newImageUrls = imageUrls;
      oldImageUrls.forEach(oldUrl => {
        if (!newImageUrls.includes(oldUrl) && oldUrl.startsWith('/images/uploads/')) {
          const oldFilePath = path.join(__dirname, '../public', oldUrl);
          if (fs.existsSync(oldFilePath)) {
            fs.unlinkSync(oldFilePath);
          }
        }
      });

      // Устанавливаем новые URL изображений
      req.body.imageUrls = imageUrls;
      req.body.imageUrl = imageUrls.length > 0 ? imageUrls[0] : (req.body.imageUrl || news.imageUrl || '');

      // Обновляем новость
      Object.assign(news, req.body);
      // Не позволяем менять authorId (кроме админа)
      if (req.user.email !== 'admin@school.com') {
        delete req.body.authorId;
      }
      
      await news.save();
      
      res.json(news);
    } catch (error) {
      // Удаляем загруженные файлы при ошибке
      if (req.files && req.files.length > 0) {
        req.files.forEach(file => {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
          }
        });
      }
      console.error('Ошибка обновления новости:', error);
      res.status(500).json({ 
        error: 'Ошибка обновления новости',
        message: error.message 
      });
    }
  }
);

// Удалить новость
router.delete('/:id', auth, async (req, res) => {
  try {
    const news = await News.findById(req.params.id);
    if (!news) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    // Проверяем права доступа: админ может удалять все, остальные - только свои новости
    if (req.user.email !== 'admin@school.com' && news.authorId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: 'У вас нет прав на удаление этой новости' });
    }

    // Удаляем все файлы изображений, если они были загружены локально
    const imagesToDelete = news.imageUrls && news.imageUrls.length > 0 
      ? news.imageUrls 
      : (news.imageUrl ? [news.imageUrl] : []);
    
    imagesToDelete.forEach(imageUrl => {
      if (imageUrl && imageUrl.startsWith('/images/uploads/')) {
        const imagePath = path.join(__dirname, '../public', imageUrl);
        if (fs.existsSync(imagePath)) {
          fs.unlinkSync(imagePath);
        }
      }
    });

    await News.findByIdAndDelete(req.params.id);
    res.json({ message: 'Новость удалена' });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка удаления новости' });
  }
});

module.exports = router;

