const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const cookieParser = require('cookie-parser');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static('public'));

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Подключение к MongoDB
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/school-news', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => console.log('MongoDB подключена'))
.catch(err => console.error('Ошибка подключения к MongoDB:', err));

// Роуты
app.use('/api/news', require('./routes/news'));
app.use('/api/auth', require('./routes/auth'));

// Главная страница
app.get('/', async (req, res) => {
  const News = require('./models/News');
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = 10; // Новостей на странице
    const skip = (page - 1) * limit;
    
    const news = await News.find({ isPublished: true })
      .populate('authorId', 'username email') // Загружаем информацию о создателе
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);
    
    const total = await News.countDocuments({ isPublished: true });
    const totalPages = Math.ceil(total / limit);
    
    res.render('index', { 
      news, 
      currentPage: 'home',
      pagination: {
        currentPage: page,
        totalPages: totalPages,
        totalNews: total,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1
      }
    });
  } catch (error) {
    res.status(500).render('error', { error: 'Ошибка загрузки новостей' });
  }
});

// Страница новости
app.get('/news/:id', async (req, res) => {
  const News = require('./models/News');
  try {
    const news = await News.findById(req.params.id)
      .populate('authorId', 'username email');
    
    if (!news) {
      return res.status(404).render('error', { error: 'Новость не найдена' });
    }
    res.render('news-detail', { news });
  } catch (error) {
    res.status(500).render('error', { error: 'Ошибка загрузки новости' });
  }
});

// Страница "О школе"
app.get('/about', (req, res) => {
  res.render('about', { currentPage: 'about' });
});

// Страница "Контакты"
app.get('/contacts', (req, res) => {
  res.render('contacts', { currentPage: 'contacts' });
});

// Админ-панель
app.get('/admin', async (req, res) => {
  // Проверяем, авторизован ли пользователь
  const token = req.cookies?.token || req.query.token;
  let user = null;
  let isAuthenticated = false;
  
  if (token) {
    try {
      const jwt = require('jsonwebtoken');
      const User = require('./models/User');
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
      user = await User.findById(decoded.userId).select('-password');
      
      if (user && user.isApproved) {
        // Если пользователь авторизован и подтвержден, редиректим на dashboard
        return res.redirect('/admin/dashboard');
      }
      isAuthenticated = true;
    } catch (error) {
      // Если токен невалидный, показываем страницу входа
      isAuthenticated = false;
    }
  }
  
  res.render('admin/login', { user, isAuthenticated });
});

// Выход из аккаунта
app.get('/admin/logout', (req, res) => {
  res.clearCookie('token');
  res.redirect('/admin');
});

app.get('/admin/pending', async (req, res) => {
  // Проверяем токен
  const token = req.cookies?.token || req.query.token;
  let user = null;
  
  if (token) {
    try {
      const jwt = require('jsonwebtoken');
      const User = require('./models/User');
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
      user = await User.findById(decoded.userId).select('-password');
    } catch (error) {
      // Если токен невалидный, редиректим на страницу входа
      return res.redirect('/admin');
    }
  }
  
  if (!user) {
    return res.redirect('/admin');
  }
  
  res.render('admin/pending', { 
    message: user.isApproved ? 'Ваш аккаунт подтвержден' : 'Ваш аккаунт ожидает подтверждения администратором',
    user 
  });
});

app.get('/admin/dashboard', require('./middleware/auth'), async (req, res) => {
  // Передаем токен в шаблон для использования в JavaScript
  const token = req.header('Authorization')?.replace('Bearer ', '') || 
                req.cookies?.token || 
                req.query.token;
  
  // Проверяем, что пользователь подтвержден
  if (!req.user.isApproved) {
    return res.redirect('/admin/pending');
  }
  
  res.render('admin/dashboard', { token, user: req.user, isAdmin: true });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен на http://localhost:${PORT}`);
});

